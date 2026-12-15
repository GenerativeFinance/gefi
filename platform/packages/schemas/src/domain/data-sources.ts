import { z } from "zod";
import { DataPolicy, DataUse } from "./datasets";
import { Digest, Id, Timestamp } from "./common";

/**
 * Source-terms register entry (#1252, DAT-01). One JSON file per source under
 * `platform/data-sources/`. The register records what the source's terms allow;
 * it never grants more than its legal-review status supports:
 *
 * - `public` and `licensed` sources may list a permitted use only after legal
 *   review records `approved` with a reference. Until then they list none.
 * - `fixture` and `generated` sources are written by this repository; their
 *   uses rest on repository practice (`usesBasis: repository_owned_synthetic`)
 *   and are not a legal review.
 * - `tenant-supplied` uses are capped here and granted per dataset by the
 *   tenant's own `DataPolicy`; this entry is not a customer agreement.
 *
 * The register is the machine-readable source of truth; #1257's
 * `data-source-matrix.md` is corrected where the two differ.
 */
export const DATA_SOURCE_REGISTER_VERSION = "gefi.data-source.v1" as const;
export const SourceKind = z.enum(["tenant-supplied", "generated", "fixture", "public", "licensed"]);
export const LegalReviewStatus = z.enum(["not_reviewed", "approved", "refused"]);
export const UsesBasis = z.enum(["none", "legal_review", "repository_owned_synthetic", "tenant_policy"]);
const Output = DataPolicy.shape.permittedOutputs.element;

export const DataSourceEntry = z.object({
  schemaVersion: z.literal(DATA_SOURCE_REGISTER_VERSION),
  id: Id,
  name: z.string().min(1),
  kind: SourceKind,
  /** Provider ids whose snapshots currently come from this source. Documentation only; the binding names the source id. */
  providerIds: z.array(Id),
  terms: z.object({
    /** Public terms page, or null when the terms are an agreement held elsewhere. */
    url: z.url().nullable(),
    /** Agreement or document reference when there is no public URL. Never a copy of legal text. */
    reference: z.string().min(1).nullable(),
    /** Identifies the terms a binding was made under. A binding naming another version is superseded. */
    version: Id,
    /** Date the terms text was read or the agreement dated. */
    date: z.iso.date(),
    /** SHA-256 of the retrieved public terms text; null when not retrieved, with the reason. */
    textSha256: Digest.nullable(),
    textSha256Missing: z.string().min(1).nullable(),
  }).strict(),
  permittedUses: z.array(DataUse),
  permittedOutputs: z.array(Output),
  usesBasis: UsesBasis,
  redistribution: z.boolean(),
  legalReview: z.object({
    status: LegalReviewStatus,
    /** Review record reference (issue comment or decision-register row). Required unless not_reviewed. */
    reference: z.string().min(1).nullable(),
    reviewedAt: z.iso.date().nullable(),
  }).strict(),
  /** The owner decision this entry cites, and whether it is answered. Never records an approval that was not given. */
  decision: z.object({
    issue: z.number().int().positive(),
    status: z.enum(["answered", "not_answered", "default_applied_not_decided"]),
    note: z.string().min(1),
  }).strict(),
  withdrawnAt: Timestamp.nullable(),
  /** Committed repository records that came from this source (paths from `platform/`). */
  committedRecords: z.array(z.string().min(1)),
  note: z.string().min(1),
}).strict().superRefine((e, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if (new Set(e.permittedUses).size !== e.permittedUses.length || new Set(e.permittedOutputs).size !== e.permittedOutputs.length) reject("duplicate rights");
  if (e.terms.url === null && e.terms.reference === null) reject("terms need a URL or an agreement reference");
  if ((e.terms.textSha256 === null) === (e.terms.textSha256Missing === null)) reject("terms text digest or the reason it is missing, exactly one");
  if (e.legalReview.status === "not_reviewed" && (e.legalReview.reference !== null || e.legalReview.reviewedAt !== null)) reject("an unreviewed source records no review reference or date");
  if (e.legalReview.status !== "not_reviewed" && (e.legalReview.reference === null || e.legalReview.reviewedAt === null)) reject("a review status needs its reference and date");
  if (!e.redistribution && (e.permittedUses.includes("marketplace_redistribution") || e.permittedOutputs.includes("raw_records"))) {
    reject("redistribution not allowed: marketplace_redistribution and raw_records are excluded");
  }
  const none = e.permittedUses.length === 0 && e.permittedOutputs.length === 0;
  if ((e.usesBasis === "none") !== none) reject("usesBasis none exactly when nothing is permitted");
  if (e.kind === "public" || e.kind === "licensed") {
    if (!none && !(e.legalReview.status === "approved" && e.usesBasis === "legal_review")) reject("an external source permits a use only after an approved legal review");
  }
  if ((e.kind === "fixture" || e.kind === "generated") && !none && e.usesBasis !== "repository_owned_synthetic") reject("repository sources state repository_owned_synthetic");
  if (e.kind === "tenant-supplied" && !none && e.usesBasis !== "tenant_policy") reject("tenant-supplied uses are capped by the tenant policy");
  if (e.legalReview.status === "refused" && !none) reject("a refused source permits nothing");
  // Repository-authored fictional data has no third-party terms; anything else redistributes only after approval.
  if (e.redistribution && e.legalReview.status !== "approved" && e.usesBasis !== "repository_owned_synthetic") {
    reject("redistribution requires an approved legal review");
  }
});
export type DataSourceEntry = z.infer<typeof DataSourceEntry>;

