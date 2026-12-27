import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./credit-outcome-observed.json" with { type: "json" };
import { CREDIT_CHECKS, allowanceValues, decodeCreditConcentration, decodeCreditOutcome, percentText, readCreditConcentration, readCreditOutcome } from "./credit-outcome-view.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
/** Changes one recorded blob and gives it a matching digest, so only the agreement checks can refuse it. */
function resealed(pick, change) {
  const copy = structuredClone(raw);
  const record = pick(copy);
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}
/** The same for the retained study, whose protocol hash the attempt names. */
function restudied(change) {
  const copy = resealed((report) => report.retainedStudy, change);
  return copy;
}

test("the recorded sources, plan, retained attempt and protocol are the committed files", () => {
  for (const { path, sha256 } of [...raw.producers, raw.plan, raw.retainedStudy, raw.retainedStudy.protocol, raw.retainedStudy.runner]) {
    assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
  }
  assert.equal(raw.retainedStudy.json, readFileSync(new URL(raw.retainedStudy.path, PLATFORM), "utf8"));
});

test("the 100 loans give two different default shares, each with its own label", () => {
  const view = decodeCreditOutcome(raw);
  assert.equal(view.check, "exits");
  const { lead } = view;
  assert.deepEqual([lead.loans, lead.defaults, lead.prepayments, lead.active, lead.unknown], [100, 20, 50, 30, 0]);
  assert.deepEqual([lead.observedShare, lead.hypotheticalShare], ["20%", "40%"]);
  assert.deepEqual(lead.atRisk.map((row) => row.atRisk), [100, 50, 30]);
  assert.match(lead.assumption, /non-informative/);
});

test("an incomplete follow-up has no rate, and it is never formatted as zero", () => {
  const view = decodeCreditOutcome(raw, "exits");
  const late = view.rows.find((row) => row.id === "late-follow-up");
  assert.deepEqual([late.status, late.loans, late.unknown, late.observedShare, late.hypotheticalShare], ["computed", 100, 1, null, null]);
  const refusals = view.rows.filter((row) => row.status === "refused");
  assert.deepEqual(refusals.map((row) => row.code), ["VINTAGE_NOT_MATURE", "INPUT_FIELDS"]);
  for (const row of refusals) assert.match(row.reason, /^Refused: /);
  assert.ok(!JSON.stringify(view.rows.filter((row) => row.id !== "complete")).includes("%"));
});

test("a later recovery raises the loss, and an open workout has no loss figure", () => {
  const view = decodeCreditOutcome(raw, "recoveries");
  assert.equal(view.check, "recoveries");
  const [atDefault, later, unpublished, open] = view.rows;
  assert.deepEqual([atDefault.exposure, atDefault.loss, atDefault.lossShare], ["USD 100.00", "USD 44.00", "44%"]);
  assert.deepEqual([later.loss, later.lossShare, later.netRecovery, later.discountRate], ["USD 50.00", "50%", "USD 50.00", "10%"]);
  assert.deepEqual(later.cash.map((line) => [line.amount, line.valueAtDefault]), [["USD 66.00", "USD 60.00"], ["USD 10.00", "USD 10.00"]]);
  for (const row of [unpublished, open]) assert.deepEqual([row.loss, row.lossShare, row.netRecovery], [null, null, null]);
  assert.equal(unpublished.cash[0].valueAtDefault, null);
  assert.equal(unpublished.open, "Not known yet: a recovery had not been published by the data date");
  assert.equal(open.open, "Not known yet: the workout is still open");
});

test("row admission keeps all nine rows and gives a reason for each withheld one", () => {
  const view = decodeCreditOutcome(raw, "rows");
  assert.equal(view.check, "rows");
  assert.deepEqual([view.received, view.usable, view.withheld, view.records.length], [9, 2, 7, 9]);
  assert.equal(view.months.reduce((sum, row) => sum + row.received, 0), 9);
  assert.deepEqual(view.records.map((row) => row.outcome).slice(0, 3), ["Did not default", "Defaulted", "No outcome counted"]);
  assert.ok(view.records.slice(2).every((row) => row.decision.startsWith("Withheld: ")));
  assert.equal(new Set(view.records.map((row) => row.key)).size, 9);
});

test("altered bytes, an unknown check and a repeated parameter show nothing", () => {
  const tampered = structuredClone(raw);
  tampered.exits[0].outcome.json = tampered.exits[0].outcome.json.replace('"defaults": 20', '"defaults": 21');
  assert.throws(() => decodeCreditOutcome(tampered), /does not match its digest/);
  assert.throws(() => decodeCreditOutcome({ ...raw, schema: "other" }));
  assert.deepEqual(readCreditOutcome("missing"), { kind: "unavailable", message: "The address names a credit check that is not recorded." });
  assert.deepEqual(readCreditOutcome(["exits", "rows"]), { kind: "unavailable", message: "The address names more than one credit check." });
  for (const { id } of CREDIT_CHECKS) assert.equal(readCreditOutcome(id).kind, "ready");
});

