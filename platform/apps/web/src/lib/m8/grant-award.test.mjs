import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ZodError } from "zod";
import raw from "./grant-award-observed.json" with { type: "json" };
import { AWARD_REFUSALS, AWARD_UNAVAILABLE, awardDay, decodeGrantAward, readGrantAward } from "./grant-award.ts";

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
const view = decodeGrantAward(raw);
const computed = (id) => view.computed.find((item) => item.id === id);

test("the recorded code and plan are the committed files", () => {
  for (const { path, sha256 } of [...raw.producers, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
});

test("the worked case: 60,000 outstanding, 25,000 unspent, nothing for unrelated payroll", () => {
  const { award, through } = view.worked;
  assert.deepEqual([award.awarded, award.received, award.spent], ["USD 100,000.00", "USD 40,000.00", "USD 15,000.00"]);
  assert.deepEqual([award.outstanding, award.unspent, award.payroll, award.ahead], ["USD 60,000.00", "USD 25,000.00", "USD 0.00", "USD 0.00"]);
  assert.equal(award.budget, "USD 120,000.00");
  assert.equal(through, "28 Feb 2027");
  assert.equal(award.period, "1 Feb 2027 up to, not including, 1 Apr 2027");
  assert.equal(awardDay("2027-02-03"), "3 Feb 2027");
});

test("a split invoice, a corrected invoice and two currencies", () => {
  const split = computed("split-two-awards");
  assert.deepEqual(split.awards.map((award) => [award.awardId, award.spent, award.unspent, award.ahead]),
    [["award-1", "USD 11,000.00", "USD 29,000.00", "USD 0.00"], ["award-2", "USD 4,000.00", "USD 0.00", "USD 4,000.00"]]);
  assert.deepEqual([split.invoices[0].split, split.invoices[0].shares, split.invoices[0].left], [true, "USD 11,000.00 to award-1 and USD 4,000.00 to award-2", "USD 0.00"]);
  assert.equal(view.worked.invoices[0].split, false);
  assert.equal(view.corrected.awards[0].spent, "USD 14,999.99");
  assert.notEqual(view.corrected.reconciliationSha256, view.worked.reconciliationSha256);
  assert.deepEqual(computed("two-currencies").totals.map((total) => [total.currency, total.outstanding]), [["EUR", "EUR 8,000.00"], ["USD", "USD 60,000.00"]]);
});

test("each refusal has a plain reason and no figures", () => {
  assert.equal(view.computed.length + view.refused.length, 17);
  assert.equal(view.refused.length, 13);
  const codes = Object.fromEntries(view.refused.map((item) => [item.id, item.code]));
  assert.equal(codes["split-one-cent-over"], "EXPENSE_OVERALLOCATED");
  assert.equal(codes["bank-reference-twice"], "DUPLICATE_SETTLEMENT");
  assert.equal(codes["invoice-corrected-old-allocation"], "EXPENSE_REVISION_MISMATCH");
  assert.equal(codes["receipt-permission-withdrawn"], "EVIDENCE_UNAVAILABLE");
  assert.equal(codes["expense-unrelated-payroll"], "EXPENSE_INELIGIBLE");
  for (const item of view.refused) {
    assert.equal(item.reason, AWARD_REFUSALS[item.code]);
    assert.doesNotMatch(JSON.stringify(item), /USD|EUR|\d{4,}\.\d\d/);
  }
});

test("a tampered digest is refused", () => {
  const tampered = structuredClone(raw);
  tampered.cases[0].outcome.json = tampered.cases[0].outcome.json.replace('"6000000"', '"6000001"');
  assert.throws(() => decodeGrantAward(tampered), /does not match its digest/);
  assert.deepEqual(readGrantAward(tampered), { kind: "unavailable", message: "A recorded case does not match its digest." });
});

test("a figure that no longer adds up is refused, and the page then has no figures", () => {
  const bad = (change, id = "worked") => resealed(id, "outcome", (value) => change(value.result));
  assert.throws(() => decodeGrantAward(bad((r) => { r.awards[0].outstandingMinor = "6000001"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.awards[0].unspentReceiptsMinor = "2500001"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.awards[0].settledReceiptsMinor = "5000000"; r.awards[0].outstandingMinor = "5000000"; r.awards[0].unspentReceiptsMinor = "3500000"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.awards[0].eligibleSpendAheadOfReceiptsMinor = "1"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.currencyTotals[0].outstandingMinor = "1"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.currencyTotals[0].currency = "USD"; }, "two-currencies")), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.allocatedExpenses[0].unallocatedEligibleMinor = "1"; })), /do not agree/);
  // Restricted money can never be shown as available for unrelated payroll, and the review state can never read as done.
  assert.throws(() => decodeGrantAward(bad((r) => { r.awards[0].availableForUnrelatedPayrollMinor = "2500000"; })), ZodError);
  assert.throws(() => decodeGrantAward(bad((r) => { r.reportState = "reviewed"; })), ZodError);
  assert.throws(() => decodeGrantAward(resealed("receipt-promised", "outcome", (value) => { value.code = "SOMETHING_NEW"; })), ZodError);
  const read = readGrantAward(bad((r) => { r.awards[0].outstandingMinor = "6000001"; }));
  assert.deepEqual(read, { kind: "unavailable", message: "The recorded grant figures do not agree with each other." });
  assert.deepEqual(readGrantAward({ ...raw, schema: "gefi.grant-award-view.v2" }), { kind: "unavailable", message: "The recorded grant reconciliation could not be read." });
  assert.equal(readGrantAward().kind, "ready");
});

