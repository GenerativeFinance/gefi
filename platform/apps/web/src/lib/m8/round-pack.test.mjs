import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cashForm, emptyCash, emptyRound, fundingScenario, planForm, planInput, roundForm, roundInput, roundOfScenario, runwayInput, scaled, unscaled } from "./round-pack-inputs.ts";
import { cashAnswer, cellOf, gridOf, nextRoundOf, printMoney, printMonths, printShare, refusalOf } from "./round-pack-results.ts";

const file = JSON.parse(readFileSync(new URL("../../../../../docs/design/g11-workbench/data/northwind-vc.json", import.meta.url), "utf8")).results;
const { base, grid, cases } = file.valuation, cash = file.runway.base;
const status = { inconclusive: ["full_future_dilution", "no_exit_equity"], blocked: ["infeasible_ownership_above_one"] };
const stored = (versionId, { input, output }) => {
  const reason = output.errorCode ?? (output.computationStatus === "undefined" ? output.reason : output.feasibility && output.feasibility !== "feasible" ? output.feasibility : "valuation_output_recorded");
  return { runId: "run-1", versionId, input, output: output.errorCode ? null : output, reason,
    status: output.errorCode ? "failed" : Object.keys(status).find((key) => status[key].includes(reason)) ?? "passed" };
};
const valuation = stored("vc-valuation-1_0_0", base), runway = stored("runway-1_0_0", cash);

test("typed amounts become exact integers and read back as typed, with no float in between", () => {
  assert.deepEqual([scaled("5,000,000", 2), scaled("0.07", 2), scaled("14.3", 4), scaled("−1.5", 2), scaled("-0", 2), scaled("2.50", 6)], ["500000000", "7", "143000", "-150", "0", "2500000"]);
  for (const bad of ["", " ", "1.234", "1e5", "5,00", "$5", "1.", ".5", "NaN", "9".repeat(20)]) assert.equal(scaled(bad, 2), null, bad);
  for (const text of ["0", "0.07", "-1.5", "14.3", "123456789.01"]) assert.equal(unscaled(scaled(text, 4), 4), text);
});

test("the stored Northwind inputs survive the form unchanged, for every case with a form", () => {
  assert.deepEqual(roundInput(roundForm(base.input)), { ok: true, input: base.input });
  const again = runwayInput(cashForm(cash.input), "2028-07-01");
  assert.deepEqual(again, { ok: true, input: { ...cash.input, fundingScenarioId: "no-new-funding-before-2028-07-01" } });
  const plan = { customers: "10", price: "100", churn: "2.5", margin: "75", leads: "4", conversion: "50", expense: "1000.1" };
  const parsed = planInput(cashForm(cash.input), plan);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.input.periods.length, 24);
  assert.deepEqual(planForm(parsed.input), plan);
});

test("an empty form names every field and sends nothing", () => {
  const round = roundInput(emptyRound());
  assert.deepEqual(round.errors.map((error) => error.field), ["investment", "exitMetric", "exitMultiple", "exitNetDebt", "valuationDate", "exitDate", "target"]);
  assert.equal(runwayInput(emptyCash(), null).ok, false);
  assert.deepEqual(roundInput({ ...roundForm(base.input), rounds: [{ id: "x", date: "", dilution: "120" }] }).errors.map((error) => error.field), ["round-1-date", "round-1-dilution"]);
});

test("every figure prints as the board states it", () => {
  const { output } = base;
  assert.deepEqual([printMoney(output.impliedPreMoneyMinor), printMoney(output.impliedPostMoneyMinor), printShare(output.requiredCurrentOwnership), printShare(output.requiredExitOwnership),
    ...output.dilutionPath.map((step) => printShare(step.retention))], ["USD 5,098,000.00", "USD 10,098,000.00", "49.5% (2500/5049)", "33.7% (100/297)", "80.0% (4/5)", "68.0% (17/25)"]);
  assert.equal(printMoney("-387800000"), "USD −3,878,000.00");
  assert.equal(printMonths(cash.output.projection.staticRunway), "24.1 months");
});

test("each refusal of the fixture reaches its own state and names the field to change", () => {
  const found = [...cases.map((entry) => stored("vc-valuation-1_0_0", entry)), ...file.runway.cases.map((entry) => stored("runway-1_0_0", entry))].map((run) => refusalOf(run));
  assert.deepEqual(found.map((refusal) => refusal && [refusal.state, refusal.field]), [
    ["G11-S22.fullfuturedilution", "round-1-dilution"], ["G11-S22.ownershipabove100", "investment"], ["G11-S22.dilutionafterexit", "round-2-date"],
    ["G11-S22.fixedmultiplewithdaycount", "target"], ["G11-S22.annualtargetpartyear", "exitDate"], ["G11-S22.zeroexitequity", "exitNetDebt"],
    ["G11-S22.toomanyrounds", "round-51-date"], ["G11-S24.futuredatedinput", "observedOn"], ["G11-S24.staleinputblocked", "observedOn"], null]);
  assert.deepEqual(refusalOf({ ...valuation, status: "failed", reason: "SOMETHING_NEW" }), { code: "SOMETHING_NEW", rule: "The run ended as failed", state: "G11-S22.failedrun", field: null,
    message: "Recorded reason: SOMETHING_NEW. Your inputs are kept." });
});

test("the cash sentence follows the two stored dates and makes no claim it cannot support", () => {
  assert.equal(cashAnswer(valuation, runway).text, "Cash does not reach zero before the next round on 2028-07-01. It falls below your floor on 2028-10-31.");
  const zero = (date, floor = null) => ({ ...runway, output: { ...runway.output, projection: { ...runway.output.projection, zeroCashCrossing: { date }, thresholdCrossing: { date: floor } } } });
  const round = (date) => ({ ...valuation, input: { ...valuation.input, dilutionRounds: date ? [{ date, dilutionPpm: 1 }] : [] } });
  const state = (...pair) => cashAnswer(...pair).state.replace("G11-S24.", "");
  assert.deepEqual([state(valuation, zero("2028-03-31")), state(valuation, zero("2028-07-01")), state(valuation, zero("2028-09-30")), state(round("2029-01-01"), runway), state(round(null), runway), state(round("2027-01-01"), runway)],
    ["short", "sameday", "reaches", "beyond", "noround", "before"]);
  const labelled = { ...runway, input: { ...runway.input, fundingScenarioId: fundingScenario("2028-08-01") } };
  assert.equal(state(valuation, labelled), "datesdiffer");
  assert.equal(roundOfScenario("no-new-funding"), null);
  assert.equal(nextRoundOf(valuation.input), "2028-07-01");
});

test("a stored run is placed in the range by its own inputs, and a run with any other difference is not", () => {
  const spec = gridOf(base.input, grid.cells.map((cell) => cell.input));
  assert.deepEqual([spec.exitMultiplePpm, spec.roundCounts], [grid.exitMultiplePpm, grid.roundCounts]);
  for (const cell of grid.cells) assert.deepEqual(cellOf(base.input, spec, cell.input), { exitMultiplePpm: cell.exitMultiplePpm, roundCount: cell.roundCount });
  assert.equal(cellOf(base.input, spec, { ...base.input, investmentMinor: "1" }), null);
  assert.equal(cellOf(base.input, spec, { ...base.input, exitMultiplePpm: 5_000_000 }), null);
});
