import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./cash-need-observed.json" with { type: "json" };
import { DEFAULT_NEED_CASE, NEED_CASES, comparisonValues, dayName, decodeCashNeed, readCashNeed } from "./cash-need.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
/** Changes one record and gives it a matching digest, so only the agreement checks can refuse it. */
function resealed(id, part, change) {
  const copy = structuredClone(raw);
  const record = (id === "invoice" ? copy.invoice : copy.cases.find((item) => item.id === id))[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}
const outcome = (id) => JSON.parse(raw.cases.find((item) => item.id === id).outcome.json);

test("the recorded sources and plan are the committed files", () => {
  assert.equal(raw.producers.length, 2);
  for (const { path, sha256 } of [...raw.producers, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
});

test("every recorded case reads, and the default is payroll first", () => {
  assert.equal(DEFAULT_NEED_CASE, "payroll-first");
  assert.deepEqual(NEED_CASES.map((item) => item.id), [
    "payroll-first", "receipt-first", "order-not-known", "funding-one-cent-short", "funding-covers-need",
    "group-transfer-arrives-late", "group-transfer-on-payment-day", "group-transfer-arrives-early", "group-rate-missing",
  ]);
  for (const { id } of NEED_CASES) assert.equal(decodeCashNeed(raw, id).id, id);
  assert.equal(decodeCashNeed(raw).id, "payroll-first");
});

test("one company: the lead says who is short, when and by how much", () => {
  const first = decodeCashNeed(raw).body;
  assert.equal(first.lead, "synthetic-co is short of its minimum by USD 45,000.00 on Monday 2027-02-15. The same day still closes at USD 85,000.00, so a closing balance alone would not show it.");
  assert.deepEqual(first.row, {
    entityId: "synthetic-co", currency: "USD", bookCash: "USD 125,000.00", restricted: "USD 40,000.00", spendable: "USD 85,000.00", minimum: "USD 10,000.00",
    lowest: "USD −35,000.00", close: "USD 85,000.00", short: "USD 45,000.00", shortOn: "2027-02-15",
  });
  assert.equal(first.funding, null);
  const receipt = decodeCashNeed(raw, "receipt-first").body;
  assert.match(receipt.lead, /^Nobody is short: synthetic-co stays at or above its minimum of USD 10,000\.00/);
  assert.deepEqual([receipt.row.short, receipt.row.shortOn, receipt.row.lowest], ["Not short", null, "USD 85,000.00"]);
});

test("one company: an unknown same-day order is a range with no earliest date", () => {
  assert.equal(outcome("order-not-known").result.need.minimumDate, null);
  const unknown = decodeCashNeed(raw, "order-not-known").body;
  assert.match(unknown.lead, /^synthetic-co may be short of its minimum by anything from USD 0\.00 to USD 45,000\.00 on Monday 2027-02-15\. It depends on which same-day item clears first/);
  assert.deepEqual([unknown.row.short, unknown.row.lowest], ["USD 0.00 to USD 45,000.00", "USD −35,000.00 to USD 85,000.00"]);
  assert.ok(unknown.events.every((event) => event.order === "Order within the day not recorded"));
});

test("one company: funding one cent short leaves one cent", () => {
  // The need is measured before funding, so a funded case never leads with an unqualified "is short".
  for (const id of ["funding-one-cent-short", "funding-covers-need"]) {
    assert.match(decodeCashNeed(raw, id).body.lead, /^Before the funding recorded as in place: synthetic-co is short of its minimum by USD 45,000\.00 on Monday 2027-02-15\./);
  }
  assert.deepEqual(decodeCashNeed(raw, "funding-one-cent-short").body.funding, { inPlace: "USD 44,999.99", uncovered: "USD 0.01 is left uncovered." });
  assert.deepEqual(decodeCashNeed(raw, "funding-covers-need").body.funding, { inPlace: "USD 45,000.00", uncovered: "Nothing is left uncovered." });
});

test("group: a company is short while the group total stays positive", () => {
  const late = decodeCashNeed(raw, "group-transfer-arrives-late").body;
  assert.equal(late.lead, "sub-eu is short of its minimum by EUR 60,000.00 on Monday 2027-02-08. The group total that day is USD 471,000.00.");
  assert.match(late.groupNote, /stays above zero on every day shown.*A positive group total does not cover a company that is short\.$/);
  assert.deepEqual(late.rows.map((row) => row.short), ["Not short", "EUR 60,000.00", "Not short"]);
  assert.match(late.transfers[0].text, /^parent-us sends USD 108,000\.00 on Friday 2027-02-05\. sub-eu receives EUR 100,000\.00 on Tuesday 2027-02-09\.$/);
  assert.deepEqual(late.rateSources, ["synthetic-fixing"]);
  assert.deepEqual(late.rates, ["1 EUR = 1.08 USD (1.10 on 2027-02-07)", "1 GBP = 1.25 USD"]);
  const monday = late.days.find((day) => day.date === "2027-02-08");
  assert.deepEqual(monday.entities.map((cell) => [cell.own, cell.translated]), [["USD 393,250.00", null], ["EUR −50,000.00", "USD −54,000.00"], ["GBP 19,000.00", "USD 23,750.00"]]);
  assert.deepEqual([monday.inTransit, monday.inTransitIds, monday.rounding, monday.group], ["USD 108,000.00", ["fund-eu"], "USD 0.00", "USD 471,000.00"]);
  const sameDay = decodeCashNeed(raw, "group-transfer-on-payment-day").body;
  assert.match(sameDay.lead, /^sub-eu may be short of its minimum by anything from EUR 0\.00 to EUR 60,000\.00 on Monday 2027-02-08\./);
  const early = decodeCashNeed(raw, "group-transfer-arrives-early").body;
  assert.match(early.lead, /^Nobody is short/);
  assert.doesNotMatch(early.groupNote, /does not cover/);
});

test("group: lines, money on its way and rounding add up to the total on every recorded day", () => {
  for (const id of ["group-transfer-arrives-late", "group-transfer-on-payment-day", "group-transfer-arrives-early"]) {
    const rows = outcome(id).result.cutoffs;
    assert.equal(rows.length, 14);
    for (const row of rows) {
      const lines = row.entities.reduce((sum, cell) => sum + BigInt(cell.translatedMinor), 0n) + BigInt(row.inTransitMinor) + BigInt(row.roundingMinor);
      assert.equal(lines, BigInt(row.groupMinor), `${id} ${row.date}`);
    }
  }
});

test("group: a missing rate is refused with no figures", () => {
  const view = decodeCashNeed(raw, "group-rate-missing").body;
  assert.equal(view.status, "refused");
  assert.equal(view.lead, "Results withheld: there is no GBP exchange rate for Saturday 2027-02-06.");
  for (const key of ["rows", "days", "groupNote"]) assert.ok(!(key in view), key);
  // A refusal that names a rate the input does hold is not believed.
  assert.throws(() => decodeCashNeed(resealed("group-rate-missing", "outcome", (value) => { value.field = "EUR@2027-02-06"; }), "group-rate-missing"), /do not agree/);
});

test("the invoice accounts for its face amount on every date and accuracy is not assessed", () => {
  const { invoice } = decodeCashNeed(raw);
  assert.deepEqual(invoice.rows.map((row) => [row.date, row.received, row.writtenOff, row.unresolved, row.owed]), [
    ["2027-01-15", "0", "0", "4,000", "10,000"], ["2027-01-25", "0", "0", "6,000", "10,000"], ["2027-02-02", "0", "0", "6,000", "10,000"],
    ["2027-02-05", "1,500", "0", "6,000", "8,500"], ["2027-02-10", "1,500", "2,500", "3,500", "6,000"],
  ]);
  assert.match(invoice.rows[0].promise, /^6,000 still to come, due 2027-02-01 \(promise p1, revision 1\)$/);
  assert.match(invoice.rows[3].promise, /^2,500 still to come, due 2027-03-01 \(promise p1, revision 2\)$/);
  assert.deepEqual(invoice.payment.map((row) => row.status), ["Waiting for approval", "Approved. No settlement has been seen at the bank", "Settled: approved, and separately seen at the bank"]);
  assert.match(invoice.accuracy, /^Accuracy: not assessed\./);
});

test("each form carries the other form's address values", () => {
  assert.deepEqual(comparisonValues({ baseline: "constant-burn", comparison: "delayed-collection", runtime: "python", need: "payroll-first", other: "x" }),
    [["baseline", "constant-burn"], ["comparison", "delayed-collection"], ["runtime", "python"]]);
  assert.deepEqual(comparisonValues({ baseline: ["a", "b"], runtime: undefined }), []);
  assert.equal(dayName("2027-02-05"), "Friday 2027-02-05");
});

test("unknown and repeated selections are refused", () => {
  for (const selection of ["", "missing", "__proto__", ["payroll-first"], ["payroll-first", "receipt-first"]]) {
    assert.equal(readCashNeed(selection).kind, "unavailable", JSON.stringify(selection));
  }
  assert.equal(readCashNeed().kind, "ready");
});

test("changed bytes and figures that disagree are refused", () => {
  const bytes = structuredClone(raw);
  bytes.cases[0].outcome.json = bytes.cases[0].outcome.json.replace('"4500000"', '"4500001"');
  assert.throws(() => decodeCashNeed(bytes), /digest/);
  for (const change of [
    (value) => { value.result.need.maximumMinor = "4500001"; },
    (value) => { value.result.openingSpendableMinor = "8500001"; },
    (value) => { value.result.closingMinor = "8499999"; },
    (value) => { value.result.days[0].closeMinor = "8499999"; },
    (value) => { value.result.uncoveredAfterBridge.maximumMinor = "0"; },
    (value) => { value.result.orderKnown = false; },
    (value) => { value.result.need.maximumDate = null; },
    (value) => { value.result.version = "cash-order-gap-reference-2.0.0"; },
  ]) assert.throws(() => decodeCashNeed(resealed("payroll-first", "outcome", change)), /do not agree/);
  assert.throws(() => decodeCashNeed(resealed("payroll-first", "input", (value) => { value.restrictedCashMinor = "0"; })), /do not agree/);
  const group = "group-transfer-arrives-late";
  for (const change of [
    (value) => { value.result.cutoffs[7].groupMinor = "47100001"; },
    (value) => { value.result.cutoffs[7].inTransitMinor = "0"; },
    (value) => { value.result.cutoffs[7].inTransitIds = ["fee-uk"]; },
    (value) => { value.result.breaches = []; },
    (value) => { value.result.status = "within_floors"; },
    (value) => { value.result.groupPositive = false; },
    (value) => { value.result.rateSources = ["market"]; },
    (value) => { value.result.entities[1].need.maximumMinor = "1"; },
    (value) => { value.result.version = "group-cash-reference-2.0.0"; },
  ]) assert.throws(() => decodeCashNeed(resealed(group, "outcome", change), group), /do not agree/);
  for (const change of [
    (value) => { value.views[3].cashReceivedMinor = "1501"; },
    (value) => { value.views[4].outstandingMinor = "8500"; },
    (value) => { value.accuracy.status = "assessable"; },
    (value) => { value.views.pop(); },
  ]) assert.throws(() => decodeCashNeed(resealed("invoice", "outcome", change)), /do not agree/);
  // An extra field anywhere in a record is a schema failure, shown as one plain sentence.
  const extra = resealed("payroll-first", "outcome", (value) => { value.result.note = "x"; });
  assert.throws(() => decodeCashNeed(extra));
});
