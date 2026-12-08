import { bytesDigest, canonical, immutable } from "@gefi/schemas/domain/common";
import report from "../../../../../evaluation/results/gfm73-paper-transfer-v1.json";
import protocol from "../../../../../evaluation/protocols/gfm73-paper-transfer-v1.json";
import worked from "../../../../../services/quant-engine/declarations/execution-completion-policy-1.0.0-example.json";
import reference from "../../../../../evaluation/fixtures/gfm73-execution-reader-v1.json";

// A read-only projection of existing public artifacts, not an admission adapter.
// Pin the complete parsed artifacts; raw-file checksums are retained separately.
export const executionSourceDigests = {
  report: "36934e0b08539e202907a018efa617f03d94fcb3bd425e22e5e1ebc99c209333",
  protocol: "d1ce64494ebfb908cc33e4cfcbd3be45faa056382f5783fe8aaef35af38bd477",
  worked: "7d98b8fbdccd8d9957f0583f9f78e3a5817c67413bf16d3abd156553bb625b82",
  reference: "e675e4a9a416dd79858a6867982f29450951c4d28f33e880af28c689173e8b26",
} as const;
export const executionSources = { report, protocol, worked, reference };
type Ratio = { numerator: string; denominator: string };
export type ExecutionRecord = {
  id: string; scenario: string; simulator: string; scope: string;
  attemptId: string; policyVersion: string; policySourceSha: string; policyWorkedSha256: string;
  policySeed: string; policyLabel: string; unit: "shares";
  requestedQuantity: number; executedQuantity: number; unfilledQuantity: number;
  plannedHorizonBuckets: number; bucketDurationMs: number; horizonMs: number; observedBuckets: number;
  status: "complete" | "incomplete_unfilled" | "interrupted"; reason: string;
  currency: string; minorDigits: number;
  trajectory: { bucket: number; proposedShares: number | null; executedShares: number; elapsedMs: number }[];
  shortfallMinor: Ratio | null; penalizedCostBps: Ratio | null;
  benchmark: { label: string; executedQuantity: number; unfilledQuantity: number; penalizedCostBps: Ratio } | null;
};
export type ExecutionEvidence = Awaited<ReturnType<typeof checkExecutionEvidence>>;

export function exactRatio(value: Ratio): string {
  return value.denominator === "1" ? value.numerator : `${value.numerator}/${value.denominator}`;
}

