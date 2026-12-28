import assert from "node:assert/strict";
import { test } from "node:test";
import { actionOutcome, actionRequest, offeredActions } from "./governance-actions.ts";

const reviewId = "11111111-1111-4111-8111-111111111111";
const findingId = "22222222-2222-4222-8222-222222222222";
const record = (effectiveStatus, events = [], openFindings = []) => ({
  review: { id: reviewId, requestedBy: "a" }, effectiveStatus, events, openFindings,
});

test("forms follow the record state; stale, blocked and rejected close every action", () => {
  const pending = offeredActions(record("pending"));
  assert.deepEqual([pending.finding, pending.approve, pending.reject, pending.closedReason], [true, true, true, null]);
  const open = offeredActions(record("findings_open", [
    { id: findingId, kind: "finding.opened", actorId: "r", reason: "Gap", payload: { severity: "blocking" } },
    { id: "e2", kind: "finding.remediated", actorId: "a", reason: "Fixed", payload: { findingId } },
  ], [findingId]));
  assert.equal(open.approve, false, "approval is not offered while blocking findings are open");
  assert.equal(open.reject, true);
  assert.equal(open.findings.length, 1);
  assert.equal(open.findings[0].remediations.length, 1);
  for (const status of ["stale", "blocked", "rejected"]) {
    const closed = offeredActions(record(status));
    assert.deepEqual([closed.finding, closed.approve, closed.reject], [false, false, false]);
    assert.match(closed.closedReason, /review/i);
  }
});

test("requests carry exactly the owner API's fields and refuse blank reasons locally", () => {
  assert.deepEqual(actionRequest(reviewId, { action: "finding", reason: "  Gap ", severity: "blocking" }), {
    path: `/api/control/v1/governance/reviews/${reviewId}/findings`, body: { severity: "blocking", reason: "Gap" },
  });
  assert.deepEqual(actionRequest(reviewId, { action: "resolve", reason: "ok", findingId }).body, { findingId, action: "resolve", reason: "ok" });
  assert.deepEqual(actionRequest(reviewId, { action: "reject", reason: "no" }).body, { decision: "reject", reason: "no" });
  assert.match(actionRequest(reviewId, { action: "approve", reason: "   " }).error, /Enter a reason/);
  assert.match(actionRequest(reviewId, { action: "approve", reason: "x".repeat(2049) }).error, /2048/);
  assert.match(actionRequest(reviewId, { action: "remediate", reason: "ok" }).error, /Choose the finding/);
  assert.match(actionRequest("nope", { action: "approve", reason: "ok" }).error, /not valid/);
});

test("only a confirmed 2xx body is recorded; each refusal code is named", () => {
  const decision = { decision: { id: findingId, kind: "decision.recorded", payload: { decision: "approve" } } };
  assert.equal(actionOutcome("approve", 200, decision).tone, "recorded");
  assert.match(actionOutcome("approve", 200, decision, [findingId]).message, /already recorded/);
  assert.equal(actionOutcome("approve", 200, {}).tone, "unknown", "an unrecognized success body is not success");
  assert.equal(actionOutcome("reject", 200, decision).tone, "unknown", "a decision that differs from the request is not success");
  for (const [code, text] of [
    ["assigned_reviewer_required", /assigned to this review/],
    ["assigned_independent_reviewer_required", /did not request/],
    ["finding_owner_required", /opened this finding/],
    ["review_submitter_required", /requested this review/],
    ["immutable_decision", /cannot be changed/],
    ["review_findings_open", /blocking findings are open/],
  ]) assert.match(actionOutcome("approve", 403, { error: code }).message, text);
  assert.equal(actionOutcome("approve", 409, { error: "review_stale" }).tone, "refused");
  assert.equal(actionOutcome("finding", 503, { error: "control_api_unavailable" }).tone, "unknown");
  assert.equal(actionOutcome("finding", 502, null).tone, "unknown");
  assert.equal(actionOutcome("finding", null, null).tone, "unknown");
  assert.equal(actionOutcome("finding", 503, { error: "evidence_adapter_unavailable" }).tone, "refused");
});

test("no decision is offered once every assigned reviewer has decided; findings stay open", () => {
  const decided = (effectiveStatus, ...actors) => ({ ...record(effectiveStatus),
    review: { id: reviewId, requestedBy: "a", reviewerIds: ["r1", "r2"] },
    decisions: actors.map((actorId) => ({ actorId, decision: "approve", createdAt: "2026-12-20T10:00:00.000Z" })) });
  const one = offeredActions(decided("pending", "r1"));
  assert.deepEqual([one.approve, one.reject, one.decisionClosed], [true, true, null]);
  const all = offeredActions(decided("pending", "r1", "r2"));
  assert.deepEqual([all.approve, all.reject, all.finding, all.closedReason], [false, false, true, null]);
  assert.match(all.decisionClosed, /does not count all of those approvals now.*request a new review/);
  const open = offeredActions(decided("findings_open", "r1", "r2"));
  assert.deepEqual([open.approve, open.reject, open.finding], [false, false, true]);
  assert.match(open.decisionClosed, /findings can still be resolved/);
  assert.equal(offeredActions(decided("approved", "r1", "r2")).decisionClosed, null);
});
