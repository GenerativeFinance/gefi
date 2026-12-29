// What the page says about ways to close a gap, and how its form becomes terms (#1568).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BLOCKED, blankOption, comparisonResponse, formOfOption, givenAway, OPEN, optionOf, percent } from "./financing-comparison.ts";

const rules = readFileSync(new URL("../../../../../packages/schemas/src/domain/financing-comparison.ts", import.meta.url), "utf8");
const names = (type) => [...rules.match(new RegExp(`type ${type} = ([^;]+);`))[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
const form = (change) => ({ ...blankOption("company", "USD"), id: "way", source: "a guess", amount: "1,000.50", expectedOn: "2027-02-01", ...change });

test("every reason of the rules has a sentence", () => { assert.deepEqual(Object.keys(BLOCKED).sort(), names("Blocked")); assert.deepEqual(Object.keys(OPEN).sort(), names("Open")); });

test("a form becomes terms and back without losing a cent or a share", () => {
  for (const entered of [form({ instrument: "grant", awarded: "no", restricted: "yes", fees: [{ amount: "0.50", when: "kept_back", paidOn: "" }, { amount: "3", when: "day", paidOn: "2027-02-03" }] }), form({ instrument: "credit", limit: "5000", owed: "0", repayments: [{ paidOn: "2027-03-01", principal: "1000.50", cost: "7" }] }), form({ instrument: "credit" }), form({ instrument: "equity", sharesBefore: "9,000,000", sharesIssued: "1", maxDilution: "12.5" }), form({ instrument: "equity", sharesBefore: "9", sharesIssued: "1" })]) {
    const made = optionOf(entered, 2); assert.ok("option" in made, JSON.stringify(made)); assert.equal(made.option.amountMinor, "100050"); assert.deepEqual(optionOf(formOfOption(made.option, 2), 2), made);
  }
  assert.equal(optionOf(form({ instrument: "credit" }), 2).option.limitMinor, null); assert.equal(optionOf(form({ instrument: "equity", sharesBefore: "9", sharesIssued: "1", maxDilution: "12.5" }), 2).option.maxDilutionBps, 1250);
});

test("wrong entries are named, and nothing is guessed", () => {
  assert.match(optionOf(form({ instrument: "grant", amount: "1.005" }), 2).problem, /way: enter each amount/); assert.match(optionOf(form({ instrument: "equity", sharesBefore: "9", sharesIssued: "1", maxDilution: "101" }), 2).problem, /percentage up to 100/);
  for (const change of [{ instrument: "" }, { instrument: "grant", amount: "0" }, { instrument: "equity", sharesBefore: "9", sharesIssued: "1.5" }, { instrument: "grant", fees: [{ amount: "1", when: "day", paidOn: "" }] }]) assert.match(optionOf(form(change), 2).problem, /missing or not valid/, JSON.stringify(change));
  assert.equal(percent(1000), "10.00%"); assert.equal(percent(5), "0.05%");
  assert.equal(givenAway({ sharesIssued: "1000000", sharesAfter: "10000000", bpsRoundedDown: 1000 }), "10.00%"); assert.equal(givenAway({ sharesIssued: "1000001", sharesAfter: "10000001", bpsRoundedDown: 1000 }), "Over 10.00%");
});

test("an unknown reason in an answer is refused rather than left out", () => {
  const option = optionOf(form({ instrument: "grant", awarded: "yes", restricted: "no" }), 2).option, row = { id: "way", instrument: "grant", arrivesOn: "2027-02-01", netMinor: "1", closes: false, blocked: ["entity_mismatch"], open: [], figures: null, dilution: null };
  const answer = (blocked) => ({ id: crypto.randomUUID(), madeBy: crypto.randomUUID(), madeAt: "2027-01-01T00:00:00.000Z", options: [option], comparison: { gapSha256: "a".repeat(64), comparisonSha256: "b".repeat(64), entityId: "company", currency: "USD", minorDigits: 2, neededMinor: "1", firstBreachOn: null, lastUsefulDay: null, options: [{ ...row, blocked }] } });
  assert.equal(comparisonResponse.safeParse(answer(["entity_mismatch"])).success, true); assert.equal(comparisonResponse.safeParse(answer(["something_new"])).success, false);
});
