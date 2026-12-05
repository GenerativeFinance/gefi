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

test("RFC 6901 pointers resolve escapes, arrays and misses", async () => {
  const { resolvePointer } = await import("./authorized-cash.ts");
  const doc = { a: [{ "b/c": 1, "d~e": 2 }], "": 3 };
  assert.equal(resolvePointer(doc, "/a/0/b~1c"), 1);
  assert.equal(resolvePointer(doc, "/a/0/d~0e"), 2);
  assert.equal(resolvePointer(doc, "/"), 3);
  assert.equal(resolvePointer(doc, "/a/1"), undefined);
  assert.equal(resolvePointer(doc, "/a/01"), undefined);
  assert.equal(resolvePointer(doc, "/a/0/missing"), undefined);
  assert.equal(resolvePointer(doc, "a"), undefined);
  assert.equal(resolvePointer({ toString: 1 }, "/hasOwnProperty"), undefined);
});

test("first-shortfall citations are checked against the verified bytes, field by field", async () => {
  const { readFileSync } = await import("node:fs");
  const { checkCitations, explanationResponse } = await import("./authorized-cash.ts");
  const example = JSON.parse(readFileSync(new URL("../../../../../docs/financial/examples/cash-journey-explanation-after-edit.json", import.meta.url), "utf8"));
  const parsed = explanationResponse.parse(example);
  assert.equal(parsed.revision.status, "current");
  assert.equal(parsed.explanation.status, "observed");
  // Bytes holding exactly the cited values, plus fields the citation does not name.
  const artifact = {
    input: { thresholdMinor: "250000" },
    result: {
      thresholdCrossing: { status: "observed", date: "2026-05-31", pointIndex: 8 },
      points: [
        ...Array(7).fill(null),
        { date: "2026-05-30", kind: "posting", closingMinor: "333889" },
        { date: "2026-05-31", kind: "posting", closingMinor: "83889" },
      ],
      periods: [null, null, null, null, { startDate: "2026-05-01", endExclusive: "2026-06-01", openingMinor: "333889", closingMinor: "83889" }],
    },
  };
  const checks = checkCitations(parsed.explanation.citations, artifact);
  assert.equal(checks.length, 5);
  assert.ok(checks.every((check) => check.ok), JSON.stringify(checks.filter((c) => !c.ok)));
  // One changed byte value fails only that citation.
  artifact.result.points[8].closingMinor = "83890";
  const tampered = checkCitations(parsed.explanation.citations, artifact);
  assert.deepEqual(tampered.filter((check) => !check.ok).map((check) => check.claim), ["first_shortfall_point"]);
  // A pointer that does not resolve fails.
  assert.equal(checkCitations([{ claim: "threshold", pointer: "/input/missing", value: "250000" }], artifact)[0].ok, false);
});

test("not-reached explanations and current revisions parse; recorded values are shown as stored", async () => {
  const { readFileSync } = await import("node:fs");
  const { explanationResponse, recordedValue, revisionSchema } = await import("./authorized-cash.ts");
  const example = JSON.parse(readFileSync(new URL("../../../../../docs/financial/examples/cash-journey-explanation-before-edit.json", import.meta.url), "utf8"));
  const parsed = explanationResponse.parse(example);
  assert.equal(parsed.explanation.status, "not_reached");
  assert.equal(parsed.explanation.period, null);
  assert.deepEqual(parsed.revision.changedAssumptions, []);
  const staleRun = JSON.parse(readFileSync(new URL("../../../../../docs/financial/examples/cash-journey-stale-run.json", import.meta.url), "utf8"));
  const stale = revisionSchema.parse(staleRun.revision);
  assert.equal(stale.status, "stale");
  assert.equal(stale.changedAssumptions[0].key, "monthly_payments");
  assert.equal(recordedValue(stale.changedAssumptions[0].before), "150000 currency · source: Board plan v1");
  assert.equal(recordedValue(null), "not present");
  // Unknown change (snapshot unreadable) stays distinguishable from "no change".
  assert.equal(revisionSchema.parse({ ...stale, changedAssumptions: null }).changedAssumptions, null);
});
