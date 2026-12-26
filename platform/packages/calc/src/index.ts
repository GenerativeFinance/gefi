import { randomUUID } from "node:crypto";
import type { CalculationRequest, CalculationResult } from "@gefi/schemas";
export * from "./cash-flow.js";
export * from "./runway.js";
export * from "./working-capital.js";
export * from "./example-runway.js";

export type AssumptionMap = Record<string, number>;

/**
 * A required legacy-runway input is missing, or an input is present but not a finite number.
 * The engine refuses rather than substituting a plausible value (#65).
 */
export class CalculationInputError extends Error {
  constructor(
    readonly code: "missing_required_assumption" | "non_numeric_assumption" | "negative_assumption"
      | "assumption_out_of_domain" | "calculation_out_of_range",
    readonly key: string,
  ) {
    super(`${code}: ${key}`);
    this.name = "CalculationInputError";
  }
}

type Assumptions = CalculationRequest["assumptions"];

function read(assumptions: Assumptions, key: string): number | undefined {
  const hit = assumptions.find((a) => a.key === key);
  if (!hit) return undefined;
  if (typeof hit.value !== "number" || !Number.isFinite(hit.value)) {
    throw new CalculationInputError("non_numeric_assumption", key);
  }
  return hit.value;
}

function required(assumptions: Assumptions, key: string): number {
  const value = read(assumptions, key);
  if (value === undefined) throw new CalculationInputError("missing_required_assumption", key);
  return value;
}

/** Optional inputs default to zero (no revenue, no growth), never to a plausible sample value. */
function optional(assumptions: Assumptions, key: string, warnings: string[]): number {
  const value = read(assumptions, key);
  if (value !== undefined) return value;
  warnings.push(`assumption ${key} not supplied; 0 used`);
  return 0;
}

function finiteResult(value: number, key: string): number {
  if (!Number.isFinite(value)) throw new CalculationInputError("calculation_out_of_range", key);
  return value;
}

/**
 * Deterministic TypeScript calculation engine for Phase 1 product UX.
 * Complex forecasting / Monte Carlo move to the Python quant service in Phase 2.
 */
export function runRunwayCalculation(req: CalculationRequest): CalculationResult {
  const warnings: string[] = [];
  const cash = required(req.assumptions, "cash_on_hand");
  const monthlyBurn = required(req.assumptions, "monthly_burn");
  if (cash < 0) throw new CalculationInputError("negative_assumption", "cash_on_hand");
  if (monthlyBurn < 0) throw new CalculationInputError("negative_assumption", "monthly_burn");
  const monthlyRevenue = optional(req.assumptions, "monthly_revenue", warnings);
  const growthRate = optional(req.assumptions, "revenue_growth_mom", warnings);
  if (monthlyRevenue < 0) throw new CalculationInputError("negative_assumption", "monthly_revenue");
  if (growthRate < -1) throw new CalculationInputError("assumption_out_of_domain", "revenue_growth_mom");
  if (monthlyBurn === 0) warnings.push("monthly_burn is 0");
  const netBurn = monthlyBurn - monthlyRevenue;
  const runwayMonths = netBurn > 0 ? finiteResult(cash / netBurn, "runway_months") : -1;
  if (runwayMonths === -1) warnings.push("runway_months is unbounded under flat net burn");

  const series: { period: string; values: Record<string, number> }[] = [];
  let rev = monthlyRevenue;
  let balance = cash;
  let firstZeroCashPeriod: number | null = cash === 0 ? 0 : null;
  for (let m = 1; m <= 24; m++) {
    finiteResult(rev, "revenue");
    balance = finiteResult(balance - monthlyBurn + rev, "cash");
    if (firstZeroCashPeriod === null && balance <= 0) firstZeroCashPeriod = m;
    series.push({
      period: `M${m}`,
      values: {
        cash: Math.round(balance),
        revenue: Math.round(rev),
        burn: monthlyBurn,
      },
    });
    rev *= 1 + growthRate;
  }

  return {
    calculationId: randomUUID(),
    modelId: req.modelId,
    scenarioId: req.scenarioId,
    version: 1,
    metrics: {
      runway_months: runwayMonths < 1e21 ? Math.round(runwayMonths * 10) / 10 : runwayMonths,
      net_monthly_burn: Math.round(netBurn),
      cash_on_hand: cash,
      break_even_month: series.findIndex((s) => s.values.cash >= cash && s.values.revenue >= monthlyBurn) + 1 || -1,
    },
    runway: {
      staticEstimate: netBurn > 0
        ? { status: "finite", months: runwayMonths }
        : { status: "unbounded", months: null },
      zeroCashCrossing: firstZeroCashPeriod === null
        ? { status: "not_reached", period: null }
        : { status: "reached", period: firstZeroCashPeriod },
      horizonMonths: 24,
      projectionBasis: "deterministic_base_receipt_first_period",
    },
    series,
    warnings,
    engine: "typescript",
    createdAt: new Date().toISOString(),
  };
}

export function runSensitivityTable(
  req: CalculationRequest,
  paramKey: string,
  deltas: number[],
): CalculationResult {
  const base = required(req.assumptions, paramKey);
  const rows: Record<string, number> = {};
  const warnings: string[] = [];
  for (const d of deltas) {
    const cloned: CalculationRequest = {
      ...req,
      assumptions: req.assumptions.map((a) =>
        a.key === paramKey ? { ...a, value: base * (1 + d) } : a,
      ),
    };
    const result = runRunwayCalculation(cloned);
    const key = `delta_${Math.round(d * 100)}pct`;
    rows[key] = result.metrics.runway_months;
    if (rows[key] === -1) warnings.push(`${key}: runway_months is unbounded under flat net burn`);
  }
  return {
    calculationId: randomUUID(),
    modelId: req.modelId,
    scenarioId: req.scenarioId,
    version: 1,
    metrics: rows,
    warnings,
    engine: "typescript",
    createdAt: new Date().toISOString(),
  };
}

export function validateModelAssumptions(req: CalculationRequest): string[] {
  const warnings: string[] = [];
  const required = ["cash_on_hand", "monthly_burn"];
  for (const key of required) {
    if (!req.assumptions.some((a) => a.key === key)) {
      warnings.push(`missing required assumption: ${key}`);
    }
  }
  const burn = req.assumptions.find((a) => a.key === "monthly_burn")?.value;
  if (typeof burn === "number" && burn < 0) warnings.push("monthly_burn cannot be negative");
  return warnings;
}
