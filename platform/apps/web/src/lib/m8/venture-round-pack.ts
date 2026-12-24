import { z } from "zod";
import { canonical, Digest, Id, Status } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { cashCall } from "./authorized-cash.ts";
import { runwayVersionId } from "./runway-run.ts";
import { vcRefusal, type VcRefusal } from "./vc-valuation-refusals.ts";

// Venture round pack (#1294): GF-M32 VC method pricing beside a GF-M38 runway run, both through the analyst's
// project grants. This module holds the request, response and grid rules; it renders nothing and grants nothing.

export const vcVersionId = "vc-valuation-1_0_0";
export const planVersionId = "startup-1_0_0";
export { runwayVersionId };
export const DATASET_STATEMENT = "No dataset: every input entered by you";
export const NOT_RUN = "Not run";

export type PackScope = { tenantId: string; projectId: string };
export type PackVersion = typeof vcVersionId | typeof runwayVersionId | typeof planVersionId;

const basePath = (projectId: string) => "/v1/projects/" + encodeURIComponent(projectId);
export const runPath = (scope: PackScope, versionId: PackVersion) =>
  basePath(scope.projectId) + "/model-registry/" + versionId + "/runs";

/** One canonical request body; the same body is sent again only with the same idempotency key. */
export function packRequestBody(modelId: string, modelVersion: number, input: Record<string, unknown>) {
  const body = z.object({ modelId: z.uuid(), modelVersion: z.number().int().positive(), input: z.record(z.string(), z.json()) })
    .strict().parse({ modelId, modelVersion, input });
  const text = canonical({ ...body, proofRequired: false });
  if (new TextEncoder().encode(text).byteLength > 512 * 1024) throw new PackRequestError(413, "request_too_large");
  return text;
}

/** A fresh key for each new request. A retry of the same request reuses the key it was first sent with. */
export function newRequestKey() {
  return crypto.randomUUID();
}

export class PackRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const runResponse = z.object({
  runId: Id, attempt: Attempt, receipt: OutputReceipt.nullable(),
  result: z.object({
    wire: z.object({ runId: Id, status: Status, reason: z.string().optional() }),
    attemptId: Id, manifestId: Digest,
  }),
  replayed: z.boolean(),
});
export type PackRun = z.infer<typeof runResponse>;

/**
 * Checks that one response describes one run of the requested version in the analyst's project.
 * GF-M32 keeps a receipt for blocked (ownership above 100%) and inconclusive (undefined) results, so a receipt does
 * not imply "passed"; a passed run must have one and a failed run must not.
 */
export function checkRun(scope: PackScope, versionId: PackVersion, row: PackRun) {
  const wire = row.result.wire;
  if (row.runId !== row.attempt.runId || row.runId !== wire.runId || row.attempt.id !== row.result.attemptId ||
    row.attempt.manifestId !== row.result.manifestId) throw new PackRequestError(502, "run_identity_mismatch");
  if ((wire.status === "passed" && !row.receipt) || (wire.status === "failed" && row.receipt)) {
    throw new PackRequestError(502, "run_identity_mismatch");
  }
  const receipt = row.receipt;
  if (receipt && (receipt.runId !== row.runId || receipt.attemptId !== row.attempt.id || receipt.manifestId !== row.attempt.manifestId ||
    receipt.scope.projectId !== scope.projectId || receipt.scope.tenantId !== scope.tenantId ||
    receipt.modelVersionId !== versionId)) throw new PackRequestError(502, "receipt_mismatch");
  return row;
}

export async function requestPackRun(scope: PackScope, versionId: PackVersion, body: string, key: string, signal: AbortSignal) {
  const result = await cashCall(runPath(scope, versionId), runResponse, {
    method: "POST", signal, body, headers: { "Content-Type": "application/json", "Idempotency-Key": key },
  });
  if (!result.ok) throw new PackRequestError(result.status, result.error);
  return checkRun(scope, versionId, result.data);
}

