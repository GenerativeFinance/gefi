import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkedOutput } from "./valuation-runs.js";

const MODELS = [
  { versionId: "vc-portfolio-1_0_0", tag: "vc-portfolio-1.0.0", rows: "positions" },
  { versionId: "cap-table-1_0_0", tag: "cap-table-1.0.0", rows: "trace" },
  { versionId: "waterfall-1_0_0", tag: "waterfall-1.0.0", rows: "classes" },
  { versionId: "conversion-1_0_0", tag: "conversion-1.0.0", rows: "instruments" },
  { versionId: "follow-on-1_0_0", tag: "follow-on-1.0.0", rows: "comparisons" },
  { versionId: "capital-budgeting-1_0_1", tag: "capital-budgeting-1.0.1", rows: "projects" },
];

describe.each(MODELS)("output rule of $tag (#146, #147, #148, #149, #150, #153)", ({ versionId, tag, rows }) => {
  const { input, output } = JSON.parse(readFileSync(new URL(`../../../services/quant-engine/declarations/${tag}-example.json`, import.meta.url), "utf8"));
  const check = (change: Record<string, unknown> = {}, supplied = input) => checkedOutput(versionId, tag, supplied, { ...output, ...change });

  it("accepts the published example", () => {
    expect(check()).toEqual({ status: "passed", reason: "valuation_output_recorded" });
  });

  it.each([
    ["another model", { model: "GF-M01" }],
    ["another version", { modelVersion: "0.9.0" }],
    ["another currency", { currency: "EUR" }],
    ["another money unit", { minorDigits: 0 }],
    ["a missing row", { [rows]: output[rows].slice(1) }],
    ["rows in another order", { [rows]: [...output[rows]].reverse() }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(change)).toThrow("valuation_output_identity_mismatch");
  });
});

it.each([
  ["waterfall-1_0_0", "waterfall-1.0.0"],
  ["conversion-1_0_0", "conversion-1.0.0"],
])("%s refuses an unresolved clause", (versionId, tag) => {
  const { input, output } = JSON.parse(readFileSync(new URL(`../../../services/quant-engine/declarations/${tag}-example.json`, import.meta.url), "utf8"));
  expect(output.unresolvedClauseCount).toBe(0);
  expect(() => checkedOutput(versionId, tag, input, { ...output, unresolvedClauseCount: 1 })).toThrow("valuation_output_identity_mismatch");
});

it("blocks a portfolio that spends money it does not have", () => {
  const { input, output } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/vc-portfolio-1.0.0-example.json", import.meta.url), "utf8"));
  const check = (fundingStatus: unknown) => checkedOutput("vc-portfolio-1_0_0", "vc-portfolio-1.0.0", input, { ...output, fundingStatus });
  expect(check("unfunded")).toEqual({ status: "blocked", reason: "unfunded" });
  expect(() => check(undefined)).toThrow();
});

