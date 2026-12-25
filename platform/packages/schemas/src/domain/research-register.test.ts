import { describe, expect, it } from "vitest";
import catalogue from "./catalogue.v1.json";
import { checkFreeze, importProposals, type CrosswalkRow, type ProposalImport } from "./catalogue-crosswalk";
import { checkResearchRegister, registerDigest, registerSummary, researchView, ResearchEntry, ResearchRegister, type ResearchEntry as Entry, type ResearchRegister as Register } from "./research-register";

// Fictional proposals. The owner's file of 308 proposals has not been received, so nothing here stands for a real one.
const proposal = (id: string, name: string, change: object = {}) => ({ id, name, slug: null, definition: null, ...change });
const file = (proposals: object[]) => new TextEncoder().encode(JSON.stringify({ format: "gefi-research-proposals-v1", source: "Fictional list", proposals }));
const three = [proposal("R-1", "Project Finance Modeler", { slug: "project-finance-modeler" }), proposal("R-2", "Harbour Toll Forecaster"), proposal("R-3", "Lunar Tide Yield")];
const granted = { status: "public_repository", grantedBy: "research-owner", reference: "Fictional grant 1" } as const;

async function setup(proposals = three, expected = proposals.length) {
  const imported = await importProposals(file(proposals), expected);
  const relation = (originalId: string, change: Partial<CrosswalkRow> = {}): CrosswalkRow => ({ population: "research_proposal", originalId, disposition: "distinct_proposal", canonicalId: null, evidence: [], evidenceOwner: "catalogue-owner", reviewer: "catalogue-reviewer", rationale: "Reviewed", ...change });
  const entry = (originalId: string, change: Partial<Entry> = {}): Entry => ({ originalId, locator: imported.records.find(r => r.originalId === originalId)?.locator ?? "sha256:gone#9", relationship: relation(originalId), rights: granted, ownerId: "research-owner", evaluation: { state: "not_started" }, status: { state: "active" }, ...change });
  const register = (entries: Entry[], change: Partial<Register> = {}): Register => ({ format: "gefi-research-register-v1", revision: 1, previousDigest: null, snapshot: { fileSha256: imported.fileSha256, source: imported.source, expected }, entries, ...change });
  const complete = register([
    entry("R-1", { relationship: relation("R-1", { disposition: "alias", canonicalId: "model-project-finance-modeler", evidence: ["slug", "name"], reviewer: null, rationale: "Exact slug" }), evaluation: { state: "reported", studyId: "fictional-study-1" } }),
    entry("R-2", { evaluation: { state: "planned", studyId: "fictional-study-2" } }),
    entry("R-3", { rights: { status: "private_store_only", grantedBy: "research-owner", reference: "Fictional grant 2" } }),
  ]);
  const check = (value: Register, previous: Register | null = null, read: ProposalImport = imported) => checkResearchRegister(catalogue, read, value, previous);
  return { imported, relation, entry, register, complete, check };
}

