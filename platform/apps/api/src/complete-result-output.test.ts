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

describe("output rule of strategy-joint-lots-1.0.0 (#187)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/strategy-joint-lots-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("strategy-joint-lots-1_0_0", "strategy-joint-lots-1.0.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const { targets, search, riskModel } = recorded("two_assets_and_a_gross_limit").observed;

  it.each([
    ["two_assets_and_a_gross_limit", "passed", "valuation_output_recorded"],
    ["old_signal_freezes_the_position", "passed", "valuation_output_recorded"],
    ["turnover_too_large", "blocked", "NO_FEASIBLE_DECLARED_GRID_POINT"],
    ["too_many_points", "blocked", "JOINT_CANDIDATE_LIMIT"],
    ["no_usable_signal", "blocked", "NO_ELIGIBLE_SIGNAL"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "strategy-nonlinear-costs-1.0.0" }],
    ["another currency", { currency: "EUR" }],
    ["another portfolio value", { navMinor: { numerator: "1", denominator: "1" } }],
    ["another risk table", { riskModel: { ...riskModel, version: "2" } }],
    ["another size limit", { search: { ...search, maxJointCandidates: 5 } }],
    ["a missing asset", { targets: targets.slice(1) }],
    ["another holding", { targets: [{ ...targets[0], currentShares: 5 }, targets[1]] }],
    ["no positions in a computed result", { targets: null }],
    ["positions in a result without a proposal", { computationStatus: "infeasible", reason: "NO_FEASIBLE_DECLARED_GRID_POINT" }],
  ])("refuses %s", (_label, change) => {
    expect(() => check("two_assets_and_a_gross_limit", change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model and an unknown status", () => {
    expect(() => check("two_assets_and_a_gross_limit", { model: "GF-M70" })).toThrow();
    expect(() => check("two_assets_and_a_gross_limit", { computationStatus: "computed_provisional" })).toThrow();
  });
});

describe("output rule of paper-book-execution-1.0.0 (#185)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/paper-book-execution-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("paper-book-execution-1_0_0", "paper-book-execution-1.0.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const { runs } = recorded("buy_in_a_rising_market_at_two_delays").observed;
  const withPlan = (name: string, change: Record<string, unknown>) => ({ runs: [{ ...runs[0], schedules: { ...runs[0].schedules, [name]: { ...runs[0].schedules[name], ...change } } }, runs[1]] });

  it.each([
    ["buy_in_a_rising_market_at_two_delays", "passed", "valuation_output_recorded"],
    ["everything_arrives_too_late", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "execution-sim-1.0.0" }],
    ["another currency", { currency: "EUR" }],
    ["another side", { side: "sell" }],
    ["another order size", { orderQuantity: 11 }],
    ["another period", { horizonBuckets: 5 }],
    ["other position limits", { positionLimits: { openingShares: 0, minimumShares: -20, maximumShares: 21 } }],
    ["delays in another order", { runs: [runs[1], runs[0]] }],
    ["a missing delay", { runs: runs.slice(1) }],
    ["a delay in another unit of time", { runs: [runs[0], { ...runs[1], latencyMs: 1 }] }],
    ["another plan than the supplied one", withPlan("supplied", { schedule: [5, 4, 1, 0] })],
    ["shares that are neither filled nor missing", withPlan("vwap", { unfilledShares: 1 })],
    ["a plan without all its buckets", withPlan("twap", { buckets: [] })],
  ])("refuses %s", (_label, change) => {
    expect(() => check("buy_in_a_rising_market_at_two_delays", change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model and an unknown status", () => {
    expect(() => check("buy_in_a_rising_market_at_two_delays", { model: "GF-M75" })).toThrow();
    expect(() => check("buy_in_a_rising_market_at_two_delays", { computationStatus: "computed" })).toThrow();
  });
});

describe("output rule of pairs-financing-ledger-1.1.0 (#170)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/pairs-financing-110-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("pairs-financing-ledger-1_1_0", "pairs-financing-ledger-1.1.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "sell_the_spread_when_it_is_too_wide", { rows, decisions, summary, formation } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["no_loan_at_the_entry", "passed", "valuation_output_recorded"],
    ["a_price_that_never_moves", "passed", "valuation_output_recorded"],
    ["unit_root_diagnostic", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "pairs-financing-ledger-1.0.0" }],
    ["another currency", { currency: "EUR" }],
    ["another limit for the unit-root test", { formation: { ...formation, declaredCriticalValue: "-3" } }],
    ["a missing bar", { rows: rows.slice(1) }],
    ["bars in another order", { rows: [...rows].reverse() }],
    ["a decision outside the replayed range", { decisions: [{ ...decisions[0], bar: 5 }] }],
    ["a decision that can no longer be filled", { decisions: [{ ...decisions[0], bar: 8 }] }],
    ["the same decision twice", { decisions: [decisions[0], decisions[0]] }],
    ["a control pair that nobody supplied", { falseDiscovery: { controls: [{ id: "other", adfStatistic: null, rejectsUnitRoot: false }], controlRejectionRate: 0 } }],
    ["a trade that is missing", { trades: [] }],
    ["a refused trade that is not counted", { summary: { ...summary, acceptedTrades: 0, refusedTrades: 1 } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model and an unknown status", () => {
    expect(() => check(usual, { model: "GF-M57" })).toThrow();
    expect(() => check(usual, { executionStatus: "executed" })).toThrow();
  });
});

describe("output rule of stat-arb-causal-1.0.0 (#169)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/stat-arb-hand-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("stat-arb-causal-1_0_0", "stat-arb-causal-1.0.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "two_names_that_swing_back", { folds, summary, separation } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["no_loan_for_the_sold_name", "passed", "valuation_output_recorded"],
    ["no_signal_above_the_limit", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["an earlier version", { modelVersion: "stat-arb-1.0.0" }],
    ["another currency", { currency: "EUR" }],
    ["another delay", { separation: { ...separation, fillDelayBars: 1 } }],
    ["another number of bars in a year", { separation: { ...separation, annualizationPeriods: 365 } }],
    ["a missing test range", { folds: [] }],
    ["another training range", { folds: [{ ...folds[0], train: [2, 21] }] }],
    ["a limit that nobody supplied", { folds: [{ ...folds[0], selectedThreshold: 0.7 }] }],
    ["results of other limits", { folds: [{ ...folds[0], candidateScores: folds[0].candidateScores.slice(1) }] }],
    ["a missing bar", { folds: [{ ...folds[0], rows: folds[0].rows.slice(1) }] }],
    ["bars in another order", { folds: [{ ...folds[0], rows: [...folds[0].rows].reverse() }] }],
    ["a total over other bars", { summary: { ...summary, observations: 4 } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model and an unknown status", () => {
    expect(() => check(usual, { model: "GF-M58" })).toThrow();
    expect(() => check(usual, { executionStatus: "executed" })).toThrow();
  });
});

