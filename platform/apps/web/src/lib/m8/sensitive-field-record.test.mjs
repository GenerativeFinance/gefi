import { test } from "node:test";
import assert from "node:assert/strict";
import { digest } from "@gefi/schemas/domain/common";
import { Dataset } from "@gefi/schemas/domain/datasets";
import {
  FIELD_CLASSIFICATION_KIND,
  decodeFieldClassification,
  encodeFieldClassification,
  proposeFieldClassification,
  readFieldClassification,
  schemaDigestOf,
} from "./sensitive-field-record.ts";

// Synthetic examples only; mirrored in platform/docs/sensitive-field-metadata.md.
const v1 = Object.freeze({
  datasetId: "SYN-LOANS",
  version: 1,
  fields: [
    { name: "borrower_ref", type: "string", unit: "id" },
    { name: "postcode", type: "string", unit: "area" },
    { name: "balance", type: "number", unit: "USD" },
  ],
});
// v2 renames postcode and adds a field; v1's markings must not carry over.
const v2 = Object.freeze({
  datasetId: "SYN-LOANS",
  version: 2,
  fields: [
    { name: "borrower_ref", type: "string", unit: "id" },
    { name: "region_code", type: "string", unit: "area" },
    { name: "balance", type: "number", unit: "USD" },
    { name: "opened_at", type: "timestamp", unit: "UTC" },
  ],
});
const v1Markings = [
  { name: "postcode", category: "precise_location" },
  { name: "borrower_ref", category: "personal_identifier" },
];

test("a proposal round-trips byte-for-byte and reads back in schema order", async () => {
  const proposal = await proposeFieldClassification(v1, v1Markings);
  assert.equal(proposal.kind, FIELD_CLASSIFICATION_KIND);
  assert.equal(proposal.status, "pending_review");
  assert.deepEqual(proposal.markings.map((m) => m.name), ["borrower_ref", "postcode"]);
  assert.ok(Object.isFrozen(proposal) && Object.isFrozen(proposal.markings));
  const text = encodeFieldClassification(proposal);
  const decoded = decodeFieldClassification(text);
  assert.deepEqual(decoded, proposal);
  assert.equal(encodeFieldClassification(decoded), text);
  const view = await readFieldClassification(v1, text);
  assert.equal(view.state, "pending_review");
  assert.equal(view.label, "Sensitive fields: 2 proposed (pending review)");
  assert.equal(view.detail, "borrower_ref · Personal identifier, postcode · Precise location");
  assert.deepEqual(view.rows.map((r) => [r.name, r.category]), [
    ["borrower_ref", "personal_identifier"],
    ["postcode", "precise_location"],
    ["balance", null],
  ]);
  // Input order does not change the encoding.
  const reversed = await proposeFieldClassification(v1, [...v1Markings].reverse());
  assert.equal(encodeFieldClassification(reversed), text);
});

test("the record sits beside the version, so existing schema digests do not change", async () => {
  const before = await digest("data-schema", v1.fields);
  const proposal = await proposeFieldClassification(v1, v1Markings);
  assert.equal(proposal.schemaDigest, before);
  assert.equal(await schemaDigestOf(v1.fields), before);
  // Putting sensitivity inside `fields` instead would be refused by today's
  // strict contract and would re-key every snapshot's schema binding.
  const inline = v1.fields.map((f) => (f.name === "postcode" ? { ...f, sensitivity: "precise_location" } : f));
  assert.equal(Dataset.shape.fields.safeParse(inline).success, false);
  assert.notEqual(await digest("data-schema", inline), before);
});

test("older versions without a record read as not recorded, not as none marked", async () => {
  for (const stored of [undefined, null]) {
    const view = await readFieldClassification(v1, stored);
    assert.equal(view.state, "not_recorded");
    assert.equal(view.label, "Sensitive fields: not recorded");
    assert.match(view.detail, /does not mean that no field is sensitive/);
  }
  const empty = encodeFieldClassification(await proposeFieldClassification(v1, []));
  const view = await readFieldClassification(v1, empty);
  assert.equal(view.state, "none_marked");
  assert.equal(view.label, "Sensitive fields: none marked (pending review)");
});

test("markings do not carry forward to another version or a changed schema", async () => {
  const text = encodeFieldClassification(await proposeFieldClassification(v1, v1Markings));
  const next = await readFieldClassification(v2, text);
  assert.equal(next.state, "other_version");
  assert.equal(next.recordedFor, "SYN-LOANS v1");
  assert.match(next.detail, /do not carry forward; SYN-LOANS v2 needs its own proposal/);
  // Same id and version number, but the fields differ: the digest binding refuses it.
  const rewritten = { ...v1, fields: v2.fields };
  const same = await readFieldClassification(rewritten, text);
  assert.equal(same.state, "other_version");
  assert.match(same.detail, /with a different schema/);
  // v2 can be classified on its own terms.
  const v2Text = encodeFieldClassification(
    await proposeFieldClassification(v2, [{ name: "region_code", category: "precise_location" }]),
  );
  assert.equal((await readFieldClassification(v2, v2Text)).state, "pending_review");
});

test("invalid proposals are refused and tampered records fail closed", async () => {
  for (const markings of [
    [{ name: "missing", category: "other_sensitive" }],
    [{ name: "postcode", category: "secret" }],
    [{ name: "postcode", category: "" }],
    [
      { name: "postcode", category: "precise_location" },
      { name: "postcode", category: "other_sensitive" },
    ],
    [{ name: "postcode", category: "precise_location", note: "x" }],
  ])
    await assert.rejects(proposeFieldClassification(v1, markings), /invalid_field_classification/);
  const duplicateFields = { ...v1, fields: [...v1.fields, v1.fields[0]] };
  await assert.rejects(proposeFieldClassification(duplicateFields, []), /invalid_versioned_schema/);

  const proposal = await proposeFieldClassification(v1, v1Markings);
  const text = encodeFieldClassification(proposal);
  const tampered = [
    "{not json",
    JSON.stringify(proposal, null, 2), // not canonical
    encodeFieldClassification({ ...proposal, status: "reviewed" }), // clients cannot write a review
    encodeFieldClassification({ ...proposal, kind: "other" }),
    encodeFieldClassification({ ...proposal, extra: true }),
    encodeFieldClassification({ ...proposal, markings: [{ name: "balance", category: "secret" }] }),
    encodeFieldClassification({ ...proposal, markings: [{ name: "nope", category: "other_sensitive" }] }),
    encodeFieldClassification({ ...proposal, markings: [...proposal.markings].reverse() }),
  ];
  for (const stored of tampered) {
    const view = await readFieldClassification(v1, stored);
    assert.equal(view.state, "unreadable", stored.slice(0, 60));
    assert.equal("rows" in view, false);
  }
  assert.equal((await readFieldClassification(v1, text)).state, "pending_review");
});
