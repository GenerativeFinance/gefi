import { test } from "node:test";
import assert from "node:assert/strict";
import { chosenMonth, creditState, monthBy, monthName, readMemberNames, readTokenReport, summary, TOKEN_FAILURES } from "./token-usage.ts";

const share = (id, inputTokens = 40, outputTokens = 2) => ({ id, operations: 1, inputTokens, outputTokens });
const report = (change = {}) => ({ month: "2026-12", monthlyTokens: 1000, remainingTokens: 958, usedTokens: 42, beyondReservedTokens: 0, unsettled: [], credits: [],
  byMember: [share("u1")], byProject: [share("p1")], byModel: [share("m1")], ...change });
const answers = (status, body) => async () => Response.json(body, { status });
const read = (body, status = 200, month = "2026-12") => readTokenReport(month, new AbortController().signal, answers(status, body));

test("only a month that has begun can be chosen", () => {
  assert.equal(chosenMonth(undefined, "2026-12"), "2026-12");
  assert.equal(chosenMonth("2025-03", "2026-12"), "2025-03");
  for (const wrong of ["2027-01", "2026-13", "2026-1", "", "2026-12&x=1", ["2026-11", "2026-10"]]) assert.equal(chosenMonth(wrong, "2026-12"), null, String(wrong));
  assert.deepEqual([monthBy("2026-01", -1), monthBy("2026-12", 1), monthName("2026-12")], ["2025-12", "2027-01", "December 2026"]);
});

test("a report is shown only for the month asked for, and only when each table adds up to the total", async () => {
  assert.equal((await read(report())).kind, "ok");
  assert.equal((await read(report(), 200, "2026-11")).kind, "malformed");
  assert.equal((await read(report({ byProject: [share("p1", 1)] }))).kind, "malformed");
  assert.equal((await read(report({ usedTokens: -1 }))).kind, "malformed");
  assert.equal((await read(report({ credits: undefined }))).kind, "malformed");
});

test("a refusal, a missing service and an outage stay different, and none reads as zero use", async () => {
  for (const [status, kind] of [[401, "signed_out"], [403, "denied"], [404, "not_found"], [503, "unavailable"]]) assert.equal((await read({ error: "x" }, status)).kind, kind);
  assert.equal(new Set(Object.values(TOKEN_FAILURES).map(({ title }) => title)).size, 6);
});

test("without the member list the report keeps its IDs", async () => {
  const signal = new AbortController().signal;
  assert.equal((await readMemberNames(signal, answers(200, { items: [{ userId: "u1", displayName: "Ana", email: "a@example.test" }] }))).get("u1"), "Ana");
  assert.equal((await readMemberNames(signal, answers(503, {}))).size, 0);
});

test("the figures say what is unknown, what ended and that no allowance is not zero", () => {
  const values = (...args) => Object.fromEntries(summary(...args).map(({ label, value }) => [label, value]));
  assert.deepEqual(values(report(), "2026-12"), { "Monthly allowance": "1,000", Used: "42", "Left this month": "958" });
  assert.deepEqual(values(report(), "2027-01"), { "Monthly allowance": "1,000", Used: "42", "Unused at the end": "958" });
  const none = summary(report({ monthlyTokens: null, remainingTokens: null }), "2026-12");
  assert.deepEqual([none.length, none[0].value], [2, "Not set"]);
  assert.match(none[0].note, /AI calls are refused/);
  assert.deepEqual(values(report({ beyondReservedTokens: 7, unsettled: [{ tokens: 300 }, { tokens: 1200 }] }), "2026-12"),
    { "Monthly allowance": "1,000", Used: "42", "Left this month": "958", "Held, use unknown": "1,500", "Over the reserved amount": "7" });
});

test("a credit says whether it can still be used", () => {
  const credit = change => ({ creditId: "c", tokens: 100, reversedTokens: 0, remainingTokens: 100, expiresAt: null, ...change }), now = Date.parse("2026-12-27T00:00:00Z");
  assert.equal(creditState(credit(), now), "Available");
  assert.equal(creditState(credit({ remainingTokens: 0, expiresAt: "2026-12-27T00:00:00.000Z" }), now), "Expired");
  assert.equal(creditState(credit({ remainingTokens: 0, reversedTokens: 70 }), now), "Nothing left, 70 taken back");
});
