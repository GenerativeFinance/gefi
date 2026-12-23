/** Offline reference for #1541: which outside identifiers mean which catalogue model, and why. A matching number is
 * never a reason. It allocates no model id and makes nothing runnable. */
import { z } from "zod";
import { Digest, Id, bytesDigest, digest, immutable } from "./common";

const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const Name = z.string().min(1).max(300);
export const CanonicalModel = z.object({ id: Id, experimentId: z.string().regex(/^GF-M[0-9]{2}$/), slug: Slug, name: Name });
export type CanonicalModel = z.infer<typeof CanonicalModel>;
export const populations = ["historical_screen", "research_proposal", "study", "workspace_sample"] as const;
export const OutsideRecord = z.strictObject({ population: z.enum(populations), originalId: z.string().min(1).max(64), locator: z.string().min(1).max(300), name: Name, slug: Slug.nullable(), definitionDigest: Digest.nullable() });
export type OutsideRecord = z.infer<typeof OutsideRecord>;
const Evidence = z.enum(["slug", "name", "definition", "original_issue", "number"]);
export const CrosswalkRow = z.strictObject({
  population: z.enum(populations), originalId: z.string().min(1).max(64), disposition: z.enum(["alias", "extension", "distinct_proposal", "unresolved_collision"]),
  canonicalId: Id.nullable(), evidence: z.array(Evidence), evidenceOwner: Id, reviewer: Id.nullable(), rationale: Name,
}).refine(r => (r.disposition === "alias" || r.disposition === "extension") === (r.canonicalId !== null), "only an alias or extension names a canonical model");
export type CrosswalkRow = z.infer<typeof CrosswalkRow>;

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const key = (r: { population: string; originalId: string }) => `${r.population}:${r.originalId}`;

/** Every problem in a crosswalk. Evidence that can be recomputed is recomputed, never taken from the row. */
export function checkCrosswalk(modelInput: unknown, recordInput: unknown, rowInput: unknown): string[] {
  const models = z.array(CanonicalModel).parse(modelInput), records = z.array(OutsideRecord).parse(recordInput), rows = z.array(CrosswalkRow).parse(rowInput), problems: string[] = [];
  for (const [name, list] of [["model", models.map(m => m.id)], ["experiment", models.map(m => m.experimentId)], ["slug", models.map(m => m.slug)], ["record", records.map(key)], ["row", rows.map(key)]] as const) {
    for (const value of new Set(list.filter((v, i) => list.indexOf(v) !== i))) problems.push(`duplicate_${name}:${value}`);
  }
  const aliases = new Map<string, string>();
  for (const row of rows) {
    const record = records.find(r => key(r) === key(row)), at = key(row);
    if (!record) { problems.push(`record_missing:${at}`); continue; }
    if (row.canonicalId === null) continue;
    const model = models.find(m => m.id === row.canonicalId);
    if (!model) { problems.push(`model_unknown:${at}`); continue; }
    if (row.evidence.includes("slug") && record.slug !== model.slug) problems.push(`slug_differs:${at}`);
    if (row.evidence.includes("name") && plain(record.name) !== plain(model.name)) problems.push(`name_differs:${at}`);
    if (row.evidence.includes("definition") && record.definitionDigest === null) problems.push(`definition_missing:${at}`);
    if (!row.evidence.some(e => e !== "number")) problems.push(`number_is_not_evidence:${at}`);
    // Without a matching slug, a person has to have looked.
    if (!row.evidence.includes("slug") && row.reviewer === null) problems.push(`review_required:${at}`);
    if (row.population === "workspace_sample") problems.push(`sample_is_not_a_model:${at}`);
    if (row.disposition === "alias") {
      const slot = `${row.population}:${model.id}`;
      if (aliases.has(slot) && row.reviewer === null) problems.push(`second_alias_unreviewed:${at}`);
      aliases.set(slot, at);
    }
  }
  for (const record of records) if (!rows.some(r => key(r) === key(record))) problems.push(`unmapped:${key(record)}`);
  return problems.sort();
}

/** Propose rows by exact slug. Everything else stays an unresolved collision for a person. */
export function proposeBySlug(modelInput: unknown, recordInput: unknown, evidenceOwner: string): CrosswalkRow[] {
  const models = z.array(CanonicalModel).parse(modelInput);
  return z.array(OutsideRecord).parse(recordInput).map(r => {
    const model = r.population === "workspace_sample" ? undefined : models.find(m => r.slug !== null && m.slug === r.slug), base = { population: r.population, originalId: r.originalId, evidenceOwner, reviewer: null };
    return model ? { ...base, disposition: "alias", canonicalId: model.id, evidence: plain(model.name) === plain(r.name) ? ["slug", "name"] : ["slug"], rationale: "Exact slug" }
      : { ...base, disposition: "unresolved_collision", canonicalId: null, evidence: [], rationale: "No exact slug; needs review" };
  });
}

