import { createHash, randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { CashReplayRow, CashRunRow, DatasetArtifactHandlingRow, MemoryStore, Repository } from "@gefi/db";
import { CONTRACT_VERSION } from "@gefi/schemas";
import { authorize, bytesDigest, canonical, Digest, digest, Id, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, buildManifestV2, DatasetBinding, MANIFEST_V2, OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import type { ReplayBinding, ReplayReceipt } from "@gefi/schemas/domain/replay";
import { ModelVersion } from "@gefi/schemas/domain/models";
import { DataPolicy } from "@gefi/schemas/domain/datasets";
import { admitCashFlowArtifactV1, CashFlowArtifactV1, CashInputV1 } from "@gefi/schemas/financial-cash-v1";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import type { CashProducer } from "./cash-producer.js";
import { scopedDomainId, type DomainGrants } from "./domain-access.js";
import { versionUseStop } from "./model-use.js";
import { boundModelEvidence } from "./registry-model-versions.js";
import { currentDatasetUse, matchesCurrentDatasetBindings, snapshotAsOf } from "./dataset-rights.js";
import { cashFiguresPermitted } from "./project-admission.js";
import { institutionalReportMethods, type ReportSourceResult } from "./institutional-reports.js";
import { cashReviewMethods } from "./cash-reviews.js";
import { admitNewRunManifest, requireDataBinding, type DataRequirementResolver } from "./run-input-origin.js";
import { assumptionChanges, assumptionConflicts, assumptionInputs, firstShortfall, type AssumptionConflict } from "./cash-explanations.js";

/** A caller input that disagrees with the scenario assumptions recorded at the requested model version (#88). */
export class AssumptionInputConflict extends Error {
  constructor(readonly conflicts: AssumptionConflict[]) { super("cash_input_assumption_conflict"); }
}

/** One recorded existing-artifact action of a lapsed dataset policy, as returned to an authorized reader (#85). */
export type ArtifactHandlingView = {
  recordId: string; runId: string; receiptId: string | null; datasetId: string; snapshotId: string;
  policyVersion: number; policyDigest: string; existingArtifactAction: DatasetArtifactHandlingRow["existingArtifactAction"];
  reason: DatasetArtifactHandlingRow["reason"]; recordedAt: string;
};
type Lapse = Pick<DatasetArtifactHandlingRow, "datasetId" | "snapshotId" | "policyVersion" | "policyDigest" | "existingArtifactAction" | "reason">;

/**
 * An authorized read refused because a dataset policy the run used has lapsed. The refusal keeps the existing
 * `cash_use_not_authorized` code; `handling` carries the durable records written for it (#85 criterion 3).
 */
export class DatasetRightsLapsed extends AccessError {
  handling: ArtifactHandlingView[] = [];
  constructor(readonly runId: string) { super(403, "cash_use_not_authorized"); }
}

const unscoped = (projectId: string, id: string) => id.startsWith(`${projectId}:`) ? id.slice(projectId.length + 1) : id;

/** The run's recorded snapshots whose current dataset policy no longer permits use and names an existing-artifact action. */
function lapsedDatasetPolicies(state: MemoryStore, scope: Scope, bindings: readonly z.infer<typeof DatasetBinding>[], now: Date): Lapse[] {
  const lapses = new Map<string, Lapse>();
  for (const binding of bindings) {
    const snapshot = state.datasetSnapshots.find(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
      row.id === scopedDomainId(scope.projectId, binding.snapshotId));
    if (!snapshot) continue;
    const decision = currentDatasetUse(state, scope, binding.snapshotId, "derived_artifact", "derived_artifact", now);
    if (decision.status !== "blocked" || !("existingArtifactAction" in decision) || !decision.existingArtifactAction) continue;
    const current = state.datasetPolicies.reduce<(typeof state.datasetPolicies)[number] | undefined>((latest, row) =>
      row.organizationId === scope.tenantId && row.projectId === scope.projectId && row.datasetId === snapshot.datasetId &&
      (!latest || latest.version < row.version) ? row : latest, undefined);
    if (!current) continue;
    const terms = DataPolicy.parse(current.policy);
    if (terms.existingArtifactAction !== decision.existingArtifactAction) throw new Error("dataset_policy_integrity_failed");
    const at = now.getTime();
    const reason = terms.revoked ? "revoked" : at < Date.parse(terms.validFrom) ? "not_yet_valid"
      : at >= Date.parse(terms.expiresAt) ? "expired" : "retention_ended";
    lapses.set(`${snapshot.datasetId}\u0000${current.policyDigest}`, { datasetId: snapshot.datasetId, snapshotId: snapshot.id,
      policyVersion: current.version, policyDigest: current.policyDigest, existingArtifactAction: terms.existingArtifactAction, reason });
  }
  return [...lapses.values()];
}

function artifactHandling(state: MemoryStore, row: CashRunRow): ArtifactHandlingView[] {
  return state.datasetArtifactHandling.filter(record => record.organizationId === row.organizationId && record.cashRunId === row.id)
    .map(record => ({
      recordId: record.id, runId: record.cashRunId, receiptId: record.receiptId && unscoped(row.projectId, record.receiptId),
      datasetId: unscoped(row.projectId, record.datasetId), snapshotId: unscoped(row.projectId, record.snapshotId),
      policyVersion: record.policyVersion, policyDigest: record.policyDigest, existingArtifactAction: record.existingArtifactAction,
      reason: record.reason, recordedAt: new Date(record.createdAt).toISOString(),
    }));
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
  /** `madeUnder` is the policy identity a stored run names: the answer is then that policy if it was only replaced since. */
  resolvePolicy(state: MemoryStore, actor: Principal, identity: CashIdentity, madeUnder?: string): z.infer<typeof Policy> | undefined | Promise<z.infer<typeof Policy> | undefined>;
  /** #1266: a version declared `snapshot` is refused with `dataset_binding_required` when the policy binds no snapshot.
   * Undefined, or undefined for a version, means nothing is declared for it and no refusal applies. */
  dataRequirement?: DataRequirementResolver;
  /** The clock for review and expiry dates in the model-use register. It is read inside each transaction. */
  now?: () => Date;
};

/** The register of model uses (#1543) stops new calculations of this exact version. Recorded runs stay readable. */
export class CashVersionStopped extends Error {
  constructor(readonly reason: NonNullable<ReturnType<typeof versionUseStop>>) { super(reason); }
}

const artifactBytes = 4 * 1024 * 1024;
const criteria = [{ id: "cash_schema", metricId: "cash_artifact_valid", unit: "boolean", operator: "eq", threshold: 1,
  description: "The pinned producer returned an admitted exact cash artifact with validated bindings." }] as const;
const sha256 = (content: string) => createHash("sha256").update(content).digest("hex");

export function cashRunService(repo: Repository, tenant: string, options: CashRunOptions) {
  if (repo.kind !== "postgres") throw new Error("cash_storage_required");
  const { producer } = options;
  const clock = options.now ?? (() => new Date());
  const engine = { id: "cashflow-1-0-0", sha256: producer.engineDigest, bytes: producer.engineBytes, mediaType: "application/x-python" };

  type Work<T> = (state: MemoryStore, actor: Principal, accessFor: (projectId?: string) => Admission) => Promise<T>;
  /**
   * A refusal for lapsed dataset rights rolls back the read, so its handling is appended in a second transaction
   * under the same tenant lock, re-checked there, and at most once per run, dataset and policy version.
   */
  async function tx<T>(principal: Principal, work: Work<T>): Promise<T> {
    try {
      return await transact(principal, work);
    } catch (error) {
      if (!(error instanceof DatasetRightsLapsed)) throw error;
      error.handling = await transact(principal, async (state, actor, accessFor) => {
        const row = find(state, error.runId);
        const scope = { tenantId: tenant, projectId: row.projectId };
        allowed(accessFor(row.projectId), scope, "runs:read", "evidence:read", "models:read");
        const manifest = await verifyManifest(state.runManifests.find(record => record.id === row.manifestId)?.manifest);
        const createdAt = new Date();
        for (const lapse of lapsedDatasetPolicies(state, scope, manifest.body.datasets, createdAt)) {
          if (state.datasetArtifactHandling.some(record => record.organizationId === tenant && record.cashRunId === row.id &&
            record.datasetId === lapse.datasetId && record.policyDigest === lapse.policyDigest)) continue;
          state.datasetArtifactHandling.push({ id: randomUUID(), organizationId: tenant, projectId: row.projectId, cashRunId: row.id,
            receiptId: row.receiptId, ...lapse, recordedBy: actor.userId, createdAt });
        }
        return artifactHandling(state, row);
      });
      throw error;
    }
  }

  function transact<T>(principal: Principal, work: Work<T>) {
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

  /**
   * Why the register stops new calculations of a cash version, or null. The match is on the project's own registry id
   * `<modelId>-v<version>`, the id a use is registered for. A decision about the catalogue version (`runway-1_0_0`) names
   * another id and is never carried over by name, family or engine (#2308).
   */
  const stopOf = (state: MemoryStore, projectId: string, versionId: string) =>
    versionUseStop(state, { tenantId: tenant, projectId }, versionId, "deterministic", clock());
  function requireRunnable(state: MemoryStore, projectId: string, versionId: string) {
    const stop = stopOf(state, projectId, versionId);
    if (stop) throw new CashVersionStopped(stop);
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
    return { policy, version, snapshotDigest: snapshot.sha256, assumptions: assumptionInputs(snapshot.content, ids.scenarioId),
      datasetAsOf: datasetAsOf(state, { tenantId: tenant, projectId: ids.projectId }, policy) };
  }

  /** Each bound snapshot's as-of, in policy order. `requireDatasetRights` has already admitted every binding. */
  function datasetAsOf(state: MemoryStore, scope: Scope, policy: z.infer<typeof Policy>) {
    return policy.datasets.map(binding => snapshotAsOf(state, scope, binding.snapshotId));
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
    const policy = await options.resolvePolicy(state, actor, Identity.parse(input), String(parameters.policyIdentity));
    if (!policy) {
      if (lapsedDatasetPolicies(state, scope, manifest.body.datasets, new Date()).length) throw new DatasetRightsLapsed(row.id);
      throw new AccessError(403, "cash_use_not_authorized");
    }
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
      artifactHandling: artifactHandling(state, row),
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

  function originalArtifact(state: MemoryStore, row: CashRunRow, receipt: OutputReceipt | null) {
    if (!receipt) throw new AccessError(404, "cash_output_unavailable");
    const artifact = state.artifacts.find(candidate => candidate.id === receipt.artifact.id);
    if (!artifact || artifact.kind !== "cash_flow_v1" || artifact.organizationId !== tenant || artifact.modelId !== row.modelId ||
      receipt.manifestId !== row.manifestId || receipt.runId !== row.id || receipt.scope.projectId !== row.projectId ||
      scopedDomainId(row.projectId, receipt.attemptId) !== row.attemptId ||
      artifact.mediaType !== receipt.artifact.mediaType || artifact.sha256 !== receipt.artifact.sha256 ||
      sha256(artifact.content) !== receipt.artifact.sha256 || Buffer.byteLength(artifact.content) !== receipt.artifact.bytes) {
      throw new Error("cash_artifact_integrity_failed");
    }
    return { content: artifact.content, receipt };
  }

  function replayView(state: MemoryStore, replay: CashReplayRow) {
    if (!replay.completedAt && Date.now() - replay.createdAt.getTime() > 30_000) {
      replay.result = { ...(replay.result as ReplayReceipt), status: "failed",
        reason: "execution_outcome_unavailable" } satisfies ReplayReceipt;
      replay.completedAt = new Date();
    }
    const attempt = Attempt.parse(state.runAttempts.find(row => row.id === replay.attemptId)?.attempt);
    const output = replay.outputReceiptId ? OutputReceipt.parse(state.runOutputs.find(row => row.id === replay.outputReceiptId)?.receipt) : null;
    return { replay: replay.result as ReplayReceipt, attempt, output, completedAt: replay.completedAt?.toISOString() ?? null };
  }

  function bytesOf(state: MemoryStore, row: CashRunRow, receipt: OutputReceipt) {
    const stored = originalArtifact(state, row, receipt);
    return { content: stored.content, sha256: stored.receipt.artifact.sha256 };
  }

  /** The checked bytes of one stored result, for a service that has already decided who may see them. */
  function storedResult(state: MemoryStore, projectId: string, runId: string) {
    const row = find(state, runId);
    if (row.projectId !== projectId) throw new AccessError(404, "cash_run_not_found");
    const output = state.runOutputs.find(record => record.id === row.receiptId);
    if (!output) throw new AccessError(404, "cash_output_unavailable");
    return bytesOf(state, row, OutputReceipt.parse(output.receipt));
  }

  const { authority, ...reviews } = cashReviewMethods({
    tenant, tx, find, allowed, readRecord,
    readBytes(state, row, record) {
      if (!record.receipt) throw new AccessError(404, "cash_output_unavailable");
      return bytesOf(state, row, OutputReceipt.parse(record.receipt));
    },
  });

  /** One approved run for a report (#1552), whoever reads the report. It is checked as an assigned reviewer, whose current
   * access an approval already requires, so a recipient without project access neither needs nor gains any. */
  async function reportSource(state: MemoryStore, projectId: string, runId: string, reviewId: string): Promise<ReportSourceResult> {
    const row = state.cashRuns.find(candidate => candidate.id === runId && candidate.projectId === projectId);
    if (!row) return { ok: false, reason: "source_unknown" };
    try {
      const review = authority.findReview(state, row, reviewId);
      const subject = state.users.find(candidate => candidate.id === review.reviewerIds[0])?.identitySubject;
      if (!subject || !authority.canReview(state, review.reviewerIds[0]!, row)) return { ok: false, reason: "source_approval_lapsed" };
      const reviewer = currentPrincipal(state, subject, tenant);
      const current = await authority.view(state, reviewer, id => ({ tenantId: tenant, subjectId: reviewer.userId, ...options.resolveGrants(state, reviewer, id) }), row, review);
      if (current.effectiveStatus !== "approved") return { ok: false, reason: `source_${current.effectiveStatus === "pending" ? "approval_lapsed" : current.effectiveStatus}` };
      const { content, sha256: digestOfBytes } = bytesOf(state, row, OutputReceipt.parse(current.run.receipt));
      // The same right that publishing a result's evidence needs (project-evidence-routes.ts).
      const shareable = matchesCurrentDatasetBindings(state, { tenantId: tenant, projectId }, current.run.manifest.body.datasets, "marketplace_redistribution", "aggregate_metrics", new Date());
      const dataAsOf = current.run.manifest.body.datasets.map(binding => state.datasetSnapshots.find(snapshot => snapshot.organizationId === tenant && snapshot.projectId === projectId &&
        snapshot.id === scopedDomainId(projectId, binding.snapshotId))!.body as { asOf: string }).map(body => body.asOf).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? current.run.attempt.createdAt;
      return { ok: true, shareable, row, review, content, sha256: digestOfBytes, inputDigest: String(current.run.manifest.body.parameters.inputDigest), limitations: current.run.limitations, dataAsOf,
        decisions: state.cashReviewDecisions.filter(decision => decision.reviewId === review.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()) };
    } catch (error) {
      if (error instanceof AccessError) return { ok: false, reason: error instanceof DatasetRightsLapsed || error.message === "cash_use_not_authorized" || error.message === "cash_dataset_rights_unavailable" ? "source_rights_lapsed" : "source_unavailable" };
      if (error instanceof Error && error.message === "cash_artifact_integrity_failed") return { ok: false, reason: "source_integrity_failed" };
      throw error;
    }
  }

  return {
    ...reviews, storedResult,
    reports: institutionalReportMethods({ tenant, tx, canReview: authority.canReview, holds: authority.holds, source: reportSource, permitted: (state, projectId, runId) => cashFiguresPermitted(state, tenant, projectId, runId) }),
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
        requireRunnable(state, ids.projectId, binding.version.id);
        if (binding.policy.currency !== input.input.currency || binding.policy.minorDigits !== input.input.minorDigits) {
          throw new Error("cash_currency_metadata_mismatch");
        }
        // The scenario's recorded assumptions at this revision are the only accepted values for the fields they set.
        const conflicts = assumptionConflicts(binding.assumptions, input.input);
        if (conflicts.length) throw new AssumptionInputConflict(conflicts);
        requireDataBinding(options.dataRequirement?.(binding.version), binding.policy.datasets.length);
        return { binding, access };
      });
      if ("prior" in admission) return admission.prior!;
      const { policy, version, snapshotDigest, assumptions, datasetAsOf: asOf } = admission.binding;
      const inputDigest = await digest("cash-input-v1", input.input);
      // Manifest v2 (#1266): the request is caller-supplied; the scenario's recorded assumptions are caller-supplied too
      // (entered by a project member and stored in the model version's snapshot, not read from a dataset); each bound
      // snapshot is `source_snapshot` with its own as-of.
      const sources = policy.datasets.map((dataset, index) => ({
        name: `dataset-${index + 1}`, origin: "source_snapshot" as const, sha256: dataset.snapshotDigest, asOf: asOf[index], dataset }));
      const manifest = await buildManifestV2({
        manifestVersion: MANIFEST_V2, schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: version.definitionId, modelVersionId: version.id,
        sourceRevision: producer.sourceRevision, sourceDigest: producer.engineDigest, environmentDigest: producer.environmentDigest,
        engine, datasets: policy.datasets, transforms: [], numericalSemanticsId: "cashflow-1-0-0",
        parameters: { ...ids, inputDigest, input: input.input, modelSnapshotDigest: snapshotDigest, assumptionInputs: assumptions,
          policyIdentity: await digest("cash-policy-v1", policy) },
        policies: [policy.policyDigest], ceilings: { cpuSeconds: 10, memoryBytes: 134_217_728, wallSeconds: 10, artifactBytes, gpuCount: 0, spendingMicros: "0" },
        requestedAssurance: input.proofRequired ? "genuine_proof" : "none",
        protocol: null, cutoff: null, split: null, randomness: { kind: "deterministic" },
        dependencies: producer.dependencies, runtimeProfile: producer.runtimeProfile,
        inputs: [
          { name: "cash_input", origin: "caller_supplied", sha256: inputDigest, asOf: null, dataset: null },
          { name: "scenario_assumptions", origin: "caller_supplied", sha256: await digest("cash-assumption-inputs-v1", assumptions), asOf: null, dataset: null },
          ...sources,
        ],
      }, { datedInputs: sources.map(source => source.name) });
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
        // Checked again under the write lock: a suspension or a passed date during the calculation stores nothing.
        requireRunnable(state, ids.projectId, version.id);
        const createdAt = new Date(attempt.createdAt);
        const common = { organizationId: tenant, projectId: ids.projectId, manifestId: manifest.manifestId };
        const attemptId = scopedDomainId(ids.projectId, attempt.id);
        const planId = scopedDomainId(ids.projectId, `${plan.id}:${plan.version}`);
        const resultId = scopedDomainId(ids.projectId, result.id);
        const receiptId = receipt && scopedDomainId(ids.projectId, receipt.id);
        // Shared store step (#1266): refuses a manifest that is not v2 with an origin on every input, before any row.
        await admitNewRunManifest(state, manifest, { organizationId: tenant, projectId: ids.projectId, createdAt });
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
        appendAuditEvent(state, { organizationId: tenant, actorId: actor.userId, kind: `financial.cash.${status}`,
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
    readHistorical(principal: Principal, id: string) {
      return tx(principal, async (state, actor, accessFor) => {
        const row = find(state, id);
        const access = accessFor(row.projectId);
        allowed(access, { tenantId: tenant, projectId: row.projectId }, "replay:read");
        const original = await readRecord(state, actor, access, row);
        const stored = originalArtifact(state, row, original.receipt);
        return { mode: "retrieve_evidence" as const, executed: false, output: stored.receipt,
          sourceRevision: original.manifest.body.sourceRevision, engine: original.manifest.body.engine,
          artifactDigestVerified: true, artifact: original.artifact };
      });
    },
    readReplay(principal: Principal, id: string, replayId: string) {
      return tx(principal, async (state, actor, accessFor) => {
        const row = find(state, id);
        const access = accessFor(row.projectId);
        allowed(access, { tenantId: tenant, projectId: row.projectId }, "replay:read");
        await readRecord(state, actor, access, row);
        const replay = state.cashReplays.find(item => item.id === replayId && item.originalRunId === id);
        if (!replay) throw new AccessError(404, "cash_replay_not_found");
        return replayView(state, replay);
      });
    },
    async replay(principal: Principal, id: string, key: string, mode: ReplayReceipt["mode"]) {
      if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
      const start = await tx(principal, async (state, actor, accessFor) => {
        const row = find(state, id);
        const access = accessFor(row.projectId);
        const scope = { tenantId: tenant, projectId: row.projectId };
        allowed(access, scope, "replay:read", "replay:run", "runs:write");
        const original = await readRecord(state, actor, access, row);
        const originalOutput = originalArtifact(state, row, original.receipt).receipt;
        const prior = state.cashReplays.find(item => item.createdBy === actor.userId && item.idempotencyKey === key);
        if (prior) {
          if (prior.originalRunId !== id || (prior.result as ReplayReceipt).mode !== mode) throw new Error("idempotency_conflict");
          return { prior: replayView(state, prior) };
        }
        const { body } = original.manifest;
        // An approximate rerun is a new calculation. An exact replay only checks the recorded bytes, so it stays possible.
        if (mode === "approximate_rerun") requireRunnable(state, scope.projectId, body.modelVersionId);
        const createdAt = new Date();
        const attempt = Attempt.parse({ id: randomUUID(), runId: original.attempt.runId,
          manifestId: original.manifest.manifestId, parentAttemptId: original.attempt.id, createdAt: createdAt.toISOString() });
        const attemptId = scopedDomainId(scope.projectId, attempt.id);
        const replayId = randomUUID();
        const binding: ReplayBinding = {
          receiptId: originalOutput.id, manifestId: original.manifest.manifestId, originalAttemptId: original.attempt.id,
          inputDigest: await bytesDigest(Buffer.from(canonical(original.input.input))),
          contextDigest: await bytesDigest(Buffer.from(canonical({ scope, runId: original.attempt.runId,
            attemptId: original.attempt.id, manifestId: original.manifest.manifestId }))),
          settingsDigest: await digest("configuration", body.parameters),
          providerId: body.engine.id, providerVersion: body.sourceRevision,
          featureSnapshotDigest: body.datasets.length === 1 ? body.datasets[0].snapshotDigest : null,
        };
        const result: ReplayReceipt = { mode, status: "inconclusive", requestAttemptId: replayId,
          originalReceiptId: originalOutput.id, originalAttemptId: original.attempt.id, newAttemptId: attempt.id,
          manifestId: attempt.manifestId, engineDigest: null, inputMatch: null, outputMatch: null, outputDigest: null,
          reason: "execution_in_progress", limitations: ["Replay measures computation and output equality only."] };
        const record: CashReplayRow = { id: replayId, organizationId: tenant, projectId: scope.projectId,
          originalRunId: id, attemptId, outputReceiptId: null, idempotencyKey: key, binding, result,
          createdBy: actor.userId, createdAt, completedAt: null };
        state.runAttempts.push({ projectId: scope.projectId, organizationId: tenant, id: attemptId, runId: attempt.runId,
          manifestId: attempt.manifestId, parentAttemptId: row.attemptId, attempt, createdAt });
        state.cashReplays.push(record);
        const environmentMatches = body.sourceRevision === producer.sourceRevision && body.sourceDigest === producer.engineDigest &&
          body.environmentDigest === producer.environmentDigest && canonical(body.engine) === canonical(engine);
        return { original, originalOutput, scope, access, attempt, replayId, result, environmentMatches };
      });
      if ("prior" in start) return start.prior!;
      const { original, originalOutput, scope, access, attempt, replayId } = start;
      const result = start.result;
      let content: string | undefined;
      const inputDigest = await digest("cash-input-v1", original.input.input);
      if (inputDigest !== original.manifest.body.parameters.inputDigest) {
        Object.assign(result, { status: "failed", inputMatch: false, reason: "original_input_or_context_mismatch" });
      } else if (original.manifest.body.datasets.length > 1) {
        Object.assign(result, { status: "blocked", inputMatch: true, reason: "replay_feature_snapshot_binding_unavailable" });
      } else if (!start.environmentMatches) {
        Object.assign(result, { status: "blocked", inputMatch: true, reason: "exact_engine_environment_or_determinism_unavailable" });
      } else {
        const bindings = { scope, runId: attempt.runId, attemptId: mode === "exact_replay" ? original.attempt.id : attempt.id,
          manifestId: attempt.manifestId, sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest,
          environmentDigest: producer.environmentDigest };
        Object.assign(result, { engineDigest: producer.engineDigest, inputMatch: true });
        try {
          const outcome = await producer.produce(original.input.input, bindings);
          if ("reason" in outcome) throw new Error(outcome.reason);
          const artifact = await admitCashFlowArtifactV1(outcome.artifact, access, { ...bindings, inputDigest });
          if (artifact.runId !== bindings.runId || artifact.attemptId !== bindings.attemptId ||
            canonical(artifact.scope) !== canonical(scope)) throw new Error("cash_replay_output_identity_mismatch");
          const candidate = canonical(artifact);
          if (Buffer.byteLength(candidate) > original.manifest.body.ceilings.artifactBytes) throw new Error("cash_artifact_limit");
          const outputDigest = sha256(candidate);
          if (mode === "approximate_rerun") {
            Object.assign(result, { status: "inconclusive", outputDigest, reason: "new_attempt_no_exact_reproduction_claim" });
            content = candidate;
          } else {
            const outputMatch = outputDigest === originalOutput.artifact.sha256;
            Object.assign(result, { status: outputMatch ? "passed" : "failed", outputMatch, outputDigest,
              reason: outputMatch ? "exact_output_digest_match" : "output_digest_mismatch" });
            if (outputMatch) content = candidate;
          }
        } catch {
          Object.assign(result, { status: "failed", reason: "runner_or_output_admission_failed" });
        }
      }
      const committed = await repo.transaction(tenant, async state => {
        const record = state.cashReplays.find(item => item.id === replayId)!;
        const row = find(state, id);
        try {
          const actor = currentPrincipal(state, principal.subject, tenant);
          if (actor.userId !== record.createdBy) throw new AccessError(403, "cash_identity_revoked");
          const access = { tenantId: tenant, subjectId: actor.userId, ...options.resolveGrants(state, actor, scope.projectId) };
          allowed(access, scope, "replay:read", "replay:run", "runs:write");
          const current = await readRecord(state, actor, access, row);
          const output = originalArtifact(state, row, current.receipt).receipt;
          if (canonical(output) !== canonical(originalOutput)) throw new Error("cash_artifact_integrity_failed");
          if (mode === "approximate_rerun") requireRunnable(state, scope.projectId, original.manifest.body.modelVersionId);
        } catch (error) {
          const denied = error instanceof AccessError && error.status === 403;
          const stopped = error instanceof CashVersionStopped ? error : undefined;
          if (record.completedAt === null) {
            record.result = { ...result, status: "blocked", outputMatch: null, outputDigest: null,
              reason: denied ? "rerun_policy_denied" : stopped?.reason ?? "original_artifact_unavailable_or_corrupt" } satisfies ReplayReceipt;
            record.completedAt = new Date();
          }
          return { denied, stopped, view: replayView(state, record) };
        }
        if (record.completedAt) return { view: replayView(state, record) };
        const now = new Date();
        if (content !== undefined) {
          const artifact = mode === "exact_replay" ? originalOutput.artifact : {
            id: randomUUID(), sha256: result.outputDigest!, bytes: Buffer.byteLength(content), mediaType: "application/json",
          };
          const receipt = OutputReceipt.parse({ id: randomUUID(), scope, runId: attempt.runId, attemptId: attempt.id,
            manifestId: attempt.manifestId, modelVersionId: original.manifest.body.modelVersionId,
            artifact, createdAt: now.toISOString() });
          if (mode === "approximate_rerun") {
            state.artifacts.push({ id: artifact.id, organizationId: tenant, modelId: row.modelId,
              modelVersion: original.input.modelVersion, kind: "cash_flow_v1", content, sha256: artifact.sha256,
              mediaType: artifact.mediaType, createdBy: record.createdBy, createdAt: now });
          }
          record.outputReceiptId = scopedDomainId(scope.projectId, receipt.id);
          state.runOutputs.push({ id: record.outputReceiptId, organizationId: tenant, projectId: scope.projectId,
            manifestId: attempt.manifestId, runId: attempt.runId, attemptId: record.attemptId, receipt, createdAt: now });
        }
        record.result = result;
        record.completedAt = now;
        return { view: replayView(state, record) };
      });
      if (committed.denied) throw new AccessError(403, "rerun_policy_denied");
      if (committed.stopped) throw committed.stopped;
      return committed.view;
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
    /** Whether the register stops new calculations of one cash version, for the version's own page. */
    executionStop(principal: Principal, projectId: string, versionId: string) {
      return tx(principal, async (state, _actor, accessFor) => {
        allowed(accessFor(projectId), { tenantId: tenant, projectId: Id.parse(projectId) }, "models:read");
        return stopOf(state, projectId, versionId);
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