describe("output rule of securitization-1.2.0 (#162)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/securitization-120-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("securitization-1_2_0", "securitization-1.2.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "a_loss_fails_the_test", { periods, tranches, poolSummary } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["a_pool_from_constant_rates", "passed", "valuation_output_recorded"],
    ["a_price_at_par_earns_the_coupon", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["an earlier version", { modelVersion: "securitization-1.1.0" }],
    ["another currency", { currency: "EUR" }],
    ["another unit of money", { minorDigits: 0 }],
    ["another order of payment", { waterfallVersion: "pro_rata_until_trigger_v1" }],
    ["another kind of pool", { poolModel: "constant_rate_projection" }],
    ["another pool", { poolSummary: { ...poolSummary, openingBalanceMinor: "100001" } }],
    ["a missing date", { periods: periods.slice(1) }],
    ["another date", { periods: [{ ...periods[0], date: "2026-01-02" }, periods[1]] }],
    ["notes in another order", { tranches: [...tranches].reverse() }],
    ["another balance of a note", { tranches: [{ ...tranches[0], openingBalanceMinor: "70001" }, tranches[1]] }],
    ["a date without one of the notes", { periods: [{ ...periods[0], tranches: periods[0].tranches.slice(1) }, periods[1]] }],
    ["a date without the test", { periods: [{ ...periods[0], triggerTests: [] }, periods[1]] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model, and cash that does not add up", () => {
    expect(() => check(usual, { model: "GF-M57" })).toThrow();
    expect(() => check(usual, { periods: [{ ...periods[0], conservationResidualMinor: "1" }, periods[1]] })).toThrow();
  });
});

describe("output rule of mortgage-hazard-1.1.0 (#121)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/mortgage-path-hand-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("mortgage-hazard-1_1_0", "mortgage-hazard-1.1.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "a_third_defaults_a_third_repays", { periods, scenario, terminal } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["older_loans_repay_more_often", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["an earlier version", { modelVersion: "mortgage-hazard-1.0.0" }],
    ["another loan", { loanId: "another-loan" }],
    ["another currency", { currency: "EUR" }],
    ["another scenario", { scenario: { ...scenario, id: "another-path" } }],
    ["another first month", { scenario: { ...scenario, firstMonth: "2024-11" } }],
    ["a missing month", { periods: periods.slice(1) }],
    ["months in another order", { periods: [...periods].reverse() }],
    ["another age of the loan", { periods: [{ ...periods[0], loanAgeMonths: 1 }, ...periods.slice(1)] }],
    ["another end of the loan", { terminal: { ...terminal, survivorsMatured: false } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model, and chances that do not add up", () => {
    expect(() => check(usual, { model: "GF-M50" })).toThrow();
    expect(() => check(usual, { terminal: { ...terminal, massConserved: false } })).toThrow();
  });
});

describe("output rule of yield-curve-forecast-1.0.0 (#117)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/yield-curve-forecast-hand-2026-12-27-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("yield-curve-forecast-1_0_0", "yield-curve-forecast-1.0.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "a_level_that_rises_by_one", { points } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["a_level_that_halves", "passed", "valuation_output_recorded"],
    ["two_months_ahead_over_the_new_year", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["an earlier version", { modelVersion: "yield-curve-1.0.0" }],
    ["another curve", { originCurveId: "curve-4" }],
    ["another month", { targetPeriod: "2024-07" }],
    ["another number of months ahead", { horizonMonths: 2 }],
    ["another number of curves", { historyCurves: 4 }],
    ["another compounding", { compounding: "simple" }],
    ["a missing term", { points: points.slice(1) }],
    ["terms in another order", { points: [...points].reverse() }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model", () => {
    expect(() => check(usual, { model: "GF-M08" })).toThrow();
  });
});

describe("output rule of breakout-1.1.0 (#165)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/breakout-freshness-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("breakout-1_1_0", "breakout-1.1.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "up_and_confirmed", { events: [event], dataFreshness } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["the_same_prices_known_only_until_the_event", "passed", "valuation_output_recorded"],
    ["an_old_last_price", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["an earlier version", { modelVersion: "breakout-1.0.0" }],
    ["another last day", { asOf: "2025-03-05" }],
    ["another decision day", { dataFreshness: { ...dataFreshness, decisionDate: "2025-03-07" } }],
    ["a missing breakout", { events: [] }],
    ["a breakout on a day without a price", { events: [{ ...event, eventDate: "2025-03-20" }] }],
    ["a state from a later day", { events: [{ ...event, stateObservedAt: "2025-03-07" }] }],
    ["a return from a later day", { events: [{ ...event, outcome: { ...event.outcome, availableAt: "2025-03-07" } }] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses an old price without its mark or warning, and another model", () => {
    const old = "an_old_last_price", mark = recorded(old).observed.dataFreshness;
    expect(() => check(old, { warnings: [] })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(old, { dataFreshness: { ...mark, status: "fresh" }, warnings: [] })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { model: "GF-M04" })).toThrow();
  });
});

describe("output rule of macro-signal-1.2.0 (#167)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/macro-signal-120-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}) => checkedOutput("macro-signal-1_2_0", "macro-signal-1.2.0", recorded(id).input, { ...recorded(id).observed, ...change });
  const usual = "two_surprises", { events: [event], summary } = recorded(usual).observed, [first, second] = event.inputsUsed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["two_events", "passed", "valuation_output_recorded"],
    ["nothing_is_recent", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["an earlier version", { modelVersion: "macro-signal-1.1.0" }],
    ["another delay", { tradeLagDays: 2 }],
    ["a missing signal", { events: [] }],
    ["another number of signals in the summary", { summary: { ...summary, events: 2 } }],
    ["a signal on another day", { events: [{ ...event, signalOn: "2025-02-13" }] }],
    ["a missing position", { events: [{ ...event, positions: { dollar: 0.2, bonds: -0.3 } }] }],
    ["an unknown series", { events: [{ ...event, inputsUsed: [{ ...first, series: "wages" }, second] }] }],
    ["a number from after the signal", { events: [{ ...event, inputsUsed: [{ ...first, firstPublishedOn: "2025-02-15" }, second] }] }],
    ["a change from after the signal", { events: [{ ...event, inputsUsed: [{ ...first, latestVintageOn: "2025-02-15" }, second] }] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model and a result without its limit on use", () => {
    expect(() => check(usual, { model: "GF-M53" })).toThrow();
    expect(() => check(usual, { permittedUse: "trading" })).toThrow();
  });
});

