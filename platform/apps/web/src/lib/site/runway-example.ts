import { ASM_0007_V4, HORIZON_MONTHS, periodLabel, reconciles, runCashFlow, runwayMonths, type Period } from "../m8/fixtures.ts";

/**
 * The public runway example (Atlas Runway Plan, fictional) and the consistency checks the
 * site publishes for it (#328). Every number the landing page, catalogue and model page
 * show about the example comes from here, and the "n/n" badge counts checks that were
 * actually evaluated on these three sample runs: it says nothing about a visitor's own run.
 */
export const EXAMPLE_NAME = "Atlas Runway Plan";
export const EXAMPLE_SCOPE = "the three Atlas sample runs";

export const SCENARIOS = [
  { key: "baseline", label: "Baseline", growth: 0.06, overrides: {} },
  { key: "downside", label: "Downside", growth: 0.02, overrides: { "A-03": 0.02 } },
  { key: "upside", label: "Upside", growth: 0.08, overrides: { "A-03": 0.08 } },
] as const;
export type ScenarioKey = (typeof SCENARIOS)[number]["key"];

const inputs = (overrides: Record<string, number>) =>
  Object.fromEntries(ASM_0007_V4.map((a) => [a.id, overrides[a.id] ?? a.value]));

export const RUNS = SCENARIOS.map((s) => {
  const periods = runCashFlow(ASM_0007_V4, s.overrides);
  const runway = runwayMonths(periods);
  const firstNegative = periods.find((p) => p.cash < 0);
  const low = periods.reduce((m, p) => (p.cash < m.cash ? p : m), periods[0]);
  return { ...s, inputs: inputs(s.overrides), periods, runway, firstNegative, low, closing: periods[periods.length - 1] };
});

export const runFor = (key: ScenarioKey) => RUNS.find((r) => r.key === key)!;

/** "24+ mo" when cash stays non-negative through the horizon. */
export const runwayText = (runway: number | null) => (runway === null ? `${HORIZON_MONTHS}+ mo` : `${runway} mo`);

export const money = (n: number) => (n < 0 ? "−" : "") + "$" + Math.round(Math.abs(n)).toLocaleString("en-US");
export const plain = (n: number) => (n < 0 ? "−" : "") + Math.round(Math.abs(n)).toLocaleString("en-US");
export const pct = (rate: number) => `${+(rate * 100).toFixed(2)}%`;

const AMOUNT = (v: number) => v >= 0 && v <= 1e12;
const RATE = (v: number) => v > -1 && v <= 1;
const RANGES: Record<string, (v: number) => boolean> = {
  "A-01": AMOUNT, "A-02": AMOUNT, "A-03": RATE, "A-04": (v) => v >= 0 && v <= 1, "A-05": AMOUNT, "A-06": RATE,
};

type Run = (typeof RUNS)[number];
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

export const CHECKS: ReadonlyArray<{ id: string; label: string; test: (run: Run) => boolean }> = [
  { id: "inputs", label: "All six inputs present, finite and in range",
    test: (r) => ASM_0007_V4.every((a) => Number.isFinite(r.inputs[a.id]) && RANGES[a.id](r.inputs[a.id])) },
  { id: "horizon", label: `${HORIZON_MONTHS} consecutive months, ${periodLabel(1)} to ${periodLabel(HORIZON_MONTHS)}`,
    test: (r) => r.periods.length === HORIZON_MONTHS && r.periods.every((p, i) => p.month === i + 1 && p.label === periodLabel(i + 1)) },
  { id: "net", label: "Each month’s net cash flow = gross profit − operating expenses",
    test: (r) => r.periods.every((p) => near(p.netCashFlow, p.grossProfit - p.opex)) },
  { id: "roll", label: "Each month’s cash = previous month’s cash + net cash flow",
    test: (r) => r.periods.every((p, i) => near(p.cash, (i ? r.periods[i - 1].cash : r.inputs["A-01"]) + p.netCashFlow)) },
  { id: "reconciles", label: "Closing cash = opening cash + the sum of all 24 net cash flows",
    test: (r) => reconciles(r.periods, r.inputs["A-01"]) },
  { id: "runway", label: "Runway = the last month before cash first goes below zero",
    test: (r) => r.runway === (r.firstNegative ? r.firstNegative.month - 1 : null) && r.periods.slice(0, r.runway ?? HORIZON_MONTHS).every((p) => p.cash >= 0) },
];

export function checkResults() {
  return CHECKS.map((c) => ({ id: c.id, label: c.label, passed: RUNS.every((r) => c.test(r)) }));
}

export function checkSummary() {
  const results = checkResults();
  const passed = results.filter((r) => r.passed).length;
  return { passed, total: results.length, text: `${passed}/${results.length}` };
}

/** Rows for the accessible monthly table: one per month, one value per scenario. */
export function monthlyRows(): Array<{ label: string; cash: Record<ScenarioKey, number> }> {
  return RUNS[0].periods.map((p: Period, i) => ({
    label: p.label,
    cash: Object.fromEntries(RUNS.map((r) => [r.key, r.periods[i].cash])) as Record<ScenarioKey, number>,
  }));
}
