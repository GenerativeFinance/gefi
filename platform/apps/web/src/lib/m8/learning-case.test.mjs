import assert from "node:assert/strict";
import { test } from "node:test";
import { LESSON, UNSEEN, WORKED, balances, centsOf, mark, missingParts, money, outcomeOf, remembered } from "./learning-case.ts";
import { pathProgress } from "./learning-paths.ts";

const right = { inputs: ["opening", "payroll", "supplier", "customer"], amount: "0.01", unit: "dollars", decision: "act", limit: "late" };
const judge = (change) => mark(UNSEEN, { ...right, ...change });

test("both cases reach their recorded answers in exact cents", () => {
  for (const item of LESSON.cases) {
    const { lowest, closingMinor, neededMinor } = balances(item);
    assert.deepEqual({ lowestMinor: lowest.balanceMinor, lowestDate: lowest.date, closingMinor, neededMinor }, item.expected);
    assert.ok(BigInt(closingMinor) > 0n && BigInt(lowest.balanceMinor) < 0n, "the last balance hides the shortfall");
  }
  assert.equal(money("-1"), "−$0.01");
  assert.equal(money("120000"), "$1,200.00");
});

test("a typed amount is read exactly or not at all", () => {
  for (const [text, cents] of [["0.01", "1"], ["$1,234.50", "123450"], [" 400 ", "40000"], ["12.5", "1250"]]) assert.equal(centsOf(text), cents);
  for (const text of ["", "0.011", "-4", "1,23", "4e2", "four", "1.2.3"]) assert.equal(centsOf(text), null, text);
});

test("the four parts are marked separately", () => {
  assert.deepEqual([judge({}).right, judge({}).critical], [4, []]);
  for (const [part, change] of [["inputs", { inputs: [...right.inputs, "overdraft"] }], ["amount", { amount: "0.02" }], ["limit", { limit: "forecast" }]]) {
    const result = judge(change);
    assert.deepEqual([result.right, result.parts[part], result.critical], [3, false, []], part);
  }
  assert.equal(judge({ inputs: ["opening", "payroll", "supplier"] }).parts.inputs, false);
  assert.match(judge({ decision: "none" }).critical[0], /does not undo/);
  assert.match(judge({ amount: "1", unit: "cents" }).critical[0], /unit/);
});

test("help is never counted as independent, and a serious mistake cannot pass", () => {
  assert.equal(outcomeOf([], false), "viewed");
  assert.equal(outcomeOf([judge({})], false), "independent");
  assert.equal(outcomeOf([judge({})], true), "assisted");
  assert.equal(outcomeOf([judge({ limit: "forecast" }), judge({})], false), "assisted");
  assert.equal(outcomeOf([judge({ decision: "none" })], false), "not_yet");
});

test("an unfinished answer is not an attempt", () => {
  assert.deepEqual(missingParts({ inputs: [], amount: "0.011", unit: "dollars", decision: "", limit: "" }), ["inputs", "amount", "decision", "limit"]);
  assert.deepEqual(missingParts(right), []);
});

test("a result from another version is not carried over, and reading marks ignore this lesson", () => {
  const draft = (version, outcome) => ({ kind: "learning", scope: "case:cash-timing", payload: { version, outcome } });
  assert.deepEqual(remembered([draft(LESSON.version, "viewed"), draft(LESSON.version, "assisted")]), { outcome: "assisted" });
  assert.deepEqual(remembered([draft("0", "independent")]), { changedFrom: "0" });
  assert.equal(remembered([draft(LESSON.version, "certified")]), null);
  assert.equal(remembered([]), null);
  assert.equal(pathProgress(["case:cash-timing"]).marked, 0);
  assert.equal(LESSON.reviewer, null);
  assert.equal(WORKED.id, "worked");
});
