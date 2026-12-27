import { ASM_0007_V4, BASELINE, HORIZON_MONTHS, periodLabel, runwayMonths, type Period } from "../m8/fixtures.ts";
import { baselineDraft, percentText, signedUsd, summarizeRun, type RunSnapshot } from "../m8/model-workspace.ts";
import { calculateRunwayForm } from "./runway-inputs.ts";

/**
 * G02-S03 / G02-S04: plain-language readings of one public runway result. Every figure is read from
 * the run's own periods (the shared calculator) or the RUN-2291 fixture; nothing here adds a second
 * arithmetic path. Pure, so the page and the tests read the same sentences.
 */

/** Short names used in the "What you changed" line. */
const SHORT: Record<string, string> = {
  "A-01": "opening cash", "A-02": "first-month revenue", "A-03": "growth",
  "A-04": "gross margin", "A-05": "first-month opex", "A-06": "opex growth",
};

/** A rate shown with at least one decimal place (0.03 → "3.0%", 0.143 → "14.3%"). */
export function rateText(fraction: number) {
  const text = percentText(fraction);
  return `${text.includes(".") ? text : text + ".0"}%`;
}

/** A USD amount for a sentence that names the currency: "−179,205 USD", "+1,196,313 USD". */
export const usdText = (value: number) => `${signedUsd(value)} USD`;

const valueText = (unit: string, value: number) =>
  unit.startsWith("%") ? rateText(value) : `${Math.round(value).toLocaleString("en-US")} USD`;

export type ChangedInput = Readonly<{ id: string; name: string; from: string; to: string }>;

/** Every input whose value differs from the sample baseline (ASM-0007 v4), as baseline → yours. */
export function changedInputs(run: Pick<RunSnapshot, "assumptions">) {
  const changed: ChangedInput[] = [];
  for (const base of ASM_0007_V4) {
    const mine = run.assumptions.find((a) => a.id === base.id);
    if (!mine || mine.value === base.value) continue;
    changed.push({ id: base.id, name: SHORT[base.id], from: valueText(base.unit, base.value), to: valueText(base.unit, mine.value) });
  }
  return { changed, total: ASM_0007_V4.length };
}

/** "growth 6.0% → 3.0% (1 of 6)"; "none (0 of 6): these are the sample inputs" when nothing differs. */
export function changedLine(run: Pick<RunSnapshot, "assumptions">) {
  const { changed, total } = changedInputs(run);
  if (!changed.length) return `none (0 of ${total}): these are the sample inputs`;
  return `${changed.map((c) => `${c.name} ${c.from} → ${c.to}`).join("; ")} (${changed.length} of ${total})`;
}

export const BASELINE_CLOSING = BASELINE[BASELINE.length - 1].cash;
export const BASELINE_GROWTH = ASM_0007_V4.find((a) => a.id === "A-03")!.value;
const LAST_LABEL = periodLabel(HORIZON_MONTHS);

export const monthsText = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

/** "20 months", or "24+ months" when cash never goes below zero inside the horizon. */
export function runwayReading(runway: string) {
  return runway === "24+" ? `${HORIZON_MONTHS}+ months` : monthsText(Number(runway));
}

/** The human-readable outcome sentence that comes first in the result region. */
export function outcomeSentence(run: RunSnapshot, baselineClosing = BASELINE_CLOSING) {
  const summary = summarizeRun(run);
  const growth = run.assumptions.find((a) => a.id === "A-03")!.value;
  const lead = growth === BASELINE_GROWTH
    ? `With revenue growth at ${rateText(growth)}, as in the baseline,`
    : `With revenue growth at ${rateText(growth)} instead of ${rateText(BASELINE_GROWTH)},`;
  const cash = summary.firstNegative
    ? ` cash falls below zero in ${summary.firstNegative.label} (${usdText(summary.firstNegative.cash)}). Runway is ${runwayReading(summary.runway)}.`
    : ` cash stays at or above zero through ${LAST_LABEL}. Runway is ${runwayReading(summary.runway)}: the period ended before any shortfall.`;
  return `${lead}${cash} The baseline ends ${LAST_LABEL} at ${usdText(baselineClosing)}.`;
}

export type Recovery = Readonly<{
  runway: number | null;
  firstNegative: Readonly<{ month: number; label: string; cash: number }> | null;
  lowest: Readonly<{ month: number; label: string; cash: number }>;
  backAboveZero: Readonly<{ month: number; label: string; cash: number }> | null;
  /** First month at or after the first shortfall whose net cash flow is positive. */
  netTurnsPositive: Readonly<{ label: string; netCashFlow: number }> | null;
  monthsBelowZero: number;
  /** Labels of the first and last month-end below zero, when any. */
  belowFrom: string | null;
  belowTo: string | null;
  closing: number;
  /** Funding needed to stay at or above zero: minus the lowest point, when it is below zero. */
  fundingNeeded: number | null;
}>;

const point = (p: Period) => ({ month: p.month, label: p.label, cash: p.cash });

/** G02-S04: what happens after the first shortfall. Built on runwayMonths and the run's own periods. */
export function recovery(periods: readonly Period[]): Recovery {
  const rows = [...periods];
  const first = rows.find((p) => p.cash < 0) ?? null;
  const lowest = rows.reduce((low, p) => (p.cash < low.cash ? p : low), rows[0]);
  const after = first ? rows.filter((p) => p.month > first.month) : [];
  const back = after.find((p) => p.cash >= 0) ?? null;
  const turn = first ? rows.find((p) => p.month >= first.month && p.netCashFlow > 0) ?? null : null;
  const below = rows.filter((p) => p.cash < 0);
  return {
    runway: runwayMonths(rows),
    firstNegative: first && point(first),
    lowest: point(lowest),
    backAboveZero: back && point(back),
    netTurnsPositive: turn && { label: turn.label, netCashFlow: turn.netCashFlow },
    monthsBelowZero: below.length,
    belowFrom: below[0]?.label ?? null,
    belowTo: below.at(-1)?.label ?? null,
    closing: rows[rows.length - 1].cash,
    fundingNeeded: lowest.cash < 0 ? -lowest.cash : null,
  };
}

/** The edge inputs the page offers: opening cash 100,000 with 20% monthly growth. */
export const EDGE_INPUTS = Object.freeze({ "A-01": "100000", "A-03": "20" });
/** The 3% contrast inputs (the sample with growth 3). */
export const THREE_PERCENT_INPUTS = Object.freeze({ "A-03": "3" });

export type Reading = Readonly<{ key: string; label: string; runway: string; firstNegative: string; firstMonth: number | null }>;

const reading = (key: string, label: string, periods: readonly Period[]): Reading => {
  const runway = runwayMonths([...periods]);
  const first = periods.find((p) => p.cash < 0);
  return {
    key, label,
    runway: runway === null ? `${HORIZON_MONTHS}+` : String(runway),
    firstNegative: first ? `${first.label} (month ${first.month})` : "none",
    firstMonth: first ? first.month : null,
  };
};

/**
 * "Why the two readings differ": this result, the 3% result and RUN-2291, each computed by the
 * shared calculator or read from the fixture, never typed in.
 */
export function runwayReadings(run: RunSnapshot): Reading[] {
  const three = calculateRunwayForm({ ...baselineDraft(), ...THREE_PERCENT_INPUTS }, 0);
  if (!three.ok) throw new Error("3% sample inputs must calculate");
  return [
    reading("this", "This result", run.periods),
    reading("three", "Sample inputs with 3% growth", three.run.periods),
    reading("baseline", "RUN-2291 · sample baseline (Demo fixture)", BASELINE),
  ];
}
