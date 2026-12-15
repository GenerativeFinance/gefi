import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DRAFT } from "./sharing-grant.ts";
import {
  REVIEW_LINKS, REVIEW_SUMMARY, SUBMISSION_AVAILABLE, changedGrantFields, reviewFingerprint, reviewRows, submittedLabel,
} from "./sharing-review.ts";

test("the review lists five parts in write order", () => {
  const rows = reviewRows(DEFAULT_DRAFT);
  assert.deepEqual(rows.map((r) => r.part), ["Dataset description", "Terms", "Version", "Sensitive fields", "Grant"]);
  assert.deepEqual(rows.map((r) => r.write), ["register", "policy", "snapshot", "none", "grant"]);
  assert.equal(rows[3].where, "Local marking only");
  assert.match(rows[3].sent, /^None · not sent/);
});

test("the grant row is computed from the draft", () => {
  assert.match(reviewRows(DEFAULT_DRAFT)[4].sent, /10 Dec 2026 to 31 Mar 2027, 111 days$/);
  assert.match(reviewRows({ ...DEFAULT_DRAFT, expiry: "2027-02-28" })[4].sent, /10 Dec 2026 to 28 Feb 2027, 80 days$/);
  assert.match(reviewRows(null)[4].sent, /^— · no draft grant/);
});

test("an edit after review changes the fingerprint and names the field", () => {
  const edited = { ...DEFAULT_DRAFT, expiry: "2027-02-28" };
  assert.notEqual(reviewFingerprint(DEFAULT_DRAFT), reviewFingerprint(edited));
  assert.equal(reviewFingerprint(DEFAULT_DRAFT), reviewFingerprint({ ...DEFAULT_DRAFT, recipients: [...DEFAULT_DRAFT.recipients].reverse() }));
  assert.deepEqual(changedGrantFields(DEFAULT_DRAFT, edited), ["Access ends"]);
  assert.equal(reviewRows(edited, ["grant"])[4].changed, true);
});

test("Submitted is never Yes without an acknowledgement, and nothing can be submitted", () => {
  assert.equal(SUBMISSION_AVAILABLE, false);
  assert.equal(submittedLabel(null), "No");
  assert.equal(submittedLabel({ reference: "", at: "" }), "No");
  assert.equal(Object.fromEntries(REVIEW_SUMMARY()).Submitted, "No");
});

test("the edit-the-grant link says it comes from review, so the grant step focuses its heading", () => {
  assert.equal(new URL(REVIEW_LINKS.grant, "http://x").searchParams.get("from"), "review");
});
