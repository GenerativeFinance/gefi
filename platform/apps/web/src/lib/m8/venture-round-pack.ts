/**
 * Venture round pack (#1294): GF-M32 VC method pricing beside the company's GF-M38 runway to its next round.
 *
 * Every figure the page prints comes from a stored project run, reached through the same-origin `/api/control`
 * proxy with one idempotency key per request. Nothing is interpolated: a range-grid cell without a stored run reads
 * "Not run". A refused or undefined valuation is a designed state that names the producer's rule and keeps the
 * analyst's inputs. No dataset is read; every input is entered by the analyst.
 */
import { z } from "zod";
import { canonical, Digest, Id, Status } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { cashCall } from "./authorized-cash";
import { ratioText } from "./report-format";
import { runRecordHref } from "./run-record-link";
import { runwayVersionId } from "./runway-run";
import { DECLARED_INPUT_INVALID, INPUTS_KEPT, vcDeclaredInputRule, vcRefusalFor, type VcRefusal } from "./vc-valuation-refusals";

export const vcValuationVersionId = "vc-valuation-1_0_0";
export const DATASET_STATEMENT = "No dataset: every input entered by you";
export const NOT_RUN = "Not run";
export const NOT_REACHED = "Not reached";
export const RUNS_COMPARED = "Comparison of two stored runs on this page: a GF-M32 valuation and a GF-M38 runway.";

export type Provenance = "You edit" | "Calculated";
export type PackField = { key: string; label: string; provenance: Provenance; hint: string };

/** Every input and figure on the pack, with its provenance label and hint. */
export const PACK_FIELDS: readonly PackField[] = [
  { key: "investmentMinor", label: "Investment", provenance: "You edit", hint: "Entered by you, in minor units of the round's currency." },
  { key: "exitMetricMinor", label: "Exit metric", provenance: "You edit", hint: "Entered by you: revenue or EBITDA expected at exit." },
  { key: "metricBasis", label: "Metric basis", provenance: "You edit", hint: "Entered by you: revenue or EBITDA." },
  { key: "exitMultiplePpm", label: "Exit multiple", provenance: "You edit", hint: "Entered by you; no comparables or market data are used." },
  { key: "exitNetDebtMinor", label: "Net debt at exit", provenance: "You edit", hint: "Entered by you; equity is enterprise value less net debt, floored at zero." },
  { key: "valuationDate", label: "Valuation date", provenance: "You edit", hint: "Entered by you." },
  { key: "exitDate", label: "Exit date", provenance: "You edit", hint: "Entered by you; must follow the valuation date." },
  { key: "target", label: "Target return", provenance: "You edit", hint: "Entered by you: a fixed multiple, or an annual rate over whole 365-day years." },
  { key: "dilutionRounds", label: "Future rounds and dilution", provenance: "You edit", hint: "Entered by you: each dated round between valuation and exit, with its dilution." },
  { key: "nextRoundDate", label: "Next round date", provenance: "You edit", hint: "The first future round you entered; the runway panel compares against it." },
  { key: "runwayInputs", label: "Cash, burn, hires and observation date", provenance: "You edit", hint: "Entered by you for the GF-M38 runway run." },
  { key: "holdingDays", label: "Holding period", provenance: "Calculated", hint: "Calculated from your valuation and exit dates." },
  { key: "dilutionPath", label: "Retention after each round", provenance: "Calculated", hint: "Calculated by GF-M32 from your rounds." },
  { key: "exitEquityValueExactMinor", label: "Exit equity value", provenance: "Calculated", hint: "Calculated by GF-M32 from your exit metric, multiple and net debt." },
  { key: "impliedPreMoneyMinor", label: "Implied pre-money", provenance: "Calculated", hint: "Calculated by GF-M32; read from its stored run." },
  { key: "impliedPostMoneyMinor", label: "Implied post-money", provenance: "Calculated", hint: "Calculated by GF-M32; read from its stored run." },
  { key: "requiredCurrentOwnership", label: "Required ownership now", provenance: "Calculated", hint: "Calculated by GF-M32; read from its stored run." },
  { key: "requiredExitOwnership", label: "Required ownership at exit", provenance: "Calculated", hint: "Calculated by GF-M32; read from its stored run." },
  { key: "staticRunway", label: "Static runway", provenance: "Calculated", hint: "Calculated by GF-M38 from recurring inputs only; excludes hiring and funding." },
  { key: "zeroCashCrossing", label: "Zero-cash date", provenance: "Calculated", hint: "Calculated by GF-M38; recurring payments and hire costs post at month end." },
] as const;

