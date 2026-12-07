import { z } from "zod";
import { EvidenceSchema } from "../service-contracts";
import { DOMAIN_VERSION, Digest, Id, Scope, Status, Timestamp, authorize, digest, immutable, tenantKey, type Admission } from "./common";
import { ManifestRepository } from "./manifests";
import { NUMERICAL_CONFORMANCE_SCOPE, numericalConformanceId } from "./numerical-evidence";

export const Criterion = z.object({ id: Id, metricId: Id, unit: z.string().min(1), operator: z.enum(["gte", "lte", "eq", "lt", "gt"]), threshold: z.number().finite(), description: z.string().min(1) }).strict();
export const ExperimentPlan = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, version: Id, scope: Scope, manifestId: Digest, criteria: z.array(Criterion).min(1), requiredArtifactRoles: z.array(Id).min(1), requiredSuite: z.boolean() }).strict().superRefine((p, ctx) => {
  if (new Set(p.criteria.map((c) => c.id)).size !== p.criteria.length || new Set(p.requiredArtifactRoles).size !== p.requiredArtifactRoles.length) ctx.addIssue({ code: "custom", message: "duplicate plan criterion or artifact role" });
});
export type ExperimentPlan = z.infer<typeof ExperimentPlan>;
export const Metric = z.object({ id: Id, value: z.number().finite().nullable(), unit: z.string().min(1), denominator: z.number().positive().finite().nullable(), interval: z.tuple([z.number().finite(), z.number().finite()]).nullable() }).strict().superRefine((m, ctx) => {
  if (m.interval && (m.value === null || m.interval[0] > m.interval[1] || m.value < m.interval[0] || m.value > m.interval[1])) ctx.addIssue({ code: "custom", message: "invalid uncertainty interval" });
});
const Assurance = z.object({ computation: Status, proof: Status, privacy: Status, review: z.literal("unreviewed") }).strict();
export const ExperimentResult = z.object({
  schemaVersion: z.literal(DOMAIN_VERSION), id: Id, experimentId: Id, experimentVersion: Id, scope: Scope,
  // Use the existing v1 transport envelope unchanged; no competing prover enum.
  wire: EvidenceSchema, attemptId: Id.nullable(), parentAttemptId: Id.nullable(), manifestId: Digest,
  environmentDigest: Digest, dataVersions: z.array(Id), configurationDigest: Digest, criteriaDigest: Digest,
  metrics: z.array(Metric), artifacts: z.array(z.object({ role: Id, receiptId: Id }).strict()),
  suite: z.object({ collected: z.number().int().nonnegative(), passed: z.number().int().nonnegative(), failed: z.number().int().nonnegative(), skipped: z.number().int().nonnegative() }).strict().nullable(),
  processExitCode: z.number().int().nullable(), startedAt: Timestamp.nullable(), completedAt: Timestamp.nullable(),
  states: Assurance, limitations: z.array(z.string().min(1)).min(1),
}).strict().superRefine((r, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if (r.wire.status === "not_run") {
    if (r.attemptId || r.parentAttemptId || r.startedAt || r.completedAt || r.processExitCode !== null || r.metrics.length || r.artifacts.length || r.suite) reject("not_run contains execution observations");
    if (r.states.computation !== "not_run" || r.states.proof !== "not_run" || r.states.privacy !== "not_run") reject("not_run has contradictory assurance");
  } else if (!r.attemptId || !r.startedAt || !r.completedAt || Date.parse(r.startedAt) > Date.parse(r.completedAt)) reject("actual attempt identity/times missing");
  if (r.wire.status === "blocked" && !r.wire.reason) reject("blocked reason missing");
  if (r.suite && r.suite.collected !== r.suite.passed + r.suite.failed + r.suite.skipped) reject("invalid suite counts");
  if (new Set(r.metrics.map((m) => m.id)).size !== r.metrics.length || new Set(r.artifacts.map((a) => a.role)).size !== r.artifacts.length) reject("duplicate observations");
  if (r.wire.status === "passed" && (r.processExitCode !== 0 || r.states.computation !== "passed" || !r.metrics.length || !r.artifacts.length)) reject("passed without actual computation/evidence");
  // Producer schemas cannot assert an accepted proof/privacy claim. Trusted
  // acceptance receipts from Session 04 must be integrated separately.
  if (r.states.proof === "passed" || r.states.privacy === "passed" || r.wire.manifest) reject("trusted assurance acceptance is not a producer claim");
});
export type ExperimentResult = z.infer<typeof ExperimentResult>;