test("records that are resealed but no longer agree are refused", () => {
  const exits = (report) => report.exits[0].outcome;
  assert.throws(() => decodeCreditOutcome(resealed(exits, (value) => { value.result.defaults = 21; })), /do not agree/);
  assert.throws(() => decodeCreditOutcome(resealed(exits, (value) => { value.result.observedDefaultIncidence = null; })), /do not agree/);
  assert.throws(() => decodeCreditOutcome(resealed((report) => report.exits[1].outcome, (value) => { value.result.observedDefaultIncidence = { numerator: "0", denominator: "1" }; })), /do not agree/);
  const workout = (report) => report.workouts[1].outcome;
  assert.throws(() => decodeCreditOutcome(resealed(workout, (value) => { value.result.realizedLossMinor.numerator = "4999"; }), "recoveries"), /do not agree/);
  assert.throws(() => decodeCreditOutcome(resealed((report) => report.workouts[3].outcome, (value) => { value.result.realizedLossMinor = { numerator: "0", denominator: "1" }; }), "recoveries"), /do not agree/);
  assert.throws(() => decodeCreditOutcome(resealed((report) => report.admission.outcome, (value) => { value.result.records.pop(); }), "rows"), /do not agree/);
  assert.throws(() => decodeCreditOutcome(resealed((report) => report.admission.outcome, (value) => { value.result.records[2].status = "made_up"; }), "rows"));
});

test("the allowance selection is carried and nothing else is", () => {
  assert.deepEqual(allowanceValues({ case: "cecl-wide-minor", compare: ["a", "b"], outcome: "rows", other: "x" }), [["case", "cecl-wide-minor"]]);
});

test("percentages come from the exact fractions", () => {
  assert.equal(percentText(3n, 250n), "1.2%");
  assert.equal(percentText(1530407680746369n, 12207031250000000n), "12.54%");
  assert.equal(percentText(3n, 5n), "60%");
  assert.equal(percentText(0n, 1n), "0%");
  assert.throws(() => percentText(1n, 0n));
});

test("the concentration study shows one expected loss and six different tails", () => {
  const view = decodeCreditConcentration(raw);
  assert.equal(view.rows.length, 6);
  assert.ok(view.allPassed);
  assert.ok(view.rows.every((row) => row.recorded && row.passed && row.expectedLoss.exact === "1.2%"));
  assert.deepEqual(view.rows.map((row) => row.worstOnePercent.exact), ["12.54%", "36.4%", "60%", "34.08%", "47.31%", "60%"]);
  assert.deepEqual(view.rows.map((row) => row.lossLevel99.exact), ["12%", "12%", "60%", "33%", "33%", "60%"]);
  assert.equal(view.rows[0].expectedLoss.simulated, "1.19%");
  assert.equal(view.rows[0].title, "Largest borrower 10% of exposure. Defaults independent");
  assert.equal(view.rows[4].title, "Largest borrower 55% of exposure. One shared default draw in 25% of paths");
  assert.deepEqual([view.borrowers, view.defaultChance, view.severity, view.paths], [10, "2%", "60%", "100,000"]);
  assert.deepEqual(view.limitPoints, { expectedLoss: "0.15", lossLevel99: "6.5", worstOnePercent: "4" });
  assert.equal(view.file.sha256, "9401d67e09eebff284323bbd5aed7d7b920ee1e29b32d3c9c8377b69cbd9bd76");
  assert.equal(view.sourceRevision, "9d2e49c6b369b587113b1b4e0bea11f9c9428c40");
  assert.equal(readCreditConcentration().kind, "ready");
});

test("a failed or missing study case is shown as such, never hidden", () => {
  const failed = decodeCreditConcentration(restudied((attempt) => {
    attempt.status = "failed";
    attempt.cases["equal-mixed"].status = "failed";
    attempt.cases["equal-mixed"].absoluteError.expectedShortfall99 = "1/20";
  }));
  assert.equal(failed.allPassed, false);
  assert.deepEqual(failed.rows.map((row) => row.recorded && row.passed), [true, false, true, true, true, true]);
  const missing = decodeCreditConcentration(restudied((attempt) => { attempt.status = "failed"; delete attempt.cases["concentrated-mixed"]; }));
  assert.equal(missing.allPassed, false);
  assert.deepEqual(missing.rows.map((row) => row.recorded), [true, true, true, true, false, true]);
  // A file that calls itself passed while a case is missing or outside its limit is not shown at all.
  assert.throws(() => decodeCreditConcentration(restudied((attempt) => { delete attempt.cases["concentrated-mixed"]; })), /do not agree/);
  assert.throws(() => decodeCreditConcentration(restudied((attempt) => { attempt.cases["equal-mixed"].absoluteError.expectedShortfall99 = "1/20"; })), /do not agree/);
  const edited = structuredClone(raw);
  edited.retainedStudy.json = edited.retainedStudy.json.replace('"status": "passed"', '"status": "failed"');
  assert.throws(() => decodeCreditConcentration(edited), /does not match its digest/);
});
