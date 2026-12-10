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

export type Reopened = Readonly<{
  runId: string;
  modelId: string;
  modelVersion: string;
  assumptionVersion: string;
  growth: number;
  closing: number;
  runway: number | null;
  reproduced: boolean;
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
  if (data.modelId !== "MDL-0007" || data.modelVersion !== "1.3")
    return fail("This report names a model this calculator cannot reproduce. Only MDL-0007 v1.3 reports can be checked here.");
  const runId = typeof data.runId === "string" ? data.runId : "";
  if (!/^[A-Za-z0-9-]{3,80}$/.test(runId)) return fail("The report has no readable run ID, so it cannot be tied to a run.");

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
      findings,
      comparison,
      draftInclusion:
        data.unsubmittedDecisionDraftInclusion === "included_by_user_choice"
          ? "Includes unsubmitted review text, by the downloader's choice."
          : data.unsubmittedDecisionDraftInclusion === "excluded"
            ? "A review draft existed; its text was left out."
            : "No review draft text.",
    },
  };
}
