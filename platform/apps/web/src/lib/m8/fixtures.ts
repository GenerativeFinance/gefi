/**
 * M8 shared demo fixture graph (DESIGN-00 / DESIGN-02).
 *
 * One fictional organization and project used by every M8 workspace screen.
 * All records are demo data; every run here is a simulated, client-side calculation.
 * Totals shown in the UI must be derived from these records, never typed in separately.
 */

// ---------- Status dimensions: deliberately separate types ----------
export type LifecycleStatus = "draft" | "validated" | "approved" | "deployed" | "paused" | "retired";
export type ReviewStatus =
  | "not_requested"
  | "in_review"
  | "changes_requested"
  | "approved_with_conditions"
  | "approved"
  | "rejected";
export type RuntimeStatus =
  | "queued"
  | "preparing"
  | "running"
  | "stalled"
  | "retrying"
  | "canceled"
  | "failed"
  | "completed";
export type Verification =
  | { kind: "not_requested" | "unsupported" | "not_integrated" }
  | { kind: "pending" }
  | { kind: "failed"; reason: string }
  | { kind: "simulated_pass"; fixtureId: string }
  | { kind: "verified"; statementId: string; artifactRefs: string[]; verifierVersion: string; at: string };

export type DataProvenance = "demo_fixture" | "connected" | "stale" | "unavailable";
export type ComputeMode = "simulated" | "backend_job" | "local_runtime";
export type FinancialEnvironment = "research" | "paper" | "live_unavailable";
export type ModelClass = "deterministic" | "predictive" | "generative" | "grounded_narrative";

// ---------- Organization / project ----------
export const ORG = { id: "ORG-01", name: "Northwind Analytics (demo)" } as const;
export const PROJECT = { id: "PRJ-014", name: "Atlas Runway Plan", owner: "Ana Ribeiro" } as const;

// ---------- Assumption set ASM-0007 v4 ----------
export type Assumption = {
  id: string;
  name: string;
  value: number;
  unit: "USD" | "USD/month" | "%/month" | "% of revenue";
  source: string;
  owner: string;
};

export const ASM_0007_V4: Assumption[] = [
  { id: "A-01", name: "Opening cash (Dec 31, 2026)", value: 5_400_000, unit: "USD", source: "Bank statement Nov 2026", owner: "Priya Nair" },
  { id: "A-02", name: "Revenue, first month", value: 180_000, unit: "USD/month", source: "Billing export Nov 2026", owner: "Priya Nair" },
  { id: "A-03", name: "Revenue growth", value: 0.06, unit: "%/month", source: "Board plan Nov 2026", owner: "Ana Ribeiro" },
  { id: "A-04", name: "Gross margin", value: 0.72, unit: "% of revenue", source: "FY2026 management accounts", owner: "Priya Nair" },
  { id: "A-05", name: "Operating expenses, first month", value: 400_000, unit: "USD/month", source: "Budget v3", owner: "Ana Ribeiro" },
  { id: "A-06", name: "Opex growth", value: 0.01, unit: "%/month", source: "Hiring plan", owner: "Ana Ribeiro" },
];

export const HORIZON_MONTHS = 24; // Jan 2027 – Dec 2028

// ---------- Deterministic cash-flow / runway graph (MDL-0007 v1.3) ----------
export type Period = {
  month: number; // 1 = Jan 2027
  label: string;
  revenue: number; // D-01
  grossProfit: number; // D-02
  opex: number; // D-03
  netCashFlow: number; // D-04
  cash: number; // D-05
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function periodLabel(month: number): string {
  return `${MONTHS[(month - 1) % 12]} ${2027 + Math.floor((month - 1) / 12)}`;
}

export function runCashFlow(assumptions: Assumption[], overrides: Record<string, number> = {}, horizon = HORIZON_MONTHS): Period[] {
  const v = (id: string) => overrides[id] ?? assumptions.find((a) => a.id === id)?.value ?? NaN;
  const out: Period[] = [];
  let cash = v("A-01");
  for (let m = 1; m <= horizon; m++) {
    const revenue = v("A-02") * (1 + v("A-03")) ** (m - 1);
    const grossProfit = revenue * v("A-04");
    const opex = v("A-05") * (1 + v("A-06")) ** (m - 1);
    const netCashFlow = grossProfit - opex;
    cash += netCashFlow;
    out.push({ month: m, label: periodLabel(m), revenue, grossProfit, opex, netCashFlow, cash });
  }
  return out;
}

/** O-02: full months before the first month-end below zero; null means never negative inside the horizon ("24+"). */
export function runwayMonths(periods: Period[]): number | null {
  const firstNegative = periods.find((p) => p.cash < 0);
  return firstNegative ? firstNegative.month - 1 : null;
}

/** C-01 reconciliation: closing cash = opening cash + Σ net cash flow. */
export function reconciles(periods: Period[], openingCash: number): boolean {
  const sum = periods.reduce((s, p) => s + p.netCashFlow, 0);
  return Math.abs(openingCash + sum - periods[periods.length - 1].cash) < 0.5;
}

export const RUNS = {
  "RUN-2291": { scenario: "Baseline", overrides: {}, compute: "simulated" as ComputeMode },
  "RUN-2292": { scenario: "Downside (user-defined)", overrides: { "A-03": 0.02 }, compute: "simulated" as ComputeMode },
} as const;

export const BASELINE = runCashFlow(ASM_0007_V4, RUNS["RUN-2291"].overrides);
export const DOWNSIDE = runCashFlow(ASM_0007_V4, RUNS["RUN-2292"].overrides);

// ---------- ML branch identities (values are demo evaluation records) ----------
export const EVAL_0440 = {
  model: "MDL-0012 v0.5",
  auc: 0.781,
  ci95: [0.769, 0.793] as const,
  n: 12_480,
  defaults: 1_323,
  baselineAuc: 0.742,
  test: "Jan–Jun 2025 (out-of-time)",
  verification: { kind: "not_integrated" } as Verification,
};

// ---------- Paper portfolio PF-01 ----------
export const PF_01 = {
  cash: 12_750,
  netDeposits: 102_000,
  income: 13.5,
  holdings: [
    { symbol: "VTI", qty: 90, price: 292.8, cost: 270.1, target: 0.25 },
    { symbol: "MSFT", qty: 40, price: 430.1, cost: 402.5, target: 0.15 },
    { symbol: "AAPL", qty: 70, price: 231.4, cost: 212.0, target: 0.15 },
    { symbol: "NVDA", qty: 95, price: 141.2, cost: 118.3, target: 0.1 },
    { symbol: "BND", qty: 160, price: 73.1, cost: 74.4, target: 0.2 },
    { symbol: "GOOGL", qty: 60, price: 176.5, cost: 181.2, target: 0.1 },
  ],
};

export function portfolioValue(p = PF_01) {
  const holdings = p.holdings.reduce((s, h) => s + h.qty * h.price, 0);
  const unrealised = p.holdings.reduce((s, h) => s + h.qty * (h.price - h.cost), 0);
  return { holdings, total: holdings + p.cash, unrealised };
}

// ---------- Formatting helpers ----------
/**
 * Display money for a place that already names the currency ("USD {usd(x)}", a "(USD)" column).
 * Negative values use a true minus sign (U+2212), never a hyphen, so "USD −1,446,713" reads the
 * same in every workspace module (#96). A value that rounds to zero is "0", not "−0".
 */
export const usd = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace(/^-(?=.*[1-9])/, "\u2212").replace(/^-/, "");