test("the section has no control, keeps the review state visible and renders no figures when unavailable", () => {
  const source = readFileSync(new URL("../../components/m8/grant-award-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /<(button|input|select|textarea|form|Form|Link|a)\b/);
  assert.match(source, /These are invented records, not an award of this project/);
  assert.match(source, /independent review required<\/b>\. Nobody has reviewed these figures/);
  assert.match(source, /No figures are shown/);
  // Every figure sits inside the branch that needs a readable record.
  const [beforeBranch, afterBranch] = source.split("{!view ? (");
  assert.doesNotMatch(beforeBranch, /view\.(worked|computed|refused)/);
  assert.match(afterBranch.split(") : (")[0], /Grant reconciliation unavailable/);
  assert.doesNotMatch(afterBranch.split(") : (")[0], /view\.(worked|computed|refused)/);
  assert.equal(AWARD_UNAVAILABLE.length, 4);
  assert.doesNotMatch(source, /certif|complian/i);
});

test("charges and invoices in a result must be the input's own, and the worked sentence needs no spend ahead of receipts", () => {
  const bad = (change, id = "split-two-awards") => resealed(id, "outcome", (value) => change(value.result));
  // Moving money between the two charges of one invoice keeps every total, so only the link to the input catches it.
  assert.throws(() => decodeGrantAward(bad((r) => { r.charges[0].amountMinor = "1000000"; r.charges[1].amountMinor = "500000"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.charges.pop(); r.allocatedExpenses[0].allocatedMinor = "1100000"; r.allocatedExpenses[0].unallocatedEligibleMinor = "400000"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.allocatedExpenses[0].revision = "invoice-v9"; })), /do not agree/);
  assert.throws(() => decodeGrantAward(bad((r) => { r.allocatedExpenses[0].eligibleMinor = "1600000"; r.allocatedExpenses[0].unallocatedEligibleMinor = "100000"; })), /do not agree/);
  // A worked case in which more was spent than received would make "so … is unspent" untrue.
  const ahead = structuredClone(raw);
  const worked = ahead.cases.find((item) => item.id === "worked");
  const input = JSON.parse(worked.input.json), outcome = JSON.parse(worked.outcome.json);
  input.receipts[0].amountMinor = "1000000";
  Object.assign(outcome.result.awards[0], { settledReceiptsMinor: "1000000", outstandingMinor: "9000000", unspentReceiptsMinor: "0", eligibleSpendAheadOfReceiptsMinor: "500000" });
  Object.assign(outcome.result.currencyTotals[0], { settledReceiptsMinor: "1000000", outstandingMinor: "9000000", unspentReceiptsMinor: "0", eligibleSpendAheadOfReceiptsMinor: "500000" });
  for (const [part, value] of [["input", input], ["outcome", outcome]]) {
    worked[part].json = `${JSON.stringify(value, null, 2)}\n`;
    worked[part].sha256 = createHash("sha256").update(worked[part].json).digest("hex");
  }
  assert.deepEqual(readGrantAward(ahead), { kind: "unavailable", message: "The recorded grant figures do not agree with each other." });
});
