/**
 * Declared metric display for the shared component sheet (#96).
 *
 * Every figure the connected example shows is pinned to a spec: what it represents, its unit,
 * its period, its display precision and the result it comes from. Rates are stored as canonical
 * fractions (0.06) and shown as percentages (6.00%). Rounding happens only when a value is
 * displayed; the calculation always uses the stored value.
 */
import { ASM_0007_V4, HORIZON_MONTHS, periodLabel, runCashFlow, runwayMonths, type Period } from "./fixtures.ts";
import { parsePercent, percentText } from "./model-workspace.ts";

export const SOURCE_RUN = "RUN-2291";
export const SOURCE_LABEL = "RUN-2291 inputs · ASM-0007 v4 · MDL-0007 v1.3 · simulated in this browser";

export type MetricSpec = Readonly<{
  id: string;
  label: string;
  represents: string;
  unit: string;
  period: string;
  precision: string;
}>;

const HORIZON = `${periodLabel(1)} – ${periodLabel(HORIZON_MONTHS)}`;

export const METRIC_SPECS: Record<"closing" | "runway" | "low", MetricSpec> = {
  closing: {
    id: "O-01",
    label: "Closing cash",
    represents: "Cash balance at the end of the last month",
    unit: "USD",
    period: `End of ${periodLabel(HORIZON_MONTHS)}`,
    precision: "Whole dollars; rounded half away from zero for display only",
  },
  runway: {
    id: "O-02",
    label: "Runway",
    represents: "Months before cash first goes below zero",
    unit: "months",
    period: HORIZON,
    precision: `Whole months; "${HORIZON_MONTHS}+" when cash never goes below zero in the horizon`,
  },
  low: {
    id: "O-03",
    label: "Lowest cash",
    represents: "Lowest month-end cash balance and the month it occurs",
    unit: "USD",
    period: HORIZON,
    precision: "Whole dollars; rounded half away from zero for display only",
  },
};

/** The three rate inputs of the cash graph, as stored. */
export const RATE_INPUTS = ASM_0007_V4.filter((a) => a.unit.startsWith("%"));

/** 0.06 → "6.00%". Display rounding is to `decimals` places of percentage points. */
export function rateText(fraction: number, decimals = 2): string {
  if (!Number.isFinite(fraction)) throw new Error(`Not a finite rate: ${fraction}`);
  return `${Number(percentText(fraction)).toFixed(decimals)}%`;
}

export function rateWithUnit(fraction: number, unit: string): string {
  return unit === "%/month" ? `${rateText(fraction)} per month` : unit === "% of revenue" ? `${rateText(fraction)} of revenue` : rateText(fraction);
}

/**
 * What an engineer inspects: the canonical fraction as stored, its percentage points, and the
 * nearest binary double the calculation actually uses (0.03 is not exactly representable).
 */
export function exactRepresentation(fraction: number) {
  return {
    stored: String(fraction),
    percentagePoints: percentText(fraction),
    binary64: fraction.toPrecision(17),
    json: JSON.stringify({ id: "A-03", value: fraction, unit: "%/month" }),
  };
}

/** Locale-aware money that keeps the sign and names the currency: "USD 1,196,313", "−USD 258,662". */
export function moneyText(amount: number, locale = "en-US", currency = "USD"): string {
  if (!Number.isFinite(amount)) throw new Error(`Not a finite amount: ${amount}`);
  const rounded = Math.sign(amount) * Math.round(Math.abs(amount));
  const text = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(Math.abs(rounded));
  return `${rounded < 0 ? "−" : ""}${text.replace(/ /g, " ")}`;
}

/** For a column whose heading names the currency: "1,196,313", "−258,662". Same rounding as moneyText. */
export function amountText(amount: number, locale = "en-US"): string {
  if (!Number.isFinite(amount)) throw new Error(`Not a finite amount: ${amount}`);
  const rounded = Math.round(Math.abs(amount));
  return `${amount < 0 && rounded > 0 ? "−" : ""}${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(rounded)}`;
}

export type GrowthEntry = { ok: true; fraction: number } | { ok: false; error: string };

/** The analyst types percentage points ("3"); the fraction is derived exactly (0.03). */
export function parseGrowth(text: string): GrowthEntry {
  if (!text.trim()) return { ok: false, error: "Enter monthly revenue growth as a percentage, such as 3." };
  const fraction = parsePercent(text);
  if (!Number.isFinite(fraction)) return { ok: false, error: "Enter a number of percent, such as 3 or 2.5. Letters and commas are not accepted." };
  if (fraction <= -1 || fraction > 1) return { ok: false, error: "Enter a monthly growth above −100% and at most 100%." };
  return { ok: true, fraction: fraction === 0 ? 0 : fraction };
}

export type ResultRow = Readonly<{ month: number; label: string; net: number; cash: number }>;

/** One result object feeds the metric cards, the chart and the table, so they cannot disagree. */
export function connectedResult(growth: number) {
  const periods: Period[] = runCashFlow(ASM_0007_V4, { "A-03": growth });
  const rows: ResultRow[] = periods.map((p) => ({ month: p.month, label: p.label, net: p.netCashFlow, cash: p.cash }));
  const runway = runwayMonths(periods);
  const low = rows.reduce((m, r) => (r.cash < m.cash ? r : m), rows[0]);
  const closing = rows[rows.length - 1];
  return {
    growth,
    rows,
    closing: moneyText(closing.cash),
    runway: runway === null ? `${HORIZON_MONTHS}+ months` : `${runway} months`,
    belowZero: rows.find((r) => r.cash < 0)?.label ?? null,
    low: `${moneyText(low.cash)} in ${low.label}`,
  };
}

/** Chart geometry for the same rows: one bar per month, zero baseline included. */
export function chartBars(rows: readonly ResultRow[], width = 720, height = 220, pad = 8) {
  const values = rows.map((r) => r.cash);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const y = (v: number) => pad + ((max - v) / span) * (height - 2 * pad);
  const step = width / rows.length;
  return {
    zeroY: y(0),
    bars: rows.map((r, i) => {
      const top = Math.min(y(r.cash), y(0));
      return { label: r.label, value: r.cash, x: i * step + step * 0.15, width: step * 0.7, y: top, height: Math.max(1, Math.abs(y(r.cash) - y(0))), negative: r.cash < 0 };
    }),
  };
}

export type MetricState = "measured" | "zero" | "missing" | "stale" | "failed" | "restricted";

/** How each state reads. Zero is a measured value; the others never show 0 or a bare unit. */
export const METRIC_STATES: ReadonlyArray<{ state: MetricState; label: string; value: string; note: string; tone: "" | "ok" | "wa" | "bad" | "ol" }> = [
  { state: "measured", label: "Measured", value: "USD 1,196,313", note: `Closing cash, ${periodLabel(HORIZON_MONTHS)} · ${SOURCE_RUN} · simulated`, tone: "ok" },
  { state: "zero", label: "Zero", value: "USD 0", note: "Measured as exactly zero: collected sponsorship, FND-0003. Not missing.", tone: "" },
  { state: "missing", label: "Missing", value: "—", note: "Not in this result: RUN-2291 records no tax line.", tone: "ol" },
  { state: "stale", label: "Stale", value: "USD 1,196,313", note: "From ASM-0007 v4. v5 changed A-05 since; recalculate before relying on it.", tone: "wa" },
  { state: "failed", label: "Failed", value: "—", note: "The calculation stopped: A-02 is blank. Nothing was computed.", tone: "bad" },
  { state: "restricted", label: "Restricted", value: "Withheld", note: "You can see that this metric exists, not its value. Ask the project owner for access.", tone: "ol" },
];
