import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DATASETS,
  createMetadataDraft,
  reconcileMarkings,
  schemaRows,
  datasetPreflight,
  inspectEvidence,
  metadataIdentity,
} from "./data-workspace.ts";
const input = {
  name: "Example ledger",
  owner: "Demo custodian",
  currency: "USD",
  columns: "amount:number:USD,loan_status_12m:string:status",
  eventTime: "2026-11-30T00:00:00Z",
  availableTime: "2026-12-01T00:00:00Z",
  publicationTime: "2026-12-03T00:00:00Z",
  artifactOrigin: "provider-batch-1130",
  storageBoundary: "participant_local",
  requestedPurpose: "evaluation",
  location: "Participant-local design",
  license: "Awaiting rights review",
};
test("metadata compatibility never establishes execution or an actual grant", () => {
  assert.equal(datasetPreflight(DATASETS[0]).metadataCompatible, true);
  assert.equal(datasetPreflight(DATASETS[0]).execution, "unavailable");
  assert.equal(datasetPreflight(DATASETS[0], true).metadataCompatible, false);
  for (const dataset of DATASETS.slice(1))
    assert.equal(datasetPreflight(dataset).metadataCompatible, false);
  assert.ok(
    datasetPreflight(DATASETS[2]).reasons.some((reason) =>
      reason.includes("Currency mismatch"),
    ),
  );
  assert.ok(
    datasetPreflight(DATASETS[3]).reasons.some((reason) =>
      reason.includes("Consent"),
    ),
  );
});
test("metadata registration validates temporal availability, schema and required lineage", () => {
  for (const changed of [
    { name: "" },
    { owner: "" },
    { eventTime: "2026-02-31T00:00:00Z" },
    { availableTime: "2025-01-01T00:00:00Z" },
    { columns: "amount:number:USD,amount:string:USD" },
    { columns: "amount" },
    { columns: "amount:currency:USD" },
    { columns: "amount:number:" },
    { artifactOrigin: " " },
    { storageBoundary: "" },
    { publicationTime: "" },
    { publicationTime: "2026-11-30T12:00:00Z" },
    { requestedPurpose: "" },
    { requestedPurpose: "approved" },
    { columns: "," },
    { currency: "JPY" },
  ])
    assert.equal(
      createMetadataDraft({ ...input, ...changed }).ok,
      false,
      JSON.stringify(changed),
    );
});
test("valid metadata is a separate immutable pending record, never an approved dataset", () => {
  const result = createMetadataDraft(input);
  assert.ok(result.ok);
  assert.equal(result.dataset.rights, "unreviewed");
  assert.equal(result.dataset.connection, "not_connected");
  assert.equal(result.dataset.purpose, "pending_review");
  assert.deepEqual(result.dataset.proposal, {
    fields: [{ name: "amount", type: "number", unit: "USD" }, { name: "loan_status_12m", type: "string", unit: "status" }],
    publicationTime: input.publicationTime,
    artifactOrigin: input.artifactOrigin,
    storageBoundary: input.storageBoundary,
    requestedPurpose: input.requestedPurpose,
    sensitiveFields: [],
  });
  assert.throws(() => { result.dataset.proposal.fields[0].unit = "EUR"; }, TypeError);
  assert.equal(datasetPreflight(result.dataset).metadataCompatible, false);
  assert.throws(() => {
    result.dataset.columns.push("private");
  }, TypeError);
  const other = createMetadataDraft(input);
  assert.notEqual(other.dataset.id, result.dataset.id);
  assert.equal(
    metadataIdentity(result.dataset),
    metadataIdentity(other.dataset),
  );
  const changedPurpose = createMetadataDraft({ ...input, requestedPurpose: "training" });
  assert.ok(changedPurpose.ok);
  assert.notEqual(metadataIdentity(changedPurpose.dataset), metadataIdentity(result.dataset));
  assert.equal(DATASETS[0].version, 3);
});
test("malformed, oversized and mismatched evidence stays distinct", () => {
  assert.equal(inspectEvidence("bad").kind, "malformed");
  assert.equal(inspectEvidence("x".repeat(65537)).kind, "malformed");
  assert.equal(inspectEvidence("[]").kind, "malformed");
  const envelope = {
    runId: "wrong-run",
    modelId: "MDL-0012",
    modelVersion: "0.5",
    statementId: "example",
  };
  assert.equal(inspectEvidence(JSON.stringify(envelope)).kind, "mismatched");
});
test("forged verified fields cannot become a successful verification result", () => {
  const result = inspectEvidence(
    JSON.stringify({
      runId: "FR-118",
      modelId: "MDL-0012",
      modelVersion: "0.5",
      statementId: "fake",
      verified: true,
      status: "verified",
      valid: true,
    }),
  );
  assert.equal(result.kind, "verifier_unavailable");
  assert.match(result.message, /cannot establish proof validity/);
});

test("schema rows name empty, malformed and duplicate entries in order", () => {
  assert.deepEqual(schemaRows(""), []);
  assert.deepEqual(schemaRows("   "), []);
  assert.deepEqual(schemaRows("x".repeat(257)), [], "an over-long schema is rejected by validation, not truncated");
  const rows = schemaRows("amount:number:USD,, borrower_id:string:id ,amount:string:USD,bad");
  assert.deepEqual(rows.map((row) => row.status), ["field", "empty", "field", "duplicate", "malformed"]);
  assert.equal(rows[2].name, "borrower_id", "entries are trimmed like the draft validation");
  assert.equal(rows[3].firstIndex, 0);
  assert.deepEqual(schemaRows(",").map((row) => row.status), ["empty", "empty"]);
});

