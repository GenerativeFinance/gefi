import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./fund-reconciliation-observed.json" with { type: "json" };
import { FUND_CHECKS, FUND_UNAVAILABLE_ACTIONS, catalogueValues, decodeFundReconciliation, exactText, multipleText, rateText2, readFundReconciliation, wholeText } from "./fund-reconciliation-view.ts";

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

test("the recorded sources and plan are the committed files", () => {
  for (const { path, sha256 } of [...raw.producers, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
  assert.equal(raw.producers[0].path, "services/quant-engine/gefi_quant/fund_reconciliation.py");
});

test("the page leads with the payout that leaves 80,000 and 1.00×", () => {
  const view = decodeFundReconciliation(raw);
  assert.equal(view.check, "value");
  assert.deepEqual([view.lead.marked, view.lead.paidOut, view.lead.expected, view.lead.reported, view.lead.multiple], ["100,000", "20,000", "80,000", "80,000", "1.00×"]);
  assert.deepEqual([view.contrast.multiple, view.contrast.markAccepted], ["1.20×", true]);
});

test("a blocked value has no multiple", () => {
  const { blocked } = decodeFundReconciliation(raw, "value");
  assert.deepEqual([blocked.explained, blocked.reported, blocked.unexplained, blocked.multiple], [false, "100,000", "20,000", null]);
  const forced = resealed((report) => report.value[1].outcome, (value) => { value.result.tvpi = { numerator: "6", denominator: "5" }; });
  assert.throws(() => decodeFundReconciliation(forced, "value"), /do not agree/);
});

test("the existing code's contrast must be on the same facts as the blocked case", () => {
  const altered = structuredClone(raw);
  altered.producerContrast.input.json = altered.producerContrast.input.json.replace("2026-03-31", "2026-03-30");
  assert.throws(() => decodeFundReconciliation(altered, "value"), /does not match its digest/);
  const otherValue = resealed((report) => report.producerContrast.input, (value) => { value.net.residualValueMinor = "90000"; });
  assert.throws(() => decodeFundReconciliation(otherValue, "value"), /do not agree/);
  const otherPayout = resealed((report) => report.producerContrast.input, (value) => { value.net.flows[1].distributionMinor = "10000"; });
  assert.throws(() => decodeFundReconciliation(otherPayout, "value"), /do not agree/);
  const otherMultiple = resealed((report) => report.producerContrast.outcome, (value) => { value.result.netTvpi = { numerator: "3", denominator: "2" }; });
  assert.throws(() => decodeFundReconciliation(otherMultiple, "value"), /do not agree/);
});

test("the facility caption is only shown when the record has the rate rising and the gain falling", () => {
  const gainUp = resealed((report) => report.facility.outcome, (value) => { value.result.withFacility.cashGainMinor = "12000"; value.result.gainChangeMinor = "2000"; });
  assert.throws(() => decodeFundReconciliation(gainUp, "rates"), /do not agree/);
  const rateDown = resealed((report) => report.facility.outcome, (value) => { value.result.withFacility.annualRate = "0.05"; });
  assert.throws(() => decodeFundReconciliation(rateDown, "rates"), /do not agree/);
});

test("the declared order decides the holdings, and an unknown order withholds them", () => {
  const view = decodeFundReconciliation(raw, "order");
  assert.equal(view.check, "order");
  assert.deepEqual(view.rows.map((row) => [row.stated, row.established, row.holders.map((holder) => holder.after)]), [
    ["Split, then transfer", true, ["190", "10"]], ["Transfer, then split", true, ["180", "20"]], ["Not recorded", false, [null, null]],
  ]);
  assert.equal(view.rows[2].ordersTried, 2);
  assert.deepEqual([view.renamed.stated, view.renamed.holders.map((holder) => holder.after)], ["Split, then transfer", ["190", "10"]]);
  assert.match(view.renamed.listed, /^a1 \(transfer\), z9 \(split\)$/);
});

test("a note converts once, whole requests only, and the leftover is owed only when agreed", () => {
  const view = decodeFundReconciliation(raw, "conversion");
  assert.equal(view.check, "conversion");
  const [halves, wholes, repeated, agreed, silent] = view.rows;
  assert.deepEqual([halves.principal, halves.price, halves.entitlement, halves.issued, halves.converted], ["100,000", "10", "10,000", "10,000", true]);
  assert.deepEqual([wholes.issued, wholes.converted, wholes.requests[0].result], ["0", false, "Refused whole: more than the note allows"]);
  assert.deepEqual(repeated.requests.map((row) => row.result.startsWith("Repeat")), [false, true, false, true]);
  assert.equal(repeated.issued, "10,000");
  assert.deepEqual([agreed.leftover, agreed.leftoverResult], ["7", "7 owed in cash, once"]);
  assert.equal(silent.leftoverResult, "7 left open: no rule was agreed");
});

test("installments show exact payout, displayed payout and the adjustment for every class", () => {
  const view = decodeFundReconciliation(raw, "installments");
  assert.equal(view.check, "installments");
  const [tiers, fall] = view.cases;
  assert.equal(tiers.reconciled, true);
  assert.deepEqual(tiers.rows.map((row) => `${row.installment} ${row.classId} ${row.change}`), ["1 com 0", "1 pref 60", "2 com 30", "2 pref 40", "3 com 0", "3 pref 0", "4 com 20", "4 pref 0"]);
  assert.ok(tiers.rows.every((row) => row.adjustment === "0" && row.payable));
  assert.equal(fall.reconciled, false);
  assert.deepEqual(fall.rows.map((row) => [row.classId, row.exact, row.displayed, row.adjustment, row.change]), [
    ["a", "4 2/7", "4", "−2/7", "4"], ["b", "4 2/7", "4", "−2/7", "4"], ["c", "1 3/7", "2", "+4/7", "2"],
    ["a", "4 5/7", "5", "+2/7", "1"], ["b", "4 5/7", "5", "+2/7", "1"], ["c", "1 4/7", "1", "−4/7", "−1"],
  ]);
  const last = fall.rows.at(-1);
  assert.deepEqual([last.falls, last.payable, last.status], [true, false, "Withheld: a displayed payout would fall"]);
  assert.equal(new Set([...tiers.rows, ...fall.rows].map((row) => row.key)).size, 14);
  // The page words the status itself and never repeats the module's out-of-date "until #1242 is decided".
  assert.ok(!JSON.stringify(view).includes("1242") && !JSON.stringify(view).includes("rounding_policy"));
});

test("an exact payout that does not match the reported adjustment is refused", () => {
  const broken = resealed((report) => report.installments[1].outcome, (value) => { value.result.waterfallAtCumulative[1].classes[2].payoutExactMinor.numerator = "12"; });
  assert.throws(() => decodeFundReconciliation(broken, "installments"), /do not agree/);
  const unpaid = resealed((report) => report.installments[0].outcome, (value) => { value.result.installments[1].changeMinor.com = "31"; });
  assert.throws(() => decodeFundReconciliation(unpaid, "installments"), /do not agree/);
});

test("the annual rate is always beside the cash gain, and an unavailable rate is never zero", () => {
  const view = decodeFundReconciliation(raw, "rates");
  assert.equal(view.check, "rates");
  const [agrees, disagrees, two, missing] = view.rows;
  assert.deepEqual([agrees.gain, agrees.reported, agrees.rate, agrees.result], ["10,000", "10.00%", "10.00%", "Agrees with the cash flows"]);
  assert.deepEqual([disagrees.reported, disagrees.rate, disagrees.result, disagrees.tolerance], ["9.00%", null, "Does not agree: 917.43 is left over", "1"]);
  assert.deepEqual([two.rate, two.result], [null, "Unavailable: These cash flows fit more than one rate, so no single rate is stated"]);
  assert.deepEqual([missing.reported, missing.rate, missing.result, missing.gain], [null, null, "Unavailable: No rate was reported", "10,000"]);
  assert.equal(rateText2(null), null);
  for (const row of [disagrees, two, missing]) assert.ok(!Object.values(row).includes("0.00%"));
  const { facility } = view;
  assert.deepEqual(facility.sides.map((row) => [row.gain, row.rate, row.paid, row.paidOn]), [["10,000", "10.00%", "100,000", "2025-01-01"], ["8,000", "45.87%", "102,000", "2025-10-20"]]);
  assert.deepEqual([facility.gainChange, facility.comparable], ["−2,000", true]);
  const forced = resealed((report) => report.rates[3].outcome, (value) => { value.result.annualRate = "0"; });
  assert.throws(() => decodeFundReconciliation(forced, "rates"), /do not agree/);
});

test("gross, fees, carry and net are shown with every check", () => {
  for (const { id } of FUND_CHECKS) {
    const { bridge } = decodeFundReconciliation(raw, id);
    assert.deepEqual(bridge.map((row) => row.result), ["Adds up exactly", "Refused: the four amounts differ by 100"]);
    assert.deepEqual([bridge[0].gross, bridge[0].fees, bridge[0].carry, bridge[0].net], ["1,000", "20", "80", "900"]);
  }
});

test("altered bytes, an unknown check and a repeated parameter show nothing", () => {
  const tampered = structuredClone(raw);
  tampered.value[0].outcome.json = tampered.value[0].outcome.json.replace('"80000"', '"90000"');
  assert.throws(() => decodeFundReconciliation(tampered), /does not match its digest/);
  assert.throws(() => decodeFundReconciliation({ ...raw, schema: "other" }));
  assert.throws(() => decodeFundReconciliation({ ...raw, extra: true }));
  assert.deepEqual(readFundReconciliation("missing"), { kind: "unavailable", message: "The address names a fund check that is not recorded." });
  assert.deepEqual(readFundReconciliation(["value", "rates"]), { kind: "unavailable", message: "The address names more than one fund check." });
  for (const { id } of FUND_CHECKS) assert.equal(readFundReconciliation(id).kind, "ready");
});

test("held functions are information only", () => {
  assert.deepEqual(FUND_UNAVAILABLE_ACTIONS.map((item) => item.name), ["Create draft report input", "Share or export", "Release distribution"]);
  for (const { reason } of FUND_UNAVAILABLE_ACTIONS) {
    assert.match(reason, /^Unavailable\. /);
    assert.doesNotMatch(reason, /\b(paid|saved|sent|released|created|exported)\b/i);
  }
  const source = readFileSync(new URL("../../components/m8/fund-reconciliation-view.tsx", import.meta.url), "utf8");
  assert.equal((source.match(/<button/g) ?? []).length, 1, "the only button chooses a recorded check");
  assert.doesNotMatch(source, /Draft saved|Payment sent|Distribution released|method="post"/i);
});

test("the catalogue filters are carried and nothing else is", () => {
  assert.deepEqual(catalogueValues({ q: "fund", family: ["a", "b"], evidence: "passed", availability: "recorded", fund: "rates", comparison: "x" }), [["q", "fund"], ["evidence", "passed"], ["availability", "recorded"]]);
});

test("formatting stays exact", () => {
  assert.equal(wholeText("-2000"), "−2,000");
  assert.equal(multipleText({ numerator: "23", denominator: "22" }), "1.05×");
  assert.equal(rateText2("0.4586885265"), "45.87%");
  assert.equal(rateText2("-0.5"), "−50.00%");
  assert.equal(exactText({ numerator: "33", denominator: "7" }), "4 5/7");
  assert.equal(exactText({ numerator: "-4", denominator: "7" }), "−4/7");
});
