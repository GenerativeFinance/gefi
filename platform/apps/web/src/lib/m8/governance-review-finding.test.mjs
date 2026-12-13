import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { readReviewLocation, readSubmittedReviewArtifact, reviewRecordHref } from "./governance-review-finding.ts";

const reviewId = "c59ed060-f00d-4acd-981e-d4f13102bc1a";
const findingId = "a59ed060-f00d-4acd-981e-d4f13102bc1a";
const artifactId = "d59ed060-f00d-4acd-981e-d4f13102bc1a";
const hash = value => createHash("sha256").update(value).digest("hex");

test("a finding and its artifact panel have distinct addressable states", () => {
  for (const artifact of [false, true]) {
    const location = { reviewId, findingId, artifact };
    const href = reviewRecordHref(location);
    assert.deepEqual(readReviewLocation(new URL(href, "https://fixture.test").search), location);
  }
  assert.equal(reviewRecordHref({ reviewId }), "/reviews/record?review=" + reviewId);
  assert.deepEqual(readReviewLocation(`?review=${reviewId}&review=${artifactId}&finding=${findingId}&evidence=submitted`), {});
  assert.deepEqual(readReviewLocation(`?review=${reviewId}&finding=https://other.test&evidence=submitted`), { reviewId });
  assert.deepEqual(readReviewLocation(`?review=${reviewId}&finding=${findingId}&evidence=submitted&evidence=other`),
    { reviewId, findingId, artifact: false });
});

test("reads only the submitted review artifact and verifies both the header and exact bytes", async () => {
  const text = '{"version":1,"source":"retained"}\n';
  const expected = hash(text);
  const review = { id: reviewId, artifactId, scope: { artifactDigest: expected } };
  const { signal } = new AbortController();
  const endpoint = `/api/control/v1/governance/reviews/${reviewId}/artifacts/${artifactId}`;
  const response = (body, digest) => new Response(body, { headers: { "x-content-sha256": digest } });
  const fetched = await readSubmittedReviewArtifact(review, signal, (url, options) => {
    assert.equal(url, endpoint);
    assert.deepEqual(options, { cache: "no-store", signal });
    return response(text, expected);
  });
  assert.deepEqual(fetched, { status: "verified", text });
  const replaced = text.replace("1", "2");
  for (const outcome of [response(replaced, expected), response(replaced, hash(replaced)), new Response(text)]) {
    assert.deepEqual(await readSubmittedReviewArtifact(review, signal, () => outcome), { status: "mismatched" });
  }
  for (const [status, expectedState] of [[403, "restricted"], [404, "unavailable"], [503, "unavailable"]]) {
    assert.deepEqual(await readSubmittedReviewArtifact(review, signal, () => new Response(null, { status })),
      { status: expectedState });
  }
});
