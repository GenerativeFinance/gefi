// What the grant shortlist says, and that its words cover every answer of the shared rules (#1569).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FIELD, fitText, fromBps, grantsResponse, REASON, STATE, toBps } from "./grant-shortlist.ts";
import { GrantCall, GrantProfile } from "@gefi/schemas/domain/grant-shortlist";

const rules = readFileSync(new URL("../../../../../packages/schemas/src/domain/grant-shortlist.ts", import.meta.url), "utf8");

test("every reason, state and stored field has a word", () => {
  const reasons = [...rules.matchAll(/\["(?:met|unmet|unknown)", "([a-z_]+)"\]/g)].map((m) => m[1]);
  assert.ok(new Set(reasons).size >= 12);
  for (const reason of reasons) assert.ok(REASON[reason], reason);
  for (const state of [...rules.match(/CallState = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1])) assert.ok(STATE[state], state);
  for (const key of [...Object.keys(GrantCall.shape), ...Object.keys(GrantProfile.shape)]) assert.ok(FIELD[key], key);
});

test("the effect on a shortfall is told without a chance of winning", () => {
  const money = (minor) => `${minor} units`, known = { fit: "known", needMinor: "140", firstBreachOn: "2027-02-15", leftWithSmallestMinor: "90", leftWithLargestMinor: "0" };
  assert.equal(fitText({ ...known, timing: "before_breach" }, money), "Of 140 units, the smallest award leaves 90 units open and the largest leaves nothing open.");
  assert.match(fitText({ ...known, timing: "after_breach" }, money), /too late.*2027-02-15.*All 140 units stay open/);
  assert.match(fitText({ ...known, timing: "unknown" }, money), /does not say when.*all 140 units stay open/);
  assert.equal(fitText({ fit: "unknown", reason: "other_currency" }, money), "Another currency than the calculation.");
});

test("a percentage is exact, and anything unclear is refused", () => {
  for (const [text, bps] of [["25", 2500], ["12.5", 1250], ["0.01", 1], ["0", 0], ["100", 10000], ["100.01", null], ["-1", null], ["1.234", null], ["", null], ["25%", null]]) assert.equal(toBps(text), bps, text);
  for (const bps of [0, 1, 1250, 2500, 10000]) assert.equal(toBps(fromBps(bps)), bps);
});

test("an answer without its list of decisions is refused, not read as an empty shortlist", () => {
  const answer = { readerId: crypto.randomUUID(), projectId: "p", readAt: "2027-01-01T00:00:00Z", profile: null, calls: [], entries: [], searches: [], may: { write: false }, people: null };
  assert.equal(grantsResponse.safeParse(answer).success, true);
  for (const key of Object.keys(answer)) { const { [key]: _gone, ...rest } = answer; assert.equal(grantsResponse.safeParse(rest).success, false, key); }
});
