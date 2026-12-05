import { describe, expect, it } from "vitest";
import { CalculationInputError, runRunwayCalculation, runSensitivityTable } from "./index.js";
import legacyStates from "../../../ci/fixtures/legacy-runway-states.json";

// #65: the legacy demo runway engine must not substitute plausible sample values. Before this change,
// a missing cash_on_hand silently became 1,000,000, monthly_revenue 20,000 and growth 3%, and a
// non-numeric value fell back to the same samples. Expected values below are derived by hand.
const ids = {
  modelId: "11111111-1111-1111-1111-111111111111",
  scenarioId: "22222222-2222-2222-2222-222222222222",
};
const a = (key: string, value: unknown) => ({ key, value, unit: "currency" }) as never;

function rejects(assumptions: unknown[], code: string, key: string) {
  try {
    runRunwayCalculation({ ...ids, assumptions } as never);
  } catch (error) {
    expect(error).toBeInstanceOf(CalculationInputError);
    expect(error).toMatchObject({ code, key });
    return;
  }
  throw new Error(`expected ${code}:${key}`);
}

describe("legacy runway inputs are explicit", () => {
  it.each(legacyStates)("publishes the shared runway states for $case", ({ assumptions, expected, displayedCashFirstFour }) => {
    const result = runRunwayCalculation({
      ...ids,
      assumptions: assumptions.map(assumption => ({
        ...assumption,
        unit: assumption.unit === "percentage" ? "percentage" : "currency",
      })),
    });
    expect(result.runway).toEqual(expected);
    expect(result.series?.slice(0, 4).map(period => period.values.cash)).toEqual(displayedCashFirstFour);
  });

  it("refuses missing required inputs instead of using sample values", () => {
    rejects([a("monthly_burn", 50_000)], "missing_required_assumption", "cash_on_hand");
    rejects([a("cash_on_hand", 600_000)], "missing_required_assumption", "monthly_burn");
  });

  it("refuses non-numeric and non-finite values instead of falling back", () => {
    for (const value of ["20000", null, Number.NaN, Number.POSITIVE_INFINITY]) {
      rejects([a("cash_on_hand", 600_000), a("monthly_burn", 50_000), a("monthly_revenue", value)],
        "non_numeric_assumption", "monthly_revenue");
    }
  });

  it("refuses a negative burn", () => {
    rejects([a("cash_on_hand", 600_000), a("monthly_burn", -1)], "negative_assumption", "monthly_burn");
  });

  it("reserves the unbounded code for flat nonpositive net burn", () => {
    const cash = a("cash_on_hand", 1);
    const burn = a("monthly_burn", 1);
    rejects([a("cash_on_hand", -1), burn], "negative_assumption", "cash_on_hand");
    rejects([cash, burn, a("monthly_revenue", -1)], "negative_assumption", "monthly_revenue");
    rejects([cash, burn, a("revenue_growth_mom", -1.01)], "assumption_out_of_domain", "revenue_growth_mom");
    rejects([a("cash_on_hand", 1e308), a("monthly_burn", 1e-308)], "calculation_out_of_range", "runway_months");
    rejects([cash, burn, a("monthly_revenue", 1e308)], "calculation_out_of_range", "cash");

    const unbounded = runRunwayCalculation({ ...ids, assumptions: [cash, burn, a("monthly_revenue", 1)] });
    expect(unbounded.metrics.runway_months).toBe(-1);
    expect(unbounded.warnings).toContain("runway_months is unbounded under flat net burn");

    const largeFinite = runRunwayCalculation({ ...ids, assumptions: [a("cash_on_hand", 1e308), burn] });
    expect(largeFinite.metrics.runway_months).toBe(1e308);
  });

  it("treats omitted revenue and growth as zero and says so", () => {
    // cash 600,000, burn 50,000, revenue 0 => runway 600,000 / 50,000 = 12 months
    // (the old 20,000 sample revenue gave 600,000 / 30,000 = 20). With no revenue, the balance
    // after month m is 600,000 - 50,000 m, so M24 = -600,000 and M12 = 0.
    const result = runRunwayCalculation({ ...ids, assumptions: [a("cash_on_hand", 600_000), a("monthly_burn", 50_000)] } as never);
    expect(result.metrics.runway_months).toBe(12);
    expect(result.metrics.net_monthly_burn).toBe(50_000);
    expect(result.series?.[11].values).toEqual({ cash: 0, revenue: 0, burn: 50_000 });
    expect(result.series?.[23].values.cash).toBe(-600_000);
    expect(result.warnings).toEqual([
      "assumption monthly_revenue not supplied; 0 used",
      "assumption revenue_growth_mom not supplied; 0 used",
    ]);
  });

  it("posts base revenue before the first growth step in the TypeScript demo", () => {
    const result = runRunwayCalculation({ ...ids, assumptions: [
      a("cash_on_hand", 100), a("monthly_burn", 20), a("monthly_revenue", 10), a("revenue_growth_mom", -1),
    ] });
    expect(result.metrics.runway_months).toBe(10);
    expect(result.series?.[0].values).toEqual({ cash: 90, revenue: 10, burn: 20 });
    expect(result.series?.[23].values.cash).toBe(-370);
  });

  it("does not invent a sensitivity base for a missing parameter", () => {
    // Old behaviour: base 0, so every row was the unperturbed runway.
    expect(() => runSensitivityTable({ ...ids, assumptions: [a("cash_on_hand", 600_000), a("monthly_burn", 50_000)] } as never,
      "monthly_revenue", [-0.1, 0.1])).toThrow(CalculationInputError);
    // With a supplied base: revenue 10,000 +/-10% gives net burn 41,000 / 39,000, and
    // 600,000 / 41,000 = 14.63 -> 14.6, 600,000 / 39,000 = 15.38 -> 15.4.
    const table = runSensitivityTable({ ...ids, assumptions: [a("cash_on_hand", 600_000), a("monthly_burn", 50_000), a("monthly_revenue", 10_000)] } as never,
      "monthly_revenue", [-0.1, 0.1]);
    expect(table.metrics).toEqual({ "delta_-10pct": 14.6, delta_10pct: 15.4 });
    const unbounded = runSensitivityTable({ ...ids, assumptions: [a("cash_on_hand", 100), a("monthly_burn", 10), a("monthly_revenue", 5)] },
      "monthly_revenue", [1]);
    expect(unbounded.metrics).toEqual({ delta_100pct: -1 });
    expect(unbounded.warnings).toEqual(["delta_100pct: runway_months is unbounded under flat net burn"]);
  });
});