describe("output rule of payment-router-1.0.0 (#127)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/payment-router-hand-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("payment-router-1_0_0", "payment-router-1.0.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "two_steps_beat_the_direct_route", { feasibleRoutes: [best, other], search } = recorded(usual).observed, { hops, payment } = recorded(usual).input;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["no_route_is_possible", "passed", "valuation_output_recorded"],
    ["a_search_that_stops_early", "inconclusive", "route_search_stopped_early"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "payment-router-fee-tiers-1.0.0" }],
    ["another amount", { amountMinor: "100001" }],
    ["another objective", { objective: "earliest_arrival" }],
    ["another limit of the search", { search: { ...search, maxHops: 2 } }],
    ["a route that is not listed", { feasibleRoutes: [best] }],
    ["a recommended route that is not the first", { recommendedRoute: other }],
    ["no recommended route although one is possible", { recommendedRoute: null }],
    ["a result name that does not fit", { result: "no_feasible_route" }],
    ["routes in another order", { feasibleRoutes: [other, best], recommendedRoute: other }],
    ["an amount that the last step did not pay out", { feasibleRoutes: [{ ...best, landedAmountMinor: "90569" }, other], recommendedRoute: { ...best, landedAmountMinor: "90569" } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it.each(["available", "complianceEligible", "sanctionsCleared"])("refuses a possible route over a step that is not %s", key => {
    expect(() => check(usual, {}, { hops: hops.map((hop: object, place: number) => place ? hop : { ...hop, [key]: false }) })).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a step that the request does not have, another latest arrival, and a payment that was started", () => {
    expect(() => check(usual, {}, { hops: hops.slice(1) })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, {}, { payment: { ...payment, deadline: "2026-06-30T12:00:00Z" } })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { paymentInitiation: "started" })).toThrow();
  });
});

describe("output rule of vendor-risk-1.2.0 (#122)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/vendor-risk-120-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("vendor-risk-1_2_0", "vendor-risk-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "three_vendors", held = "a_large_change", { vendors: [alpha, beta, gamma] } = recorded(usual).observed, whole = { numerator: "1", denominator: "1" };

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["known_incidents_above_the_mean", "passed", "valuation_output_recorded"],
    [held, "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "vendor-risk-1.1.0" }],
    ["another day", { asOf: "2026-07-01" }],
    ["other rules", { ruleVersion: "rules-2" }],
    ["a vendor that is left out", { vendors: [alpha, beta] }],
    ["a vendor without approval that is not named", { excludedNotApprovedVendors: [] }],
    ["a task that is not in the review list", { reviewQueue: ["alpha", "beta"] }],
    ["a score above its upper bound", { vendors: [{ ...alpha, compositeScore: whole, publishedScore: whole }, beta, gamma] }],
    ["an incident score without a list of incidents", { vendors: [alpha, beta, { ...gamma, components: { ...gamma.components, operational: { ...gamma.components.operational, score: { numerator: "0", denominator: "1" } } } }] }],
    ["a published score that is not the calculated one", { vendors: [{ ...alpha, publishedScore: whole }, beta, gamma] }],
    ["a case that no vendor has", { materialChangeCases: [{ vendorId: "alpha" }] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a large change that is published, a feed that was not supplied, and a certificate", () => {
    const [first, ...rest] = recorded(held).observed.vendors;
    expect(() => check(held, { vendors: [{ ...first, publishedScore: first.compositeScore }, ...rest] })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, {}, { incidentCoverage: [] })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { assuranceStatements: "certified" })).toThrow();
  });
});

describe("output rule of trade-doc-recon-1.2.0 (#126)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/trade-doc-recon-120-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("trade-doc-recon-1_2_0", "trade-doc-recon-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "one_cent_too_much", { checks, documents } = recorded(usual).observed;

  it.each([
    ["three_documents_that_agree", "passed", "valuation_output_recorded"],
    [usual, "passed", "valuation_output_recorded"],
    ["a_document_that_came_later", "passed", "valuation_output_recorded"],
    ["a_comma_after_zero", "inconclusive", "documents_need_review"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "trade-doc-recon-1.1.0" }],
    ["another set of documents", { bundleId: "bundle-2" }],
    ["another day", { informationCutoff: "2026-07-01" }],
    ["other rules", { ruleSet: { ruleSetId: "rules", version: "v2" } }],
    ["a comparison that is left out", { checks: checks.slice(0, 4) }],
    ["a document that is left out", { documents: documents.slice(1) }],
    ["a difference that is not listed", { discrepancies: [] }],
    ["a difference that the overall result hides", { bundleStatus: "no_discrepancy_detected" }],
    ["a comparison that agrees with a reason against it", { checks: [{ ...checks[0], status: "consistent" }, ...checks.slice(1)] }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a document that came later and was used, and an export that nobody approved", () => {
    expect(() => check(usual, {}, { informationCutoff: "2026-06-20" })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { informationCutoff: "2026-06-20" }, { informationCutoff: "2026-06-20" })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { exportStatus: "approved" })).toThrow();
  });
});

describe("output rule of filing-sentiment-1.1.0 (#116)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/filing-language-110-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("filing-sentiment-1_1_0", "filing-sentiment-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "three_sentences", { filing, spans, previousComparison } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["a_sign_outside_the_basic_plane", "passed", "valuation_output_recorded"],
    ["a_section_that_is_damaged", "passed", "valuation_output_recorded"],
    ["the_latest_older_report", "passed", "valuation_output_recorded"],
    ["another_language", "inconclusive", "no_section_could_be_read"],
    ["a_scan_with_few_letters", "inconclusive", "no_section_could_be_read"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "filing-sentiment-1.0.0" }],
    ["another filing", { filing: { ...filing, id: "report-3" } }],
    ["another word list", { lexicon: { id: "made-up-words", version: "2" } }],
    ["a section that is left out", { sections: [] }],
    ["a text without a section that was read", { measurementStatus: "abstained" }],
    ["a sentence that is not in the text", { spans: [{ ...spans[0], quote: "Revenue fell." }] }],
    ["a word outside its sentence", { spans: [{ ...spans[0], evidence: spans[1].evidence }] }],
    ["a comparison with a filing that was not supplied", { previousComparison: { ...previousComparison, version: 2 } }],
    ["a comparison that is left out", { previousComparison: null }],
    ["a filing that is not counted", { previousExcluded: { futureOrSimultaneous: 1, otherIssuer: 0 } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a comparison with a later filing, and a probability", () => {
    const { previousFilings } = recorded(usual).input;
    expect(() => check(usual, {}, { previousFilings: [{ ...previousFilings[0], publishedAt: "2027-01-01T00:00:00Z" }] })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { classProbabilities: { positive: 0.9 } })).toThrow();
  });
});

