import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { earlierReviewText, newReviewOutcome, newReviewRequest, offersNewReview } from "./governance-new-review.ts";

const [r1, r2] = [randomUUID(), randomUUID()];
const earlier = { id: randomUUID(), modelId: randomUUID(), artifactId: randomUUID(), reviewerIds: [r1, r2], scope: { intendedUse: "Synthetic research" } };
const input = (change = {}) => ({ artifactId: earlier.artifactId, reviewers: `${r1}, ${r2}`, reason: "Policy changed", ...change });
const request = (change) => newReviewRequest({ review: earlier }, input(change));
const at = "2026-12-20T10:00:00.000Z";
const decided = (...rows) => rows.map(([actorId, decision]) => ({ actorId, decision, createdAt: at }));

test("the form is offered for a stale, rejected or uncounted record only", () => {
  const offer = (effectiveStatus, decisions = []) => offersNewReview({ effectiveStatus, review: earlier, decisions });
  assert.deepEqual(["stale", "rejected", "blocked", "pending", "findings_open", "approved"].map((status) => offer(status)), [true, true, false, false, false, false]);
  assert.equal(offer("pending", decided([r1, "approve"])), false, "one reviewer has not decided");
  assert.equal(offer("pending", decided([r1, "approve"], [r2, "approve"])), true);
});

test("the body carries exactly the owner API's fields, from the loaded record and the typed text", () => {
  assert.deepEqual(request({ reviewers: ` ${r1.toUpperCase()}\n${r2} `, reason: " Policy changed " }), {
    path: "/api/control/v1/governance/reviews",
    body: { modelId: earlier.modelId, artifactId: earlier.artifactId, intendedUse: "Synthetic research", reviewerIds: [r1, r2], reason: "Policy changed" },
  });
  assert.ok(earlierReviewText(earlier.id).includes(earlier.id));
});

test("local limits name the field to correct", () => {
  for (const [change, field, text] of [
    [{ artifactId: "abc" }, "artifactId", /full artifact ID/],
    [{ reviewers: " , " }, "reviewers", /at least one/],
    [{ reviewers: `${r1} nope` }, "reviewers", /full member ID/],
    [{ reviewers: `${r1} ${r1.toUpperCase()}` }, "reviewers", /once/],
    [{ reviewers: Array.from({ length: 11 }, () => randomUUID()).join(" ") }, "reviewers", /10 reviewers or fewer/],
    [{ reason: "  " }, "reason", /Enter a reason/],
    [{ reason: "x".repeat(2049) }, "reason", /2048/],
  ]) {
    const result = request(change);
    assert.equal(result.field, field);
    assert.match(result.error, text);
  }
});

const sent = request().body;
const answer = (change = {}, effectiveStatus = "pending") => ({ effectiveStatus,
  review: { id: "33333333-3333-4333-8333-333333333333", organizationId: randomUUID(), modelId: sent.modelId, artifactId: sent.artifactId,
    scope: { intendedUse: sent.intendedUse }, reviewerIds: sent.reviewerIds, reason: sent.reason, ...change } });

test("only a matching 201 is recorded; a blocked one says it cannot be approved", () => {
  const recorded = newReviewOutcome(earlier.id, sent, 201, answer());
  assert.equal(recorded.tone, "recorded");
  assert.equal(recorded.reviewId, "33333333-3333-4333-8333-333333333333");
  const blocked = newReviewOutcome(earlier.id, sent, 201, answer({}, "blocked"));
  assert.equal(blocked.tone, "recorded");
  assert.match(blocked.message, /cannot be approved.*becomes stale and another request is needed/);
  for (const body of [null, {}, answer({ id: earlier.id }), answer({ modelId: randomUUID() }), answer({ artifactId: randomUUID() }),
    answer({ reviewerIds: [r1] }), answer({ reason: "Other" }), answer({ scope: { intendedUse: "Live" } }), answer({}, "certain")]) {
    const result = newReviewOutcome(earlier.id, sent, 201, body);
    assert.equal(result.tone, "unknown");
    assert.equal(result.reviewId, undefined);
  }
  assert.equal(newReviewOutcome(earlier.id, sent, 200, answer()).tone, "unknown", "the route answers 201");
});

test("definite refusals record nothing; a lost answer warns about a second review", () => {
  for (const [status, error, text] of [
    [403, "independent_current_reviewers_required", /cannot be the person who submits/],
    [409, "stale_artifact", /earlier version of the model/],
    [403, "owned_artifact_required", /no such artifact/],
    [403, "review_submitter_required", /role cannot request a review/],
    [403, "permission_denied", /role cannot request a review/],
    [503, "evidence_adapter_unavailable", /no review was requested/],
    [400, "invalid_governance_input", /rejected the submitted fields/],
    [403, "project_permission_required", /refused this request/],
    [401, "unauthorized", /authenticated session/],
  ]) {
    const result = newReviewOutcome(earlier.id, sent, status, { error });
    assert.equal(result.tone, "refused", error);
    assert.match(result.message, text);
    assert.match(result.message, /no review was requested/i);
    assert.doesNotMatch(result.message, /remediation/);
  }
  for (const [status, body] of [[null, null], [502, { error: "upstream_reset" }], [503, { error: "control_api_unavailable" }], [409, { error: "other" }], [500, { error: "constructor" }]]) {
    const result = newReviewOutcome(earlier.id, sent, status, body);
    assert.equal(result.tone, "unknown");
    assert.match(result.message, /may or may not have been recorded.*can create a second review/);
    assert.doesNotMatch(result.message, /finding|remediation/);
  }
});