describe("research register", () => {
  it("accepts a register in which every proposal has its source, relationship, rights, owner, evaluation and disposition", async () => {
    const { complete, check } = await setup();
    expect(await check(complete)).toEqual({ invalid: [], missing: [], complete: true });
    expect(registerSummary(complete)).toEqual({ revision: 1, expected: 3, entries: 3, withdrawn: 0, notSupplied: 0, byDisposition: { alias: 1, distinct_proposal: 2 },
      byRights: { private_store_only: 1, public_repository: 2 }, byEvaluation: { not_started: 1, planned: 1, reported: 1 }, withoutOwner: 0 });
  });

  it("reports what the owner has not supplied as missing, and fills none of it in", async () => {
    const { register, entry, relation, check, imported } = await setup();
    const gaps = register([entry("R-1", { rights: { status: "not_stated" } }), entry("R-2", { ownerId: null }), entry("R-3", { relationship: relation("R-3", { disposition: "unresolved_collision", reviewer: null }) })]);
    expect(await check(gaps)).toEqual({ invalid: [], missing: ["disposition:R-3", "owner:R-2", "rights:R-1"], complete: false });
    expect(registerSummary(gaps).withoutOwner).toBe(1);
    // Fewer proposals than stated: the shortfall is reported, and the import's own count problem makes the revision invalid.
    const short = await setup(three, 308);
    expect(await short.check(short.complete)).toMatchObject({ invalid: ["import:count_differs:3_of_308"], missing: ["proposals:305_of_308"], complete: false });
    expect(registerSummary(short.complete).notSupplied).toBe(305);
    expect(imported.records).toHaveLength(3);
  });

  it("refuses an entry that is not in the file, a missing or repeated entry, a moved locator and a different file", async () => {
    const { register, entry, complete, check } = await setup();
    const [one, two] = complete.entries;
    expect((await check(register([one!, two!]))).invalid).toEqual(["no_entry:R-3"]);
    expect((await check(register([...complete.entries, entry("R-9")]))).invalid).toEqual(["not_in_snapshot:R-9"]);
    expect((await check(register([...complete.entries, one!]))).invalid).toContain("duplicate_entry:R-1");
    expect((await check(register([{ ...one!, locator: "sha256:other#0" }, two!, complete.entries[2]!]))).invalid).toEqual(["locator_differs:R-1"]);
    expect((await check(register(complete.entries, { snapshot: { ...complete.snapshot, fileSha256: "a".repeat(64) } }))).invalid).toEqual(["snapshot_differs"]);
    expect((await check(register([{ ...one!, relationship: { ...one!.relationship, originalId: "R-2" } }, two!, complete.entries[2]!]))).invalid).toContain("relationship_mismatch:R-1");
  });

  it("checks each relationship by evidence, never by a number", async () => {
    const { register, entry, relation, complete, check } = await setup();
    const byNumber = entry("R-2", { relationship: relation("R-2", { disposition: "alias", canonicalId: "model-project-finance-modeler", evidence: ["number"], reviewer: null, rationale: "Both are 42" }) });
    expect((await check(register([complete.entries[0]!, byNumber, complete.entries[2]!]))).invalid).toEqual(expect.arrayContaining(["relationship:number_is_not_evidence:research_proposal:R-2", "relationship:review_required:research_proposal:R-2"]));
  });

  it("keeps every entry across revisions, chains each revision to the one before and never reopens a withdrawn proposal", async () => {
    const { register, complete, check } = await setup();
    const previousDigest = await registerDigest(complete), [one, two, third] = complete.entries;
    const withdrawn = { ...third!, status: { state: "withdrawn" as const, reason: "Duplicate of R-2 after review", by: "catalogue-reviewer" } };
    const second = register([one!, two!, withdrawn], { revision: 2, previousDigest });
    expect(await check(second, complete)).toEqual({ invalid: [], missing: [], complete: true });
    expect(registerSummary(second)).toMatchObject({ entries: 3, withdrawn: 1 });
    expect((await check(register([one!, two!], { revision: 2, previousDigest }), complete)).invalid).toEqual(["entry_removed:R-3", "no_entry:R-3"]);
    expect((await check(register(complete.entries, { revision: 2, previousDigest: "b".repeat(64) }), complete)).invalid).toEqual(["previous_digest_differs"]);
    expect((await check(register(complete.entries, { revision: 3, previousDigest }), complete)).invalid).toEqual(["revision_not_next:3"]);
    expect((await check(register(complete.entries, { revision: 3, previousDigest: await registerDigest(second) }), second)).invalid).toEqual(["withdrawn_reopened:R-3"]);
    expect((await check(register(complete.entries, { revision: 2, previousDigest: null }))).invalid).toEqual(["first_revision_must_start_the_chain"]);
    // A withdrawn proposal that a later file no longer lists stays in the register.
    const later = await setup(three.slice(0, 2));
    const carried = later.register([later.complete.entries[0]!, later.complete.entries[1]!, withdrawn], { revision: 2, previousDigest });
    expect(await checkResearchRegister(catalogue, later.imported, carried, complete)).toEqual({ invalid: [], missing: [], complete: true });
  });

  it("keeps the register apart from production availability", async () => {
    const { complete } = await setup();
    // An alias of GF-M42 is still not GF-M42: it cannot run and shows no status of that model.
    expect(researchView(complete.entries[0])).toMatchObject({ disposition: "alias", relatedModelId: "model-project-finance-modeler", evaluation: "reported", inCatalogue: false, canRun: false, publishable: true });
    expect(researchView(complete.entries[2])).toMatchObject({ canRun: false, publishable: false });
    // There is no field for a version, route or run, and no evaluation state that means admitted.
    expect(ResearchEntry.safeParse({ ...complete.entries[0], routed: true }).success).toBe(false);
    expect(ResearchEntry.safeParse({ ...complete.entries[0], evaluation: { state: "passed", studyId: "s" } }).success).toBe(false);
    expect(ResearchRegister.safeParse({ ...complete, catalogue: catalogue }).success).toBe(false);
    // The frozen catalogue is unchanged by any register: it is checked on its own.
    expect(checkFreeze(catalogue, "2027-01-05")).toEqual([]);
  });
});