export type PackOutcome =
  | { kind: "result"; runId: string; status: "passed"; replayed: boolean }
  | { kind: "refusal"; runId: string; refusal: VcRefusal; keepInputs: true; replayed: boolean }
  | { kind: "not_calculated"; runId: string; status: "blocked" | "failed" | "inconclusive" | "not_run"; reason: string; keepInputs: true }
  | { kind: "unavailable"; code: string; message: string; keepInputs: true };

const UNAVAILABLE = "The control API did not confirm the run. Its storage status is unknown. Your inputs are kept. Retry with the same request key.";

/** Maps one GF-M32 run, or a failed call, to the state the page shows. Inputs are always kept on anything but a result. */
export function vcOutcome(run: PackRun | PackRequestError): PackOutcome {
  if (run instanceof PackRequestError) {
    return { kind: "unavailable", code: run.code,
      message: run.code === "control_api_unavailable" ? UNAVAILABLE : `The request was refused: ${run.code}. Your inputs are kept.`,
      keepInputs: true };
  }
  const { status, reason = "" } = run.result.wire;
  if (status === "passed") return { kind: "result", runId: run.runId, status, replayed: run.replayed };
  const refusal = vcRefusal(reason);
  if (refusal && refusal.runStatus === status) {
    return { kind: "refusal", runId: run.runId, refusal, keepInputs: true, replayed: run.replayed };
  }
  return { kind: "not_calculated", runId: run.runId, status, reason: reason || "no_reason_recorded", keepInputs: true };
}

// Range grid: each cell is one stored run, or "Not run". Nothing is interpolated between cells.
export type RoundStep = { id?: string; date: string; dilutionPpm: number };
export type GridSpec = { exitMultiplePpm: number[]; roundCounts: number[]; roundSchedule: RoundStep[] };
export type GridCell = { exitMultiplePpm: number; roundCount: number; run: { runId: string } | null };

/** The base input with exitMultiplePpm and the first roundCount scheduled rounds replaced; nothing else changes. */
export function gridCellInput(base: Record<string, unknown>, grid: GridSpec, exitMultiplePpm: number, roundCount: number) {
  if (!grid.exitMultiplePpm.includes(exitMultiplePpm) || !grid.roundCounts.includes(roundCount) ||
    !Number.isInteger(roundCount) || roundCount < 0 || roundCount > grid.roundSchedule.length) {
    throw new Error("grid_cell_outside_spec");
  }
  return { ...base, exitMultiplePpm,
    dilutionRounds: grid.roundSchedule.slice(0, roundCount).map(({ date, dilutionPpm }) => ({ date, dilutionPpm })) };
}

/** What a cell shows: its stored run id, or "Not run". A cell with a value but no run id is refused. */
export function gridCellText(cell: GridCell) {
  if (cell.run === null) return NOT_RUN;
  if (!Id.safeParse(cell.run.runId).success) throw new Error("grid_cell_without_run_id");
  return cell.run.runId;
}

/** Exactly one cell per (multiple, round count) pair, each a stored run or "Not run". */
export function checkGrid(grid: GridSpec, cells: GridCell[]) {
  const expected = new Set(grid.exitMultiplePpm.flatMap((m) => grid.roundCounts.map((r) => `${m}:${r}`)));
  const seen = new Set<string>();
  const storedRuns = new Set<string>();
  for (const cell of cells) {
    const key = `${cell.exitMultiplePpm}:${cell.roundCount}`;
    if (!expected.has(key)) throw new Error("grid_cell_outside_spec");
    if (seen.has(key)) throw new Error("grid_cell_repeated");
    seen.add(key);
    gridCellText(cell);
    if (cell.run !== null) {
      if (storedRuns.has(cell.run.runId)) throw new Error("grid_run_reused");
      storedRuns.add(cell.run.runId);
    }
  }
  if (seen.size !== expected.size) throw new Error("grid_cell_missing");
  return cells.map((cell) => ({ ...cell, text: gridCellText(cell) }));
}
