import { createHash, randomUUID } from "node:crypto";
import type { CashRunRow, MemoryStore, Repository } from "@gefi/db";
import { CONTRACT_VERSION } from "@gefi/schemas";
import { authorize, bytesDigest, canonical, Digest, digest, Id, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, buildManifest, DatasetBinding, OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import { ModelVersion } from "@gefi/schemas/domain/models";
import { admitCashFlowArtifactV1, CashFlowArtifactV1, CashInputV1 } from "@gefi/schemas/financial-cash-v1";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import type { CashProducer } from "./cash-producer.js";
import { scopedDomainId, type DomainGrants } from "./domain-access.js";
import { boundModelEvidence } from "./registry-model-versions.js";
import { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import { cashReviewMethods } from "./cash-reviews.js";
import { assumptionChanges, assumptionConflicts, assumptionInputs, firstShortfall, type AssumptionConflict } from "./cash-explanations.js";

/** A caller input that disagrees with the scenario assumptions recorded at the requested model version (#88). */
export class AssumptionInputConflict extends Error {
  constructor(readonly conflicts: AssumptionConflict[]) { super("cash_input_assumption_conflict"); }
}

const Identity = z.object({
  modelId: z.uuid(), modelVersion: z.number().int().positive().safe(), scenarioId: z.uuid(), projectId: Id,
});
export const CashRunInput = Identity.extend({ input: CashInputV1, proofRequired: z.boolean() }).strict();
export type CashIdentity = z.infer<typeof Identity>;
const Policy = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  minorDigits: z.number().int().min(0).max(6),
  datasets: z.array(DatasetBinding).max(64),
  policyDigest: Digest,
}).strict();

export type CashRunOptions = {
  producer: CashProducer;
  resolveGrants: DomainGrants;
  /** Resolve the current authorized scenario/use, governing currency and exact allowed dataset snapshots. */
  resolvePolicy(state: MemoryStore, actor: Principal, identity: CashIdentity): z.infer<typeof Policy> | undefined | Promise<z.infer<typeof Policy> | undefined>;
};

const artifactBytes = 4 * 1024 * 1024;
const criteria = [{ id: "cash_schema", metricId: "cash_artifact_valid", unit: "boolean", operator: "eq", threshold: 1,
  description: "The pinned producer returned an admitted exact cash artifact with validated bindings." }] as const;
const sha256 = (content: string) => createHash("sha256").update(content).digest("hex");