describe("output rule of fund-performance-1.0.1 (#152)", () => {
  const { input, output } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/fund-performance-1.0.1-example.json", import.meta.url), "utf8"));
  const check = (change: Record<string, unknown> = {}, supplied = input) => checkedOutput("fund-performance-1_0_1", "fund-performance-1.0.1", supplied, { ...output, ...change });
  const reversed = (series: { flows: unknown[] }) => ({ ...series, flows: [...series.flows].reverse() });

  it("accepts the published example, in any order of the payments", () => {
    expect(check()).toEqual({ status: "passed", reason: "valuation_output_recorded" });
    expect(check({}, { ...input, gross: reversed(input.gross), net: reversed(input.net) })).toMatchObject({ status: "passed" });
  });

  it.each([
    ["the version that rounds its rate", { modelVersion: "fund-performance-1.0.0" }],
    ["another currency", { currency: "EUR" }],
    ["another money unit", { minorDigits: 0 }],
    ["another date", { asOfDate: "2026-12-31" }],
    ["a missing payment before fees", { gross: { ...output.gross, sourceFlowIds: output.gross.sourceFlowIds.slice(1) } }],
    ["a missing payment after fees", { net: { ...output.net, sourceFlowIds: output.net.sourceFlowIds.slice(1) } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model", () => {
    expect(() => check({ model: "GF-M33" })).toThrow();
  });
});

it("accepts classes that were sent in another order than their ids", () => {
  const { input, output } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/waterfall-1.0.0-example.json", import.meta.url), "utf8"));
  expect(checkedOutput("waterfall-1_0_0", "waterfall-1.0.0", { ...input, classes: [...input.classes].reverse() }, output)).toMatchObject({ status: "passed" });
});

describe.each([
  { versionId: "portfolio-optimiser-1_0_0", tag: "portfolio-optimiser-1.0.0", found: "optimal", none: ["infeasible"], study: "portfolio-2026-12-03" },
  { versionId: "risk-parity-1_0_1", tag: "risk-parity-1.0.1", found: "computed_provisional", study: "risk-parity-scaled-2026-12-03",
    none: ["infeasible_exact_risk_budgets_under_limits", "infeasible_target_volatility_leverage", "unavailable_zero_target_risk_budget", "unavailable_original_zero_risk",
      "unavailable_zero_risk", "unavailable_singular_covariance"] },
])("output rule of $tag (#115, #182)", ({ versionId, tag, found, none, study }) => {
  const { cases } = JSON.parse(readFileSync(new URL(`../../../services/quant-engine/tests/reference_studies/${study}-observed.json`, import.meta.url), "utf8"));
  const { input, observed } = cases.find((entry: { observed: { computationStatus: string } }) => entry.observed.computationStatus === found);
  const check = (change: Record<string, unknown> = {}) => checkedOutput(versionId, tag, input, { ...observed, ...change });

  it("accepts a recorded result", () => {
    expect(observed.weights.length).toBeGreaterThan(1);
    expect(check()).toEqual({ status: "passed", reason: "valuation_output_recorded" });
  });

  it.each([
    ["another version", { modelVersion: "0.9.0" }],
    ["the other model", { model: tag.startsWith("risk") ? "GF-M02" : "GF-M70" }],
    ["another currency", { currency: "EUR" }],
    ["another money unit", { minorDigits: 0 }],
    ["another period", { period: { ...observed.period, endExclusive: "2030-01-01" } }],
    ["a missing asset", { weights: observed.weights.slice(1) }],
    ["assets in another order", { weights: [...observed.weights].reverse() }],
    ["a result without weights", { weights: null }],
    ["weights beside a reason why there are none", { computationStatus: none[0] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(change)).toThrow("valuation_output_identity_mismatch");
  });

  it("blocks a run without weights, and calls an unfinished search inconclusive", () => {
    for (const computationStatus of none) expect(check({ computationStatus, weights: null })).toEqual({ status: "blocked", reason: computationStatus });
    expect(check({ computationStatus: "solver_failed", weights: null })).toEqual({ status: "inconclusive", reason: "solver_failed" });
    expect(() => check({ computationStatus: "unknown", weights: null })).toThrow();
    const refusal = { model: observed.model, modelVersion: tag, computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY" };
    expect(checkedOutput(versionId, tag, input, refusal)).toEqual({ status: "blocked", reason: "UNSUPPORTED_CAPABILITY" });
    expect(() => checkedOutput(versionId, tag, input, { ...refusal, modelVersion: "0.9.0" })).toThrow();
  });
});

describe("output rule of liquidity-stress-1.0.0 (#120)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/liquidity-2026-12-03-observed.json", import.meta.url), "utf8"));
  const [met, unmet] = ["collateral_haircut", "clustered"].map(id => cases.find((entry: { id: string }) => entry.id === id));
  const check = ({ input, observed }: typeof met, change: Record<string, unknown> = {}) => checkedOutput("liquidity-stress-1_0_0", "liquidity-stress-1.0.0", input, { ...observed, ...change });

  it("passes a run that reached the end, and blocks one that stopped at a payment", () => {
    expect(check(met)).toEqual({ status: "passed", reason: "valuation_output_recorded" });
    expect(check(unmet)).toEqual({ status: "blocked", reason: "truncated_first_unmet_obligation" });
    const refusal = { modelVersion: "liquidity-stress-1.0.0", computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY" };
    expect(checkedOutput("liquidity-stress-1_0_0", "liquidity-stress-1.0.0", met.input, refusal)).toEqual({ status: "blocked", reason: "UNSUPPORTED_CAPABILITY" });
  });

  it.each([
    ["another version", met, { modelVersion: "liquidity-stress-1.1.0" }],
    ["another currency", met, { currency: "EUR" }],
    ["another money unit", met, { minorDigits: 0 }],
    ["another stress", met, { scenario: { ...met.observed.scenario, outflowMultiplier: "9" } }],
    ["another order of settlement", met, { settlementOrder: "outflows_before_inflows" }],
    ["a missing asset", met, { collateral: [] }],
    ["a missing day", met, { periods: met.observed.periods.slice(0, -1) }],
    ["a later start", met, { periods: [{ date: "2024-02-29" }, ...met.observed.periods.slice(1)] }],
    ["a wrong number of days", met, { daysCovered: 1 }],
    ["an unmet payment that reads as complete", unmet, { computationStatus: "computed_provisional" }],
    ["a stop without its payment", unmet, { firstUnmetObligation: null }],
    ["a stop on another day", unmet, { firstUnmetObligation: { ...unmet.observed.firstUnmetObligation, date: "2024-03-02" } }],
  ])("refuses %s", (_label, entry, change) => {
    expect(() => check(entry, change)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of fixed-income-arb-1.0.1 (#172)", () => {
  const { input, output } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/fixed-income-arb-1.0.1-example.json", import.meta.url), "utf8"));
  const check = (change: Record<string, unknown> = {}) => checkedOutput("fixed-income-arb-1_0_1", "fixed-income-arb-1.0.1", input, { ...output, ...change });
  const [first, ...others] = output.paths;

  it("passes a complete result, also when the spread does not close, and blocks one that asks for a proof", () => {
    expect(check()).toEqual({ status: "passed", reason: "valuation_output_recorded" });
    expect(output.paths.map((path: { convergence: string }) => path.convergence)).toContain("non_convergence_widened");
    const refusal = { modelVersion: "fixed-income-arb-1.0.1", computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY" };
    expect(checkedOutput("fixed-income-arb-1_0_1", "fixed-income-arb-1.0.1", input, refusal)).toEqual({ status: "blocked", reason: "UNSUPPORTED_CAPABILITY" });
    expect(() => checkedOutput("fixed-income-arb-1_0_1", "fixed-income-arb-1.0.1", input, { ...refusal, modelVersion: "fixed-income-arb-1.0.0" })).toThrow();
  });

  it.each([
    ["the version with the label fault", { modelVersion: "fixed-income-arb-1.0.0" }],
    ["the two bonds in each other's place", { legs: { long: output.legs.short, short: output.legs.long } }],
    ["another target", { targetSpreadBps: 3 }],
    ["a missing path", { paths: others }],
    ["paths in another order", { paths: [...others, first] }],
    ["a missing date", { paths: [{ ...first, marks: first.marks.slice(1) }, ...others] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model and an unknown status", () => {
    expect(() => check({ model: "GF-M61" })).toThrow();
    expect(() => check({ computationStatus: "computed" })).toThrow();
  });
});