describe("output rule of commodity-flow-interface-1.1.0 (#118)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/commodity-flow-110-2026-12-28-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("commodity-flow-interface-1_1_0", "commodity-flow-interface-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "two_records_of_one_ship", { cells, voyages, counts } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["one_ship_whose_record_changes_twice", "passed", "valuation_output_recorded"],
    ["between_the_two_changes", "passed", "valuation_output_recorded"],
    ["a_port_outside_every_corridor", "passed", "valuation_output_recorded"],
    ["a_week_that_begins_in_the_old_year", "inconclusive", "no_week_with_enough_coverage"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "commodity-flow-interface-1.0.0" }],
    ["another moment", { asOf: "2026-02-01T00:00:00Z" }],
    ["a week that is left out", { cells: cells.slice(1) }],
    ["another unit", { cells: [{ ...cells[0], unit: "barrels" }, ...cells.slice(1)] }],
    ["an estimate above what was seen", { cells: [{ ...cells[0], estimate: "2000.000000000000" }, ...cells.slice(1)] }],
    ["an estimate for a week that was hardly observed", { cells: cells.map((cell: Record<string, unknown>) => ({ ...cell, estimate: cell.observedQuantity })) }],
    ["a voyage that is left out", { voyages: voyages.slice(1) }],
    ["a record in two voyages", { voyages: [...voyages, voyages[0]] }],
    ["a record that is counted nowhere", { counts: { ...counts, mergedDuplicates: 0 } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a voyage from a record that came later, and a price", () => {
    expect(() => check(usual, { asOf: "2026-01-10T00:00:00Z" }, { asOf: "2026-01-10T00:00:00Z" })).toThrow("valuation_output_identity_mismatch");
    expect(() => check(usual, { priceImpact: { status: "available" } })).toThrow();
  });
});

describe("output rule of reversal-detector-1.2.0 (#166)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/reversal-detector-120-2026-12-29-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("reversal-detector-1_2_0", "reversal-detector-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "turns_of_exactly_ten_percent", { labels, partitions, evaluation, resolvedWindow } = recorded(usual).observed, { trades, overall, leadLag } = evaluation;
  const scores = (change: Record<string, unknown>) => ({ evaluation: { ...evaluation, ...change } });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["a_false_alarm_and_a_missed_turn", "passed", "valuation_output_recorded"],
    ["a_later_entry", "passed", "valuation_output_recorded"],
    ["no_training_day_with_an_outcome", "passed", "valuation_output_recorded"],
    ["no_signal_in_the_test_period", "inconclusive", "abstained_insufficient_data"],
    ["no_test_day_with_an_outcome", "inconclusive", "unavailable_no_resolved_bars"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "reversal-detector-1.1.0" }],
    ["another definition of a turn", { eventDefinition: { minimumMove: 0.05, priorBars: 2, horizonBars: 2 } }],
    ["days without a full window", { resolvedWindow: { ...resolvedWindow, lastBar: 15 } }],
    ["a period that is left out", { partitions: partitions.slice(1) }],
    ["a day that is counted nowhere", { scoredBars: 3 }],
    ["a turn that is known on its own day", { labels: [{ ...labels[0], confirmationBar: labels[0].bar }, ...labels.slice(1)] }],
    ["a turn of the test period that is left out", { labels: labels.slice(0, -1) }],
    ["a trade that is left out", scores({ trades: trades.slice(1) })],
    ["a trade against its signal", scores({ trades: [{ ...trades[0], direction: "bottom" }, ...trades.slice(1)] })],
    ["a trade for a signal below the threshold", scores({ trades: [...trades.slice(0, 2), { ...trades[2], signalBar: 12 }] })],
    ["trades out of order", scores({ trades: [...trades].reverse() })],
    ["an unfinished trade that counts as finished", scores({ overall: { ...overall, incompleteTrades: 1 } })],
    ["a match beyond the allowed distance", scores({ leadLag: { ...leadLag, values: [-2, 0, 0] } })],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses scores without a scored day, and training days that see the test", () => {
    expect(() => check(usual, { scoredBars: 0 })).toThrow();
    expect(() => check("no_signal_in_the_test_period", { evaluation })).toThrow();
    expect(() => check(usual, { separation: { featureLeakageBars: [], overlappingTargetWindows: 1, labelFeatureSeparation: "failed" } })).toThrow();
  });
});

