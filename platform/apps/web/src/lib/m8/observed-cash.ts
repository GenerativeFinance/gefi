import report from "../../../../../packages/calc/fixtures/cash-flow-observed.json" with { type: "json" };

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