export function cashRunService(repo: Repository, tenant: string, options: CashRunOptions) {
  if (repo.kind !== "postgres") throw new Error("cash_storage_required");
  const { producer } = options;
  const engine = { id: "cashflow-1-0-0", sha256: producer.engineDigest, bytes: producer.engineBytes, mediaType: "application/x-python" };

  function tx<T>(principal: Principal, work: (state: MemoryStore, actor: Principal, accessFor: (projectId?: string) => Admission) => Promise<T>) {
    return repo.transaction(tenant, state => {
      const actor = currentPrincipal(state, principal.subject, tenant);
      if (actor.userId !== principal.userId || principal.organizationId !== tenant) throw new AccessError(403, "cash_identity_revoked");
      return work(state, actor, projectId => ({
        tenantId: tenant, subjectId: actor.userId, ...options.resolveGrants(state, actor, projectId),
      }));
    });
  }

  function allowed(access: Admission, scope: Scope, ...permissions: string[]) {
    try {
      for (const permission of permissions) authorize(access, scope, permission);
    } catch {
      throw new AccessError(403, "cash_project_permission_required");
    }
  }

  function requireDatasetRights(state: MemoryStore, scope: Scope, policy: z.infer<typeof Policy>) {
    let current = false;
    try {
      current = matchesCurrentDatasetBindings(state, scope, policy.datasets, "derived_artifact", "derived_artifact", new Date());
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "not_found") throw error;
    }
    if (!current) throw new AccessError(403, "cash_dataset_rights_unavailable");
  }

  async function context(state: MemoryStore, actor: Principal, ids: CashIdentity) {
    const model = state.models.find(row => row.id === ids.modelId && row.organizationId === tenant);
    const scenario = state.scenarios.find(row => row.id === ids.scenarioId && row.modelId === ids.modelId);
    if (!model || !scenario) throw new AccessError(403, "cash_model_or_scenario_unavailable");
    const rawPolicy = await options.resolvePolicy(state, actor, ids);
    if (!rawPolicy) throw new AccessError(403, "cash_use_not_authorized");
    const policy = Policy.parse(rawPolicy);
    requireDatasetRights(state, { tenantId: tenant, projectId: ids.projectId }, policy);
    const currentVersion = state.modelVersions.find(row => row.modelId === model.id && row.version === ids.modelVersion);
    const snapshot = currentVersion && state.artifacts.find(row =>
      row.modelId === model.id && row.modelVersion === ids.modelVersion && row.kind === "version_snapshot" &&
      row.sha256 === currentVersion.contentHash && currentVersion.artifactUri === `/v1/artifacts/${row.id}`);
    if (!snapshot || model.version !== ids.modelVersion || sha256(snapshot.content) !== snapshot.sha256 ||
      model.contentHash !== snapshot.sha256) throw new Error("current_model_snapshot_required");
    const versionId = `${ids.modelId}-v${ids.modelVersion}`;
    const registry = state.registryModelVersions.find(row => row.id === scopedDomainId(ids.projectId, versionId));
    if (!registry) throw new Error("cash_registry_version_unavailable");
    const version = ModelVersion.parse(registry.body);
    if (!version.capabilities.includes("deterministic") || version.id !== versionId ||
      version.environment.sha256 !== producer.environmentDigest || canonical(version.engine) !== canonical(engine) ||
      version.configuration.sha256 !== snapshot.sha256 || version.configuration.id !== snapshot.id ||
      version.configuration.bytes !== Buffer.byteLength(snapshot.content) || version.configuration.mediaType !== snapshot.mediaType) {
      throw new Error("cash_registry_version_unavailable");
    }
    const bound = await boundModelEvidence(state, { tenantId: tenant, projectId: ids.projectId }, version);
    if (!bound || bound.source.sourceRevision !== producer.sourceRevision || bound.source.sourceDigest !== producer.engineDigest) {
      throw new Error("cash_registry_version_unavailable");
    }
    return { policy, version, snapshotDigest: snapshot.sha256, assumptions: assumptionInputs(snapshot.content, ids.scenarioId) };
  }

  /** A model version's snapshot bytes, verified against the version's content hash; undefined when unavailable. */
  function snapshotOf(state: MemoryStore, modelId: string, version: number) {
    const row = state.modelVersions.find(candidate => candidate.modelId === modelId && candidate.version === version);
    const artifact = row && state.artifacts.find(candidate => candidate.modelId === modelId && candidate.modelVersion === version &&
      candidate.kind === "version_snapshot" && row.artifactUri === `/v1/artifacts/${candidate.id}`);
    if (!row || !artifact || artifact.sha256 !== row.contentHash || sha256(artifact.content) !== artifact.sha256) return;
    return { artifactId: artifact.id, sha256: artifact.sha256, content: artifact.content };
  }

  /**
   * Which model input revision a run used, and whether the model has since changed. A stale run is never rewritten:
   * its manifest, receipt, bytes and reviewed exports stay exactly as recorded. The response names the scenario's
   * assumptions that changed and the revision that needs a new calculation, or the newest run that already covers it.
   */
  async function revisionOf(state: MemoryStore, row: CashRunRow, parameters: { modelVersion: number; modelSnapshotDigest: string; inputDigest: string }) {
    const model = state.models.find(candidate => candidate.id === row.modelId && candidate.organizationId === tenant);
    const usedSnapshot = snapshotOf(state, row.modelId, parameters.modelVersion);
    const used = { modelVersion: parameters.modelVersion, snapshotDigest: parameters.modelSnapshotDigest,
      snapshotArtifactId: usedSnapshot?.sha256 === parameters.modelSnapshotDigest ? usedSnapshot.artifactId : null, inputDigest: parameters.inputDigest };
    const currentSnapshot = model && snapshotOf(state, row.modelId, model.version);
    const current = { modelVersion: model?.version ?? null, snapshotDigest: model?.contentHash ?? null,
      snapshotArtifactId: currentSnapshot && currentSnapshot.sha256 === model?.contentHash ? currentSnapshot.artifactId : null };
    if (current.modelVersion === used.modelVersion && current.snapshotDigest === used.snapshotDigest) {
      return { status: "current" as const, used, current, changedAssumptions: [], recalculation: null };
    }
    const changedAssumptions = usedSnapshot && currentSnapshot && used.snapshotArtifactId && current.snapshotArtifactId
      ? assumptionChanges(usedSnapshot.content, currentSnapshot.content, row.scenarioId) : null;
    let covering: string | null = null;
    for (const candidate of state.cashRuns) {
      if (candidate.projectId !== row.projectId || candidate.modelId !== row.modelId || candidate.scenarioId !== row.scenarioId) continue;
      const manifest = state.runManifests.find(record => record.id === candidate.manifestId)?.manifest as { body?: { parameters?: { modelVersion?: unknown; modelSnapshotDigest?: unknown; assumptionInputs?: { status?: unknown; bound?: { key: string }[] } } } } | undefined;
      // A run covers the edit only if its input was checked against every changed assumption (#88): a run that took
      // caller values without that check, or whose recorded binding misses a changed key, is not named.
      const binding = manifest?.body?.parameters?.assumptionInputs;
      const boundKeys = new Set(binding?.status === "bound" ? (binding.bound ?? []).map(row => row.key) : []);
      if (binding?.status !== "bound" || !changedAssumptions || !changedAssumptions.every(change => boundKeys.has(change.key))) continue;
      const result = state.experimentResults.find(record => record.id === candidate.resultId)?.result as { wire?: { status?: unknown } } | undefined;
      if (manifest?.body?.parameters?.modelVersion === current.modelVersion && manifest.body.parameters.modelSnapshotDigest === current.snapshotDigest &&
        result?.wire?.status === "passed") covering = candidate.id;
    }
    return { status: "stale" as const, used, current, changedAssumptions,
      recalculation: { required: covering === null, modelVersion: current.modelVersion, snapshotDigest: current.snapshotDigest, runId: covering } };
  }

  async function readRecord(state: MemoryStore, actor: Principal, access: Admission, row: CashRunRow) {
    const scope = { tenantId: tenant, projectId: row.projectId };
    allowed(access, scope, "runs:read", "evidence:read", "models:read");
    const manifest = await verifyManifest(state.runManifests.find(record => record.id === row.manifestId)?.manifest);
    const { parameters } = manifest.body;
    const input = CashRunInput.parse({
      modelId: row.modelId, scenarioId: row.scenarioId, projectId: row.projectId,
      modelVersion: parameters.modelVersion, input: parameters.input, proofRequired: manifest.body.requestedAssurance === "genuine_proof",
    });
    const policy = await options.resolvePolicy(state, actor, Identity.parse(input));
    if (!policy) throw new AccessError(403, "cash_use_not_authorized");
    const current = Policy.parse(policy);
    requireDatasetRights(state, scope, current);
    if (await digest("cash-policy-v1", current) !== parameters.policyIdentity || canonical(current.datasets) !== canonical(manifest.body.datasets)) {
      throw new AccessError(403, "cash_use_not_authorized");
    }
    const attempt = Attempt.parse(state.runAttempts.find(record => record.id === row.attemptId)?.attempt);
    const result = ExperimentResult.parse(state.experimentResults.find(record => record.id === row.resultId)?.result);
    const receipt = row.receiptId ? OutputReceipt.parse(state.runOutputs.find(record => record.id === row.receiptId)?.receipt) : null;
    return {
      runId: row.id, input, manifest, attempt, receipt, evidenceId: result.id, wire: result.wire, assurance: result.states,
      artifact: receipt ? { ...receipt.artifact, uri: `/v1/financial/cash-runs/${row.id}/artifact` } : null,
      limitations: result.limitations,
      revision: await revisionOf(state, row, parameters as { modelVersion: number; modelSnapshotDigest: string; inputDigest: string }),
    };
  }

  function find(state: MemoryStore, id: string) {
    const row = state.cashRuns.find(candidate => candidate.id === id);
    if (!row) throw new AccessError(404, "cash_run_not_found");
    return row;
  }

  function previous(state: MemoryStore, actor: Principal, key: string, inputHash: string) {
    const prior = state.cashRuns.find(row => row.createdBy === actor.userId && row.idempotencyKey === key);
    if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
    return prior;
  }

  /** Exact stored bytes of an admitted receipt; any substitution fails closed. */
  function bytesOf(state: MemoryStore, row: CashRunRow, receipt: OutputReceipt) {
    const artifact = state.artifacts.find(candidate => candidate.id === receipt.artifact.id);
    if (!artifact || artifact.kind !== "cash_flow_v1" || artifact.modelId !== row.modelId ||
      artifact.mediaType !== receipt.artifact.mediaType || artifact.sha256 !== receipt.artifact.sha256 ||
      sha256(artifact.content) !== receipt.artifact.sha256 || Buffer.byteLength(artifact.content) !== receipt.artifact.bytes) {
      throw new Error("cash_artifact_integrity_failed");
    }
    return { content: artifact.content, sha256: receipt.artifact.sha256 };
  }

  const reviews = cashReviewMethods({
    tenant, tx, find, allowed, readRecord,
    readBytes(state, row, record) {
      if (!record.receipt) throw new AccessError(404, "cash_output_unavailable");
      return bytesOf(state, row, OutputReceipt.parse(record.receipt));
    },
  });

  return {
    ...reviews,
    async execute(principal: Principal, key: string, raw: unknown) {
      if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
      const input = CashRunInput.parse(raw);
      const ids = Identity.parse(input);
      const inputHash = await digest("cash-run-request-v1", input);
      const scope = { tenantId: tenant, projectId: ids.projectId };
      const checkWrite = (access: Admission) => allowed(access, scope, "runs:write", "runs:read", "evidence:write", "evidence:read", "models:read");
      const admission = await tx(principal, async (state, actor, accessFor) => {
        const access = accessFor(ids.projectId);
        checkWrite(access);
        const prior = previous(state, actor, key, inputHash);
        if (prior) return { prior: await readRecord(state, actor, access, prior) };
        const binding = await context(state, actor, ids);
        if (binding.policy.currency !== input.input.currency || binding.policy.minorDigits !== input.input.minorDigits) {
          throw new Error("cash_currency_metadata_mismatch");
        }
        // The scenario's recorded assumptions at this revision are the only accepted values for the fields they set.
        const conflicts = assumptionConflicts(binding.assumptions, input.input);
        if (conflicts.length) throw new AssumptionInputConflict(conflicts);
        return { binding, access };
      });
      if ("prior" in admission) return admission.prior!;
      const { policy, version, snapshotDigest, assumptions } = admission.binding;
      const inputDigest = await digest("cash-input-v1", input.input);
      const manifest = await buildManifest({
        schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: version.definitionId, modelVersionId: version.id,
        sourceRevision: producer.sourceRevision, sourceDigest: producer.engineDigest, environmentDigest: producer.environmentDigest,
        engine, datasets: policy.datasets, transforms: [], numericalSemanticsId: "cashflow-1-0-0",
        parameters: { ...ids, inputDigest, input: input.input, modelSnapshotDigest: snapshotDigest, assumptionInputs: assumptions,
          policyIdentity: await digest("cash-policy-v1", policy) },
        policies: [policy.policyDigest], ceilings: { cpuSeconds: 10, memoryBytes: 134_217_728, wallSeconds: 10, artifactBytes, gpuCount: 0, spendingMicros: "0" },
        requestedAssurance: input.proofRequired ? "genuine_proof" : "none",
      });
      const attempt = Attempt.parse({
        id: randomUUID(), runId: randomUUID(), manifestId: manifest.manifestId, parentAttemptId: null, createdAt: new Date().toISOString(),
      });
      let status: "passed" | "failed" | "blocked" = "blocked";
      let reason = "UNSUPPORTED_CAPABILITY";
      let processExitCode: number | null = null;
      let content = "";
      let receipt: OutputReceipt | null = null;
      if (!input.proofRequired) {
        const bindings = { scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
          sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest, environmentDigest: producer.environmentDigest };
        status = "failed";
        reason = "cash_producer_or_artifact_validation_failed";
        try {
          const outcome = await producer.produce(input.input, bindings);
          processExitCode = outcome.exitCode;
          if ("reason" in outcome) {
            reason = outcome.reason;
          } else {
            const artifact = await admitCashFlowArtifactV1(outcome.artifact, admission.access, { ...bindings, inputDigest });
            if (artifact.runId !== attempt.runId || artifact.attemptId !== attempt.id ||
              canonical(artifact.scope) !== canonical(scope)) throw new Error("cash_artifact_identity_mismatch");
            content = canonical(artifact);
            const bytes = Buffer.from(content);
            if (bytes.byteLength > artifactBytes) throw new Error("cash_artifact_limit");
            receipt = OutputReceipt.parse({
              id: randomUUID(), scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
              modelVersionId: version.id, artifact: { id: randomUUID(), sha256: await bytesDigest(bytes), bytes: bytes.byteLength, mediaType: "application/json" },
              createdAt: new Date().toISOString(),
            });
            status = "passed";
            reason = "exact_calendar_cash_computed";
          }
        } catch {
          // The process may have succeeded even when its bytes fail contract validation.
        }
      }
      const plan = ExperimentPlan.parse({
        schemaVersion: "gefi.domain.v1", id: attempt.runId, version: "cashflow-v1", scope, manifestId: manifest.manifestId,
        criteria, requiredArtifactRoles: ["cash_result"], requiredSuite: false,
      });
      const result = ExperimentResult.parse({
        schemaVersion: "gefi.domain.v1", id: randomUUID(), experimentId: plan.id, experimentVersion: plan.version, scope,
        wire: { schemaVersion: CONTRACT_VERSION, runId: attempt.runId, status, reason, sourceRevision: producer.sourceRevision },
        attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
        environmentDigest: producer.environmentDigest, dataVersions: policy.datasets.map(row => row.snapshotId),
        configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest: await digest("criteria", plan.criteria),
        metrics: status === "blocked" ? [] : [{ id: "cash_artifact_valid", value: status === "passed" ? 1 : 0,
          unit: "boolean", denominator: null, interval: null }],
        artifacts: receipt ? [{ role: "cash_result", receiptId: receipt.id }] : [], suite: null, processExitCode,
        startedAt: attempt.createdAt, completedAt: new Date().toISOString(),
        states: { computation: status, proof: input.proofRequired ? "blocked" : "not_run", privacy: "not_run", review: "unreviewed" },
        limitations: ["Deterministic cash projection only. Full-model empirical evaluation is outside this record.",
          "CPU and memory ceilings are declared context. The producer enforces a subprocess deadline and output bound."],
      });

      return tx(principal, async (state, actor, accessFor) => {
        const access = accessFor(ids.projectId);
        checkWrite(access);
        const prior = previous(state, actor, key, inputHash);
        if (prior) return readRecord(state, actor, access, prior);
        if (canonical(await context(state, actor, ids)) !== canonical(admission.binding)) throw new Error("stale_model_context");
        const createdAt = new Date(attempt.createdAt);
        const common = { organizationId: tenant, projectId: ids.projectId, manifestId: manifest.manifestId };
        const attemptId = scopedDomainId(ids.projectId, attempt.id);
        const planId = scopedDomainId(ids.projectId, `${plan.id}:${plan.version}`);
        const resultId = scopedDomainId(ids.projectId, result.id);
        const receiptId = receipt && scopedDomainId(ids.projectId, receipt.id);
        if (!state.runManifests.some(row => row.id === manifest.manifestId)) {
          state.runManifests.push({ id: manifest.manifestId, organizationId: tenant, projectId: ids.projectId, manifest, createdAt });
        }
        state.runAttempts.push({ ...common, id: attemptId, runId: attempt.runId, parentAttemptId: null, attempt, createdAt });
        state.experimentPlans.push({ ...common, id: planId, plan, createdAt });
        state.experimentResults.push({ ...common, id: resultId, planId, attemptId, runId: attempt.runId, result, createdAt });
        if (receipt && receiptId) {
          const { artifact } = receipt;
          state.artifacts.push({ id: artifact.id, organizationId: tenant, modelId: ids.modelId, modelVersion: ids.modelVersion,
            kind: "cash_flow_v1", content, sha256: artifact.sha256, mediaType: artifact.mediaType, createdBy: actor.userId, createdAt });
          state.runOutputs.push({ ...common, id: receiptId, attemptId, runId: attempt.runId, receipt, createdAt: new Date(receipt.createdAt) });
        }
        const row = { ...common, id: attempt.runId, modelId: ids.modelId, scenarioId: ids.scenarioId,
          registryVersionId: scopedDomainId(ids.projectId, version.id), receiptId, resultId, attemptId,
          idempotencyKey: key, inputHash, createdBy: actor.userId, createdAt };
        state.cashRuns.push(row);
        state.auditEvents.push({ id: randomUUID(), organizationId: tenant, actorId: actor.userId, kind: `financial.cash.${status}`,
          subjectType: "cash_run", subjectId: row.id, payload: { manifestId: row.manifestId, artifactDigest: receipt?.artifact.sha256 ?? null }, createdAt });
        return readRecord(state, actor, access, row);
      });
    },
    read(principal: Principal, id: string) {
      return tx(principal, (state, actor, accessFor) => {
        const row = find(state, id);
        return readRecord(state, actor, accessFor(row.projectId), row);
      });
    },
    /** A grounded statement about the first threshold shortfall of one exact run, cited into its receipt bytes. */
    explainFirstShortfall(principal: Principal, id: string) {
      return tx(principal, async (state, actor, accessFor) => {
        const row = find(state, id);
        const record = await readRecord(state, actor, accessFor(row.projectId), row);
        if (!record.receipt || record.wire.status !== "passed") throw new AccessError(404, "cash_output_unavailable");
        const bytes = bytesOf(state, row, record.receipt);
        const artifact = CashFlowArtifactV1.parse(JSON.parse(bytes.content));
        if (artifact.runId !== row.id || artifact.manifestId !== record.manifest.manifestId || artifact.attemptId !== record.attempt.id ||
          canonical(artifact.scope) !== canonical({ tenantId: tenant, projectId: row.projectId })) throw new Error("cash_artifact_integrity_failed");
        return {
          runId: row.id, projectId: row.projectId, modelId: row.modelId, scenarioId: row.scenarioId,
          modelVersion: record.input.modelVersion, manifestId: record.manifest.manifestId,
          source: { receiptId: record.receipt.id, artifact: { sha256: bytes.sha256, bytes: record.receipt.artifact.bytes,
            mediaType: record.receipt.artifact.mediaType, uri: `/v1/financial/cash-runs/${row.id}/artifact` } },
          explanation: firstShortfall(artifact),
          method: "deterministic_template_over_receipt_bytes",
          verification: "Fetch source.artifact.uri, check X-Content-SHA256 equals source.artifact.sha256, then resolve each citation pointer (RFC 6901) in those bytes.",
          revision: record.revision,
          limitations: ["Explains this run's reported series only; it is not a forecast, advice or an assessment of the inputs.",
            ...(record.revision.status === "stale" ? ["The model's assumptions changed after this run; see revision."] : [])],
        };
      });
    },
    readArtifact(principal: Principal, id: string) {
      return tx(principal, async (state, actor, accessFor) => {
        const row = find(state, id);
        const { receipt } = await readRecord(state, actor, accessFor(row.projectId), row);
        if (!receipt) throw new AccessError(404, "cash_output_unavailable");
        return bytesOf(state, row, receipt);
      });
    },
    discover(principal: Principal, projectId: string) {
      return tx(principal, async (state, actor, accessFor) => {
        allowed(accessFor(projectId), { tenantId: tenant, projectId: Id.parse(projectId) }, "models:read", "runs:read");
        const contexts = [];
        for (const scenario of state.scenarios) {
          const model = state.models.find(candidate => candidate.id === scenario.modelId);
          if (!model) continue;
          const ids = { projectId, modelId: model.id, modelVersion: model.version, scenarioId: scenario.id };
          try {
            const { policy, version } = await context(state, actor, ids);
            contexts.push({ ...ids, modelName: model.name, scenarioName: scenario.name, registryVersionId: version.id,
              currency: policy.currency, minorDigits: policy.minorDigits });
          } catch (error) {
            if (!(error instanceof AccessError) && !(error instanceof Error &&
              ["cash_registry_version_unavailable", "current_model_snapshot_required"].includes(error.message))) throw error;
          }
        }
        return { projectId, contexts };
      });
    },
    projects(principal: Principal) {
      return tx(principal, async (_state, _actor, accessFor) => ({
        projectIds: Array.from(new Set(accessFor().projectIds)).filter(id => {
          const access = accessFor(id);
          return Id.safeParse(id).success && access.permissions.includes("models:read") && access.permissions.includes("runs:read");
        }),
      }));
    },
    list(principal: Principal, projectId: string) {
      return tx(principal, async (state, actor, accessFor) => {
        const access = accessFor(projectId);
        allowed(access, { tenantId: tenant, projectId: Id.parse(projectId) }, "models:read", "runs:read", "evidence:read");
        const runs = [];
        for (const row of state.cashRuns.filter(candidate => candidate.projectId === projectId).slice(-100).reverse()) {
          try {
            const { runId, input, wire, evidenceId } = await readRecord(state, actor, access, row);
            runs.push({ runId, modelId: input.modelId, scenarioId: input.scenarioId, status: wire.status, evidenceId });
          } catch (error) {
            if (!(error instanceof AccessError)) throw error;
          }
        }
        return { projectId, runs };
      });
    },
  };
}
