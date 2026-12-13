import { describe, expect, it } from "vitest";
import type { Dataset } from "@gefi/schemas/domain/datasets";
import {
  FieldClassificationError, proposeFieldClassification, recordDigestOf, resolveFieldClassification, schemaDigestOf,
  type FieldClassificationRecord, type StoredFieldClassification,
} from "./dataset-field-classification.js";

// Synthetic fixtures only. The category list is an owner decision; this one exists for the tests.
const categories = ["personal_identifier", "contact", "financial_account"] as const;
const dataset: Dataset = {
  schemaVersion: "gefi.domain.v1", id: "ds-loans", scope: { tenantId: "tenant-a", projectId: "proj-1" }, providerId: "prov-1",
  name: "Synthetic loans", storageBoundary: "tenant",
  fields: [
    { name: "borrower_id", type: "string", unit: "id" },
    { name: "email", type: "string", unit: "text" },
    { name: "balance", type: "number", unit: "USD" },
  ],
};
const withFields = (fields: Dataset["fields"]): Dataset => ({ ...dataset, fields });
const propose = (history: readonly StoredFieldClassification[], revision: number, markings: { name: string; category: string }[], owner = dataset) =>
  proposeFieldClassification(owner, history, { revision, markings }, categories);
const resolve = (history: readonly StoredFieldClassification[], owner = dataset) => resolveFieldClassification(owner, history, categories);
/** A record re-signed after editing, as a writer with store access could do: the digest is not a signature. */
async function resigned(item: StoredFieldClassification, change: Partial<FieldClassificationRecord>): Promise<StoredFieldClassification> {
  const record = { ...item.record, ...change } as FieldClassificationRecord;
  return { record, recordDigest: await recordDigestOf(record) };
}

