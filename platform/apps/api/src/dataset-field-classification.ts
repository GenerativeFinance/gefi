// Backend contract design for field-level sensitivity markings on an owner dataset (#85, handoff from #100 / #1086).
//
// Design only. Nothing here persists, routes, authorizes or activates a privilege, and it does not change the
// dataset rights files. A record is bound to the owner's own identity for a dataset, not to a web catalogue label:
//
//   scope (tenant + project) + datasetId + schemaDigest + a monotonic per-dataset revision
//
// `schemaDigest` is the same `digest("data-schema", dataset.fields)` a snapshot binds. The revision increases
// across the dataset's whole history, like `DataPolicy.version`, so a marking can never be replayed or reordered.
//
// The resolver applies markings only when the dataset's latest revision was recorded for the schema the dataset
// has now. A changed schema, a missing record, a record from another scope or provider and a tampered record all
// read as an explicit "not recorded" state, never as markings carried over from something else.
//
// Owner decisions this file deliberately does not make: the category list (passed in), review statuses and who
// reviews (only `pending_review` exists here), storage, the write route and its permission, audit visibility of
// the new subject type, and whether markings restrict `admitUse`.
import { digest } from "@gefi/schemas/domain/common";
import { Dataset } from "@gefi/schemas/domain/datasets";

export const FIELD_CLASSIFICATION_KIND = "gefi.dataset.field_classification";
export const FIELD_CLASSIFICATION_FORMAT = 1;

type Field = Dataset["fields"][number];
export type FieldMarking = Readonly<{ name: string; category: string }>;

/** What a writer proposes. The binding fields are copied from the owner dataset, never taken from the client. */
export type FieldClassificationRecord = Readonly<{
  kind: typeof FIELD_CLASSIFICATION_KIND;
  format: typeof FIELD_CLASSIFICATION_FORMAT;
  scope: Readonly<{ tenantId: string; projectId: string }>;
  providerId: string;
  datasetId: string;
  schemaDigest: string;
  revision: number;
  status: "pending_review";
  markings: readonly FieldMarking[];
}>;

export type StoredFieldClassification = Readonly<{ record: FieldClassificationRecord; recordDigest: string }>;

export type FieldClassificationView =
  | Readonly<{ state: "none_recorded" }>
  | Readonly<{ state: "not_recorded_for_schema"; schemaDigest: string; latestRevision: number; latestSchemaDigest: string }>
  | Readonly<{ state: "history_invalid"; reason: string }>
  | Readonly<{ state: "none_marked"; revision: number; recordDigest: string; status: "pending_review" }>
  | Readonly<{ state: "marked"; revision: number; recordDigest: string; status: "pending_review";
      fields: readonly Readonly<Field & { category: string | null }>[] }>;

export class FieldClassificationError extends Error {}

const KEYS = ["datasetId", "format", "kind", "markings", "providerId", "revision", "schemaDigest", "scope", "status"].join();

export const schemaDigestOf = (dataset: Dataset) => digest("data-schema", dataset.fields);
export const recordDigestOf = (record: FieldClassificationRecord) => digest("dataset-field-classification", record);

const sameOwner = (dataset: Dataset, record: FieldClassificationRecord) =>
  record.scope.tenantId === dataset.scope.tenantId && record.scope.projectId === dataset.scope.projectId
  && record.providerId === dataset.providerId && record.datasetId === dataset.id;

/** Exact keys, field order, no duplicates, only categories the owner has listed. */
function markingsValid(fields: readonly Field[], markings: unknown, categories: readonly string[]): markings is FieldMarking[] {
  if (!Array.isArray(markings) || markings.length > fields.length) return false;
  const names = fields.map(field => field.name);
  let last = -1;
  for (const marking of markings) {
    if (!marking || typeof marking !== "object" || Object.keys(marking).sort().join() !== "category,name") return false;
    const { name, category } = marking as Record<string, unknown>;
    const index = typeof name === "string" ? names.indexOf(name) : -1;
    if (index <= last || typeof category !== "string" || !categories.includes(category)) return false;
    last = index;
  }
  return true;
}

function recordShapeValid(record: FieldClassificationRecord) {
  return Object.keys(record).sort().join() === KEYS && record.kind === FIELD_CLASSIFICATION_KIND
    && record.format === FIELD_CLASSIFICATION_FORMAT && record.status === "pending_review"
    && Number.isSafeInteger(record.revision) && record.revision > 0
    && !!record.scope && Object.keys(record.scope).sort().join() === "projectId,tenantId";
}