/**
 * The shared criteria rule. A metric's interval (or its point value) is compared with each criterion's threshold:
 * - `gte`/`lte`: inclusive. `lte t` passes when the whole interval is at or below t and fails when it is wholly above t.
 * - `lt`/`gt`: strict. `lt t` passes when the whole interval is below t, fails when it is wholly above t, and is
 *   inconclusive when the interval reaches t (so `[-0.2, 0]` is inconclusive). These are the registered
 *   `interval_below_zero`/`interval_above_zero` rules at t = 0, stated exactly: no epsilon or adjacent-double threshold.
 * - `eq`: passes only on an exact point at t; fails when t is outside the interval.
 * Adding `lt`/`gt` changed no existing criterion: `gte`/`lte`/`eq` outcomes and criteria digests are unchanged.
 */
export function evaluate(plan: ExperimentPlan, metrics: ExperimentResult["metrics"]): "passed" | "failed" | "inconclusive" {
  const outcomes = plan.criteria.map((criterion) => {
    const m = metrics.find((metric) => metric.id === criterion.metricId);
    if (!m || m.value === null || m.unit !== criterion.unit) return "inconclusive";
    const [low, high] = m.interval ?? [m.value, m.value];
    if (criterion.operator === "gte") return low >= criterion.threshold ? "passed" : high < criterion.threshold ? "failed" : "inconclusive";
    if (criterion.operator === "lte") return high <= criterion.threshold ? "passed" : low > criterion.threshold ? "failed" : "inconclusive";
    if (criterion.operator === "lt") return high < criterion.threshold ? "passed" : low > criterion.threshold ? "failed" : "inconclusive";
    if (criterion.operator === "gt") return low > criterion.threshold ? "passed" : high < criterion.threshold ? "failed" : "inconclusive";
    return low === high && low === criterion.threshold ? "passed" : criterion.threshold < low || criterion.threshold > high ? "failed" : "inconclusive";
  });
  return outcomes.includes("failed") ? "failed" : outcomes.includes("inconclusive") ? "inconclusive" : "passed";
}

/** Reference domain repository. Durable transaction/uniqueness integration is
 * Session 01's responsibility; failed/inconclusive attempts are never replaced.
 */
