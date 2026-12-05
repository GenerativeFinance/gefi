import type { MemoryStore, Repository } from "@gefi/db";
import { authorize, canonical, immutable, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { verifyManifest } from "@gefi/schemas/domain/manifests";
import { Capability, ModelDefinition, ModelVersion, capabilityResponse } from "@gefi/schemas/domain/models";
import type { z } from "zod";
import {
  createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal,
} from "./domain-access.js";

type CapabilityName = z.infer<typeof Capability>;
export type RegistryServices = {
  resolveGrants: DomainGrants;
  resolveDefinition(id: string): unknown;
  approveSource?(scope: Scope, version: Readonly<ModelVersion>, source: Readonly<ModelVersionSource>): boolean;
  approveImplementation(
    scope: Scope,
    version: Readonly<ModelVersion>,
    capability: CapabilityName,
    evidence: readonly ExperimentResult[],
  ): boolean;
};

export type ModelVersionSource = { sourceRevision: string; sourceDigest: string; environmentDigest: string };
type BoundEvidence = { results: ExperimentResult[]; source: ModelVersionSource };

/**
 * Catalogue admission names the producer version it measured (`runway-1.0.0`). A new registry version, or a new
 * activation, may only cite such evidence under that tag and the id derived from it (`runway-1_0_0`). The rule
 * applies to writes only: versions and activations recorded before it keep resolving exactly as they did.
 */
export async function producerTagMismatch(state: MemoryStore, scope: Scope, version: ModelVersion, resultIds = version.acceptedEvidenceIds) {
  for (const id of resultIds) {
    const row = state.experimentResults.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
    const manifestRow = row && state.runManifests.find(candidate => candidate.id === row.manifestId && candidate.projectId === scope.projectId);
    if (!manifestRow) continue;
    const { body } = await verifyManifest(manifestRow.manifest);
    const producer = (body.parameters as { producer?: { version?: unknown } }).producer;
    if (producer?.version !== undefined && (producer.version !== version.version || body.modelVersionId !== version.id)) return true;
  }
  return false;
}

export async function boundModelEvidence(state: MemoryStore, scope: Scope, version: ModelVersion): Promise<BoundEvidence | undefined> {
  if (new Set(version.acceptedEvidenceIds).size !== version.acceptedEvidenceIds.length) return;
  const results: ExperimentResult[] = [];
  let source: ModelVersionSource | undefined;
  for (const id of version.acceptedEvidenceIds) {
    const row = state.experimentResults.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
    if (!row) return;
    const evidence = ExperimentResult.parse(row.result);
    if (evidence.wire.status !== "passed" || evidence.states.computation !== "passed" ||
      evidence.scope.tenantId !== scope.tenantId || evidence.scope.projectId !== scope.projectId) return;
    const manifestRow = state.runManifests.find(candidate => candidate.id === evidence.manifestId && candidate.projectId === scope.projectId);
    if (!manifestRow) return;
    const { body } = await verifyManifest(manifestRow.manifest);
    if (body.modelDefinitionId !== version.definitionId || body.modelVersionId !== version.id ||
      body.environmentDigest !== version.environment.sha256 || evidence.environmentDigest !== body.environmentDigest ||
      evidence.wire.sourceRevision !== body.sourceRevision || canonical(body.engine) !== canonical(version.engine)) return;
    const current = { sourceRevision: body.sourceRevision, sourceDigest: body.sourceDigest, environmentDigest: body.environmentDigest };
    if (source && canonical(source) !== canonical(current)) return;
    source = current;
    results.push(evidence);
  }
  if (source) return { results, source };
}

/** Model version admission and capability resolution use the accepted domain registry. */
export function createRegistryModelVersions(
  repository: Repository,
  verifiedPrincipal: VerifiedDomainPrincipal,
  services: RegistryServices,
) {
  if (repository.kind !== "postgres") throw new Error("model_version_storage_required");
  const { organizationId } = verifiedPrincipal;
  const transaction = createDomainAccess(repository, verifiedPrincipal, services.resolveGrants);
  function definition(id: string) {
    const input = services.resolveDefinition(id);
    if (!input) throw new Error("not_found");
    const value = ModelDefinition.parse(input);
    if (value.id !== id) throw new Error("not_found");
    return value;
  }

  function storedVersion(state: MemoryStore, scope: Scope, id: string) {
    const row = state.registryModelVersions.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
    return row ? ModelVersion.parse(row.body) : undefined;
  }

  return {
    async append(scope: Scope, input: unknown) {
      const version = immutable(ModelVersion.parse(input));
      return transaction(async (state, access) => {
        authorize(access, scope, "models:write");
        definition(version.definitionId);
        const bound = await boundModelEvidence(state, scope, version);
        if (!bound || await producerTagMismatch(state, scope, version)) throw new Error("model_version_evidence_unavailable");
        if (services.approveSource && services.approveSource(scope, version, bound.source) !== true) {
          throw new Error("model_version_source_not_approved");
        }
        if (new Set(version.capabilities).size !== version.capabilities.length) throw new Error("duplicate_model_capability");
        if (storedVersion(state, scope, version.id) || state.registryModelVersions.some(row =>
          row.projectId === scope.projectId && row.definitionId === version.definitionId && row.versionTag === version.version)) {
          throw new Error("model_version_exists");
        }
        state.registryModelVersions.push({
          id: scopedDomainId(scope.projectId, version.id), organizationId, projectId: scope.projectId,
          definitionId: version.definitionId, versionTag: version.version, body: version, createdAt: new Date(),
        });
        return version;
      }, scope.projectId);
    },
    get(scope: Scope, versionId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        const version = storedVersion(state, scope, versionId);
        if (!version) throw new Error("not_found");
        return immutable(version);
      }, scope.projectId);
    },
    versions(scope: Scope, definitionId?: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        if (definitionId !== undefined) definition(definitionId);
        return state.registryModelVersions.filter(row => row.projectId === scope.projectId &&
          (definitionId === undefined || row.definitionId === definitionId)).map(row => {
          const version = ModelVersion.parse(row.body);
          return { id: version.id, definitionId: version.definitionId, version: version.version };
        });
      }, scope.projectId);
    },
    inspect(scope: Scope, versionId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        const version = storedVersion(state, scope, versionId);
        if (!version) throw new Error("not_found");
        const bound = await boundModelEvidence(state, scope, version);
        const eligible = bound && (!services.approveSource || services.approveSource(scope, version, bound.source) === true);
        return immutable({
          version, source: eligible ? bound.source : null, evidenceStatus: eligible ? "bound" as const : "unavailable" as const,
        });
      }, scope.projectId);
    },
    capability(scope: Scope, definitionId: string, versionId: string, input: unknown) {
      const capability = Capability.parse(input);
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        const version = storedVersion(state, scope, versionId);
        const bound = version && await boundModelEvidence(state, scope, version);
        const eligible = bound && version && (!services.approveSource || services.approveSource(scope, version, bound.source) === true);
        return capabilityResponse(definition(definitionId), version, capability, current =>
          capability !== "genuine_proof" && !!eligible &&
          services.approveImplementation(scope, immutable(current), capability, bound.results.map(immutable)) === true);
      }, scope.projectId);
    },
  };
}
