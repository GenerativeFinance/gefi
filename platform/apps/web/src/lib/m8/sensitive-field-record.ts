// Proposed (not adopted) shape for carrying field-level sensitivity with a
// versioned dataset record. See platform/docs/sensitive-field-metadata.md.
//
// Nothing here persists or sends anything. The shared Dataset contract and the
// #85 provider API stay with their owners; this module only shows how a record
// kept beside a version would round-trip and how versions without one display.
import { canonical, digest } from "@gefi/schemas/domain/common";
import { Dataset } from "@gefi/schemas/domain/datasets";
import {
  sensitiveCategories,
  sensitiveCategoryLabels,
  type SensitiveCategory,
  type SensitiveMarking,
} from "./data-workspace.ts";

export const FIELD_CLASSIFICATION_KIND = "gefi.dataset.field_classification.proposal";
export const FIELD_CLASSIFICATION_FORMAT = 1;

type Field = Dataset["fields"][number];
export type VersionedSchema = Readonly<{ datasetId: string; version: number; fields: readonly Field[] }>;

export type FieldClassificationProposal = Readonly<{
  kind: typeof FIELD_CLASSIFICATION_KIND;
  format: typeof FIELD_CLASSIFICATION_FORMAT;
  datasetId: string;
  datasetVersion: number;
  schemaDigest: string;
  // The only status a client may write. A reviewed classification needs the
  // owner's review path, which does not exist yet.
  status: "pending_review";
  markings: readonly Readonly<SensitiveMarking>[];
}>;

export type ClassificationRow = Readonly<Field & { category: SensitiveCategory | null }>;

export type ClassificationView =
  | Readonly<{ state: "not_recorded"; label: string; detail: string }>
  | Readonly<{ state: "unreadable"; label: string; detail: string }>
  | Readonly<{ state: "other_version"; label: string; detail: string; recordedFor: string }>
  | Readonly<{ state: "none_marked"; label: string; detail: string }>
  | Readonly<{ state: "pending_review"; label: string; detail: string; rows: readonly ClassificationRow[] }>;

const KEYS = ["datasetId", "datasetVersion", "format", "kind", "markings", "schemaDigest", "status"];

/** The digest a snapshot binds to (`SnapshotBody.schemaDigest`). */
export function schemaDigestOf(fields: readonly Field[]): Promise<string> {
  return digest("data-schema", fields);
}

function validSchema(version: VersionedSchema): boolean {
  const parsed = Dataset.shape.fields.safeParse(version.fields);
  return (
    parsed.success &&
    new Set(version.fields.map((field) => field.name)).size === version.fields.length &&
    typeof version.datasetId === "string" &&
    version.datasetId.length > 0 &&
    Number.isSafeInteger(version.version) &&
    version.version > 0
  );
}

function validMarkings(fields: readonly Field[], markings: unknown): markings is readonly SensitiveMarking[] {
  if (!Array.isArray(markings) || markings.length > fields.length) return false;
  const names = fields.map((field) => field.name);
  const seen = new Set<string>();
  let last = -1;
  for (const marking of markings) {
    if (!marking || typeof marking !== "object" || Array.isArray(marking)) return false;
    const keys = Object.keys(marking).sort();
    if (keys.length !== 2 || keys[0] !== "category" || keys[1] !== "name") return false;
    const { name, category } = marking as Record<string, unknown>;
    const index = typeof name === "string" ? names.indexOf(name) : -1;
    if (index < 0 || seen.has(name as string) || index <= last) return false;
    if (!(sensitiveCategories as readonly unknown[]).includes(category)) return false;
    seen.add(name as string);
    last = index;
  }
  return true;
}

/** Builds the pending proposal for one exact version; refuses anything unbound. */
export async function proposeFieldClassification(
  version: VersionedSchema,
  markings: readonly SensitiveMarking[],
): Promise<FieldClassificationProposal> {
  if (!validSchema(version)) throw new Error("invalid_versioned_schema");
  const order = new Map(version.fields.map((field, index) => [field.name, index]));
  const sorted = [...markings].sort((a, b) => (order.get(a.name) ?? -1) - (order.get(b.name) ?? -1));
  if (!validMarkings(version.fields, sorted) || sorted.length !== markings.length) throw new Error("invalid_field_classification");
  return Object.freeze({
    kind: FIELD_CLASSIFICATION_KIND,
    format: FIELD_CLASSIFICATION_FORMAT,
    datasetId: version.datasetId,
    datasetVersion: version.version,
    schemaDigest: await schemaDigestOf(version.fields),
    status: "pending_review",
    markings: Object.freeze(sorted.map(({ name, category }) => Object.freeze({ name, category }))),
  });
}

