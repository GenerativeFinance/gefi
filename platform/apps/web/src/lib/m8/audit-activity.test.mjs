import { test } from "node:test";
import assert from "node:assert/strict";
import { auditView } from "./audit-activity.ts";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";

const event = (id, subjectType = "model") => ({
  id, organizationId: "org", actorId: "u1", kind: "model.created", subjectType, subjectId: "m1", payload: {}, createdAt: "2026-12-01T00:00:00.000Z",
});

test("a 200 shows the server's items unchanged, in its order", () => {
  const items = [event("b", "governance_review"), event("a"), event("c", "tool_call")];
  const view = auditView(200, { items });
  assert.equal(view.phase, "loaded");
  assert.deepEqual(view.items.map((i) => i.id), ["b", "a", "c"]);
  assert.deepEqual(view.items.map((i) => i.subjectType), ["governance_review", "model", "tool_call"]);
});

test("an empty 200 is 'nothing you can view', not 'no activity'", () => {
  assert.deepEqual(auditView(200, { items: [] }), { phase: "empty" });
});

test("refusals keep their reason and are never shown as empty or missing", () => {
  const denied = auditView(403, { error: "permission_denied" });
  assert.equal(denied.phase, "refused");
  assert.equal(denied.error, "permission_denied");
  assert.match(denied.detail, /not a missing record/);
  assert.equal(auditView(403, { error: "membership_required" }).title, "You are not a member of this organization");
  const signedOut = auditView(401, { error: "unauthorized" });
  assert.deepEqual([signedOut.title, signedOut.detail, signedOut.error], ["Sign in to read activity", SIGNED_OUT.text, "unauthorized"]);
  assert.equal(auditView(403, null).error, "forbidden");
});

test("503 and other failures are unavailable with no items", () => {
  const verifier = auditView(503, { error: "identity_verifier_unavailable" });
  assert.equal(verifier.phase, "unavailable");
  assert.match(verifier.detail, /identity service did not answer/);
  const silent = auditView(503, { error: "control_api_unavailable" });
  assert.equal(silent.title, "Activity unavailable");
  assert.equal(silent.detail, `${NO_ANSWER.readText} No earlier activity is shown meanwhile.`);
  for (const status of [500, 502, 504]) {
    const view = auditView(status, { items: [event("leak")] });
    assert.equal(view.phase, "unavailable", String(status));
    assert.equal("items" in view, false);
  }
});

test("a malformed or oversized 200 is unavailable, never partially shown", () => {
  assert.equal(auditView(200, { items: [{ id: "x" }] }).phase, "unavailable");
  assert.equal(auditView(200, {}).phase, "unavailable");
  assert.equal(auditView(200, { items: Array.from({ length: 101 }, (_, i) => event(String(i))) }).phase, "unavailable");
});

test("#112: a role refusal names a permitted next step; other refusals invent none", () => {
  const denied = auditView(403, { error: "permission_denied" });
  assert.deepEqual(denied.next && [denied.next.label, denied.next.href], ["Read a review record you are assigned to", "/reviews/record"]);
  assert.match(denied.next.detail, /owner or admin/);
  assert.equal(auditView(403, { error: "membership_required" }).next, undefined);
  assert.equal(auditView(401, { error: "unauthorized" }).next, undefined);
  assert.equal("next" in auditView(503, null), false);
});
