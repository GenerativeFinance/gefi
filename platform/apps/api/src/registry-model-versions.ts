import type { MemoryStore, Repository } from "@gefi/db";
import { authorize, canonical, immutable, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { RunManifest } from "@gefi/schemas/domain/manifests";
import { Capability, ModelDefinition, ModelVersion, capabilityResponse } from "@gefi/schemas/domain/models";
import type { z } from "zod";
import {
  createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal,
} from "./domain-access.js";

type CapabilityName = z.infer<typeof Capability>;
export type RegistryServices = {
  resolveGrants: DomainGrants;
  resolveDefinition(id: string): unknown;
  approveImplementation(
    scope: Scope,
    version: Readonly<ModelVersion>,
    capability: CapabilityName,
    evidence: readonly ExperimentResult[],
  ): boolean;
};

function boundEvidence(state: MemoryStore, scope: Scope, version: ModelVersion) {
  if (new Set(version.acceptedEvidenceIds).size !== version.acceptedEvidenceIds.length) return [];
  const observed: ExperimentResult[] = [];
  for (const id of version.acceptedEvidenceIds) {
    const row = state.experimentResults.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
    if (!row) return [];
    const evidence = ExperimentResult.parse(row.result);
    if (evidence.wire.status !== "passed" || evidence.states.computation !== "passed") return [];
    const manifestRow = state.runManifests.find(candidate => candidate.id === evidence.manifestId && candidate.projectId === scope.projectId);
    if (!manifestRow) return [];
    const manifest = RunManifest.parse(manifestRow.manifest).body;
    if (manifest.modelDefinitionId !== version.definitionId || manifest.modelVersionId !== version.id
      || manifest.environmentDigest !== version.environment.sha256
      || canonical(manifest.engine) !== canonical(version.engine)) return [];
    observed.push(evidence);
  }
  return observed;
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
        if (!boundEvidence(state, scope, version).length) throw new Error("model_version_evidence_unavailable");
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
      });
    },
    get(scope: Scope, versionId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        const version = storedVersion(state, scope, versionId);
        if (!version) throw new Error("not_found");
        return immutable(version);
      });
    },
    capability(scope: Scope, definitionId: string, versionId: string, input: unknown) {
      const capability = Capability.parse(input);
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        const version = storedVersion(state, scope, versionId);
        return capabilityResponse(definition(definitionId), version, capability, current => {
          const evidence = boundEvidence(state, scope, current);
          // Accepted producer evidence cannot establish genuine proof assurance.
          return capability !== "genuine_proof" && evidence.length > 0
            && services.approveImplementation(scope, immutable(current), capability, evidence.map(immutable)) === true;
        });
      });
    },
  };
}
