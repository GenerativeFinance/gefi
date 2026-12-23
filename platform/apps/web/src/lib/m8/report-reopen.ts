// #108: reopen a downloaded local report and check it against its own inputs. The file is
// untrusted text: nothing in it is believed until the 24 months are recomputed from the six
// recorded assumptions with the same bounded calculator that produced it.
import { ASM_0007_V4, HORIZON_MONTHS, runCashFlow, runwayMonths, type Assumption, type Period, usd } from "./fixtures.ts";

export const REPORT_FORMAT = "gefi.local-demo-report.v1";
export const MAX_REPORT_BYTES = 1_000_000;

/** Same tolerance the calculator uses for its own reconciliation: well under one cent. */
const SAME = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** The workspace money convention (#96): "USD −927,715". */
export const usdText = (n: number) => `USD ${usd(n)}`;
export const runwayText = (months: number | null) => (months === null ? `${HORIZON_MONTHS}+ months` : `${months} months`);

export type ReopenedComparison = Readonly<{
  baseRunId: string;
  comparisonRunId: string;
  recordedDifference: number;
  recomputedDifference: number;
  direction: "base_higher" | "base_lower" | "equal";
  holds: boolean;
  note: string;
}>;

/** G02-S15: one value as the file records it and as recomputed now. `recomputed` is null when not rechecked. */
export type ReopenRow = Readonly<{
  name: string;
  recorded: string;
  recomputed: string | null;
  match: "Yes" | "No" | "Not rechecked";
}>;

export type Reopened = Readonly<{
  runId: string;
  modelId: string;
  modelVersion: string;
  assumptionVersion: string;
  growth: number;
  /** Recomputed closing cash; null when the file names a model version this page cannot recalculate. */
  closing: number | null;
  runway: number | null;
  reproduced: boolean;
  /** False only for another MDL-0007 version: its values are shown as recorded, not rechecked. */
  rechecked: boolean;
  rows: readonly ReopenRow[];
  /** The six inputs as stored in the file, for recalculating them in the workspace. */
  assumptions: readonly Assumption[];
  findings: readonly string[];
  comparison: ReopenedComparison | null;
  draftInclusion: string;
}>;

export type ReopenResult = { ok: true; report: Reopened } | { ok: false; error: string };

const fail = (error: string): ReopenResult => ({ ok: false, error });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Parses and checks a downloaded report. Never throws; every refusal says what to do next. */
export function reopenReport(text: string): ReopenResult {
  if (text.length > MAX_REPORT_BYTES) return fail("This file is larger than any local report GeFi writes. Choose the downloaded .json report.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail("This file is not JSON. Choose the .json report downloaded from this page.");
  }
  if (!isObject(data) || data.format !== REPORT_FORMAT)
    return fail(`This is not a GeFi local report (expected format ${REPORT_FORMAT}). Choose a report downloaded from this page.`);
  if (data.modelId !== "MDL-0007" || typeof data.modelVersion !== "string")
    return fail("This report names a model this calculator cannot reproduce. Only MDL-0007 v1.3 reports can be checked here.");
  const runId = typeof data.runId === "string" ? data.runId : "";
  if (!/^[A-Za-z0-9-]{3,80}$/.test(runId)) return fail("The report has no readable run ID, so it cannot be tied to a run.");
  if (data.modelVersion !== "1.3") return notRechecked(data, runId);

  // Inputs: exactly the six assumption IDs of the fixed graph, each with a finite value and its unit.
  const raw = Array.isArray(data.assumptions) ? data.assumptions : [];
  const assumptions: Assumption[] = [];
  for (const expected of ASM_0007_V4) {
    const found = raw.find((a) => isObject(a) && a.id === expected.id);
    if (!isObject(found) || !finite(found.value) || found.unit !== expected.unit)
      return fail(`Input ${expected.id} (${expected.name}) is missing or unreadable, so the result cannot be recomputed.`);
    assumptions.push({ ...expected, value: found.value });
  }
  if (raw.length !== ASM_0007_V4.length) return fail("The report lists inputs this fixed six-input graph does not have.");

  const recorded = Array.isArray(data.periods) ? data.periods : [];
  if (recorded.length !== HORIZON_MONTHS || !recorded.every((p) => isObject(p) && finite(p.cash) && typeof p.label === "string"))
    return fail(`The report should hold ${HORIZON_MONTHS} months of cash and does not.`);

  const periods: Period[] = runCashFlow(assumptions);
  const findings: string[] = [];
  const firstOff = periods.findIndex((p, i) => p.label !== recorded[i].label || !SAME(p.cash, recorded[i].cash as number));
  if (firstOff >= 0)
    findings.push(
      `${periods[firstOff].label}: the file records ${usdText(recorded[firstOff].cash as number)}, its inputs give ${usdText(periods[firstOff].cash)}.`,
    );
  const closing = periods.at(-1)!.cash;
  const runway = runwayMonths(periods);
  const summary = isObject(data.summary) ? data.summary : {};
  if (!finite(summary.closing) || !SAME(summary.closing, closing))
    findings.push(`Recorded closing cash ${finite(summary.closing) ? usdText(summary.closing) : "is missing"}; its inputs give ${usdText(closing)}.`);
  const recordedRunway = summary.runway;
  if (recordedRunway !== (runway === null ? "24+" : String(runway)))
    findings.push(`Recorded runway ${typeof recordedRunway === "string" ? recordedRunway : "is missing"}; its inputs give ${runwayText(runway)}.`);

  let comparison: ReopenedComparison | null = null;
  if (isObject(data.comparison)) {
    const c = data.comparison;
    if (c.baseRunId !== runId || typeof c.comparisonRunId !== "string" || !finite(c.comparisonClosing) || !finite(c.closingDifference) || !finite(c.baseClosing))
      return fail("The comparison section is incomplete: both run IDs, both closing balances and the difference are required.");
    const recomputedDifference = closing - c.comparisonClosing;
    const rounded = Math.round(recomputedDifference);
    const direction = rounded > 0 ? "base_higher" : rounded < 0 ? "base_lower" : "equal";
    const holds = SAME(c.baseClosing, closing) && SAME(c.closingDifference, recomputedDifference);
    if (!holds) findings.push(`Recorded difference ${usdText(c.closingDifference)}; base minus comparison gives ${usdText(recomputedDifference)}.`);
    comparison = {
      baseRunId: runId,
      comparisonRunId: c.comparisonRunId,
      recordedDifference: c.closingDifference,
      recomputedDifference,
      direction,
      holds,
      note: `The file does not carry ${c.comparisonRunId}'s inputs, so its closing cash (${usdText(c.comparisonClosing)}) is taken as recorded.`,
    };
  }

  const firstNegative = periods.find((p) => p.cash < 0);
  const rows: ReopenRow[] = [
    row("Closing cash, Dec 2028", recordedMoney(summary.closing), usdText(closing), finite(summary.closing) && SAME(summary.closing, closing)),
    row("Runway", recordedRunwayText(recordedRunway), runwayText(runway), recordedRunway === (runway === null ? "24+" : String(runway))),
    (() => {
      const r = recordedFirstNegative(summary.firstNegative);
      const same =
        r.kind === "none" ? !firstNegative : r.kind === "month" && !!firstNegative && r.label === firstNegative.label && SAME(r.cash, firstNegative.cash);
      return row("First month below zero", r.text, firstNegative ? `${firstNegative.label} (${usdText(firstNegative.cash)})` : "None through Dec 2028", same);
    })(),
  ];
  if (rows[2].match === "No") findings.push(`Recorded first month below zero ${rows[2].recorded}; its inputs give ${rows[2].recomputed}.`);
  if (comparison)
    rows.push(
      row(
        `Difference, ${comparison.baseRunId} minus ${comparison.comparisonRunId}`,
        usdText(comparison.recordedDifference),
        usdText(comparison.recomputedDifference),
        comparison.holds,
      ),
    );

  return {
    ok: true,
    report: {
      runId,
      modelId: "MDL-0007",
      modelVersion: "1.3",
      assumptionVersion: typeof data.assumptionVersion === "string" ? data.assumptionVersion : "not recorded",
      growth: assumptions.find((a) => a.id === "A-03")!.value,
      closing,
      runway,
      reproduced: findings.length === 0,
      rechecked: true,
      rows,
      assumptions,
      findings,
      comparison,
      draftInclusion: draftInclusionText(data.unsubmittedDecisionDraftInclusion),
    },
  };
}

const row = (name: string, recorded: string, recomputed: string, same: boolean): ReopenRow => ({
  name,
  recorded,
  recomputed,
  match: same ? "Yes" : "No",
});
const recordedMoney = (v: unknown) => (finite(v) ? usdText(v) : "— (not recorded in the file)");
const recordedRunwayText = (v: unknown) =>
  v === "24+" ? `${HORIZON_MONTHS}+ months` : typeof v === "string" && /^\d{1,2}$/.test(v) ? `${v} months` : "— (not recorded in the file)";
function recordedFirstNegative(v: unknown):
  | { kind: "none"; text: string }
  | { kind: "month"; label: string; cash: number; text: string }
  | { kind: "unreadable"; text: string } {
  if (v === undefined || v === null) return { kind: "none", text: "None through Dec 2028" };
  if (isObject(v) && typeof v.label === "string" && finite(v.cash))
    return { kind: "month", label: v.label, cash: v.cash, text: `${v.label} (${usdText(v.cash)})` };
  return { kind: "unreadable", text: "— (unreadable in the file)" };
}
function draftInclusionText(v: unknown) {
  return v === "included_by_user_choice"
    ? "Includes unsubmitted review text, by the downloader's choice."
    : v === "excluded"
      ? "A review draft existed; its text was left out."
      : "No review draft text.";
}

/**
 * G02-S15.version: an MDL-0007 file made with another model version. Its recorded values are shown as recorded,
 * never recalculated under v1.3 and presented as the same result.
 */
function notRechecked(data: Record<string, unknown>, runId: string): ReopenResult {
  const modelVersion = String(data.modelVersion);
  if (!/^[0-9A-Za-z.-]{1,20}$/.test(modelVersion)) return fail("The report has no readable model version, so it cannot be tied to a model.");
  const summary = isObject(data.summary) ? data.summary : {};
  const growthRaw = Array.isArray(data.assumptions) ? data.assumptions.find((a) => isObject(a) && a.id === "A-03") : undefined;
  const growth = isObject(growthRaw) && finite(growthRaw.value) ? growthRaw.value : Number.NaN;
  const rows: ReopenRow[] = [
    { name: "Closing cash, Dec 2028", recorded: recordedMoney(summary.closing), recomputed: null, match: "Not rechecked" },
    { name: "Runway", recorded: recordedRunwayText(summary.runway), recomputed: null, match: "Not rechecked" },
    { name: "First month below zero", recorded: recordedFirstNegative(summary.firstNegative).text, recomputed: null, match: "Not rechecked" },
  ];
  if (isObject(data.comparison) && typeof data.comparison.comparisonRunId === "string" && /^[A-Za-z0-9-]{3,80}$/.test(data.comparison.comparisonRunId))
    rows.push({
      name: `Difference, ${runId} minus ${data.comparison.comparisonRunId}`,
      recorded: recordedMoney(data.comparison.closingDifference),
      recomputed: null,
      match: "Not rechecked",
    });
  return {
    ok: true,
    report: {
      runId,
      modelId: "MDL-0007",
      modelVersion,
      assumptionVersion: typeof data.assumptionVersion === "string" ? data.assumptionVersion : "not recorded",
      growth,
      closing: null,
      runway: null,
      reproduced: false,
      rechecked: false,
      rows,
      assumptions: [],
      findings: [],
      comparison: null,
      draftInclusion: draftInclusionText(data.unsubmittedDecisionDraftInclusion),
    },
  };
}
