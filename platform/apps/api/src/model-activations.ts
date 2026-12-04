import { randomUUID } from "node:crypto";
import type { MemoryStore, ModelActivationRow, Repository } from "@gefi/db";
import { authorize, canonical, digest, Id, type Scope } from "@gefi/schemas/domain/common";
import { evaluate, ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import { Capability, ModelDefinition, ModelVersion, capabilityResponse } from "@gefi/schemas/domain/models";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";
import { boundModelEvidence } from "./registry-model-versions.js";

/** Capabilities with no supported activation path: proof and federation stay blocked. */
const NOT_ACTIVATABLE = new Set(["genuine_proof", "federation"]);
const ACTIVATOR_ROLES = ["owner", "admin"];
const text = z.string().trim().min(1).max(512);

export const ActivationRequest = z.object({
  capability: Capability,
  experimentResultId: Id,
  permittedUse: z.array(text).min(1).max(8),
  limitations: z.array(text).max(16),
  reason: z.string().trim().min(1).max(2048),
}).strict();
export const RevocationRequest = z.object({ reason: z.string().trim().min(1).max(2048) }).strict();

export type ActivationRecord = Awaited<ReturnType<typeof activationRecord>>;
type Outcome = { ok: true; record: ActivationRecord } | { ok: false; reason: string };

/**
 * The activation policy. A passed reference experiment alone never activates a capability: the
 * result must be the definition's own catalogue experiment, re-evaluated against its frozen plan,
 * bound to this exact model version, engine, environment and source, and not superseded.
 */
export async function evaluateActivation(
  state: MemoryStore, scope: Scope, definition: ModelDefinition, version: ModelVersion,
  capability: z.infer<typeof Capability>, resultId: string, terms: { permittedUse: string[]; limitations: string[] },
): Promise<Outcome> {
  const fail = (reason: string): Outcome => ({ ok: false, reason });
  if (NOT_ACTIVATABLE.has(capability)) return fail("capability_not_activatable");
  if (version.definitionId !== definition.id) return fail("version_definition_mismatch");
  if (!version.capabilities.includes(capability)) return fail("unsupported_capability");
  // Only evidence admitted with this version can activate it; later results need a new version.
  if (!version.acceptedEvidenceIds.includes(resultId)) return fail("evidence_not_admitted_with_version");
  const bound = await boundModelEvidence(state, scope, version);
  if (!bound) return fail("version_evidence_unavailable");

  const row = state.experimentResults.find(candidate => candidate.id === scopedDomainId(scope.projectId, resultId) &&
    candidate.organizationId === scope.tenantId && candidate.projectId === scope.projectId);
  if (!row) return fail("experiment_result_unavailable");
  const result = ExperimentResult.parse(row.result);
  if (result.experimentId !== definition.experimentId || result.id !== resultId ||
    canonical(result.scope) !== canonical(scope)) return fail("catalogue_experiment_mismatch");
  const planRow = state.experimentPlans.find(candidate => candidate.id === row.planId && candidate.manifestId === row.manifestId &&
    candidate.projectId === scope.projectId);
  if (!planRow) return fail("experiment_plan_unavailable");
  const plan = ExperimentPlan.parse(planRow.plan);
  if (plan.id !== result.experimentId || plan.version !== result.experimentVersion) return fail("catalogue_experiment_mismatch");
  // A later result of the same plan, or any retry descending from this attempt, supersedes it.
  if (state.experimentResults.some(candidate => candidate.id !== row.id && candidate.planId === row.planId &&
    (candidate.createdAt > row.createdAt || ExperimentResult.parse(candidate.result).parentAttemptId === result.attemptId))) {
    return fail("superseded_by_later_attempt");
  }
  if (result.wire.status !== "passed" || result.states.computation !== "passed" ||
    result.criteriaDigest !== await digest("criteria", plan.criteria) || evaluate(plan, result.metrics) !== "passed") {
    return fail("experiment_not_passed");
  }

  const manifestRow = state.runManifests.find(candidate => candidate.id === result.manifestId && candidate.projectId === scope.projectId &&
    candidate.organizationId === scope.tenantId);
  if (!manifestRow) return fail("experiment_manifest_unavailable");
  const manifest = await verifyManifest(manifestRow.manifest);
  const { body } = manifest;
  if (body.modelDefinitionId !== definition.id || body.modelVersionId !== version.id ||
    canonical(body.engine) !== canonical(version.engine) || body.environmentDigest !== version.environment.sha256 ||
    result.environmentDigest !== body.environmentDigest || result.wire.sourceRevision !== body.sourceRevision ||
    body.sourceRevision !== bound.source.sourceRevision || body.sourceDigest !== bound.source.sourceDigest) {
    return fail("experiment_version_binding_mismatch");
  }
  // A manifest that names its producer version (GF-M catalogue admission) binds the registry version by that
  // version string as well: id `runway-1_0_0`, tag `runway-1.0.0` and engine all name one producer version.
  const producer = (body.parameters as { producer?: { version?: unknown } }).producer;
  if (producer?.version !== undefined && producer.version !== version.version) return fail("experiment_version_binding_mismatch");
  if (result.configurationDigest !== await digest("configuration", body.parameters)) return fail("experiment_input_mismatch");

  const outputs: { role: string; receiptId: string; id: string; sha256: string; bytes: number; mediaType: string }[] = [];
  for (const reference of result.artifacts) {
    const output = state.runOutputs.find(candidate => candidate.id === scopedDomainId(scope.projectId, reference.receiptId) &&
      candidate.projectId === scope.projectId);
    const receipt = output && OutputReceipt.parse(output.receipt);
    if (!receipt || receipt.attemptId !== result.attemptId || receipt.manifestId !== manifest.manifestId) {
      return fail("experiment_outputs_unavailable");
    }
    outputs.push({ role: reference.role, receiptId: receipt.id, ...receipt.artifact });
  }
  if (!plan.requiredArtifactRoles.every(role => outputs.some(output => output.role === role))) return fail("experiment_outputs_unavailable");
  return { ok: true, record: await activationRecord(definition, version, capability, result, manifest.manifestId, bound.source, outputs,
    plan, terms) };
}

async function activationRecord(
  definition: ModelDefinition, version: ModelVersion, capability: string, result: ExperimentResult, manifestId: string,
  source: { sourceRevision: string; sourceDigest: string; environmentDigest: string },
  outputs: { role: string; receiptId: string; id: string; sha256: string; bytes: number; mediaType: string }[],
  plan: ExperimentPlan, terms: { permittedUse: string[]; limitations: string[] },
) {
  return {
    definitionId: definition.id, experimentId: result.experimentId, experimentVersion: result.experimentVersion, capability,
    modelVersion: { id: version.id, version: version.version, engine: version.engine, configuration: version.configuration,
      environment: version.environment },
    source, manifestId, attemptId: result.attemptId, resultId: result.id,
    inputDigest: result.configurationDigest, outputs, evidenceDigest: await digest("experiment-result", result),
    criteriaDigest: result.criteriaDigest,
    outcome: { status: result.wire.status, computation: result.states.computation, evaluated: evaluate(plan, result.metrics),
      metrics: result.metrics },
    permittedUse: terms.permittedUse,
    limitations: [...result.limitations, ...terms.limitations,
      "Activation covers this project, model version and capability only. The shared catalogue entry is unchanged."],
    proof: { capability: "unsupported" as const, status: result.states.proof },
  };
}

/** Current state of every activation of one version, re-evaluated in the caller's transaction. */
export async function versionActivations(state: MemoryStore, scope: Scope, definition: ModelDefinition | undefined, version: ModelVersion) {
  const rows = state.modelActivations.filter(row => row.projectId === scope.projectId && row.organizationId === scope.tenantId &&
    row.versionId === scopedDomainId(scope.projectId, version.id));
  const views = [];
  for (const row of rows) {
    const revocation = state.modelActivationRevocations.find(candidate => candidate.activationId === row.id) ?? null;
    let status: "active" | "revoked" | "blocked" = revocation ? "revoked" : "active";
    let reason: string | null = revocation ? "activation_revoked" : null;
    if (!revocation) {
      const record = row.record as ActivationRecord;
      const outcome = definition ? await evaluateActivation(state, scope, definition, version, Capability.parse(row.capability),
        record.resultId, { permittedUse: record.permittedUse, limitations: record.limitations.slice(0, 0) }) : { ok: false as const, reason: "definition_unavailable" };
      if (!outcome.ok) { status = "blocked"; reason = outcome.reason; }
      else if (outcome.record.evidenceDigest !== record.evidenceDigest || canonical(outcome.record.modelVersion) !== canonical(record.modelVersion) ||
        canonical(outcome.record.outputs) !== canonical(record.outputs) || await digest("model-activation-record", row.record) !== row.recordDigest) {
        status = "blocked"; reason = "activation_evidence_changed";
      }
    }
    views.push({
      activationId: row.id, capability: row.capability, status, reason, record: row.record, recordDigest: row.recordDigest,
      approvedBy: row.approvedBy, approvalReason: row.reason, createdAt: row.createdAt.toISOString(),
      revocation: revocation && { revokedBy: revocation.revokedBy, reason: revocation.reason, createdAt: revocation.createdAt.toISOString() },
    });
  }
  return views;
}

type ActivationView = Awaited<ReturnType<typeof versionActivations>>[number];

/** The view for callers without evidence:read: status and digest only, no evidence, approvers or reasons. */
export function redactActivation(view: ActivationView) {
  const { activationId, capability, status, reason, recordDigest, createdAt, revocation } = view;
  return { activationId, capability, status, reason, recordDigest, createdAt, revocation: revocation && { createdAt: revocation.createdAt } };
}

/** The project-scoped view of a catalogue definition: availability only through active activations. */
export function effectiveDefinition(definition: ModelDefinition, active: readonly string[]) {
  if (!active.length) return definition;
  return ModelDefinition.parse({ ...definition, availability: "implemented", capabilities: [...new Set(active)].sort() });
}

export function createModelActivations(repository: Repository, principal: VerifiedDomainPrincipal, services: {
  resolveGrants: DomainGrants; resolveDefinition(id: string): ModelDefinition | undefined;
}) {
  if (repository.kind !== "postgres") throw new Error("model_activation_storage_required");
  const transaction = createDomainAccess(repository, principal, services.resolveGrants);
  const versionOf = (state: MemoryStore, scope: Scope, versionId: string) => {
    const row = state.registryModelVersions.find(candidate => candidate.id === scopedDomainId(scope.projectId, versionId) &&
      candidate.projectId === scope.projectId);
    if (!row) throw new Error("not_found");
    return { row, version: ModelVersion.parse(row.body) };
  };
  const activator = (scope: Scope, access: Parameters<typeof authorize>[0], actor: Principal) => {
    authorize(access, scope, "models:read");
    for (const permission of ["evidence:read", "models:activate"]) {
      try { authorize(access, scope, permission); } catch { throw new AccessError(403, "model_activation_permission_required"); }
    }
    if (!ACTIVATOR_ROLES.includes(actor.role)) throw new AccessError(403, "model_activation_permission_required");
  };
  const audit = (state: MemoryStore, scope: Scope, actor: Principal, kind: string, subjectId: string, payload: Record<string, unknown>) => {
    state.auditEvents.push({ id: randomUUID(), organizationId: scope.tenantId, actorId: actor.userId, kind: `models.activation.${kind}`,
      subjectType: "model_activation", subjectId, payload, createdAt: new Date() });
  };

  async function projectActivations(state: MemoryStore, scope: Scope) {
    const summary = [];
    const versions = state.registryModelVersions.filter(candidate => candidate.projectId === scope.projectId &&
      state.modelActivations.some(row => row.versionId === candidate.id));
    for (const row of versions) {
      const version = ModelVersion.parse(row.body);
      for (const view of await versionActivations(state, scope, services.resolveDefinition(version.definitionId), version)) {
        if (view.status === "active") summary.push({ definitionId: version.definitionId, versionId: version.id,
          capability: view.capability, activationId: view.activationId });
      }
    }
    return summary;
  }

  return {
    activate(scope: Scope, versionId: string, key: string, raw: unknown) {
      if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
      const input = ActivationRequest.parse(raw);
      return transaction(async (state, access, actor) => {
        activator(scope, access, actor);
        const { version } = versionOf(state, scope, versionId);
        const inputHash = await digest("model-activation-request-v1", { scope, versionId, ...input });
        const prior = state.modelActivations.find(row => row.approvedBy === actor.userId && row.idempotencyKey === key);
        if (prior) {
          if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
          return (await versionActivations(state, scope, services.resolveDefinition(version.definitionId), version))
            .find(view => view.activationId === prior.id)!;
        }
        const definition = services.resolveDefinition(version.definitionId);
        if (!definition) throw new Error("not_found");
        const current = await versionActivations(state, scope, definition, version);
        if (current.some(view => view.capability === input.capability && view.status === "active")) throw new Error("activation_exists");
        const outcome = await evaluateActivation(state, scope, definition, version, input.capability, input.experimentResultId, input);
        if (!outcome.ok) throw new ActivationRejected(outcome.reason);
        const row: ModelActivationRow = {
          id: randomUUID(), organizationId: scope.tenantId, projectId: scope.projectId, definitionId: definition.id,
          versionId: scopedDomainId(scope.projectId, version.id), capability: input.capability, experimentId: definition.experimentId,
          resultId: scopedDomainId(scope.projectId, input.experimentResultId), record: outcome.record,
          recordDigest: await digest("model-activation-record", outcome.record), approvedBy: actor.userId, reason: input.reason,
          idempotencyKey: key, inputHash, createdAt: new Date(),
        };
        state.modelActivations.push(row);
        audit(state, scope, actor, "approved", row.id, { versionId: version.id, capability: row.capability, recordDigest: row.recordDigest });
        return (await versionActivations(state, scope, definition, version)).find(view => view.activationId === row.id)!;
      }, scope.projectId);
    },

    revoke(scope: Scope, versionId: string, activationId: string, raw: unknown) {
      const input = RevocationRequest.parse(raw);
      return transaction(async (state, access, actor) => {
        activator(scope, access, actor);
        const { version } = versionOf(state, scope, versionId);
        const row = state.modelActivations.find(candidate => candidate.id === activationId && candidate.projectId === scope.projectId &&
          candidate.versionId === scopedDomainId(scope.projectId, version.id));
        if (!row) throw new Error("not_found");
        if (!state.modelActivationRevocations.some(candidate => candidate.activationId === row.id)) {
          state.modelActivationRevocations.push({ id: randomUUID(), organizationId: scope.tenantId, projectId: scope.projectId,
            activationId: row.id, revokedBy: actor.userId, reason: input.reason, createdAt: new Date() });
          audit(state, scope, actor, "revoked", row.id, { versionId: version.id, capability: row.capability });
        }
        return (await versionActivations(state, scope, services.resolveDefinition(version.definitionId), version))
          .find(view => view.activationId === row.id)!;
      }, scope.projectId);
    },

    /** Version detail and capability resolution in one transaction, using only active activations. */
    inspect(scope: Scope, versionId: string, capability?: { definitionId: string; capability: unknown }) {
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        const { version } = versionOf(state, scope, versionId);
        const views = await versionActivations(state, scope, services.resolveDefinition(version.definitionId), version);
        // Evidence, approver identities and reasons follow the evidence:read boundary of the experiment routes.
        const evidence = access.permissions.includes("evidence:read");
        const activations = evidence ? views : views.map(redactActivation);
        if (!capability) return { activations };
        const requested = Capability.parse(capability.capability);
        const catalogue = services.resolveDefinition(capability.definitionId);
        if (!catalogue) throw new Error("not_found");
        const active = activations.filter(view => view.status === "active").map(view => view.capability);
        // The definition is implemented in this project if any of its versions holds an active activation;
        // each version still needs its own activation for the capability.
        const definition = effectiveDefinition(catalogue, (await projectActivations(state, scope))
          .filter(item => item.definitionId === catalogue.id).map(item => item.capability));
        const response = capabilityResponse(definition, version, requested, () =>
          !NOT_ACTIVATABLE.has(requested) && active.includes(requested));
        const activation = views.find(view => view.status === "active" && view.capability === requested);
        return { activations, capability: response.status === "available" && activation
          ? { ...response, activationId: activation.activationId, catalogueAvailability: catalogue.availability,
            ...(evidence ? { record: activation.record } : {}) }
          : { ...response, catalogueAvailability: catalogue.availability } };
      }, scope.projectId);
    },

    /** Active activations of the whole project, for the catalogue list. */
    project(scope: Scope) {
      return transaction(async (state, access) => {
        authorize(access, scope, "models:read");
        return projectActivations(state, scope);
      }, scope.projectId);
    },
  };
}

export class ActivationRejected extends Error {
  constructor(public reason: string) { super("activation_evidence_rejected"); }
}
