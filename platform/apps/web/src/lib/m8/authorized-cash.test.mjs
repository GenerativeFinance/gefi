import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { exportMismatch, formatMinor, recoveryFor, sha256Hex, reviewResponse } from "./authorized-cash.ts";

test("exact minor units keep sign, grouping and currency without floating point", () => {
  assert.equal(formatMinor("17749925", 2, "USD"), "177,499.25 USD");
  assert.equal(formatMinor("-4000300", 2, "USD"), "-40,003.00 USD");
  assert.equal(formatMinor("-5", 2, "USD"), "-0.05 USD");
  assert.equal(formatMinor("0", 2, "USD"), "0.00 USD");
  assert.equal(formatMinor("9007199254740993", 2, "USD"), "90,071,992,547,409.93 USD");
  assert.equal(formatMinor("1234", 0, "JPY"), "1,234 JPY");
});

test("browser digest matches node and every recorded identity must agree", async () => {
  const bytes = new TextEncoder().encode('{"exact":"bytes"}\n');
  const expected = createHash("sha256").update(bytes).digest("hex");
  assert.equal(await sha256Hex(bytes.buffer), expected);
  assert.equal(exportMismatch(expected, { header: expected, review: expected, receipt: expected }), null);
  assert.equal(exportMismatch(expected, { header: "0".repeat(64), review: expected, receipt: expected }), "response header");
  assert.equal(exportMismatch(expected, { header: expected, review: null, receipt: expected }), "approved review");
  assert.equal(exportMismatch(expected, { header: expected, review: expected, receipt: undefined }), "run receipt");
});

test("owner refusals map to actionable recovery states", () => {
  assert.equal(recoveryFor(403, "cash_review_not_approved").kind, "pending_approval");
  const revoked = recoveryFor(403, "cash_project_permission_required", "portfolio");
  assert.equal(revoked.kind, "access_revoked");
  assert.match(revoked.detail, /project portfolio/);
  assert.equal(recoveryFor(401, "unauthorized").kind, "sign_in");
  assert.equal(recoveryFor(409, "cash_review_stale").kind, "stale_review");
  assert.equal(recoveryFor(403, "assigned_independent_reviewer_required").kind, "invalid");
  assert.equal(recoveryFor(403, "independent_current_reviewers_required").kind, "invalid");
  assert.equal(recoveryFor(503, "cash_artifact_integrity_failed").kind, "unavailable");
});

test("review projection rejects an unknown status", () => {
  const sha = "a".repeat(64);
  const base = { reviewId: crypto.randomUUID(), runId: crypto.randomUUID(), projectId: "p", bindingDigest: sha,
    binding: { artifact: { sha256: sha } }, reviewerIds: [crypto.randomUUID()], reason: "r", decisions: [], export: null };
  assert.ok(reviewResponse.safeParse({ ...base, effectiveStatus: "pending" }).success);
  assert.ok(!reviewResponse.safeParse({ ...base, effectiveStatus: "approved_maybe" }).success);
});