/** Validate a whole register: each entry, unique ids, and provider ids claimed by one source only. */
export function parseRegister(entries: readonly unknown[]): DataSourceEntry[] {
  const parsed = entries.map((entry) => DataSourceEntry.parse(entry));
  const ids = new Set<string>(); const providers = new Map<string, string>();
  for (const entry of parsed) {
    if (ids.has(entry.id)) throw new Error(`duplicate source id ${entry.id}`);
    ids.add(entry.id);
    for (const provider of entry.providerIds) {
      const owner = providers.get(provider);
      if (owner) throw new Error(`provider ${provider} claimed by ${owner} and ${entry.id}`);
      providers.set(provider, entry.id);
    }
  }
  return parsed;
}

export type SourcePolicyExcess = { uses: string[]; outputs: string[]; redistribution: boolean };

/**
 * What a policy grants beyond its source. Null when the policy stays within the
 * entry. Used by snapshot admission (#1252 step 4) to refuse
 * `dataset_policy_exceeds_source`.
 */
export function policyExceedsSource(entry: DataSourceEntry, policy: Pick<DataPolicy, "permittedUses" | "permittedOutputs">): SourcePolicyExcess | null {
  const uses = policy.permittedUses.filter((use) => !entry.permittedUses.includes(use));
  const outputs = policy.permittedOutputs.filter((output) => !entry.permittedOutputs.includes(output));
  const redistribution = !entry.redistribution
    && (policy.permittedUses.includes("marketplace_redistribution") || policy.permittedOutputs.includes("raw_records"));
  return uses.length || outputs.length || redistribution ? { uses, outputs, redistribution } : null;
}

/** Where and how a snapshot's bytes were obtained (#1252 step 3). Recorded beside the snapshot; SnapshotBody is unchanged. */
export const SnapshotRetrieval = z.object({
  retrievedAt: Timestamp,
  /** Who or what retrieved the bytes: an operator role, a generator run or a tenant upload actor. No personal data. */
  retrievedBy: z.string().min(1).max(256),
  /** Where the bytes came from: URL, agreement delivery reference, repository path or handoff identity. */
  locator: z.string().min(1).max(2048),
  /** SHA-256 of the retrieved bytes. */
  sha256: Digest,
}).strict();
export const SnapshotSourceBinding = z.object({ sourceId: Id, termsVersion: Id, retrieval: SnapshotRetrieval }).strict();
export type SnapshotSourceBinding = z.infer<typeof SnapshotSourceBinding>;

export const SOURCE_REFUSALS = ["dataset_source_unregistered", "dataset_retrieval_required", "dataset_source_withdrawn",
  "dataset_policy_exceeds_source"] as const;

/**
 * Admit a snapshot's source binding against the register, in this order, each with its own code:
 * no or unknown source entry (`dataset_source_unregistered`); no valid retrieval record, or one dated after `now`
 * (`dataset_retrieval_required`); a withdrawn entry or a terms version other than the entry's current one
 * (`dataset_source_withdrawn`); a current policy granting a use, output or redistribution the entry does not
 * (`dataset_policy_exceeds_source`). Throws the code; returns the parsed binding.
 */
export function admitSnapshotSource(
  register: ReadonlyMap<string, DataSourceEntry>, input: unknown,
  policy: Pick<DataPolicy, "permittedUses" | "permittedOutputs">, now: Date,
): SnapshotSourceBinding {
  const candidate = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const sourceId = Id.safeParse(candidate.sourceId);
  const entry = sourceId.success ? register.get(sourceId.data) : undefined;
  if (!entry) throw new Error("dataset_source_unregistered");
  const retrieval = SnapshotRetrieval.safeParse(candidate.retrieval);
  if (!retrieval.success || Date.parse(retrieval.data.retrievedAt) > now.getTime()) throw new Error("dataset_retrieval_required");
  const binding = SnapshotSourceBinding.safeParse(input);
  if (!binding.success) throw new Error("dataset_source_unregistered");
  if ((entry.withdrawnAt !== null && Date.parse(entry.withdrawnAt) <= now.getTime()) || binding.data.termsVersion !== entry.terms.version) {
    throw new Error("dataset_source_withdrawn");
  }
  if (policyExceedsSource(entry, policy)) throw new Error("dataset_policy_exceeds_source");
  return binding.data;
}