describe("output rule of cross-sectional-reversion-1.2.0 (#164)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/cross-sectional-reversion-120-2026-12-29-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("cross-sectional-reversion-1_2_0", "cross-sectional-reversion-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "not_borrowable_on_the_trade_date", { dated, rebalances, strategy } = recorded(usual).observed, chosen = "training_without_impossible_shorts", { walkForward } = recorded(chosen).observed;
  const day = (index: number, change: Record<string, unknown>) => ({ dated: dated.map((row: Record<string, unknown>, at: number) => at === index ? { ...row, ...change } : row) });
  const weights = (change: Record<string, string>) => ({ rebalances: [{ ...rebalances[0], weights: change }] });
  const fold = (change: Record<string, unknown>) => ({ walkForward: { ...walkForward, folds: [{ ...walkForward.folds[0], ...change }] } });

  it.each([
    ["always_borrowable", "passed", "valuation_output_recorded"],
    [usual, "passed", "valuation_output_recorded"],
    ["a_long_is_sold_and_not_turned_into_a_short", "passed", "valuation_output_recorded"],
    ["a_name_without_trading_is_named_once", "passed", "valuation_output_recorded"],
    [chosen, "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it("does not pass a result without a portfolio", () => {
    expect(check(usual, weights({}))).toEqual({ status: "inconclusive", reason: "no_portfolio_was_formed" });
  });

  it.each([
    ["another version", { modelVersion: "cross-sectional-reversion-1.1.0" }],
    ["a day that is left out", { dated: dated.slice(1) }],
    ["a portfolio that is left out", { rebalances: [] }],
    ["a trade on the day of the ranking", { rebalances: [{ ...rebalances[0], tradeDate: rebalances[0].formationDate }] }],
    ["sides that are not equal", weights({ A: "-0.400000000000", C: "0.600000000000" })],
    ["a portfolio that is too large", weights({ A: "-1.000000000000", C: "1.000000000000" })],
    ["a borrowed name that could be borrowed", day(0, { notBorrowable: ["A"] })],
    ["a name that traded and is called closed", day(2, { notTraded: ["A"] })],
    ["a value that does not follow from the result of the day", day(3, { netReturn: "0.500000000000" })],
    ["another total result", { strategy: { ...strategy, netReturn: "0.500000000000" } }],
    ["a half-life that nobody asked for", { halfLife: { status: "estimated_conditional_on_declared_threshold" } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a short in a name that could not be borrowed when the portfolio was formed", () => {
    const { panel } = recorded(usual).input;
    const nothing = panel.map((snap: { assets: object[] }) => ({ ...snap, assets: snap.assets.map(asset => ({ ...asset, borrowable: false })) }));
    expect(() => check(usual, {}, { panel: nothing })).toThrow("valuation_output_identity_mismatch");
  });

  it.each([
    ["a rule that was not offered", fold({ selected: { lookbackDates: 3, holdingDates: 10 } })],
    ["training that ends on another day", fold({ trainEnd: "2026-01-05" })],
    ["a fold that is left out", { walkForward: { status: "not_requested" } }],
  ])("refuses %s in the selection", (_label, change) => {
    expect(() => check(chosen, change)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of multifactor-ranking-1.2.0 (#179)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/multifactor-ranking-120-2026-12-29-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("multifactor-ranking-1_2_0", "multifactor-ranking-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "inside_sectors_with_a_missing_factor", { ranking, rankedOrder } = recorded(usual).observed, compared = "equal_scores_inside_a_bucket", { evaluation } = recorded(compared).observed;
  const first = (change: Record<string, unknown>) => ({ ranking: [{ ...ranking[0], ...change }, ...ranking.slice(1)] });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["equal_scores_from_different_values", "passed", "valuation_output_recorded"],
    ["companies_that_cannot_be_ranked", "passed", "valuation_output_recorded"],
    ["equal_scores_across_the_buckets", "passed", "valuation_output_recorded"],
    ["a_company_without_an_outcome", "passed", "valuation_output_recorded"],
    [compared, "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "multifactor-ranking-1.1.0" }],
    ["another date", { asOfDate: "2027-03-02" }],
    ["a company that is left out without a word", { ranking: ranking.slice(0, 3), rankedOrder: rankedOrder.slice(0, 3), coverage: { ranked: 3 } }],
    ["another order", { rankedOrder: [...rankedOrder].reverse() }],
    ["a wrong place", first({ rank: 2 })],
    ["a score that is not the sum of its parts", first({ score: "0.600000000000" })],
    ["a report of another company", first({ sources: { value: "report-A-value", debt: "report-C-debt" } })],
    ["a part without a report", first({ sources: { value: "report-C-value" } })],
    ["a comparison that nobody asked for", { evaluation }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses a report that was published after the date of the ranking", () => {
    const { observations } = recorded(usual).input;
    expect(() => check(usual, {}, { observations: observations.map((report: object) => ({ ...report, publishedDate: "2027-03-02" })) })).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses different places for equal scores", () => {
    const tied = recorded(compared).observed.ranking;
    expect(() => check(compared, { ranking: tied.map((row: object, index: number) => ({ ...row, rank: index + 1 })) })).toThrow("valuation_output_identity_mismatch");
  });

  it.each([
    ["a return that is missing without a word", { evaluation: { ...evaluation, outcomeCoverage: 3 } }],
    ["another number of buckets", { evaluation: { ...evaluation, quantiles: { ...evaluation.quantiles, bucketSizes: [2, 1, 1] } } }],
    ["no comparison at all", { evaluation: null }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(compared, change)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of value-low-vol-1.2.0 (#181)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/value-low-vol-120-2026-12-29-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("value-low-vol-1_2_0", "value-low-vol-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "equal_values_at_the_edge", { securities, screens } = recorded(usual).observed;
  const first = (change: Record<string, unknown>) => ({ securities: [{ ...securities[0], ...change }, ...securities.slice(1)] });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["four_kinds_of_agreement", "passed", "valuation_output_recorded"],
    ["companies_without_a_value", "passed", "valuation_output_recorded"],
    ["an_old_price_is_used_and_marked", "passed", "valuation_output_recorded"],
    ["movements_implied_by_options", "passed", "valuation_output_recorded"],
    ["prices_with_gaps", "passed", "valuation_output_recorded"],
    ["nobody_can_be_ranked", "inconclusive", "no_company_could_be_ranked"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["another version", { modelVersion: "value-low-vol-1.1.0" }],
    ["another date", { asOf: "2027-03-02" }],
    ["another currency", { currency: "EUR" }],
    ["another order of the companies", { securities: [...securities].reverse() }],
    ["a stale company that is not named", { securities: securities.map((row: object) => ({ ...row, priceFreshness: { status: "stale" } })) }],
    ["different places for equal companies", first({ valueRank: 3, valueSelected: false, agreement: "neither" })],
    ["a wrong place by movement", first({ lowVolRank: 1, lowVolSelected: true, agreement: "both" })],
    ["an equal company that is not selected", first({ valueSelected: false, agreement: "neither" })],
    ["a place without a value", first({ bookToPrice: null })],
    ["a wrong word for the agreement", first({ agreement: "both" })],
    ["accounts that nobody supplied", first({ filing: { publishedOn: "2027-02-11", periodEnd: "2026-12-31" } })],
    ["a wrong number of selected companies", { screens: { ...screens, value: { ...screens.value, selected: 2 } } }],
    ["nothing wanted", { screens: { ...screens, value: { ...screens.value, wanted: 0 } } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses accounts that were published after the date of the screen", () => {
    const later = recorded(usual).input.securities.map((row: { filings: object[] }) => ({ ...row, filings: row.filings.map(filing => ({ ...filing, publishedOn: "2027-03-02" })) }));
    expect(() => check(usual, first({ filing: { ...securities[0].filing, publishedOn: "2027-03-02" } }), { securities: later })).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of fx-triangular-cycle-1.1.0 (#174)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/fx-triangular-110-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("fx-triangular-cycle-1_1_0", "fx-triangular-cycle-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const [hidden, kept] = ["two-decimals-hide-no-edge", "four-decimals-keep-the-edge"];
  const first = (id: string, change: Record<string, unknown>) => { const [cycle, ...rest] = recorded(id).observed.cycles; return { cycles: [{ ...cycle, ...change }, ...rest] }; };

  it.each([
    [kept, "passed", "valuation_output_recorded"],
    [hidden, "passed", "valuation_output_recorded"],
    ["worst-edge-equal-to-the-minimum", "passed", "valuation_output_recorded"],
    ["worst-edge-just-above-the-minimum", "passed", "valuation_output_recorded"],
    ["an-old-quote-is-named-first", "inconclusive", "every_round_trip_has_an_old_price"],
    ["proof-required-blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", kept, { modelVersion: "fx-triangular-cycle-1.0.0" }],
    ["another currency", kept, { startCurrency: "EUR" }],
    ["a sent order", kept, { executionStatus: "executed" }],
    ["a gain that rounding could explain", hidden, { ...first(hidden, { status: "opportunity" }), opportunityCount: 1, roundingRejectionCount: 0 }],
    ["a real gain called rounding", kept, { ...first(kept, { status: "rejected_within_rounding" }), opportunityCount: 0, roundingRejectionCount: 1 }],
    ["an old quote that does not stop the gain", kept, first(kept, { staleQuoteIds: ["eurusd"] })],
    ["a wrong count", kept, { opportunityCount: 2 }],
    ["a quote that nobody supplied", kept, first(kept, { legs: recorded(kept).observed.cycles[0].legs.map((leg: object) => ({ ...leg, quoteId: "other" })) })],
    ["a trip that ends in another currency", kept, first(kept, { path: ["USD", "EUR", "GBP", "EUR"] })],
    ["one trip twice", kept, { cycles: [recorded(kept).observed.cycles[0], recorded(kept).observed.cycles[0]], opportunityCount: 2 }],
  ])("refuses %s", (_label, id, change) => {
    expect(() => check(id, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("compares the worst gain with the minimum that was sent", () => {
    expect(() => check("worst-edge-just-above-the-minimum", {}, { minNetBps: "176" })).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of calendar-spread-1.3.0 (#175)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/calendar-spread-130-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("calendar-spread-1_3_0", "calendar-spread-1.3.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const old = "a-price-one-day-older-than-the-limit", { priceFreshness } = recorded(old).observed;
  const far = (change: Record<string, unknown>) => ({ priceFreshness: { ...priceFreshness, legs: { ...priceFreshness.legs, far: { ...priceFreshness.legs.far, ...change } } } });

  it.each([
    ["futures-carry", "passed", "valuation_output_recorded"],
    ["option-calendar", "passed", "valuation_output_recorded"],
    [old, "passed", "valuation_output_recorded"],
    ["a-leap-day-counts", "passed", "valuation_output_recorded"],
    ["different-forwards-are-not-compared", "passed", "valuation_output_recorded"],
    ["proof-required-blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "calendar-spread-1.2.0" }],
    ["another currency", { currency: "EUR" }],
    ["another kind of contract", { contractType: "option" }],
    ["other contracts", { contracts: { near: -2, far: 2 } }],
    ["an old price without a warning", { warnings: [] }],
    ["an old price called fresh", far({ status: "fresh" })],
    ["a wrong age", far({ ageDays: 4 })],
    ["another date of a price", far({ priceDate: "2026-12-28", ageDays: 4 })],
    ["a fresh result with an old price", { priceFreshness: { ...priceFreshness, status: "fresh" } }],
    ["another limit", { priceFreshness: { ...priceFreshness, maxPriceAgeDays: 3 } }],
    ["futures with a variance", { varianceOrder: { status: "consistent" } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(old, change)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of credit-memo-facts-1.1.0 (#189)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/credit-memo-facts-110-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("credit-memo-facts-1_1_0", "credit-memo-facts-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "reference-reconciled-covenants", broken = "leverage-breach", { groundingPayload, covenants } = recorded(usual).observed;
  const facts = (change: (rows: { id: string }[]) => object[]) => ({ groundingPayload: { ...groundingPayload, facts: change(groundingPayload.facts) } });
  const limit = (change: object) => facts(rows => rows.map(row => row.id === "covenant-max-leverage-limit" ? { ...row, ...change } : row));

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    [broken, "passed", "valuation_output_recorded"],
    ["identity-failure", "passed", "valuation_output_recorded"],
    ["ratio-equal-to-the-limit", "passed", "valuation_output_recorded"],
    ["a-limit-with-a-closing-zero", "passed", "valuation_output_recorded"],
    ["a-forecast-limit-without-a-forecast", "passed", "valuation_output_recorded"],
    ["no-covenant", "passed", "valuation_output_recorded"],
    ["contradictory-ebitda", "inconclusive", "accounts_cannot_be_reconciled"],
    ["proof-required-blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", usual, { modelVersion: "credit-memo-facts-1.0.0" }],
    ["another currency", usual, { currency: "EUR" }],
    ["a rounded limit", usual, limit({ value: "4" })],
    ["a limit that reads as a fact of the accounts", usual, limit({ basis: "historical" })],
    ["a missing limit", usual, facts(rows => rows.slice(0, -1))],
    ["a missing line of the accounts", usual, facts(rows => rows.slice(1))],
    ["one fact twice", usual, facts(rows => [rows[0]!, ...rows])],
    ["other covenants", usual, { suppliedCovenantDefinitions: [] }],
    ["covenants in another order", usual, { covenants: [...covenants].reverse() }],
    ["a broken covenant called passed", broken, { covenants: recorded(broken).observed.covenants.map((row: object) => ({ ...row, status: "passed" })) }],
    ["a covenant without a distance called passed", usual, { covenants: covenants.map(({ id }: { id: string }) => ({ id, status: "passed" })) }],
  ])("refuses %s", (_label, id, change) => {
    expect(() => check(id, change)).toThrow("valuation_output_identity_mismatch");
  });

  it.each(["-0", "-0.0", "0.0"])("accepts a limit of %s as zero", threshold => {
    const request = recorded(usual).input.covenants.map((row: object, index: number) => index === 0 ? { ...row, threshold } : row);
    expect(check(usual, { ...limit({ value: "0" }), suppliedCovenantDefinitions: request }, { covenants: request })).toEqual({ status: "passed", reason: "valuation_output_recorded" });
  });

  it("refuses a figure from a document of another period", () => {
    const documents = recorded(usual).input.documents.map((row: object) => ({ ...row, period: { start: "2025-01-01", end: "2025-12-31" } }));
    expect(() => check(usual, {}, { documents })).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of mbo-1.1.0 (#137)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/mbo-dated-vesting-110-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("mbo-1_1_0", "mbo-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "award-on-the-day-of-the-exit", { lbo, vestingSchedule, stakeholderPayouts } = recorded(usual).observed;

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["nothing-earned-at-the-exit", "passed", "valuation_output_recorded"],
    ["quarterly-awards-in-any-order", "passed", "valuation_output_recorded"],
    ["exit-before-the-last-period", "passed", "valuation_output_recorded"],
    ["insolvent-exit", "passed", "valuation_output_recorded"],
    ["blocked-entry", "blocked", "blocked_entry_funding"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "mbo-1.0.0" }],
    ["another currency", { currency: "EUR" }],
    ["another day of the exit", { vestingAsOfDate: "2027-01-02" }],
    ["a late award called earned", { vestingSchedule: vestingSchedule.map((row: object) => ({ ...row, vestedAtExit: true })) }],
    ["an earned share that does not fit the dates", { vestedPpm: 1_000_000 }],
    ["another bonus pool", { incentivePoolPpm: 200_000 }],
    ["another hurdle", { incentiveHurdleMinor: "0" }],
    ["payouts that are more than the proceeds", { stakeholderPayouts: { ...stakeholderPayouts, managementIncentive: "7" } }],
    ["a result without payouts", { stakeholderPayouts: null }],
    ["payouts without proceeds", { lbo: { ...lbo, equityProceedsMinor: null } }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of l2-replay-exact-clock-1.0.0 (#178)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/l2-replay-exact-clock-100-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("l2-replay-exact-clock-1_0_0", "l2-replay-exact-clock-1.0.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "causal-features-and-labels", short = "records-end-just-before-the-label", { signalByDelay } = recorded(usual).observed;
  const delays = (change: object) => ({ signalByDelay: signalByDelay.map((row: object, index: number) => index === 0 ? { ...row, ...change } : row) });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    [short, "passed", "valuation_output_recorded"],
    ["only-one-of-two-labels-is-known", "passed", "valuation_output_recorded"],
    ["times-too-long-for-a-number", "passed", "valuation_output_recorded"],
    ["crossed-book-suppressed", "passed", "valuation_output_recorded"],
    ["proof-required-blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "l2-replay-imbalance-hawkes-1.0.0" }],
    ["another venue", { venueId: "other" }],
    ["another end of the records", { dataCoverageEndNs: "999" }],
    ["another input", { input: {} }],
    ["a missing delay", { signalByDelay: signalByDelay.slice(1) }],
    ["samples of another time", delays({ samples: signalByDelay[0].samples.map((row: object) => ({ ...row, sampleTimeNs: "251" })) })],
    ["a count that does not fit the samples", delays({ emittedCount: 0 })],
    ["an error without a label", delays({ labelledCount: 0 })],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });

  it("is inconclusive when no sample has a book that can be trusted", () => {
    const rows = signalByDelay.map((row: { samples: { sampleTimeNs: string }[] }) => ({ ...row, emittedCount: 0, labelledCount: 0, meanSquaredError: null,
      samples: row.samples.map(({ sampleTimeNs }) => ({ sampleTimeNs, status: "crossed_book_suppressed" })) }));
    expect(check(usual, { signalByDelay: rows })).toEqual({ status: "inconclusive", reason: "no_sample_has_a_reliable_book" });
  });

  it("refuses a label after the end of the records", () => {
    const input = recorded(short).input;
    expect(() => check(usual, { dataCoverageEndNs: "349", input }, input)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of esg-materiality-1.2.0 (#131)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/esg-materiality-120-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("esg-materiality-1_2_0", "esg-materiality-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "two_topics_with_equal_scores", open = "reference-double-materiality", { topics, compositeScore, framework } = recorded(usual).observed;
  const first = (change: object) => ({ topics: [{ ...topics[0], ...change }, ...topics.slice(1)] });
  const ranks = (change: object) => ({ compositeScore: { ...compositeScore, ranks: { ...compositeScore.ranks, ...change } } });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    [open, "passed", "valuation_output_recorded"],
    ["equal_at_every_weight", "passed", "valuation_output_recorded"],
    ["without_weights", "passed", "valuation_output_recorded"],
    ["evidence_that_is_left_out", "passed", "valuation_output_recorded"],
    ["a_side_without_evidence", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it("calls a result without one judged topic inconclusive", () => {
    const unknown = { status: "awaiting_review", material: null, evidenceIds: [] };
    expect(check(usual, { topics: topics.map(({ topic }: { topic: string }) => ({ topic, financial: unknown, impact: unknown, material: null, determination: "undetermined" })) }))
      .toEqual({ status: "inconclusive", reason: "no_topic_could_be_judged" });
  });

  it.each([
    ["the earlier version", { modelVersion: "esg-materiality-1.1.0" }],
    ["another threshold", { framework: { ...framework, materialityThreshold: 1 } }],
    ["another company", { boundary: { ...recorded(usual).observed.boundary, entityId: "other" } }],
    ["a missing topic", { topics: topics.slice(1) }],
    ["an unknown topic called unimportant", first({ material: null, determination: "not_material" })],
    ["a score without a review", first({ financial: { ...topics[0].financial, status: "awaiting_review" } })],
    ["evidence of another side", first({ financial: { ...topics[0].financial, evidenceIds: ["air-i"] } })],
    ["evidence that was left out", { excludedEvidence: [{ evidenceId: "air-f", reason: "outside_reporting_boundary" }] }],
    ["places in the order of names", ranks({ pay: 3 })],
    ["no combined score although there are weights", { compositeScore: null }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of regulatory-change-1.2.0 (#130)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/regulatory-change-120-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("regulatory-change-1_2_0", "regulatory-change-1.2.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "draft_becomes_final_with_a_new_text", { events, reviewTasks, dates } = recorded(usual).observed;
  const event = (change: object) => ({ events: [{ ...events[0], ...change }, ...events.slice(1)] });
  const task = (change: object) => ({ reviewTasks: [{ ...reviewTasks[0], ...change }, ...reviewTasks.slice(1)] });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["nothing_changes", "passed", "valuation_output_recorded"],
    ["first_capture", "passed", "valuation_output_recorded"],
    ["one_passage_gets_a_new_number", "passed", "valuation_output_recorded"],
    ["two_removed_passages_with_one_text", "passed", "valuation_output_recorded"],
    ["duplicate-events-suppressed", "passed", "valuation_output_recorded"],
    ["the_effective_date_moves", "passed", "valuation_output_recorded"],
    ["a_draft_is_withdrawn", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "regulatory-change-1.1.0" }],
    ["another document", { documentVersion: "v9" }],
    ["another date", { dates: { ...dates, effectiveDate: "2030-01-01" } }],
    ["another number of days", { daysUntilEffective: 91 }],
    ["words that the document does not have", event({ afterText: "Report never." })],
    ["a change without a difference", event({ beforeText: events[0].afterText })],
    ["one change twice", { events: [...events, events[0]] }],
    ["a task about no change", task({ eventKey: "0" })],
    ["a task for someone else", task({ assignee: "operations" })],
    ["a passage that does not exist", { passagesWithoutObligation: ["p8"] }],
    ["an obligation that has its passage", { obligationsWithoutPassage: [{ passageId: "p1", obligationId: "o-report", policyId: "reporting" }] }],
    ["a rule that is said to apply", { legalApplicability: "applies" }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow();
  });

  it("refuses a change that was reported before", () => {
    expect(() => check(usual, {}, { emittedEventKeys: [events[0].eventKey] })).toThrow("valuation_output_identity_mismatch");
  });
});

describe("output rule of monte-carlo-1.1.0 (#200)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/monte-carlo-110-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("monte-carlo-1_1_0", "monte-carlo-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "arithmetic-drift-sampled", { terminal, meanPath, samplePaths } = recorded(usual).observed;
  const first = (change: object) => ({ terminal: [{ ...terminal[0], ...change }] });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["zero-volatility-four-steps", "passed", "valuation_output_recorded"],
    ["log-return-mean-single-path", "passed", "valuation_output_recorded"],
    ["singular-perfect-correlation", "passed", "valuation_output_recorded"],
    ["two_indices_that_never_move", "passed", "valuation_output_recorded"],
    ["the_other_meaning_of_growth", "passed", "valuation_output_recorded"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "monte-carlo-1.0.0" }],
    ["another seed", { seed: "43" }],
    ["another day at the end", { endDate: "2027-01-02" }],
    ["another index", first({ id: "other" })],
    ["another expected level", first({ analyticMean: 105, meanErrorFromDeclaredProcess: terminal[0].terminalMean - 105 })],
    ["a mean that is not the end of the average path", { meanPath: [[meanPath[0][0] + 1]] }],
    ["a missing path", { samplePaths: samplePaths.slice(1) }],
    ["a path that starts elsewhere", { samplePaths: samplePaths.map((path: { levels: number[][] }) => ({ ...path, levels: [[99], ...path.levels.slice(1)] })) }],
    ["quantiles that fall", first({ quantiles: [...terminal[0].quantiles].reverse() })],
    ["a variance that is missing", first({ terminalSampleVariance: null })],
    ["indices that are said to fit a market", { calibrationStatus: "calibrated" }],
    ["failed paths", { failedSampleCount: 1 }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow();
  });
});

describe("output rule of reserving-1.1.0 (#204)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/reserving-110-2027-01-01-observed.json", import.meta.url), "utf8"));
  const recorded = (id: string) => cases.find((entry: { id: string }) => entry.id === id);
  const check = (id: string, change: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => checkedOutput("reserving-1_1_0", "reserving-1.1.0", { ...recorded(id).input, ...request }, { ...recorded(id).observed, ...change });
  const usual = "the_newest_year_of_claims_is_missing", { cohorts, totals, cohortsBehindValuationDate } = recorded(usual).observed;
  const year = (change: object) => ({ cohorts: [...cohorts.slice(0, 2), { ...cohorts[2], ...change }] });

  it.each([
    [usual, "passed", "valuation_output_recorded"],
    ["chain_ladder", "passed", "valuation_output_recorded"],
    ["paid_bf", "passed", "valuation_output_recorded"],
    ["incurred_bf", "passed", "valuation_output_recorded"],
    ["recovery", "passed", "valuation_output_recorded"],
    ["incremental", "passed", "valuation_output_recorded"],
    ["a_valuation_in_the_middle_of_a_year", "passed", "valuation_output_recorded"],
    ["the_analyst_replaces_the_thin_factor", "passed", "valuation_output_recorded"],
    ["sparse", "inconclusive", "an_accident_year_has_no_result"],
    ["missing_tail", "inconclusive", "an_accident_year_has_no_result"],
    ["internal_incremental_gap", "inconclusive", "an_accident_year_has_no_result"],
    ["a_year_without_any_number", "inconclusive", "an_accident_year_has_no_result"],
    ["proof_required_blocked", "blocked", "UNSUPPORTED_CAPABILITY"],
  ])("reads %s as %s", (id, status, reason) => {
    expect(check(id)).toEqual({ status, reason });
  });

  it.each([
    ["the earlier version", { modelVersion: "reserving-1.0.1" }],
    ["another date", { valuationDate: "2025-12-31" }],
    ["another method", { method: "bornhuetter_ferguson" }],
    ["a missing year", { cohorts: cohorts.slice(1) }],
    ["an amount that does not follow from the factors", year({ ultimateMinor: "541", outstandingMinor: "241", ibnrMinor: "141" })],
    ["a raw amount that does not follow from the factors", year({ rawUltimateMinor: { numerator: "541", denominator: "1" } })],
    ["an outstanding amount that is not the rest", year({ outstandingMinor: "239" })],
    ["another paid amount", year({ paidToDateMinor: "299" })],
    ["a total that is not the sum", { totals: { ...totals, ultimateMinor: "1081" } }],
    ["no total", { totals: null }],
    ["old claims that are not named", { cohortsBehindValuationDate: cohortsBehindValuationDate.slice(1) }],
    ["a thin factor that is not named", { factorsFromOneYear: [] }],
    ["a range that nobody measured", { intervalCoverage: "0.90" }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(usual, change)).toThrow();
  });
});