/* ---------- Catalogue freeze (#1255, answered 23 December 2026) ---------- */

/** Closed at GF-M92 for 90 days. The end date is the first day the owner may decide again; nothing opens by itself. */
export const catalogueFreeze = immutable({ decision: "1255-1e", entries: 92, from: "2026-12-23", reviewFrom: "2027-03-23" });
/** Every way a catalogue differs from the frozen one. Reopening needs the reference of a later owner decision. */
export function checkFreeze(modelInput: unknown, today: string, reopenedBy: string | null = null): string[] {
  z.iso.date().parse(today);
  const ids = new Set(z.array(CanonicalModel).parse(modelInput).map(m => m.experimentId));
  if (today < catalogueFreeze.from || (reopenedBy !== null && today >= catalogueFreeze.reviewFrom)) return [];
  const frozen = Array.from({ length: catalogueFreeze.entries }, (_, i) => `GF-M${String(i + 1).padStart(2, "0")}`);
  return [...frozen.filter(id => !ids.has(id)).map(id => `missing:${id}`), ...[...ids].filter(id => !frozen.includes(id)).sort().map(id => `outside_freeze:${id}`)];
}

/* ---------- Research proposals (#1541) ---------- */

const Proposal = z.strictObject({ id: z.string().min(1).max(64), name: Name, slug: Slug.nullable(), definition: z.string().min(1).max(20_000).nullable() });
const ProposalFile = z.strictObject({ format: z.literal("gefi-research-proposals-v1"), source: Name, proposals: z.array(Proposal).max(2000) });
export type ProposalImport = { fileSha256: string; source: string; received: number; expected: number; complete: boolean; records: OutsideRecord[]; problems: string[] };
/** Read a supplied file as outside records. It keeps each original id, and admits nothing to the catalogue. */
export async function importProposals(bytes: Uint8Array, expected: number, expectedSha256: string | null = null): Promise<ProposalImport> {
  const fileSha256 = await bytesDigest(bytes);
  if (expectedSha256 !== null && fileSha256 !== expectedSha256) throw new Error("file_changed");
  const file = ProposalFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))), problems: string[] = [], seen = new Set<string>();
  for (const { id } of file.proposals) {
    if (seen.has(id)) problems.push(`duplicate_id:${id}`);
    // A proposal that already calls itself GF-M would read as admitted.
    if (/^GF-?M\d/i.test(id)) problems.push(`catalogue_id_claimed:${id}`);
    seen.add(id);
  }
  if (seen.size !== expected) problems.push(`count_differs:${seen.size}_of_${expected}`);
  const records = await Promise.all(file.proposals.map(async (p, i): Promise<OutsideRecord> => ({ population: "research_proposal", originalId: p.id, locator: `sha256:${fileSha256}#${i}`, name: p.name, slug: p.slug,
    definitionDigest: p.definition === null ? null : await digest("research-proposal", p.definition) })));
  return immutable({ fileSha256, source: file.source, received: seen.size, expected, complete: problems.length === 0, records, problems: problems.sort() }) as ProposalImport;
}

const words = (text: string) => new Set(plain(text).split(" ").filter(w => w.length > 2 && w !== "model" && w !== "models"));
export type Candidate = { canonicalId: string; because: "slug" | "name" | "words"; sharedWords: number };
export type IdentityReview = { originalId: string; candidates: Candidate[]; sameAs: string[]; suggested: "alias" | "review_candidates" | "no_match_found" };
/** For each record, which models and other records it might be, for a person to decide. Only an exact slug suggests an
 * alias. Shared words never do, and finding none does not show that a proposal is new. */
export function identityCandidates(modelInput: unknown, recordInput: unknown): IdentityReview[] {
  const models = z.array(CanonicalModel).parse(modelInput), records = z.array(OutsideRecord).parse(recordInput);
  return records.map(r => {
    const own = words(r.name);
    const candidates = models.flatMap((m): Candidate[] => {
      const sharedWords = [...words(m.name)].filter(w => own.has(w)).length;
      const because = r.slug === m.slug ? "slug" as const : plain(r.name) === plain(m.name) ? "name" as const : sharedWords > 0 && sharedWords * 2 >= Math.min(own.size, words(m.name).size) ? "words" as const : null;
      return because ? [{ canonicalId: m.id, because, sharedWords }] : [];
    }).sort((a, b) => ["slug", "name", "words"].indexOf(a.because) - ["slug", "name", "words"].indexOf(b.because) || b.sharedWords - a.sharedWords || (a.canonicalId < b.canonicalId ? -1 : 1));
    const sameAs = records.filter(o => o !== r && o.population === r.population && (plain(o.name) === plain(r.name) || (o.slug !== null && o.slug === r.slug) || (o.definitionDigest !== null && o.definitionDigest === r.definitionDigest))).map(o => o.originalId).sort();
    return { originalId: r.originalId, candidates, sameAs, suggested: candidates[0]?.because === "slug" && !sameAs.length ? "alias" : candidates.length || sameAs.length ? "review_candidates" : "no_match_found" };
  });
}

