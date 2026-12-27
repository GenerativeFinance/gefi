import { test } from "node:test";
import assert from "node:assert/strict";
import { effectText, outcome, receiptsView } from "./agent-receipts.ts";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";

const receipt = (auditId, patch = {}) => ({ auditId, createdAt: "2026-12-27T10:00:00.000Z", schema: "gefi.agent.tool-receipt.v1", tool: "list_jobs", effect: "read",
  method: "GET", path: "/v1/projects/alpha/jobs", httpStatus: 200, inputSha256: "a".repeat(64), resultSha256: "b".repeat(64), ...patch });

test("a 200 shows the server's receipts unchanged, in its order, and says when older ones are cut", () => {
  const view = receiptsView(200, { items: [receipt("b"), receipt("a")], limit: 100, truncated: true });
  assert.equal(view.phase, "loaded");
  assert.deepEqual(view.items.map((r) => r.auditId), ["b", "a"]);
  assert.equal(view.truncated, true);
  assert.deepEqual(receiptsView(200, { items: [], limit: 100, truncated: false }), { phase: "empty" });
});

test("a receipt missing a field, with a short digest or an unknown schema, discards the whole answer", () => {
  const { resultSha256: _, ...partial } = receipt("a");
  for (const item of [partial, receipt("a", { inputSha256: "abc" }), receipt("a", { schema: "v2" }), receipt("a", { effect: "approve" })])
    assert.equal(receiptsView(200, { items: [receipt("ok"), item], limit: 100, truncated: false }).phase, "unavailable");
  assert.equal(receiptsView(200, { items: [receipt("a")] }).phase, "unavailable");
});

test("refusals are never shown as an empty history", () => {
  const signedOut = receiptsView(401, { error: "unauthorized" });
  assert.deepEqual([signedOut.phase, signedOut.detail], ["refused", SIGNED_OUT.text]);
  const member = receiptsView(403, { error: "membership_required" });
  assert.deepEqual([member.title, member.error], ["You are not a member of this organization", "membership_required"]);
  assert.match(receiptsView(403, null).detail, /not an empty history/);
});

test("a service without the route, and any failure, show nothing in its place", () => {
  assert.equal(receiptsView(404, { error: "not_found" }).title, "Agent activity is not offered here");
  for (const status of [0, 500, 503]) assert.equal(receiptsView(status, null).detail, `${NO_ANSWER.readText} No earlier receipts are shown meanwhile.`);
});

test("outcome and effect never overstate what a call did", () => {
  assert.deepEqual([200, 201, 404, 429, 503].map((httpStatus) => outcome({ httpStatus }).tone), ["ok", "ok", "refused", "refused", "failed"]);
  assert.equal(effectText({ effect: "read", tool: "list_jobs" }), "Read only");
  assert.match(effectText({ effect: "change", tool: "propose_model" }), /another person must approve/);
  assert.match(effectText({ effect: "change", tool: "run_model" }), /stored the result/);
  for (const tool of ["propose_model", "run_model", "project_cash"]) assert.doesNotMatch(effectText({ effect: "change", tool }), /approved|applied|published|paid/i);
});
