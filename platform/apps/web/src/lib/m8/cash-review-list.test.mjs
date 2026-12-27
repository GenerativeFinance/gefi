import assert from "node:assert/strict";
import test from "node:test";
import { chooseReview, newestFirst, requestKeys, withReview } from "./cash-review-list.ts";

const old = { reviewId: "a", effectiveStatus: "pending", createdAt: "2026-12-01T00:00:00Z" };
const recent = { reviewId: "b", effectiveStatus: "approved", createdAt: "2026-12-05T00:00:00Z" };

test("the newest review opens unless a link names one", () => {
  assert.deepEqual(newestFirst([old, recent]).map((review) => review.reviewId), ["b", "a"]);
  assert.deepEqual(chooseReview([old, recent]), { state: "open", reviewId: "b" });
  assert.deepEqual(chooseReview([old, recent], "a"), { state: "open", reviewId: "a" });
  assert.deepEqual(chooseReview([]), { state: "none" });
});

test("an unknown named review is never replaced by the newest one", () => {
  assert.deepEqual(chooseReview([old, recent], "z"), { state: "unlisted", reviewId: "z" });
  assert.deepEqual(chooseReview([], "z"), { state: "unlisted", reviewId: "z" });
});

test("a decided review keeps its place and a new review goes first", () => {
  assert.deepEqual(withReview([recent, old], { reviewId: "a", effectiveStatus: "rejected" }), [recent, { ...old, effectiveStatus: "rejected" }]);
  assert.deepEqual(withReview([recent], { reviewId: "c", effectiveStatus: "pending" }).map((review) => review.reviewId), ["c", "b"]);
});

test("a retry reuses its key; a different or later request does not", () => {
  let n = 0;
  const keys = requestKeys(() => `key-${++n}`);
  const first = keys.keyFor("run", ["r1"], "Board check");
  assert.equal(keys.keyFor("run", ["r1"], "Board check"), first);
  assert.notEqual(keys.keyFor("run", ["r1"], "Another reason"), first);
  assert.notEqual(keys.keyFor("run-2", ["r1"], "Board check"), first);
  assert.notEqual(keys.keyFor("run", ["r1", "r2"], "Board check"), first);
  keys.confirmed("run", ["r1"], "Board check");
  assert.notEqual(keys.keyFor("run", ["r1"], "Board check"), first);
});

test("a review found later confirms the request whose answer was lost; a review already listed does not", () => {
  let n = 0;
  const keys = requestKeys(() => `key-${++n}`);
  const words = { runId: "run", reviewerIds: ["r1"], reason: "Board check" };
  const send = (known) => keys.keyFor(words.runId, words.reviewerIds, words.reason, known);
  const lost = send(["earlier"]);
  keys.seen({ ...words, reviewId: "earlier" });
  assert.equal(send(["earlier"]), lost, "an earlier review with the same words does not free the key");
  keys.seen({ ...words, reason: "Other", reviewId: "recorded" });
  assert.equal(send(["earlier"]), lost);
  keys.seen({ ...words, reviewId: "recorded" });
  assert.notEqual(send(["earlier", "recorded"]), lost, "the same words now ask for another review");
});