export function provenanceOf(key: string): Provenance {
  const field = PACK_FIELDS.find((row) => row.key === key);
  if (!field) throw new Error(`pack_field_unlabelled:${key}`);
  return field.provenance;
}

/** One fresh key per request. A retry of the same request reuses its key; a new request never does. */
export function newIdempotencyKey(): string {
  return `vrp-${crypto.randomUUID()}`;
}

export type PackScope = { tenantId: string; projectId: string };
const projectPath = (projectId: string) => "/v1/projects/" + encodeURIComponent(projectId);
export const vcRunPath = (projectId: string) => projectPath(projectId) + "/model-registry/" + vcValuationVersionId + "/runs";
export const runwayRunPath = (projectId: string) => projectPath(projectId) + "/model-registry/" + runwayVersionId + "/runs";

const requestInput = z.object({
  modelId: z.uuid(), modelVersion: z.number().int().positive(), input: z.record(z.string(), z.json()),
}).strict();

export function prepareVcRequest(request: { modelId: string; modelVersion: number; input: Record<string, unknown> }) {
  const body = canonical({ ...requestInput.parse(request), proofRequired: false });
  if (new TextEncoder().encode(body).byteLength > 512 * 1024) throw new PackRequestError(413, "request_too_large");
  return body;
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

export const packRunResponse = z.object({
  runId: Id, attempt: Attempt, receipt: OutputReceipt.nullable(),
  result: z.object({
    wire: z.object({ runId: Id, status: Status, reason: z.string().optional() }),
    attemptId: Id, manifestId: Digest,
  }),
  replayed: z.boolean(),
});
export type PackRunResponse = z.infer<typeof packRunResponse>;

/** Checks that run, attempt, wire result and receipt name one identity, as `requestRunway` does. */
export function checkRunIdentity(scope: PackScope, versionId: string, row: PackRunResponse) {
  if (row.runId !== row.attempt.runId || row.runId !== row.result.wire.runId ||
    row.attempt.id !== row.result.attemptId || row.attempt.manifestId !== row.result.manifestId) {
    throw new PackRequestError(502, "run_identity_mismatch");
  }
  if (row.receipt && (row.receipt.runId !== row.runId || row.receipt.attemptId !== row.attempt.id ||
    row.receipt.manifestId !== row.attempt.manifestId || row.receipt.modelVersionId !== versionId ||
    row.receipt.scope.projectId !== scope.projectId || row.receipt.scope.tenantId !== scope.tenantId)) {
    throw new PackRequestError(502, "run_identity_mismatch");
  }
  return row;
}

/** POSTs one GF-M32 run under the caller's project grants. The key is the caller's; never reuse it for new inputs. */
export async function requestVcValuation(scope: PackScope, body: string, key: string, signal: AbortSignal) {
  if (!key) throw new PackRequestError(400, "idempotency_key_required");
  const result = await cashCall(vcRunPath(scope.projectId), packRunResponse, {
    method: "POST", signal, body, headers: { "Content-Type": "application/json", "Idempotency-Key": key },
  });
  if (!result.ok) throw new PackRequestError(result.status, result.error);
  return checkRunIdentity(scope, vcValuationVersionId, result.data);
}

export type ValuationOutcome =
  | { kind: "computed"; runId: string; attemptId: string; receiptId: string; replayed: boolean; runRecord: string }
  | { kind: "refusal"; runId: string; attemptId: string; receiptId: string | null; replayed: boolean; runRecord: string;
    refusal: VcRefusal; inputsKept: string; namedBy: "api_reason" | "declared_input_schema" }
  | { kind: "failed_kept"; runId: string; attemptId: string; status: string; reason: string | null; replayed: boolean; runRecord: string };

/**
 * Maps a stored GF-M32 run to the state the page prints. `passed` is a computed valuation. An `inconclusive` or
 * `blocked` attempt whose reason is a GF-M32 code is that designed refusal (#777 stores full dilution and zero exit
 * equity as inconclusive and ownership above 100% as blocked). A `valuation_input_invalid` refusal from the declared
 * input schema is named from the analyst's own inputs when they break a declared rule. Any other outcome is a failed
 * attempt kept as recorded.
 */
export function valuationOutcome(projectId: string, row: PackRunResponse, input?: Parameters<typeof vcDeclaredInputRule>[0]): ValuationOutcome {
  const base = { runId: row.runId, attemptId: row.attempt.id, replayed: row.replayed, runRecord: runRecordHref(projectId, row.runId) };
  const status = row.result.wire.status;
  if (status === "passed" && row.receipt) return { kind: "computed", ...base, receiptId: row.receipt.id };
  const reason = row.result.wire.reason;
  const named = vcRefusalFor(reason);
  const declared = reason === DECLARED_INPUT_INVALID && input ? vcDeclaredInputRule(input) : null;
  const refusal = named ?? declared;
  if (refusal && status !== "passed") return { kind: "refusal", ...base, receiptId: row.receipt?.id ?? null, refusal,
    inputsKept: INPUTS_KEPT, namedBy: named ? "api_reason" : "declared_input_schema" };
  return { kind: "failed_kept", ...base, status, reason: row.result.wire.reason ?? null };
}

export type FailureState = { kind: "unavailable" | "not_found" | "access_denied" | "invalid_input" | "conflict" | "too_large" | "integrity" | "error";
  code: string; title: string; detail: string; inputsKept: string };

/** A request that did not return a stored run. Every state keeps the inputs; nothing is shown in the result's place. */
export function failureState(status: number, code: string): FailureState {
  const keep = { code, inputsKept: INPUTS_KEPT };
  if (code === "control_api_unavailable" || code === "control_request_cancelled" || status === 0 || status === 503 || status === 504)
    return { kind: "unavailable", ...keep, title: "The model service did not answer; nothing is shown in its place",
      detail: "No result was read. If the request reached the API, running again with the same inputs reuses its idempotency key." };
  if (status === 404) return { kind: "not_found", ...keep, title: "Not found or not shared with you",
    detail: "The model version or project is not available to you. Nothing was run." };
  if (status === 401 || status === 403) return { kind: "access_denied", ...keep, title: "Your current access does not allow this run",
    detail: "Your project grant does not include running this model, or it has expired. Nothing was run." };
  if (status === 409) return { kind: "conflict", ...keep, title: "This request key was already used for different inputs",
    detail: "Nothing was run. Running again creates a new request key." };
  if (status === 413) return { kind: "too_large", ...keep, title: "The request is too large", detail: "Nothing was run." };
  if (status === 400) return { kind: "invalid_input", ...keep, title: "The inputs were not accepted",
    detail: "The API refused the inputs before running the model. Nothing was run." };
  if (status === 502) return { kind: "integrity", ...keep, title: "The response did not match the run it names",
    detail: "Nothing is shown in its place." };
  return { kind: "error", ...keep, title: "The run request failed", detail: "Nothing is shown in its place." };
}

// ---- Range grid --------------------------------------------------------------------------------------------------

export type Round = { date: string; dilutionPpm: number };
export type GridSpec = { exitMultiplePpm: readonly number[]; roundCounts: readonly number[]; roundSchedule: readonly Round[] };

export const cellKey = (exitMultiplePpm: number, roundCount: number) => `m${exitMultiplePpm}-r${roundCount}`;

/** The inputs of one grid cell: the base case with its multiple and the first `roundCount` scheduled rounds. */
export function gridCellInput<T extends { exitMultiplePpm: number; dilutionRounds: Round[] }>(base: T, spec: GridSpec,
  exitMultiplePpm: number, roundCount: number): T {
  if (!spec.exitMultiplePpm.includes(exitMultiplePpm) || !spec.roundCounts.includes(roundCount) || roundCount > spec.roundSchedule.length)
    throw new Error("grid_cell_outside_spec");
  return { ...structuredClone(base), exitMultiplePpm,
    dilutionRounds: spec.roundSchedule.slice(0, roundCount).map(({ date, dilutionPpm }) => ({ date, dilutionPpm })) };
}

/** A stored cell: its run id, and either the stored pre-money value or the refusal rule it returned. */
export type StoredCell = { runId: string; preMoneyMinor: string | null; refusalRule: string | null };
export type GridCell = { key: string; exitMultiplePpm: number; roundCount: number; base: boolean } & (
  | { state: "stored"; runId: string; preMoneyMinor: string | null; refusalRule: string | null; runRecord: string }
  | { state: "not_run"; runId: null; label: typeof NOT_RUN });

export function bindGrid(projectId: string, spec: GridSpec, stored: Readonly<Record<string, StoredCell | undefined>>,
  baseCell: { exitMultiplePpm: number; roundCount: number }): GridCell[] {
  const cells: GridCell[] = [];
  for (const exitMultiplePpm of spec.exitMultiplePpm) {
    for (const roundCount of spec.roundCounts) {
      const key = cellKey(exitMultiplePpm, roundCount);
      const base = exitMultiplePpm === baseCell.exitMultiplePpm && roundCount === baseCell.roundCount;
      const hit = stored[key];
      cells.push(hit && Id.safeParse(hit.runId).success
        ? { key, exitMultiplePpm, roundCount, base, state: "stored", runId: hit.runId, preMoneyMinor: hit.preMoneyMinor,
          refusalRule: hit.refusalRule, runRecord: runRecordHref(projectId, hit.runId) }
        : { key, exitMultiplePpm, roundCount, base, state: "not_run", runId: null, label: NOT_RUN });
    }
  }
  assertGridBound(cells);
  return cells;
}

/** Fails if any cell prints a value without the stored run behind it. */
export function assertGridBound(cells: readonly GridCell[]) {
  for (const cell of cells) {
    if (cell.state === "not_run") {
      if (cell.runId !== null || (cell as { preMoneyMinor?: unknown }).preMoneyMinor !== undefined) throw new Error(`grid_cell_without_run:${cell.key}`);
      continue;
    }
    if (!Id.safeParse(cell.runId).success) throw new Error(`grid_cell_without_run:${cell.key}`);
    if ((cell.preMoneyMinor === null) === (cell.refusalRule === null)) throw new Error(`grid_cell_ambiguous:${cell.key}`);
  }
  return cells;
}

// ---- Runway versus the dated next round --------------------------------------------------------------------------

type Crossing = { status: "observed"; date: string } | { status: "not_reached"; date: null };
type StaticRunway = { status: "finite"; numerator: string; denominator: string } | { status: "unbounded" };
export type RunwayOutputView = {
  staticRunwayBasis: string;
  dataFreshness: { status: "fresh" | "stale"; ageDays: number; maxAgeDays: number; sourceObservedOn: string };
  warnings: readonly string[];
  projection: { startDate: string; endExclusive: string; staticRunway: StaticRunway; zeroCashCrossing: Crossing; thresholdCrossing: Crossing };
};

export type RunwayComparison = {
  outcome: "reaches_next_round" | "zero_cash_before_next_round" | "next_round_beyond_horizon";
  staticRunway: string;
  zeroCash: string;
  threshold: string;
  nextRoundDate: string;
  sentence: string;
  freshness: string;
  basis: string;
};

/** Compares two dates only: the analyst's next round and the stored GF-M38 zero-cash crossing within its horizon. */
export function runwayVersusNextRound(output: RunwayOutputView, nextRoundDate: string): RunwayComparison {
  const p = output.projection;
  const staticRunway = p.staticRunway.status === "finite"
    ? `${ratioText(p.staticRunway.numerator, p.staticRunway.denominator)} months` : "Unbounded";
  const zeroCash = p.zeroCashCrossing.status === "observed" ? p.zeroCashCrossing.date : NOT_REACHED;
  const threshold = p.thresholdCrossing.status === "observed" ? p.thresholdCrossing.date : NOT_REACHED;
  let outcome: RunwayComparison["outcome"];
  let sentence: string;
  if (nextRoundDate >= p.endExclusive) {
    outcome = "next_round_beyond_horizon";
    sentence = `The next round on ${nextRoundDate} is after the runway horizon (ends before ${p.endExclusive}); this run cannot say whether cash reaches it.`;
  } else if (p.zeroCashCrossing.status === "not_reached" || p.zeroCashCrossing.date >= nextRoundDate) {
    outcome = "reaches_next_round";
    sentence = p.zeroCashCrossing.status === "not_reached"
      ? `Cash stays above zero through the next round on ${nextRoundDate}; zero cash is not reached before ${p.endExclusive}.`
      : `Cash reaches the next round on ${nextRoundDate}; zero cash is reached later, on ${p.zeroCashCrossing.date}.`;
  } else {
    outcome = "zero_cash_before_next_round";
    sentence = `Cash reaches zero on ${p.zeroCashCrossing.date}, before the next round on ${nextRoundDate}.`;
  }
  const f = output.dataFreshness;
  return {
    outcome, staticRunway, zeroCash, threshold, nextRoundDate, sentence,
    freshness: `${f.status === "stale" ? "Stale" : "Fresh"}: observed ${f.sourceObservedOn}, ${f.ageDays} days before the start (limit ${f.maxAgeDays}).`,
    basis: "Static runway uses recurring inputs only and excludes hiring and funding. Recurring payments and hire costs post at month end, so cash can dip below zero inside a month that closes positive.",
  };
}