describe("field classification contract (#85, design only)", () => {
  it("keeps absent and empty apart", async () => {
    expect(await resolve([])).toEqual({ state: "none_recorded" });
    const empty = await propose([], 1, []);
    expect(await resolve([empty])).toMatchObject({ state: "none_marked", revision: 1, status: "pending_review" });
  });

  it("binds scope, provider, dataset, schema digest and revision from the owner dataset, not from the caller", async () => {
    const first = await propose([], 1, [{ name: "email", category: "contact" }, { name: "borrower_id", category: "personal_identifier" }]);
    expect(first.record).toEqual({
      kind: "gefi.dataset.field_classification", format: 1, scope: dataset.scope, providerId: "prov-1", datasetId: "ds-loans",
      schemaDigest: await schemaDigestOf(dataset), revision: 1, status: "pending_review",
      // Field order, whatever order the caller sent.
      markings: [{ name: "borrower_id", category: "personal_identifier" }, { name: "email", category: "contact" }],
    });
    expect(Object.keys(first.record)).not.toContain("datasetVersion");
    expect(first.recordDigest).toBe((await propose([], 1, [{ name: "borrower_id", category: "personal_identifier" }, { name: "email", category: "contact" }])).recordDigest);
    expect(await resolve([first])).toEqual({
      state: "marked", revision: 1, recordDigest: first.recordDigest, status: "pending_review",
      fields: [{ ...dataset.fields[0], category: "personal_identifier" }, { ...dataset.fields[1], category: "contact" }, { ...dataset.fields[2], category: null }],
    });
  });

  it.each([
    ["a renamed field", withFields([{ name: "borrower_ref", type: "string", unit: "id" }, dataset.fields[1]!, dataset.fields[2]!])],
    ["a changed unit only", withFields([dataset.fields[0]!, dataset.fields[1]!, { name: "balance", type: "number", unit: "EUR" }])],
    ["an added field", withFields([...dataset.fields, { name: "phone", type: "string", unit: "text" }])],
    ["reordered fields", withFields([dataset.fields[1]!, dataset.fields[0]!, dataset.fields[2]!])],
  ])("a changed schema (%s) does not inherit markings", async (_label, changed) => {
    const old = await propose([], 1, [{ name: "email", category: "contact" }]);
    const view = await resolve([old], changed);
    expect(view).toEqual({ state: "not_recorded_for_schema", schemaDigest: await schemaDigestOf(changed), latestRevision: 1,
      latestSchemaDigest: await schemaDigestOf(dataset) });
    expect(view).not.toHaveProperty("fields");
    // The next revision is proposed against the new schema; revisions keep counting across schemas.
    await expect(propose([old], 1, [], changed)).rejects.toThrow("field_classification_revision_must_increase");
    const next = await propose([old], 2, [], changed);
    expect(await resolve([old, next], changed)).toMatchObject({ state: "none_marked", revision: 2 });
  });

  it("does not fall back to an older revision when the newest one is for another schema", async () => {
    const changed = withFields([...dataset.fields, { name: "phone", type: "string", unit: "text" }]);
    const one = await propose([], 1, [{ name: "email", category: "contact" }]);
    const two = await propose([one], 2, [{ name: "phone", category: "contact" }], changed);
    expect(await resolve([one, two])).toMatchObject({ state: "not_recorded_for_schema", latestRevision: 2 });
    expect(await resolve([two, one])).toMatchObject({ state: "not_recorded_for_schema", latestRevision: 2 });
  });

  it.each([
    ["another tenant", { scope: { tenantId: "tenant-b", projectId: "proj-1" } }],
    ["another project", { scope: { tenantId: "tenant-a", projectId: "proj-2" } }],
    ["another provider", { providerId: "prov-2" }],
    ["another dataset", { datasetId: "ds-other" }],
  ])("ignores a record from %s, even with a matching schema digest", async (_label, change) => {
    const foreign = await resigned(await propose([], 1, [{ name: "email", category: "contact" }]), change as Partial<FieldClassificationRecord>);
    expect(await resolve([foreign])).toEqual({ state: "none_recorded" });
    // It does not take up a revision either.
    expect((await propose([foreign], 1, [])).record.revision).toBe(1);
  });

  it("requires the revision to be exactly one above the latest", async () => {
    const one = await propose([], 1, []);
    for (const revision of [0, 1, 3, -1, 1.5, Number.NaN]) {
      await expect(propose([one], revision, [])).rejects.toThrow("field_classification_revision_must_increase");
    }
    expect((await propose([one], 2, [])).record.revision).toBe(2);
  });

  it.each([
    ["an unknown field", [{ name: "ssn", category: "personal_identifier" }]],
    ["an unlisted category", [{ name: "email", category: "secret" }]],
    ["the same field twice", [{ name: "email", category: "contact" }, { name: "email", category: "personal_identifier" }]],
    ["an extra key", [{ name: "email", category: "contact", reviewed: true }]],
  ])("refuses to propose %s", async (_label, markings) => {
    await expect(propose([], 1, markings as { name: string; category: string }[])).rejects.toThrow(FieldClassificationError);
  });

  it("fails closed on a tampered, duplicated or self-approved history, and refuses to build on it", async () => {
    const one = await propose([], 1, [{ name: "email", category: "contact" }]);
    const edited = { ...one, record: { ...one.record, markings: [] } };
    expect(await resolve([edited])).toEqual({ state: "history_invalid", reason: "record_digest" });
    const twin = await propose([], 1, []);
    expect(await resolve([one, twin])).toEqual({ state: "history_invalid", reason: "duplicate_revision" });
    const approved = await resigned(one, { status: "reviewed" as "pending_review" });
    expect(await resolve([approved])).toEqual({ state: "history_invalid", reason: "record_shape" });
    const relabelled = await resigned(one, { datasetVersion: 7 } as Partial<FieldClassificationRecord>);
    expect(await resolve([relabelled])).toEqual({ state: "history_invalid", reason: "record_shape" });
    const outside = await resigned(one, { markings: [{ name: "ssn", category: "contact" }] });
    expect(await resolve([outside])).toEqual({ state: "history_invalid", reason: "markings_outside_schema_or_categories" });
    await expect(propose([one, twin], 2, [])).rejects.toThrow("field_classification_history_invalid");
  });

  it("returns frozen results", async () => {
    const one = await propose([], 1, [{ name: "email", category: "contact" }]);
    expect(Object.isFrozen(one.record) && Object.isFrozen(one.record.markings) && Object.isFrozen(one.record.markings[0])).toBe(true);
    const view = await resolve([one]);
    expect(Object.isFrozen(view)).toBe(true);
  });
});