/** What changed between two imports. A record that disappears is reported, never dropped. */
export function proposalDrift(before: readonly OutsideRecord[], after: readonly OutsideRecord[]) {
  const old = new Map(before.map(r => [key(r), r])), now = new Map(after.map(r => [key(r), r])), same = (a: OutsideRecord, b: OutsideRecord) => a.name === b.name && a.slug === b.slug && a.definitionDigest === b.definitionDigest;
  return { added: [...now.keys()].filter(k => !old.has(k)).sort(), missing: [...old.keys()].filter(k => !now.has(k)).sort(), changed: [...now].filter(([k, r]) => old.has(k) && !same(old.get(k)!, r)).map(([k]) => k).sort() };
}

/* ---------- Evidence for each catalogue model ---------- */

const RegisterRow = z.object({
  experimentId: z.string(), slug: Slug, issue: z.number().int().positive().nullable(), owner: z.string(), evidenceState: z.string(),
  declaredVersions: z.array(z.object({ version: z.string(), sha256: Digest })), referenceStudies: z.array(z.unknown()), registeredStudies: z.array(z.unknown()), routedApiVersions: z.array(z.unknown()),
});
/** One crosswalk entry built from the committed register. What the register does not hold is listed as missing. */
export function crosswalkEntry(modelInput: unknown, rowInput: unknown, screenId: string | null) {
  const model = CanonicalModel.parse(modelInput), row = RegisterRow.parse(rowInput);
  if (row.experimentId !== model.experimentId || row.slug !== model.slug) throw new Error("register_row_mismatch");
  const missing = Object.entries({ historical_screen: screenId === null, implementation_issue: row.issue === null, declared_version: !row.declaredVersions.length, evaluation: !row.referenceStudies.length && !row.registeredStudies.length,
    admitted_evidence: row.evidenceState === "no_admitted_evidence" || row.evidenceState === "reference_studies_only", routed_version: !row.routedApiVersions.length, monitoring_owner: row.owner === "unassigned" }).filter(([, absent]) => absent).map(([name]) => name);
  return { experimentId: model.experimentId, canonicalId: model.id, historicalScreenId: screenId, issue: row.issue, declaredVersions: row.declaredVersions.map(v => ({ version: v.version, sha256: v.sha256 })), evidenceState: row.evidenceState,
    // The register has no field for these four.
    missing: [...missing, "intended_decision", "dataset_dependencies", "limitations", "guide"].sort() };
}

/** What the snapshot adds up to. A total that is not backed by item records is reported as missing, not filled in. */
export function snapshotCount(input: { canonical: number; suppliedProposals: number; statedProposals: number }) {
  return { evidenced: input.canonical + input.suppliedProposals, stated: input.canonical + input.statedProposals, missingItemRecords: input.statedProposals - input.suppliedProposals };
}

export const PublicSource = z.object({
  modelId: Id, name: Name, versionId: Id.nullable(), declarationDigest: Digest.nullable(), approvedDeclarationDigest: Digest.nullable(), evidenceState: z.enum(["passed", "failed", "reference_studies_only", "no_admitted_evidence"]),
  routed: z.boolean(), fieldsApprovedBy: Id.nullable(), ownerId: Id.nullable(),
});
/** One public card from approved fields. It is built only from its own record, so an alias cannot lend it a status. */
export function publicCard(input: unknown) {
  const s = PublicSource.parse(input);
  const reason = s.versionId === null || s.declarationDigest === null ? "No version of this model has been declared." : s.fieldsApprovedBy === null ? "The description has not been reviewed."
    : s.declarationDigest !== s.approvedDeclarationDigest ? "The declaration changed after review." : s.evidenceState !== "passed" ? "No admitted evidence supports this version."
    : !s.routed ? "This version is not available to run." : s.ownerId === null ? "No monitoring owner is assigned." : null;
  return { modelId: s.modelId, name: s.name, versionId: s.versionId, canRun: reason === null, unavailableBecause: reason, evidence: reason === null || s.declarationDigest === s.approvedDeclarationDigest ? s.evidenceState : "not_current" as const };
}