/**
 * Builds the next record for `dataset`. `history` is every stored record for this dataset's scope and id, as the
 * owner's store returns it. The revision must be exactly one above the latest, so concurrent writers conflict
 * instead of both succeeding.
 */
export async function proposeFieldClassification(dataset: Dataset, history: readonly StoredFieldClassification[],
  input: { revision: number; markings: readonly FieldMarking[] }, categories: readonly string[]): Promise<StoredFieldClassification> {
  const owner = Dataset.parse(dataset);
  const current = await resolveFieldClassification(owner, history, categories);
  if (current.state === "history_invalid") throw new FieldClassificationError("field_classification_history_invalid");
  const latest = Math.max(0, ...history.filter(item => sameOwner(owner, item.record)).map(item => item.record.revision));
  if (!Number.isSafeInteger(input.revision) || input.revision !== latest + 1) throw new FieldClassificationError("field_classification_revision_must_increase");
  const order = new Map(owner.fields.map((field, index) => [field.name, index]));
  const markings = [...input.markings].sort((a, b) => (order.get(a.name) ?? -1) - (order.get(b.name) ?? -1));
  if (!markingsValid(owner.fields, markings, categories)) throw new FieldClassificationError("field_classification_invalid");
  const record: FieldClassificationRecord = Object.freeze({
    kind: FIELD_CLASSIFICATION_KIND, format: FIELD_CLASSIFICATION_FORMAT,
    scope: Object.freeze({ tenantId: owner.scope.tenantId, projectId: owner.scope.projectId }),
    providerId: owner.providerId, datasetId: owner.id, schemaDigest: await schemaDigestOf(owner), revision: input.revision,
    status: "pending_review", markings: Object.freeze(markings.map(({ name, category }) => Object.freeze({ name, category }))),
  });
  return Object.freeze({ record, recordDigest: await recordDigestOf(record) });
}

/**
 * What a reader of `dataset` may rely on. Records belonging to another scope, provider or dataset are ignored, as
 * the owner's `policy()` refuses them. Anything inconsistent in this dataset's own history fails closed.
 */
export async function resolveFieldClassification(dataset: Dataset, history: readonly StoredFieldClassification[],
  categories: readonly string[]): Promise<FieldClassificationView> {
  const owner = Dataset.parse(dataset);
  const own = history.filter(item => item?.record && sameOwner(owner, item.record));
  if (own.length === 0) return Object.freeze({ state: "none_recorded" });
  const revisions = new Set<number>();
  for (const item of own) {
    if (!recordShapeValid(item.record)) return Object.freeze({ state: "history_invalid", reason: "record_shape" });
    if (revisions.has(item.record.revision)) return Object.freeze({ state: "history_invalid", reason: "duplicate_revision" });
    revisions.add(item.record.revision);
    const recomputed = await recordDigestOf(item.record).catch(() => null);
    if (recomputed === null || recomputed !== item.recordDigest) return Object.freeze({ state: "history_invalid", reason: "record_digest" });
  }
  const latest = own.reduce((a, b) => (b.record.revision > a.record.revision ? b : a));
  const schemaDigest = await schemaDigestOf(owner);
  // Only the newest revision may speak for the dataset. An older record for the current schema is not a fallback:
  // the newest one may have withdrawn or changed it.
  if (latest.record.schemaDigest !== schemaDigest) {
    return Object.freeze({ state: "not_recorded_for_schema", schemaDigest, latestRevision: latest.record.revision,
      latestSchemaDigest: latest.record.schemaDigest });
  }
  if (!markingsValid(owner.fields, latest.record.markings, categories)) {
    return Object.freeze({ state: "history_invalid", reason: "markings_outside_schema_or_categories" });
  }
  const base = { revision: latest.record.revision, recordDigest: latest.recordDigest, status: latest.record.status };
  if (latest.record.markings.length === 0) return Object.freeze({ state: "none_marked", ...base });
  const byName = new Map(latest.record.markings.map(marking => [marking.name, marking.category]));
  return Object.freeze({ state: "marked", ...base,
    fields: Object.freeze(owner.fields.map(field => Object.freeze({ ...field, category: byName.get(field.name) ?? null }))) });
}
