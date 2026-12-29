/** The research register for #1541: one revisioned entry per proposal read by importProposals. Each entry carries the proposal's
 * source, its relationship to the catalogue, the rights to use it, its owner, its evaluation status and its disposition. It has no
 * field for a version, a route or a run, so nothing here can make a proposal available to run or change the frozen GF-M01–GF-M92
 * catalogue. A field the owner has not supplied stays "not stated" or null and is reported as missing, never filled in. */
import { z } from "zod";
import { Digest, Id, digest, immutable } from "./common";
import { CanonicalModel, CrosswalkRow, checkCrosswalk, type OutsideRecord, type ProposalImport } from "./catalogue-crosswalk";

const Text = z.string().min(1).max(300);
export const Rights = z.discriminatedUnion("status", [
  /** Who granted use, where it is recorded, and whether the proposal may appear in this public repository. */
  z.strictObject({ status: z.enum(["public_repository", "private_store_only"]), grantedBy: Id, reference: Text }),
  z.strictObject({ status: z.literal("restricted"), grantedBy: Id, reference: Text, restriction: Text }),
  z.strictObject({ status: z.literal("not_stated") }),
]);
/** How far research has looked at a proposal. There is no "passed" or "admitted": admission is a catalogue decision. */
export const Evaluation = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not_started") }),
  z.strictObject({ state: z.enum(["planned", "in_progress", "reported"]), studyId: Id }),
]);
export const ResearchEntry = z.strictObject({
  originalId: z.string().min(1).max(64), locator: Text, relationship: CrosswalkRow, rights: Rights, ownerId: Id.nullable(), evaluation: Evaluation,
  /** Withdrawn entries stay in every later revision with the reason and who withdrew them. */
  status: z.discriminatedUnion("state", [z.strictObject({ state: z.literal("active") }), z.strictObject({ state: z.literal("withdrawn"), reason: Text, by: Id })]),
});
export type ResearchEntry = z.infer<typeof ResearchEntry>;
export const ResearchRegister = z.strictObject({
  format: z.literal("gefi-research-register-v1"), revision: z.number().int().positive(), previousDigest: Digest.nullable(),
  snapshot: z.strictObject({ fileSha256: Digest, source: Text, expected: z.number().int().nonnegative() }), entries: z.array(ResearchEntry).max(2000),
});
export type ResearchRegister = z.infer<typeof ResearchRegister>;

export const registerDigest = (register: ResearchRegister) => digest("research-register", ResearchRegister.parse(register));

export type RegisterCheck = { invalid: string[]; missing: string[]; complete: boolean };
/** Every reason a register revision cannot be accepted (invalid), and every field the owner has yet to supply (missing). A
 * register is complete only with neither. Relationships are checked by checkCrosswalk, so a number is never evidence. */
export async function checkResearchRegister(modelInput: unknown, imported: ProposalImport, input: unknown, previousInput: unknown = null): Promise<RegisterCheck> {
  const models = z.array(CanonicalModel).parse(modelInput), register = ResearchRegister.parse(input), previous = previousInput === null ? null : ResearchRegister.parse(previousInput);
  const invalid: string[] = [], missing: string[] = [];
  if (register.snapshot.fileSha256 !== imported.fileSha256 || register.snapshot.source !== imported.source) invalid.push("snapshot_differs");
  if (register.snapshot.expected !== imported.expected) invalid.push("expected_count_differs");
  for (const problem of imported.problems) invalid.push(`import:${problem}`);
  if (previous === null) { if (register.revision !== 1 || register.previousDigest !== null) invalid.push("first_revision_must_start_the_chain"); }
  else {
    if (register.revision !== previous.revision + 1) invalid.push(`revision_not_next:${register.revision}`);
    if (register.previousDigest !== await registerDigest(previous)) invalid.push("previous_digest_differs");
    for (const before of previous.entries) {
      const now = register.entries.find(e => e.originalId === before.originalId);
      if (!now) invalid.push(`entry_removed:${before.originalId}`);
      else if (before.status.state === "withdrawn" && now.status.state === "active") invalid.push(`withdrawn_reopened:${before.originalId}`);
    }
  }
  const records = new Map(imported.records.map(r => [r.originalId, r])), seen = new Set<string>();
  for (const entry of register.entries) {
    const id = entry.originalId, record = records.get(id);
    if (seen.has(id)) invalid.push(`duplicate_entry:${id}`);
    seen.add(id);
    if (entry.relationship.originalId !== id || entry.relationship.population !== "research_proposal") invalid.push(`relationship_mismatch:${id}`);
    // A withdrawn proposal may have left a later file; an active one must be in this one, at the place it says.
    if (!record) { if (entry.status.state === "active") invalid.push(`not_in_snapshot:${id}`); continue; }
    if (entry.locator !== record.locator) invalid.push(`locator_differs:${id}`);
    if (entry.status.state === "withdrawn") continue;
    if (entry.rights.status === "not_stated") missing.push(`rights:${id}`);
    if (entry.ownerId === null) missing.push(`owner:${id}`);
    if (entry.relationship.disposition === "unresolved_collision") missing.push(`disposition:${id}`);
  }
  for (const record of imported.records) if (!seen.has(record.originalId)) invalid.push(`no_entry:${record.originalId}`);
  const active = register.entries.filter(e => e.status.state === "active" && records.has(e.originalId));
  const shown: OutsideRecord[] = active.map(e => records.get(e.originalId)!);
  for (const problem of checkCrosswalk(models, shown, active.map(e => e.relationship))) invalid.push(`relationship:${problem}`);
  if (imported.received < imported.expected) missing.push(`proposals:${imported.expected - imported.received}_of_${imported.expected}`);
  return immutable({ invalid: invalid.sort(), missing: missing.sort(), complete: !invalid.length && !missing.length }) as RegisterCheck;
}

/** What the register says about one proposal for a reader. It never offers a run: a research proposal is not a catalogue model,
 * even when it is an alias of one, and it does not borrow that model's evidence, route or status. */
export function researchView(input: unknown) {
  const e = ResearchEntry.parse(input);
  return immutable({
    originalId: e.originalId, disposition: e.relationship.disposition, relatedModelId: e.relationship.canonicalId, evaluation: e.evaluation.state, rights: e.rights.status, ownerId: e.ownerId, withdrawn: e.status.state === "withdrawn",
    inCatalogue: false as const, canRun: false as const, unavailableBecause: "A research proposal is not a catalogue model. It cannot be run, and it does not share the status of a related model.",
    publishable: e.status.state === "active" && e.rights.status === "public_repository",
  });
}

/** Counts for the reconciliation report. Proposals the owner has not supplied are counted as missing, never as entries. */
export function registerSummary(input: unknown) {
  const r = ResearchRegister.parse(input), active = r.entries.filter(e => e.status.state === "active"), count = (key: (e: ResearchEntry) => string) => {
    const out: Record<string, number> = {};
    for (const e of active) out[key(e)] = (out[key(e)] ?? 0) + 1;
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  return { revision: r.revision, expected: r.snapshot.expected, entries: r.entries.length, withdrawn: r.entries.length - active.length, notSupplied: Math.max(0, r.snapshot.expected - r.entries.length),
    byDisposition: count(e => e.relationship.disposition), byRights: count(e => e.rights.status), byEvaluation: count(e => e.evaluation.state), withoutOwner: active.filter(e => e.ownerId === null).length };
}