export class EvidenceRepository {
  private readonly plans = new Map<string, ExperimentPlan>();
  private readonly results = new Map<string, ExperimentResult>();
  constructor(private readonly runs: ManifestRepository) {}
  async registerPlan(context: Admission, input: unknown): Promise<string> {
    const plan = ExperimentPlan.parse(input);
    authorize(context, plan.scope, "evidence:write");
    const manifest = this.runs.get(context, plan.manifestId);
    if (manifest.body.scope.tenantId !== plan.scope.tenantId || manifest.body.scope.projectId !== plan.scope.projectId) throw new Error("not_found");
    if (manifest.body.parameters.scope === NUMERICAL_CONFORMANCE_SCOPE && plan.id !== numericalConformanceId(manifest.body.modelVersionId)) {
      throw new Error("numerical_conformance_requires_separate_plan");
    }
    const key = tenantKey(plan.scope.tenantId, plan.id, plan.version);
    if (this.plans.has(key)) throw new Error("plan_version_exists");
    this.plans.set(key, immutable(plan));
    return digest("criteria", plan.criteria);
  }
  async ingest(context: Admission, input: unknown): Promise<ExperimentResult> {
    const result = ExperimentResult.parse(input);
    authorize(context, result.scope, "evidence:write");
    const plan = this.plans.get(tenantKey(context.tenantId, result.experimentId, result.experimentVersion));
    if (!plan || plan.scope.tenantId !== context.tenantId || plan.scope.projectId !== result.scope.projectId) throw new Error("not_found");
    const manifest = this.runs.get(context, result.manifestId);
    if (result.manifestId !== plan.manifestId || result.criteriaDigest !== await digest("criteria", plan.criteria)
      || result.wire.sourceRevision !== manifest.body.sourceRevision || result.environmentDigest !== manifest.body.environmentDigest
      || result.configurationDigest !== await digest("configuration", manifest.body.parameters)
      || JSON.stringify(result.dataVersions) !== JSON.stringify(manifest.body.datasets.map((d) => d.snapshotId))) throw new Error("stale_result_identity");
    if (manifest.body.parameters.scope === NUMERICAL_CONFORMANCE_SCOPE && result.wire.runId !== plan.id) {
      throw new Error("numerical_conformance_requires_separate_run");
    }
    if (result.attemptId) {
      const attempt = this.runs.lineage(context, result.manifestId).find((a) => a.id === result.attemptId);
      if (!attempt || attempt.runId !== result.wire.runId || attempt.parentAttemptId !== result.parentAttemptId) throw new Error("attempt_lineage_mismatch");
    }
    for (const reference of result.artifacts) {
      const receipt = this.runs.receipt(context, reference.receiptId);
      if (receipt.manifestId !== result.manifestId || receipt.attemptId !== result.attemptId || receipt.runId !== result.wire.runId) throw new Error("artifact_lineage_mismatch");
    }
    if (["passed", "failed", "inconclusive"].includes(result.wire.status) && result.processExitCode === 0) {
      const outcome = evaluate(plan, result.metrics);
      if (result.wire.status !== outcome) throw new Error("contradictory_outcome");
    }
    if (result.wire.status === "passed") {
      if (plan.requiredArtifactRoles.some((role) => !result.artifacts.some((a) => a.role === role))) throw new Error("required_artifact_missing");
      if (plan.requiredSuite && (!result.suite || result.suite.collected === 0 || result.suite.passed === 0 || result.suite.failed || result.suite.skipped)) throw new Error("required_suite_not_passed");
    }
    const sameTenant = [...this.results.values()].filter((r) => r.scope.tenantId === result.scope.tenantId);
    if (this.results.has(tenantKey(result.scope.tenantId, result.id)) || sameTenant.some((r) => r.attemptId && r.attemptId === result.attemptId)) throw new Error("attempt_result_exists");
    if (result.wire.status === "not_run" && sameTenant.some((r) => r.experimentId === result.experimentId && r.experimentVersion === result.experimentVersion && r.wire.status !== "not_run")) throw new Error("experiment_already_attempted");
    this.results.set(tenantKey(result.scope.tenantId, result.id), immutable(result));
    return immutable(result);
  }
  get(context: Admission, id: string): ExperimentResult {
    const result = this.results.get(tenantKey(context.tenantId, id));
    if (!result) throw new Error("not_found");
    authorize(context, result.scope, "evidence:read");
    return immutable(result);
  }
  history(context: Admission, experimentId: string): ExperimentResult[] {
    return [...this.results.values()].filter((r) => r.experimentId === experimentId && r.scope.tenantId === context.tenantId && context.projectIds.includes(r.scope.projectId)).map((r) => this.get(context, r.id));
  }
  export(context: Admission, id: string, policy: (result: ExperimentResult) => boolean): unknown {
    const result = this.get(context, id);
    authorize(context, result.scope, "evidence:publish");
    if (policy(result) !== true) throw new Error("publication_policy_denied");
    // Explicit whitelist: no private bytes, raw logs, URIs, witnesses or credentials.
    return immutable({ schemaVersion: DOMAIN_VERSION, experimentId: result.experimentId, experimentVersion: result.experimentVersion,
      attemptId: result.attemptId, status: result.wire.status, sourceRevision: result.wire.sourceRevision, manifestId: result.manifestId,
      parentAttemptId: result.parentAttemptId, environmentDigest: result.environmentDigest, dataVersions: result.dataVersions,
      configurationDigest: result.configurationDigest, criteria: this.plans.get(tenantKey(result.scope.tenantId, result.experimentId, result.experimentVersion))!.criteria,
      metrics: result.metrics, states: result.states, limitations: result.limitations, artifacts: result.artifacts.map((a) => ({ role: a.role, sha256: this.runs.receipt(context, a.receiptId).artifact.sha256 })) });
  }
}