test("schema edits keep markings of remaining fields and report dropped ones", () => {
  const markings = { borrower_id: "personal_identifier", email: "contact_detail" };
  const renamed = reconcileMarkings(markings, schemaRows("borrower_id:string:id,email_address:string:text"));
  assert.deepEqual(renamed.kept, { borrower_id: "personal_identifier" });
  assert.deepEqual(renamed.dropped, ["email"]);
  const duplicateOnly = reconcileMarkings({ email: "contact_detail" }, schemaRows("email:string:text,email:string:text"));
  assert.deepEqual(duplicateOnly.kept, { email: "contact_detail" }, "the first entry of a repeated name still carries the marking");
  assert.deepEqual(reconcileMarkings(markings, []).dropped.sort(), ["borrower_id", "email"]);
});

test("sensitive markings are validated, kept in schema order, frozen and part of the draft identity", () => {
  const schema = { ...input, columns: "amount:number:USD,borrower_id:string:id,email:string:text" };
  const marked = createMetadataDraft(schema, { email: "contact_detail", borrower_id: "personal_identifier" });
  assert.ok(marked.ok);
  assert.deepEqual(marked.dataset.proposal.sensitiveFields, [
    { name: "borrower_id", category: "personal_identifier" },
    { name: "email", category: "contact_detail" },
  ]);
  assert.throws(() => { marked.dataset.proposal.sensitiveFields[0].category = "other_sensitive"; }, TypeError);
  assert.throws(() => { marked.dataset.proposal.sensitiveFields.push({ name: "amount", category: "other_sensitive" }); }, TypeError);
  assert.equal(marked.dataset.rights, "unreviewed", "a marking grants nothing");
  const reordered = createMetadataDraft(schema, { borrower_id: "personal_identifier", email: "contact_detail" });
  assert.equal(metadataIdentity(reordered.dataset), metadataIdentity(marked.dataset));
  const unmarked = createMetadataDraft(schema);
  assert.notEqual(metadataIdentity(unmarked.dataset), metadataIdentity(marked.dataset));
  for (const markings of [{ email: "" }, { email: "secret" }, { missing: "contact_detail" }]) {
    const result = createMetadataDraft(schema, markings);
    assert.equal(result.ok, false, JSON.stringify(markings));
    assert.match(result.errors.sensitiveFields, /listed category/);
  }
});

test("marking summary counts fields, marked and not marked from the live schema (G03-S05)", async () => {
  const { markingSummary } = await import("./data-workspace.ts");
  const schema = "invoice_id:string:none,customer_id:string:none,billing_email:string:none,invoice_date:timestamp:UTC,"
    + "service_month:string:UTC,amount:number:USD,currency:string:ISO-4217,status:string:none";
  const marks = { customer_id: "personal_identifier", billing_email: "contact_detail" };
  assert.deepEqual(markingSummary(schemaRows(schema), marks), { fields: 8, marked: 2, notMarked: 6, uncategorised: 0, setAside: [] });
  const removed = schema.replace("billing_email:string:none,", "");
  assert.deepEqual(markingSummary(schemaRows(removed), marks), { fields: 7, marked: 1, notMarked: 6, uncategorised: 0, setAside: ["billing_email"] });
  assert.equal(markingSummary(schemaRows(schema), { ...marks, billing_email: "" }).uncategorised, 1);
  // Malformed and duplicate entries are not fields.
  assert.equal(markingSummary(schemaRows("a:number:USD,a:number:USD,bad,,b:string:x"), {}).fields, 2);
});

test("classification cells never read approved; a local draft has no service record", async () => {
  const { CLASSIFICATION_READ_STATES, classificationCell, classificationReads, APPROVED_CLASSIFICATION } = await import("./data-workspace.ts");
  assert.equal(classificationCell("none_recorded"), "None recorded · a local draft has no service record");
  assert.equal(classificationCell("pending_review", true), "Proposed · revision 1 · pending review · marked");
  assert.equal(classificationCell("pending_review", false), "Proposed · revision 1 · pending review · not marked");
  assert.equal(classificationCell("not_recorded_for_schema"), "Not applied · record is for an earlier schema");
  assert.equal(classificationCell("history_invalid"), "Not shown · history failed its checks");
  for (const state of CLASSIFICATION_READ_STATES) {
    assert.doesNotMatch(classificationCell(state, true), /^approved|Approved/);
    assert.doesNotMatch(classificationReads[state].tile, /^Approved/);
  }
  assert.equal(APPROVED_CLASSIFICATION, "Not available · no approved state exists");
});

test("keeping a draft: duplicate, session limit, or kept", async () => {
  const { draftKeepOutcome, LOCAL_DRAFT_LIMIT } = await import("./data-workspace.ts");
  const first = createMetadataDraft(input);
  const again = createMetadataDraft(input);
  assert.ok(first.ok && again.ok);
  assert.equal(draftKeepOutcome([], first.dataset).kind, "kept");
  const dup = draftKeepOutcome([first.dataset], again.dataset);
  assert.equal(dup.kind, "duplicate");
  assert.equal(dup.existing, first.dataset);
  const other = createMetadataDraft({ ...input, name: "Other ledger" });
  assert.ok(other.ok);
  const full = Array.from({ length: LOCAL_DRAFT_LIMIT }, (_, i) => ({ ...first.dataset, id: `LOCAL-DATA-${i}`, name: `n${i}` }));
  assert.equal(draftKeepOutcome(full, other.dataset).kind, "limit");
  assert.equal(draftKeepOutcome(full.slice(1), other.dataset).kind, "kept");
});
