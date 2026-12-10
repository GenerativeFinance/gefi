import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SYN_FIELDS_V1,
  SYN_FIELDS_V2,
  SYN_OTHER_PROJECT,
  boundRecord,
  resolveBindingExample,
  target,
} from "./field-classification-binding-examples.ts";
import {
  encodeFieldClassification,
  proposeFieldClassification,
  schemaDigestOf,
} from "./sensitive-field-record.ts";

// Synthetic examples for the #85 handoff. No DB, route or shared-schema wiring.
const v1Marks = [
  { name: "borrower_ref", category: "personal_identifier" },
  { name: "postcode", category: "precise_location" },
];
const v2Marks = [{ name: "borrower_ref", category: "personal_identifier" }];
const d1 = await schemaDigestOf(SYN_FIELDS_V1);
const d2 = await schemaDigestOf(SYN_FIELDS_V2);
// An older record in #1086's format 1: bound to datasetVersion, no project scope.
const legacyV1 = encodeFieldClassification(
  await proposeFieldClassification({ datasetId: "SYN-LOANS", version: 1, fields: SYN_FIELDS_V1 }, v1Marks),
);

test("the two synthetic schemas have different hashes", () => {
  assert.notEqual(d1, d2);
});

test("nothing stored reads as not recorded, not as nothing sensitive", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V1), []);
  assert.equal(out.state, "not_recorded");
  assert.doesNotMatch(out.label, /none marked/);
});

test("an older unscoped record is recognised but never applied", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V1), [{ legacy: legacyV1 }]);
  assert.equal(out.state, "older_record_only");
  assert.equal("markings" in out, false);
  // Malformed older text is not mistaken for a record of this dataset.
  const junk = await resolveBindingExample(target(SYN_FIELDS_V1), [{ legacy: "{not json" }]);
  assert.equal(junk.state, "not_recorded");
});

test("a pending-review record applies only to the exact project, dataset and schema hash", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V1), [boundRecord(d1, 1, v1Marks)]);
  assert.equal(out.state, "pending_review");
  assert.equal(out.revision, 1);
  assert.deepEqual(out.markings, v1Marks);
  assert.match(out.label, /2 proposed \(pending review, revision 1\)/);
});

test("a changed schema hash leaves the earlier record unapplied", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V2), [boundRecord(d1, 3, v1Marks), { legacy: legacyV1 }]);
  assert.equal(out.state, "schema_changed");
  assert.equal(out.recordedDigest, d1);
  assert.equal("markings" in out, false);
});

test("the same dataset and hash in another project does not carry over", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V1), [boundRecord(d1, 1, v1Marks, SYN_OTHER_PROJECT)]);
  assert.equal(out.state, "other_project_only");
  const there = await resolveBindingExample(target(SYN_FIELDS_V1, SYN_OTHER_PROJECT), [boundRecord(d1, 1, v1Marks, SYN_OTHER_PROJECT)]);
  assert.equal(there.state, "pending_review");
});

test("the highest revision for the exact binding wins, whatever the stored order", async () => {
  const stored = [boundRecord(d2, 2, v2Marks), boundRecord(d1, 9, v1Marks), boundRecord(d2, 1, [])];
  for (const order of [stored, [...stored].reverse()]) {
    const out = await resolveBindingExample(target(SYN_FIELDS_V2), order);
    assert.equal(out.state, "pending_review");
    assert.equal(out.revision, 2);
    assert.deepEqual(out.markings, v2Marks);
  }
});

test("a pending record that marks nothing is distinct from no record", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V2), [boundRecord(d2, 1, [])]);
  assert.equal(out.state, "pending_review");
  assert.match(out.label, /none marked \(pending review, revision 1\)/);
});

test("two records claiming the latest revision are a conflict, not a pick", async () => {
  const out = await resolveBindingExample(target(SYN_FIELDS_V2), [boundRecord(d2, 2, v2Marks), boundRecord(d2, 2, [])]);
  assert.equal(out.state, "conflicting_revisions");
  assert.equal(out.revision, 2);
});

test("a record outside the schema or claiming a reviewed status shows nothing as classified", async () => {
  // v1's markings name postcode, which the v2 schema does not have.
  const wrong = await resolveBindingExample(target(SYN_FIELDS_V2), [boundRecord(d2, 1, v1Marks)]);
  assert.equal(wrong.state, "unreadable");
  const reviewed = boundRecord(d2, 1, v2Marks);
  const forged = { bound: { ...reviewed.bound, status: "reviewed" } };
  const out = await resolveBindingExample(target(SYN_FIELDS_V2), [forged]);
  assert.equal(out.state, "unreadable");
  const badRevision = await resolveBindingExample(target(SYN_FIELDS_V2), [boundRecord(d2, 0, v2Marks)]);
  assert.equal(badRevision.state, "unreadable");
});
