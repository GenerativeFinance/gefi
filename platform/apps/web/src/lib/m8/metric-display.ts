/**
 * Shared metric display contract (#96).
 *
 * Every displayed metric is pinned to a declared representation, unit or
 * currency, period, display precision and source result. Formatting only
 * rounds for display: the stored value is kept and can be inspected exactly,
 * and the rounding is described separately from the calculation.
 */
import type { Assumption, Period } from "./fixtures.ts";

export type Representation = "fraction" | "money" | "months";

export type MetricSpec = Readonly<{
  id: string;
  label: string;
  representation: Representation;
  /** Currency code for money; a plain unit phrase for the others (e.g. "per month", "of revenue"). */
  unit: string;
  /** The period the value describes, e.g. "Dec 2028" or "monthly, Jan 2027–Dec 2028". */
  period: string;
  /** Decimal places shown. For fractions this counts places of the percentage. */
  precision: number;
  /** The run, assumption set or dataset the value comes from. */
  source: string;
}>;

export type Reading =
  | { state: "measured"; value: number }
  | { state: "stale"; value: number; reason: string }
  | { state: "missing"; reason: string }
  | { state: "failed"; reason: string }
  | { state: "restricted"; reason: string };

export type MetricState = "measured" | "zero" | "stale" | "missing" | "failed" | "restricted";

export type MetricDisplay = Readonly<{
  state: MetricState;
  /** Visible value text; an em dash when there is no value to show. */
  text: string;
  /** The stored value exactly as recorded, or null when none may be shown. */
  exact: string | null;
  /** How the shown text was rounded; separate from how the value was calculated. */
  rounding: string | null;
  /** Why the value is absent, stale or withheld. */
  reason: string | null;
  /** Unit, period and source in one line for the metric caption. */
  scope: string;
}>;

const MINUS = "−";

/** Locale-aware grouping with an explicit sign; the currency code always leads the number. */
export function formatMoney(value: number, currency: string, precision = 0, locale = "en-US") {
  const rounded = Number(value.toFixed(precision));
  const digits = Math.abs(rounded).toLocaleString(locale, { minimumFractionDigits: precision, maximumFractionDigits: precision });
  return `${rounded < 0 ? MINUS : ""}${currency} ${digits}`;
}

/** A stored fraction (0.06) shown as a percentage with fixed places ("6.00%"). */
export function formatFraction(value: number, precision = 2) {
  const percent = Number((value * 100).toPrecision(12));
  const text = Math.abs(percent).toFixed(precision);
  return `${percent < 0 && Number(text) !== 0 ? MINUS : ""}${text}%`;
}

function valueText(spec: MetricSpec, value: number) {
  if (spec.representation === "money") return formatMoney(value, spec.unit, spec.precision);
  if (spec.representation === "fraction") return `${formatFraction(value, spec.precision)} ${spec.unit}`;
  return `${value.toFixed(spec.precision)} months`;
}

/**
 * Stored rates are exact decimal inputs. Computed money is a double whose last bits differ between
 * JavaScript engines (Node and Chromium disagree after about 15 significant digits on the same run),
 * so it is stated to 12 significant digits, which every engine reproduces.
 */
export function exactText(spec: MetricSpec, value: number) {
  return spec.representation === "money" ? String(Number(value.toPrecision(12))) : JSON.stringify(value);
}

function roundingText(spec: MetricSpec, value: number) {
  const places = spec.precision === 0 ? "whole" : `${spec.precision} decimal places of`;
  if (spec.representation === "fraction")
    return `Shown to ${spec.precision} decimal places of a percent. Calculations use the stored fraction ${JSON.stringify(value)}.`;
  if (spec.representation === "money")
    return `Shown to ${places} ${spec.unit}. Calculations use the unrounded amount, ${exactText(spec, value)} to 12 significant digits.`;
  return `Shown to ${places} months. Stored as ${JSON.stringify(value)}.`;
}

export function scopeLine(spec: MetricSpec) {
  const unit = spec.representation === "money" ? spec.unit : spec.representation === "fraction" ? `% ${spec.unit}` : "months";
  return `${unit} · ${spec.period} · ${spec.source}`;
}

/** One formatter for every view: workspace, review, report and export read the same text from here. */
export function displayMetric(spec: MetricSpec, reading: Reading): MetricDisplay {
  const scope = scopeLine(spec);
  switch (reading.state) {
    case "measured":
    case "stale": {
      const stale = reading.state === "stale";
      return {
        state: stale ? "stale" : reading.value === 0 ? "zero" : "measured",
        text: valueText(spec, reading.value),
        exact: exactText(spec, reading.value),
        rounding: roundingText(spec, reading.value),
        reason: stale ? reading.reason : null,
        scope,
      };
    }
    case "missing":
    case "failed":
    case "restricted":
      // Never 0, NaN or a bare unit in place of a value that is not there or may not be shown.
      return { state: reading.state, text: "—", exact: null, rounding: null, reason: reading.reason, scope };
  }
}

export const STATE_LABEL: Record<MetricState, string> = {
  measured: "Measured",
  zero: "Measured zero",
  stale: "Stale",
  missing: "Missing",
  failed: "Calculation failed",
  restricted: "Restricted",
};

/** Spec for a rate assumption, pinned to the assumption set it was read from. */
export function assumptionSpec(a: Pick<Assumption, "id" | "name" | "unit">, source: string): MetricSpec {
  if (a.unit === "%/month")
    return { id: a.id, label: a.name, representation: "fraction", unit: "per month", period: "monthly, Jan 2027–Dec 2028", precision: 2, source };
  if (a.unit === "% of revenue")
    return { id: a.id, label: a.name, representation: "fraction", unit: "of revenue", period: "every month, Jan 2027–Dec 2028", precision: 2, source };
  return { id: a.id, label: a.name, representation: "money", unit: "USD", period: a.unit === "USD/month" ? "first month, Jan 2027" : "Dec 31, 2026", precision: 0, source };
}

export function closingCashSpec(runId: string, period = "Dec 2028"): MetricSpec {
  return { id: `${runId}-closing`, label: `Closing cash · ${period}`, representation: "money", unit: "USD", period, precision: 0, source: runId };
}

/** Quarter-end closing cash for a chart and its table: both read these rows, so they cannot disagree. */
export function quarterEndCash(periods: readonly Readonly<Period>[], runId: string) {
  return periods
    .filter((p) => p.month % 3 === 0)
    .map((p) => {
      const spec = closingCashSpec(runId, p.label);
      const shown = displayMetric(spec, { state: "measured", value: p.cash });
      return { label: p.label, value: p.cash, text: shown.text };
    });
}