/** Canonical JSON v1, so equal proposals encode to identical bytes. */
export function encodeFieldClassification(proposal: FieldClassificationProposal): string {
  return canonical(proposal);
}

/** Strict decode: exact keys, canonical text, client-writable status only. */
export function decodeFieldClassification(text: string): FieldClassificationProposal | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join() !== KEYS.join()) return null;
  if (
    record.kind !== FIELD_CLASSIFICATION_KIND ||
    record.format !== FIELD_CLASSIFICATION_FORMAT ||
    record.status !== "pending_review" ||
    typeof record.datasetId !== "string" ||
    !Number.isSafeInteger(record.datasetVersion) ||
    typeof record.schemaDigest !== "string" ||
    !Array.isArray(record.markings)
  )
    return null;
  try {
    if (canonical(record) !== text) return null;
  } catch {
    return null;
  }
  return Object.freeze({
    ...(record as FieldClassificationProposal),
    markings: Object.freeze((record.markings as SensitiveMarking[]).map((m) => Object.freeze({ ...m }))),
  });
}

/**
 * What a reader of `version` should see, given whatever was stored beside it.
 * Absent and empty are different answers: absent means nobody classified this
 * version; empty means a pending proposal marked nothing.
 */
export async function readFieldClassification(
  version: VersionedSchema,
  stored: string | null | undefined,
): Promise<ClassificationView> {
  const versionLabel = `${version.datasetId} v${version.version}`;
  if (stored === undefined || stored === null)
    return Object.freeze({
      state: "not_recorded",
      label: "Sensitive fields: not recorded",
      detail: `${versionLabel} has no field-level sensitivity record. It may predate marking; this does not mean that no field is sensitive.`,
    });
  const proposal = decodeFieldClassification(stored);
  if (!proposal || !validSchema(version))
    return Object.freeze({
      state: "unreadable",
      label: "Sensitive fields: record unreadable",
      detail: `The stored record for ${versionLabel} could not be read, so no field is shown as classified.`,
    });
  const recordedFor = `${proposal.datasetId} v${proposal.datasetVersion}`;
  if (
    proposal.datasetId !== version.datasetId ||
    proposal.datasetVersion !== version.version ||
    proposal.schemaDigest !== (await schemaDigestOf(version.fields))
  )
    return Object.freeze({
      state: "other_version",
      label: "Sensitive fields: not recorded for this version",
      detail: `The stored marking belongs to ${recordedFor}${proposal.datasetId === version.datasetId && proposal.datasetVersion === version.version ? " with a different schema" : ""}. Markings do not carry forward; ${versionLabel} needs its own proposal and review.`,
      recordedFor,
    });
  if (!validMarkings(version.fields, proposal.markings))
    return Object.freeze({
      state: "unreadable",
      label: "Sensitive fields: record unreadable",
      detail: `The stored record for ${versionLabel} names fields or categories outside this schema, so no field is shown as classified.`,
    });
  if (proposal.markings.length === 0)
    return Object.freeze({
      state: "none_marked",
      label: "Sensitive fields: none marked (pending review)",
      detail: `A pending proposal for ${versionLabel} marks no field as sensitive. It has not been reviewed.`,
    });
  const byName = new Map(proposal.markings.map((m) => [m.name, m.category]));
  return Object.freeze({
    state: "pending_review",
    label: `Sensitive fields: ${proposal.markings.length} proposed (pending review)`,
    detail: proposal.markings.map((m) => `${m.name} · ${sensitiveCategoryLabels[m.category]}`).join(", "),
    rows: Object.freeze(version.fields.map((field) => Object.freeze({ ...field, category: byName.get(field.name) ?? null }))),
  });
}
