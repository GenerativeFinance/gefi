// Fixture-level examples for the #85 handoff: how a field classification bound
// to project + dataset + schema hash (+ revision) should resolve for a reader.
// See "Gap to actual round-trip acceptance" in platform/docs/sensitive-field-metadata.md.
//
// Examples only. Nothing here is stored, sent, or wired to a route, table or the
// shared schema; the binding shape is a proposal for the #85 owner to accept,
// change or reject. Every identifier is synthetic.
import type { Dataset } from "@gefi/schemas/domain/datasets";
import { sensitiveCategories, type SensitiveMarking } from "./data-workspace.ts";
import { decodeFieldClassification, schemaDigestOf } from "./sensitive-field-record.ts";

type Field = Dataset["fields"][number];

/** What a reader is looking at: one dataset schema inside one project. */
export type BindingTarget = Readonly<{
  tenantId: string;
  projectId: string;
  datasetId: string;
  fields: readonly Field[];
}>;

/** Proposed binding: scope + dataset + schema hash, with a per-binding revision. */
export type ProposedBinding = Readonly<{
  tenantId: string;
  projectId: string;
  datasetId: string;
  schemaDigest: string;
  revision: number;
}>;

export type BoundRecordExample = Readonly<{
  binding: ProposedBinding;
  // Still the only client-writable status. Nothing here models a reviewed record.
  status: "pending_review";
  markings: readonly Readonly<SensitiveMarking>[];
}>;

/** A stored item is either a bound record or an older text record from #1086's format 1. */
export type StoredExample = Readonly<{ bound: BoundRecordExample }> | Readonly<{ legacy: string }>;

export type BindingOutcome =
  | Readonly<{ state: "not_recorded"; label: string }>
  | Readonly<{ state: "older_record_only"; label: string }>
  | Readonly<{ state: "schema_changed"; label: string; recordedDigest: string }>
  | Readonly<{ state: "other_project_only"; label: string }>
  | Readonly<{ state: "conflicting_revisions"; label: string; revision: number }>
  | Readonly<{ state: "unreadable"; label: string }>
  | Readonly<{ state: "pending_review"; label: string; revision: number; markings: readonly Readonly<SensitiveMarking>[] }>;

function validBoundMarkings(fields: readonly Field[], markings: unknown): boolean {
  if (!Array.isArray(markings)) return false;
  const names = fields.map((field) => field.name);
  let last = -1;
  for (const marking of markings) {
    if (!marking || typeof marking !== "object") return false;
    const { name, category } = marking as Record<string, unknown>;
    if (Object.keys(marking).length !== 2) return false;
    const index = typeof name === "string" ? names.indexOf(name) : -1;
    if (index <= last || !(sensitiveCategories as readonly unknown[]).includes(category)) return false;
    last = index;
  }
  return true;
}

/**
 * Resolves what a reader of `target` should see. Only a record whose binding
 * matches tenant, project, dataset and the current schema hash applies; the
 * highest revision wins, and two records claiming that revision are shown as a
 * conflict rather than picked between. Nothing carries across projects, across
 * schema hashes, or from older unbound records.
 */
export async function resolveBindingExample(
  target: BindingTarget,
  stored: readonly StoredExample[],
): Promise<BindingOutcome> {
  const currentDigest = await schemaDigestOf(target.fields);
  const bound = stored.flatMap((item) => ("bound" in item ? [item.bound] : []));
  const legacy = stored.flatMap((item) => ("legacy" in item ? [item.legacy] : []));
  const sameScope = bound.filter(
    (record) =>
      record.binding.tenantId === target.tenantId &&
      record.binding.projectId === target.projectId &&
      record.binding.datasetId === target.datasetId,
  );
  const exact = sameScope.filter((record) => record.binding.schemaDigest === currentDigest);

  if (exact.length > 0) {
    if (exact.some((record) => record.status !== "pending_review" || !Number.isSafeInteger(record.binding.revision) || record.binding.revision < 1))
      return Object.freeze({ state: "unreadable", label: "Sensitive fields: record unreadable" });
    const top = Math.max(...exact.map((record) => record.binding.revision));
    const latest = exact.filter((record) => record.binding.revision === top);
    if (latest.length > 1)
      return Object.freeze({
        state: "conflicting_revisions",
        label: `Sensitive fields: two records claim revision ${top}; neither is shown`,
        revision: top,
      });
    const [record] = latest;
    if (!validBoundMarkings(target.fields, record.markings))
      return Object.freeze({ state: "unreadable", label: "Sensitive fields: record unreadable" });
    return Object.freeze({
      state: "pending_review",
      label:
        record.markings.length === 0
          ? `Sensitive fields: none marked (pending review, revision ${top})`
          : `Sensitive fields: ${record.markings.length} proposed (pending review, revision ${top})`,
      revision: top,
      markings: record.markings,
    });
  }
  if (sameScope.length > 0)
    return Object.freeze({
      state: "schema_changed",
      label: "Sensitive fields: recorded for an earlier schema of this dataset; not applied",
      recordedDigest: sameScope[sameScope.length - 1].binding.schemaDigest,
    });
  if (bound.some((record) => record.binding.datasetId === target.datasetId))
    return Object.freeze({
      state: "other_project_only",
      label: "Sensitive fields: not recorded in this project",
    });
  if (legacy.some((text) => decodeFieldClassification(text)?.datasetId === target.datasetId))
    return Object.freeze({
      state: "older_record_only",
      label: "Sensitive fields: only an older unscoped record exists; not applied",
    });
  return Object.freeze({ state: "not_recorded", label: "Sensitive fields: not recorded" });
}

// ---- Synthetic fixtures -------------------------------------------------------

export const SYN_TENANT = "syn-tenant-a";
export const SYN_PROJECT = "syn-project-credit";
export const SYN_OTHER_PROJECT = "syn-project-treasury";

export const SYN_FIELDS_V1: readonly Field[] = Object.freeze([
  { name: "borrower_ref", type: "string", unit: "id" },
  { name: "postcode", type: "string", unit: "area" },
  { name: "balance", type: "number", unit: "USD" },
]);

/** Same dataset after a schema change: postcode renamed, one field added. */
export const SYN_FIELDS_V2: readonly Field[] = Object.freeze([
  { name: "borrower_ref", type: "string", unit: "id" },
  { name: "region_code", type: "string", unit: "area" },
  { name: "balance", type: "number", unit: "USD" },
  { name: "opened_at", type: "timestamp", unit: "UTC" },
]);

export function target(fields: readonly Field[], projectId = SYN_PROJECT): BindingTarget {
  return Object.freeze({ tenantId: SYN_TENANT, projectId, datasetId: "SYN-LOANS", fields });
}

export function boundRecord(
  schemaDigest: string,
  revision: number,
  markings: readonly SensitiveMarking[],
  projectId = SYN_PROJECT,
): StoredExample {
  return Object.freeze({
    bound: Object.freeze({
      binding: Object.freeze({ tenantId: SYN_TENANT, projectId, datasetId: "SYN-LOANS", schemaDigest, revision }),
      status: "pending_review" as const,
      markings: Object.freeze(markings.map((m) => Object.freeze({ ...m }))),
    }),
  });
}
