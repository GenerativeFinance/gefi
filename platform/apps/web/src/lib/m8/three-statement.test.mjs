import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./three-statement-observed.json" with { type: "json" };
import { originParams, parseLearningOrigin } from "./learning-context.ts";
import { STATEMENT_CASES, decodeThreeStatement, journeyValues, readThreeStatement } from "./three-statement.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
/** Changes one recorded case and gives it a matching digest, so only the agreement checks can refuse it. */
function resealed(id, part, change) {
  const copy = structuredClone(raw);
  const record = copy.cases.find((item) => item.id === id)[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}

test("the recorded source and plan are the committed files", () => {
  for (const { path, sha256 } of [raw.producer, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
});

test("every computed case balances, rolls cash forward and opens where the last year closed", () => {
  const computed = STATEMENT_CASES.map(({ id }) => decodeThreeStatement(raw, id)).filter((view) => view.status === "computed");
  assert.deepEqual(computed.map((view) => view.id), ["worked-case", "credit-line-needed"]);
  for (const { result, checks } of computed) {
    let cash = result.opening.cashMinor;
    for (const { cashFlow, balanceSheet } of result.periods) {
      assert.equal(balanceSheet.totalAssetsMinor, balanceSheet.totalLiabilitiesAndEquityMinor);
      assert.equal(cashFlow.openingCashMinor, cash);
      assert.equal(BigInt(cash) + BigInt(cashFlow.operationsMinor) + BigInt(cashFlow.investingMinor) + BigInt(cashFlow.financingMinor), BigInt(cashFlow.closingCashMinor));
      cash = cashFlow.closingCashMinor;
    }
    assert.ok(checks.every((check) => check.state === "Passes"));
  }
});

test("the default case leads with the hand-worked cash and balance figures", () => {
  const view = decodeThreeStatement(raw);
  assert.equal(view.id, "worked-case");
  assert.deepEqual(view.checks.map((check) => check.detail), [
    "USD 52,000 raised and used", "No borrowing on the credit line", "Year 1 closes at USD 9,875; Year 2 closes at USD 29,500",
    "Year 1 difference USD 0; Year 2 difference USD 0",
  ]);
  const drawn = decodeThreeStatement(raw, "credit-line-needed");
  assert.equal(drawn.result.periods[0].balanceSheet.revolverMinor, "10520");
  assert.match(drawn.checks[1].detail, /^Year 1 after 4 passes/);
  assert.deepEqual(drawn.changes, [{ name: "Minimum cash", value: "USD 20,000" }]);
});

test("a refused case gives its reason and no statement figures", () => {
  const expected = {
    "money-does-not-match": [/does not equal/, ["Fails", "Not reached", "Not reached", "Not reached"]],
    "credit-line-too-small": [/more than the credit line/, ["Passes", "Fails", "Not reached", "Not reached"]],
    "interest-never-settles": [/never settles/, ["Passes", "Fails", "Not reached", "Not reached"]],
  };
  for (const [id, [heading, states]] of Object.entries(expected)) {
    const view = decodeThreeStatement(raw, id);
    assert.equal(view.status, "refused");
    assert.match(view.heading, heading);
    assert.deepEqual(view.checks.map((check) => check.state), states);
    for (const key of ["result", "sources", "uses"]) assert.ok(!(key in view), `${id} exposes ${key}`);
    assert.doesNotMatch(JSON.stringify(view.checks), /USD/);
  }
});

test("choosing a case keeps the run and the way back from the worked example", () => {
  const origin = { run: "RUN-2292", view: "scenarios", compare: "RUN-2291", metric: "runway" };
  const address = { model: "MDL-0007", source: "demo", run: "RUN-2291", compare: "RUN-2292", ...Object.fromEntries(originParams(origin)) };
  const kept = Object.fromEntries(journeyValues({ ...address, statements: "worked-case", other: "x" }));
  assert.deepEqual(kept, address);
  assert.deepEqual({ ...parseLearningOrigin(kept) }, origin);
  assert.deepEqual(journeyValues({ run: ["RUN-2291", "RUN-2292"], compare: undefined }), []);
});

test("unknown and repeated selections are refused", () => {
  for (const selection of ["", "missing", "__proto__", ["worked-case"], ["worked-case", "credit-line-needed"]]) {
    assert.equal(readThreeStatement(selection).kind, "unavailable", JSON.stringify(selection));
  }
  assert.equal(readThreeStatement().kind, "ready");
});

test("changed bytes and totals that disagree are refused", () => {
  const bytes = structuredClone(raw);
  bytes.cases[0].outcome.json = bytes.cases[0].outcome.json.replace('"9875"', '"9876"');
  assert.throws(() => decodeThreeStatement(bytes), /digest/);
  for (const change of [
    (value) => { value.result.periods[0].balanceSheet.totalAssetsMinor = "81876"; },
    (value) => { value.result.periods[1].cashFlow.openingCashMinor = "9874"; },
    (value) => { value.result.periods[0].cashFlow.closingCashMinor = "9874"; },
    (value) => { value.result.sourcesAndUsesMinor = "52001"; },
    (value) => { value.result.version = "three-statement-reference-2.0.0"; },
  ]) assert.throws(() => decodeThreeStatement(resealed("worked-case", "outcome", change)), /do not agree/);
  assert.throws(() => decodeThreeStatement(resealed("worked-case", "input", (value) => { value.sources.newDebtMinor = "1"; })), /do not agree/);
});