export async function checkExecutionEvidence(input: unknown = executionSources) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Execution sources are missing.");
  const source = input as Record<string, unknown>;
  for (const key of Object.keys(executionSourceDigests) as (keyof typeof executionSourceDigests)[]) {
    if (source[key] === null || source[key] === undefined) throw new Error(`Missing ${key} artifact; no result is available.`);
    if (await bytesDigest(new TextEncoder().encode(canonical(source[key]))) !== executionSourceDigests[key])
      throw new Error(`Mismatched ${key} artifact; quantities, policy and benchmarks are withheld.`);
  }
  // The whole-object digests above bind these types and every original score.
  const native = source.report as typeof report;
  const plan = source.protocol as typeof protocol;
  const fixture = source.reference as typeof reference;
  const exportRecord = source.worked as typeof worked;
  if (native.policy.version !== plan.policy.version || native.policy.version !== exportRecord.observedOutput.modelVersion ||
      native.policy.sourceSha !== plan.policy.sourceSha || native.policy.workedSha256 !== plan.policy.workedSha256)
    throw new Error("Policy identity does not match the retained result.");
  const records: ExecutionRecord[] = native.rows.filter(row => row.policy === "learned").map(row => {
    const expected = fixture.expected.find(item => item.key === `${row.scenarioId}/${row.simulator}`);
    const benchmark = native.rows.find(item => item.scenarioId === row.scenarioId && item.simulator === row.simulator && item.policy === "twap");
    if (!expected || !benchmark || row.filledShares + row.unfilledShares !== plan.order.quantity ||
        row.buckets.reduce((sum, bucket) => sum + bucket.filledShares, 0) !== row.filledShares ||
        row.filledShares !== expected.executedQuantity || row.unfilledShares !== expected.unfilledQuantity)
      throw new Error("The retained parent order and execution trajectory do not reconcile.");
    return {
      id: `${native.attemptId}/${expected.key}/learned`, scenario: row.scenarioId, simulator: row.simulator,
      scope: native.dataClass, attemptId: native.attemptId,
      policyVersion: native.policy.version, policySourceSha: native.policy.sourceSha,
      policyWorkedSha256: native.policy.workedSha256, policySeed: native.policy.seed, policyLabel: "Frozen learned policy",
      unit: "shares", requestedQuantity: plan.order.quantity, executedQuantity: row.filledShares,
      unfilledQuantity: row.unfilledShares, plannedHorizonBuckets: plan.computeBounds.bucketsPerCase,
      bucketDurationMs: fixture.clock.bucketDurationMs,
      horizonMs: plan.computeBounds.bucketsPerCase * fixture.clock.bucketDurationMs, observedBuckets: row.buckets.length,
      status: row.unfilledShares === 0 ? "complete" : "incomplete_unfilled",
      reason: row.unfilledShares === 0 ? "Parent order filled in the paper replay." : "Horizon ended with an unfilled parent remainder.",
      currency: plan.order.currency, minorDigits: plan.order.minorDigits,
      trajectory: row.buckets.map((bucket, index) => ({ bucket: bucket.bucket, proposedShares: row.decisionSchedule[index],
        executedShares: bucket.filledShares, elapsedMs: bucket.bucket * fixture.clock.bucketDurationMs })),
      shortfallMinor: row.executionShortfallMinor, penalizedCostBps: row.penalizedCostBps,
      benchmark: { label: "Retained TWAP · same scenario and simulator", executedQuantity: benchmark.filledShares,
        unfilledQuantity: benchmark.unfilledShares, penalizedCostBps: benchmark.penalizedCostBps },
    };
  });
  const interrupted = fixture.interrupted;
  records.push({
    id: interrupted.id, scenario: "Interrupted contract fixture", simulator: "No simulator execution claimed",
    scope: interrupted.classification, attemptId: "No admitted attempt · independent reader fixture",
    policyVersion: interrupted.policyVersion, policySourceSha: interrupted.policySourceSha,
    policyWorkedSha256: interrupted.policyWorkedSha256, policySeed: native.policy.seed, policyLabel: "Referenced frozen policy · not executed by this fixture",
    unit: "shares", requestedQuantity: interrupted.requestedQuantity, executedQuantity: interrupted.executedQuantity,
    unfilledQuantity: interrupted.unfilledQuantity, plannedHorizonBuckets: interrupted.plannedHorizonBuckets,
    bucketDurationMs: interrupted.bucketDurationMs, horizonMs: interrupted.plannedHorizonBuckets * interrupted.bucketDurationMs,
    observedBuckets: interrupted.observedBuckets, status: "interrupted", reason: interrupted.reason,
    currency: plan.order.currency, minorDigits: plan.order.minorDigits,
    trajectory: interrupted.fills.map(fill => ({ bucket: fill.bucket, proposedShares: null,
      executedShares: fill.quantity, elapsedMs: fill.bucket * interrupted.bucketDurationMs })),
    shortfallMinor: null, penalizedCostBps: null, benchmark: null,
  });
  return immutable({ records, comparisonStatus: native.status, empiricalStatus: native.empiricalExperimentStatus,
    uncertainty: native.uncertainty, sources: fixture.sources, clockSource: fixture.clock.source,
    limitations: fixture.limitations, admission: "not_admitted" as const });
}

export function selectExecutionRecord(evidence: ExecutionEvidence, id: string | null) {
  const record = evidence.records.find(item => item.id === id);
  return record ? { status: "available" as const, record } :
    { status: "unavailable" as const, reason: "No matching execution record. Previous quantities and benchmarks are withheld." };
}
