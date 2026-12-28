import { z } from "zod";
import { canonical, Digest, Id, Status } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { cashCall, sha256Hex } from "./authorized-cash";

export const runwayVersionId = "runway-1_0_0";
export const runwayDefinitionId = "model-startup-runway-tracker";
const maxArtifact = 4 * 1024 * 1024;
const minor = z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/);
const day = z.iso.date();
const balance = z.object({ openingMinor: minor, inflowsMinor: minor, outflowsMinor: minor, closingMinor: minor });
const point = balance.extend({ date: day, kind: z.enum(["opening", "posting"]) });
const period = balance.extend({ startDate: day, endExclusive: day });
const crossing = z.discriminatedUnion("status", [
  z.object({ status: z.literal("observed"), date: day, pointIndex: z.number().int().nonnegative() }),
  z.object({ status: z.literal("not_reached"), date: z.null(), pointIndex: z.null() }),
]);
const staticRunway = z.discriminatedUnion("status", [
  z.object({ status: z.literal("finite"), numerator: minor, denominator: minor, unit: z.literal("months") }),
  z.object({ status: z.literal("unbounded"), numerator: z.null(), denominator: z.null(), unit: z.literal("months") }),
]);
export const output = z.object({
  model: z.literal("GF-M38"),
  modelVersion: z.literal("runway-1.0.0"),
  experimentStatus: z.literal("not_run"),
  alertDeliveryStatus: z.literal("not_measured"),
  fundingScenarioId: Id,
  hiringCostByPeriodMinor: z.array(minor).max(120),
  staticRunwayBasis: z.literal("base_recurring_inputs_excludes_hiring_and_funding"),
  dataFreshness: z.object({
    status: z.enum(["fresh", "stale"]), sourceObservedOn: day,
    ageDays: z.number().int().nonnegative(), maxAgeDays: z.number().int().min(0).max(3660),
  }),
  warnings: z.array(z.string()).max(10),
  projection: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6),
    startDate: day, endExclusive: day, method: z.literal("deterministic_calendar_cash"),
    numericsVersion: z.literal("cashflow-1.0.0"), currentNetBurnMinor: minor, pendingReceiptsMinor: minor,
    points: z.array(point).min(2).max(11000), periods: z.array(period).min(1).max(120),
    reconciliationResidualMinor: minor, staticRunway, thresholdCrossing: crossing, zeroCashCrossing: crossing,
  }),
});
const artifact = z.object({
  runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: z.literal(runwayVersionId), output,
});
export type RunwayResult = { receipt: OutputReceipt; output: z.infer<typeof output> };
export type RunwayScope = { tenantId: string; projectId: string };

const requestInput = z.object({
  modelId: z.uuid(), modelVersion: z.number().int().positive(),
  input: z.record(z.string(), z.json()),
}).strict();
const runResponse = z.object({
  runId: Id, attempt: Attempt, receipt: OutputReceipt.nullable(),
  result: z.object({
    wire: z.object({ runId: Id, status: Status, reason: z.string().optional() }),
    attemptId: Id, manifestId: Digest,
  }),
  replayed: z.boolean(),
});
const basePath = (projectId: string) => "/v1/projects/" + encodeURIComponent(projectId);

export function prepareRunwayRequest(text: string) {
  if (new TextEncoder().encode(text).byteLength > 512 * 1024) throw new Error("request_too_large");
  const body: unknown = JSON.parse(text);
  return canonical({ ...requestInput.parse(body), proofRequired: false });
}

export class RunwayRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function boundReceipt(scope: RunwayScope, receipt: OutputReceipt, receiptId: string) {
  if (receipt.id !== receiptId || receipt.scope.projectId !== scope.projectId || receipt.scope.tenantId !== scope.tenantId ||
    receipt.modelVersionId !== runwayVersionId || receipt.artifact.mediaType !== "application/json" ||
    receipt.artifact.bytes < 1 || receipt.artifact.bytes > maxArtifact) throw new RunwayRequestError(502, "receipt_mismatch");
}

export async function requestRunway(scope: RunwayScope, body: string, key: string, signal: AbortSignal) {
  const result = await cashCall(basePath(scope.projectId) + "/model-registry/" + runwayVersionId + "/runs", runResponse, {
    method: "POST", signal, body, headers: { "Content-Type": "application/json", "Idempotency-Key": key },
  });
  if (!result.ok) throw new RunwayRequestError(result.status, result.error);
  const row = result.data;
  if (row.runId !== row.attempt.runId || row.runId !== row.result.wire.runId ||
    row.attempt.id !== row.result.attemptId || row.attempt.manifestId !== row.result.manifestId ||
    (row.result.wire.status === "passed") !== Boolean(row.receipt)) throw new RunwayRequestError(502, "run_identity_mismatch");
  if (row.receipt) {
    boundReceipt(scope, row.receipt, row.receipt.id);
    if (row.receipt.runId !== row.runId || row.receipt.attemptId !== row.attempt.id ||
      row.receipt.manifestId !== row.attempt.manifestId) throw new RunwayRequestError(502, "run_identity_mismatch");
  }
  return row;
}

