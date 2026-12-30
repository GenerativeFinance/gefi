import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { checkReason, mayWithdraw, REASON_LIMIT, withdrawApproval } from "./model-withdrawal.ts";

const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
const answer = (status, body) => { const calls = []; globalThis.fetch = async (url, init) => { calls.push({ url, init }); return Response.json(body, { status }); }; return calls; };
const stored = (reason, extra = {}) => ({ activationId: "act-1", status: "revoked", revocation: { reason, createdAt: "2026-12-30T10:00:00.000Z" }, ...extra });
const send = () => withdrawApproval("alpha", "runway-v1", "act-1", "Wrong evidence");

test("only owners and administrators are offered the withdrawal", () => {
  assert.equal(mayWithdraw(["owner"]), true);
  assert.equal(mayWithdraw(["viewer", "admin"]), true);
  for (const role of ["analyst", "viewer", "validator"]) assert.equal(mayWithdraw([role]), false);
});

test("a reason is required, trimmed and limited", () => {
  assert.equal(checkReason(" \n ").ok, false);
  assert.deepEqual(checkReason("  why  "), { ok: true, reason: "why" });
  assert.equal(checkReason("a".repeat(REASON_LIMIT)).ok, true);
  assert.match(checkReason("a".repeat(REASON_LIMIT + 1)).problem, /2049 characters/);
});

test("one request names the exact approval and carries only the reason", async () => {
  const calls = answer(200, stored("Wrong evidence"));
  assert.equal((await send()).kind, "stored");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/control/v1/projects/alpha/model-registry/runway-v1/activations/act-1/revocations");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), { reason: "Wrong evidence" });
});

test("an earlier withdrawal is not presented as this person's", async () => {
  answer(200, stored("Someone else's reason"));
  const result = await send();
  assert.equal(result.kind, "earlier");
  assert.match(result.message, /Yours was not stored/);
});

test("refusals say that nothing was withdrawn", async () => {
  for (const [status, kind] of [[401, "signed_out"], [403, "refused"], [404, "gone"], [400, "refused"]]) {
    answer(status, { error: "x" });
    const result = await send();
    assert.equal(result.kind, kind);
    assert.match(result.message, /Nothing was withdrawn/);
  }
  answer(409, { error: "organization_frozen" });
  assert.match((await send()).message, /Nothing was withdrawn. Your organization is frozen/);
});

test("a lost, failed or unreadable answer is never reported as withdrawn or as unchanged", async () => {
  answer(409, { error: "conflict" });
  assert.equal((await send()).kind, "unknown");
  answer(503, { error: "x" });
  assert.equal((await send()).kind, "unknown");
  answer(200, stored("Wrong evidence", { status: "active" }));
  assert.equal((await send()).kind, "unknown");
  answer(200, stored("Wrong evidence", { activationId: "act-2" }));
  assert.equal((await send()).kind, "unknown");
  globalThis.fetch = async () => { throw new TypeError("network"); };
  assert.equal((await send()).kind, "unknown");
});
