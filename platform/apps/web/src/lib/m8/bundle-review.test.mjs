import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DECISION_REFUSALS, decisionBody, exportGate, printedRefusal, printedReviewState, REVIEW_STATES, UNSUPPORTED_REVIEW_STATES,
} from "./bundle-review.ts";

const subject = "a".repeat(64);

test("each #1264 refusal code prints its own state", () => {
  const codes = ["reviewer_is_requester", "reviewer_is_run_creator", "reviewer_not_a_person"];
  const printed = codes.map(printedRefusal);
  assert.deepEqual(printed.map((row) => row.id), ["refused-requester", "refused-run-creator", "refused-not-a-person"]);
  assert.equal(new Set(printed.map((row) => row.meaning)).size, codes.length);
  assert.deepEqual(Object.keys(DECISION_REFUSALS).sort(), [...codes].sort());
  const unknown = printedRefusal("independent_current_reviewers_required");
  assert.equal(unknown.id, "refused-unrecognised");
  assert.match(unknown.meaning, /independent_current_reviewers_required/);
});

test("every derived state prints text; an unknown state is never mapped to a known one", () => {
  for (const state of REVIEW_STATES) assert.ok(printedReviewState(state).title.length > 0, state);
  assert.equal(printedReviewState("changes_requested").id, "review-unrecognised");
  assert.equal(printedReviewState("approved").exportAllowed, true);
  for (const state of REVIEW_STATES.filter((value) => value !== "approved")) assert.equal(printedReviewState(state).exportAllowed, false, state);
});

test("a decision needs the reviewer's reason and the bound subject digest", () => {
  assert.throws(() => decisionBody("approve", "   ", subject), /decision_reason_required/);
  assert.throws(() => decisionBody("reject", "x".repeat(2001), subject), /decision_reason_too_long/);
  assert.throws(() => decisionBody("approve", "Checked", "nope"), /subject_digest_invalid/);
  assert.deepEqual(decisionBody("reject", " Exit multiple unsupported ", subject), { decision: "reject", reason: "Exit multiple unsupported", subjectDigest: subject });
});

test("a changed subject digest makes the approval stale and blocks export, naming the item when supplied", () => {
  const approved = { state: "approved", subjectDigest: subject };
  assert.equal(exportGate(approved, { subjectDigest: subject }).allowed, true);
  const changed = exportGate(approved, { subjectDigest: "b".repeat(64) });
  assert.deepEqual([changed.allowed, changed.state.id, changed.changed], [false, "review-stale", "Changed since approval: the API did not name the item"]);
  const named = exportGate({ state: "stale", subjectDigest: subject, changedItem: "input" }, { subjectDigest: "b".repeat(64) });
  assert.equal(named.changed, "Changed since approval: input");
  assert.equal(exportGate(null, { subjectDigest: subject }).allowed, false);
  assert.equal(exportGate({ state: "rejected", subjectDigest: subject }, { subjectDigest: subject }).allowed, false);
});

test("adding review or replay records changes only the bundle digest and does not stale the approval", () => {
  const approved = { state: "approved", subjectDigest: subject };
  const before = exportGate(approved, { subjectDigest: subject, bundleDigest: "c".repeat(64) });
  const after = exportGate(approved, { subjectDigest: subject, bundleDigest: "d".repeat(64) });
  assert.deepEqual([before.allowed, after.allowed], [true, true]);
});

test("states the API cannot return are listed, not faked", () => {
  const ids = UNSUPPORTED_REVIEW_STATES.map((row) => row.id);
  assert.ok(ids.includes("changes-requested"));
  for (const id of ids) assert.notEqual(printedReviewState(id.replace("-", "_")).id, `review-${id}`);
});
