import report from "../../../../../packages/calc/fixtures/cash-flow-observed.json" with { type: "json" };
import { formatMinor } from "./report-format.ts";

export const cashObservations = report;
export type CashObservation =
  (typeof report.cases)[number]["observedTypeScript"];

export function incompatibleCashObservations(
  before: CashObservation,
  after: CashObservation,
) {
  if (
    before.currency !== after.currency ||
    before.minorDigits !== after.minorDigits
  ) {
    return "Currency or minor-unit precision differs.";
  }
  if (
    before.numericsVersion !== after.numericsVersion ||
    before.method !== after.method
  ) {
    return "Numerical method or version differs.";
  }
  if (
    before.startDate !== after.startDate ||
    before.endExclusive !== after.endExclusive ||
    before.periods.length !== after.periods.length ||
    before.periods.some(
      (period, index) =>
        period.startDate !== after.periods[index].startDate ||
        period.endExclusive !== after.periods[index].endExclusive,
    )
  ) {
    return "The UTC horizons or period boundaries differ.";
  }
  return null;
}

export type FirstBreach =
  | { status: "breached"; date: string; opening: boolean; inflowsMinor: string; outflowsMinor: string; closingMinor: string }
  | { status: "not_reached" }
  | { status: "unavailable" };

/**
 * The recorded cash point at which cash first falls below the threshold. Cash equal to the threshold is not a breach.
 * `unavailable` means the recorded crossing and the recorded points disagree, so neither is repeated.
 */
export function firstBreach(run: CashObservation, thresholdMinor: string): FirstBreach {
  const threshold = BigInt(thresholdMinor);
  const index = run.points.findIndex((point) => BigInt(point.closingMinor) < threshold);
  const { status, date, pointIndex } = run.thresholdCrossing;
  if (status === "not_reached") return index === -1 && date === null && pointIndex === null ? { status } : { status: "unavailable" };
  if (status !== "observed" || index === -1 || pointIndex !== index || run.points[index].date !== date) return { status: "unavailable" };
  const point = run.points[index];
  return { status: "breached", date: point.date, opening: point.kind === "opening",
    inflowsMinor: point.inflowsMinor, outflowsMinor: point.outflowsMinor, closingMinor: point.closingMinor };
}

const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** One sentence for a case. Each point is a day's total, so it names that day's cash in and out and no wider cause. */
export function breachText(run: CashObservation, thresholdMinor: string, breach = firstBreach(run, thresholdMinor)): string {
  const money = (minor: string) => formatMinor(minor, run.minorDigits, run.currency);
  const threshold = money(thresholdMinor);
  if (breach.status === "unavailable") return "The recorded breach date does not match the recorded cash points, so no breach is stated.";
  if (breach.status === "not_reached") return `Cash does not fall below its ${threshold} threshold in the recorded period.`;
  if (breach.opening) return `Opening cash of ${money(breach.closingMinor)} on ${longDate(breach.date)} is already below its ${threshold} threshold.`;
  return `Cash first falls below its ${threshold} threshold on ${longDate(breach.date)}, to ${money(breach.closingMinor)}. ` +
    `That day ${money(breach.inflowsMinor)} came in and ${money(breach.outflowsMinor)} went out.`;
}

/** Baseline and comparison lines, the earlier breach first. The same case chosen twice gives one line. */
export function breachLines(baseline: { id: string; run: CashObservation; thresholdMinor: string }, comparison: typeof baseline) {
  const sides = baseline.id === comparison.id ? [{ role: "Baseline and comparison", ...baseline }]
    : [{ role: "Baseline", ...baseline }, { role: "Comparison", ...comparison }];
  return sides.map(({ role, id, run, thresholdMinor }) => {
    const breach = firstBreach(run, thresholdMinor);
    return { role, id, date: breach.status === "breached" ? breach.date : null, text: breachText(run, thresholdMinor, breach) };
  }).sort((a, b) => (a.date ?? "9999-99-99").localeCompare(b.date ?? "9999-99-99"));
}