async function artifactBytes(response: Response, size: number) {
  if (!response.body) throw new RunwayRequestError(502, "artifact_bytes_mismatch");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      if (offset + next.value.length > size) throw new RunwayRequestError(502, "artifact_bytes_mismatch");
      bytes.set(next.value, offset);
      offset += next.value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== size) throw new RunwayRequestError(502, "artifact_bytes_mismatch");
  return bytes;
}

export async function reopenRunway(scope: RunwayScope, receiptId: string, signal: AbortSignal, expected?: OutputReceipt): Promise<RunwayResult> {
  if (!Id.safeParse(receiptId).success) throw new RunwayRequestError(400, "invalid_receipt_id");
  const path = basePath(scope.projectId) + "/receipts/" + encodeURIComponent(receiptId);
  const metadata = await cashCall(path, OutputReceipt, { signal });
  if (!metadata.ok) throw new RunwayRequestError(metadata.status, metadata.error);
  const receipt = metadata.data;
  boundReceipt(scope, receipt, receiptId);
  if (expected && canonical(expected) !== canonical(receipt)) throw new RunwayRequestError(502, "receipt_mismatch");
  const response = await fetch("/api/control" + path + "/artifact", { cache: "no-store", signal });
  if (!response.ok || response.headers.get("x-content-sha256") !== receipt.artifact.sha256) {
    await response.body?.cancel().catch(() => {});
    throw new RunwayRequestError(response.ok ? 502 : response.status, "artifact_unavailable");
  }
  const bytes = await artifactBytes(response, receipt.artifact.bytes);
  if (await sha256Hex(bytes.buffer) !== receipt.artifact.sha256) throw new RunwayRequestError(502, "artifact_bytes_mismatch");
  const data = artifact.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (!data.success || data.data.runId !== receipt.runId || data.data.attemptId !== receipt.attemptId ||
    data.data.manifestId !== receipt.manifestId || data.data.modelVersionId !== receipt.modelVersionId ||
    !reconciles(data.data.output)) throw new RunwayRequestError(502, "artifact_reconciliation_failed");
  return { receipt, output: data.data.output };
}

export function reconciles(value: z.infer<typeof output>) {
  const p = value.projection;
  const first = p.points[0];
  if (first.kind !== "opening" || first.date !== p.startDate || first.inflowsMinor !== "0" || first.outflowsMinor !== "0" ||
    first.openingMinor !== first.closingMinor || p.reconciliationResidualMinor !== "0" ||
    p.periods.length !== value.hiringCostByPeriodMinor.length || BigInt(p.pendingReceiptsMinor) < 0) return false;
  let opening = first.closingMinor;
  let date = p.startDate;
  let index = 1;
  for (const row of p.periods) {
    if (row.startDate !== date || row.endExclusive <= date || row.openingMinor !== opening) return false;
    let inflows = 0n;
    let outflows = 0n;
    let priorDate: string | undefined;
    while (index < p.points.length && p.points[index].date < row.endExclusive) {
      const posting = p.points[index++];
      if (posting.kind !== "posting" || posting.date < date || (priorDate && posting.date <= priorDate) ||
        posting.openingMinor !== opening || BigInt(posting.inflowsMinor) < 0 || BigInt(posting.outflowsMinor) < 0 ||
        BigInt(opening) + BigInt(posting.inflowsMinor) - BigInt(posting.outflowsMinor) !== BigInt(posting.closingMinor)) return false;
      priorDate = posting.date;
      inflows += BigInt(posting.inflowsMinor);
      outflows += BigInt(posting.outflowsMinor);
      opening = posting.closingMinor;
    }
    if (inflows !== BigInt(row.inflowsMinor) || outflows !== BigInt(row.outflowsMinor) || row.closingMinor !== opening) return false;
    date = row.endExclusive;
  }
  const zero = p.points.findIndex((row) => BigInt(row.closingMinor) <= 0n);
  const firstZero = p.zeroCashCrossing;
  const threshold = p.thresholdCrossing;
  const net = BigInt(p.currentNetBurnMinor);
  const staticResult = p.staticRunway;
  const freshness = value.dataFreshness;
  const age = (Date.parse(p.startDate) - Date.parse(freshness.sourceObservedOn)) / 86_400_000;
  return date === p.endExclusive && index === p.points.length &&
    (zero === -1 ? firstZero.status === "not_reached" : firstZero.pointIndex === zero && firstZero.date === p.points[zero].date) &&
    (threshold.status === "not_reached" || p.points[threshold.pointIndex]?.date === threshold.date) &&
    (net <= 0n ? staticResult.status === "unbounded" :
      staticResult.status === "finite" && staticResult.numerator === first.openingMinor && staticResult.denominator === p.currentNetBurnMinor) &&
    freshness.ageDays === age && (freshness.status === "stale") === (age > freshness.maxAgeDays);
}
