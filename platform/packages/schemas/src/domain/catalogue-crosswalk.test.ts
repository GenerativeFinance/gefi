import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import catalogue from "./catalogue.v1.json";
import register from "../../../../docs/financial/model-evidence-register.json";
import { bytesDigest } from "./common";
import { catalogueFreeze, checkCrosswalk, checkFreeze, crosswalkEntry, identityCandidates, importProposals, proposalDrift, proposeBySlug, publicCard, snapshotCount, type CrosswalkRow, type OutsideRecord } from "./catalogue-crosswalk";

const hash = (c: string) => c.repeat(64);
/** The historical screens, read from the committed build ledger. */
const ledger = readFileSync(new URL("../../../../../tasks/archive/2026-08-claude-design-queue/BUILD-LEDGER.md", import.meta.url), "utf8");
const screens = [...ledger.matchAll(/^\| \[.\] \| (\d+) \| ([^|]*?) \(`([a-z0-9-]+)`\)/gm)].map((m): OutsideRecord => ({ population: "historical_screen", originalId: m[1]!, locator: "tasks/archive/2026-08-claude-design-queue/BUILD-LEDGER.md", name: m[2]!, slug: m[3]!, definitionDigest: null }));

describe("committed records", () => {
  it("joins all 92 historical model screens by slug", () => {
    const rows = proposeBySlug(catalogue, screens, "catalogue-owner");
    expect(screens).toHaveLength(92);
    expect(rows.filter(r => r.disposition === "alias")).toHaveLength(92);
    expect(checkCrosswalk(catalogue, screens, rows)).toEqual([]);
    expect(new Set(rows.map(r => r.canonicalId)).size).toBe(92);
  });

  it("ties screen 42 to the project finance model by slug, not by its number", () => {
    const screen = screens.find(s => s.originalId === "42")!;
    expect(screen.slug).toBe("project-finance-modeler");
    expect(catalogue.find(m => m.slug === screen.slug)).toMatchObject({ id: "model-project-finance-modeler", experimentId: "GF-M42" });
  });

  it("reports the 308 proposals as missing instead of counting them", () => {
    expect(snapshotCount({ canonical: catalogue.length, suppliedProposals: 0, statedProposals: 308 })).toEqual({ evidenced: 92, stated: 400, missingItemRecords: 308 });
  });
});

describe("mapping rules", () => {
  const record = (change: Partial<OutsideRecord> = {}): OutsideRecord => ({ population: "research_proposal", originalId: "42", locator: "fictional list", name: "Harbour Fee Model", slug: null, definitionDigest: null, ...change });
  const row = (change: Partial<CrosswalkRow> = {}): CrosswalkRow => ({ population: "research_proposal", originalId: "42", disposition: "alias", canonicalId: "model-project-finance-modeler", evidence: ["number"], evidenceOwner: "owner", reviewer: "reviewer", rationale: "Same number", ...change });
  const check = (records: OutsideRecord[], rows: CrosswalkRow[]) => checkCrosswalk(catalogue, records, rows);

  it("refuses a join by number, a false slug or name, and a missing definition", () => {
    expect(check([record()], [row()])).toEqual(["number_is_not_evidence:research_proposal:42"]);
    expect(check([record()], [row({ evidence: ["slug"] })])).toEqual(["slug_differs:research_proposal:42"]);
    expect(check([record()], [row({ evidence: ["name"] })])).toEqual(["name_differs:research_proposal:42"]);
    expect(check([record()], [row({ evidence: ["definition"] })])).toEqual(["definition_missing:research_proposal:42"]);
    expect(proposeBySlug(catalogue, [record()], "owner")).toMatchObject([{ disposition: "unresolved_collision", canonicalId: null }]);
  });

  it("needs a reviewer without a slug and for a second alias", () => {
    const named = record({ name: "Project Finance Modeler" });
    expect(check([named], [row({ evidence: ["name"], reviewer: null })])).toEqual(["review_required:research_proposal:42"]);
    expect(check([named], [row({ evidence: ["name"] })])).toEqual([]);
    const slugged = ["a", "b"].map(originalId => record({ originalId, slug: "project-finance-modeler" }));
    const rows = proposeBySlug(catalogue, slugged, "owner");
    expect(check(slugged, rows)).toEqual(["second_alias_unreviewed:research_proposal:b"]);
    expect(check(slugged, [rows[0]!, { ...rows[1]!, reviewer: "reviewer" }])).toEqual([]);
  });

  it("never maps a sample workspace record", () => {
    const sample = record({ population: "workspace_sample", originalId: "MDL-0042", slug: "project-finance-modeler" });
    expect(proposeBySlug(catalogue, [sample], "owner")[0]!.disposition).toBe("unresolved_collision");
    expect(check([sample], [row({ population: "workspace_sample", originalId: "MDL-0042", evidence: ["slug"] })])).toEqual(["sample_is_not_a_model:workspace_sample:MDL-0042"]);
  });

  it("reports duplicates, unknown targets and unmapped records", () => {
    expect(check([record()], [])).toEqual(["unmapped:research_proposal:42"]);
    expect(check([], [row()])).toEqual(["record_missing:research_proposal:42"]);
    expect(check([record()], [row({ canonicalId: "model-new" })])).toEqual(["model_unknown:research_proposal:42"]);
    const distinct = row({ disposition: "distinct_proposal", canonicalId: null, evidence: [] });
    expect(check([record()], [distinct, distinct])).toEqual(["duplicate_row:research_proposal:42"]);
    expect(() => check([record()], [row({ disposition: "distinct_proposal" })])).toThrow();
  });
});

describe("freeze", () => {
  const extra = { id: "model-new", experimentId: "GF-M93", slug: "new-model", name: "New Model" };
  it("matches the committed catalogue and ends 90 days after the answer", () => {
    expect(checkFreeze(catalogue, "2026-12-23")).toEqual([]);
    expect((Date.parse(catalogueFreeze.reviewFrom) - Date.parse(catalogueFreeze.from)) / 86_400_000).toBe(90);
  });
  it("refuses an added or removed model, and does not open by itself or early", () => {
    const changed = [...catalogue.slice(1), extra];
    expect(checkFreeze(changed, "2027-03-22", "issue-1255")).toEqual(["missing:GF-M01", "outside_freeze:GF-M93"]);
    expect(checkFreeze(changed, "2027-03-23")).toEqual(["missing:GF-M01", "outside_freeze:GF-M93"]);
    expect(checkFreeze(changed, "2027-03-23", "issue-1255")).toEqual([]);
  });
});

describe("proposal import", () => {
  // Fictional proposals. The owner's file of 308 has not been received.
  const proposal = (id: string, name: string, change: object = {}) => ({ id, name, slug: null, definition: null, ...change });
  const file = (proposals: object[]) => new TextEncoder().encode(JSON.stringify({ format: "gefi-research-proposals-v1", source: "Fictional list", proposals }));
  const four = [proposal("R-1", "Macro Nowcast", { slug: "macro-nowcast" }), proposal("R-2", "Macro Nowcast with Weekly Claims"), proposal("R-3", "Lunar Tide Yield", { definition: "Same text" }), proposal("R-4", "Tide Yield Lunar II", { definition: "Same text" })];

  it("keeps original ids and binds each record to the file", async () => {
    const bytes = file(four), read = await importProposals(bytes, 4, await bytesDigest(bytes));
    expect(read).toMatchObject({ received: 4, expected: 4, complete: true, problems: [] });
    expect(read.records.map(r => [r.originalId, r.population, r.locator])).toEqual(four.map((p, i) => [p.id, "research_proposal", `sha256:${read.fileSha256}#${i}`]));
    await expect(importProposals(file(four.slice(1)), 3, read.fileSha256)).rejects.toThrow("file_changed");
  });

  it("reports a short file, repeated ids and a claimed catalogue id", async () => {
    expect((await importProposals(file([]), 308)).problems).toEqual(["count_differs:0_of_308"]);
    expect((await importProposals(file([four[0]!, four[0]!, proposal("GF-M93", "New")]), 3)).problems).toEqual(["catalogue_id_claimed:GF-M93", "count_differs:2_of_3", "duplicate_id:R-1"]);
  });

  it("offers candidates to a person and suggests an alias only by exact slug", async () => {
    const { records } = await importProposals(file(four), 4), found = identityCandidates(catalogue, records);
    expect(found.map(r => [r.suggested, r.candidates[0]?.canonicalId ?? null, r.candidates[0]?.because ?? null, r.sameAs])).toEqual([
      ["alias", "model-macro-nowcast", "slug", []], ["review_candidates", "model-macro-nowcast", "words", []], ["review_candidates", null, null, ["R-4"]], ["review_candidates", null, null, ["R-3"]]]);
    expect(identityCandidates(catalogue, [records[2]!])[0]!.suggested).toBe("no_match_found");
    // Until a person decides, the crosswalk itself stays unresolved.
    expect(proposeBySlug(catalogue, records, "registry").map(r => r.disposition)).toEqual(["alias", "unresolved_collision", "unresolved_collision", "unresolved_collision"]);
  });

  it("does not suggest an alias when two proposals claim one slug", async () => {
    const { records } = await importProposals(file([four[0]!, proposal("R-9", "Nowcast Again", { slug: "macro-nowcast" })]), 2);
    expect(identityCandidates(catalogue, records).map(r => [r.suggested, r.sameAs])).toEqual([["review_candidates", ["R-9"]], ["review_candidates", ["R-1"]]]);
  });

  it("names what a later file adds, changes or leaves out", async () => {
    const { records } = await importProposals(file(four), 4), later = await importProposals(file([{ ...four[0]!, name: "Macro Nowcast v2" }, four[1]!, four[2]!, proposal("R-5", "Another")]), 4);
    expect(proposalDrift(records, later.records)).toEqual({ added: ["research_proposal:R-5"], missing: ["research_proposal:R-4"], changed: ["research_proposal:R-1"] });
    const reworded = await importProposals(file([...four.slice(0, 3), { ...four[3]!, definition: "Different text" }]), 4);
    expect(proposalDrift(records, reworded.records).changed).toEqual(["research_proposal:R-4"]);
    expect(proposalDrift(records, records)).toEqual({ added: [], missing: [], changed: [] });
  });
});

describe("evidence entries", () => {
  const entries = catalogue.map(m => crosswalkEntry(m, register.models.find(r => r.experimentId === m.experimentId), screens.find(s => s.slug === m.slug)?.originalId ?? null));
  it("covers all 92 models and hides no gap", () => {
    expect(entries).toHaveLength(92);
    for (const e of entries) {
      const row = register.models.find(r => r.experimentId === e.experimentId)!;
      expect([e.historicalScreenId !== null, e.missing.includes("monitoring_owner"), e.missing.includes("declared_version"), e.missing.includes("routed_version")]).toEqual([true, row.owner === "unassigned", !row.declaredVersions.length, !row.routedApiVersions.length]);
      expect(e.missing).toEqual(expect.arrayContaining(["intended_decision", "dataset_dependencies", "limitations", "guide"]));
    }
  });
  it("refuses another model's register row", () => {
    expect(() => crosswalkEntry(catalogue[0], register.models[1], null)).toThrow("register_row_mismatch");
    expect(() => crosswalkEntry(catalogue[0], { ...register.models[0], slug: "renamed" }, null)).toThrow("register_row_mismatch");
  });
});

describe("public card", () => {
  const source = { modelId: "model-a", name: "A", versionId: "a-1", declarationDigest: hash("a"), approvedDeclarationDigest: hash("a"), evidenceState: "passed", routed: true, fieldsApprovedBy: "reviewer", ownerId: "owner" };
  it("runs only with every approval in place and explains each refusal", () => {
    expect(publicCard(source)).toMatchObject({ canRun: true, unavailableBecause: null, evidence: "passed" });
    const reasons = [{ versionId: null }, { fieldsApprovedBy: null }, { declarationDigest: hash("b") }, { evidenceState: "failed" }, { routed: false }, { ownerId: null }].map(change => publicCard({ ...source, ...change }));
    expect(reasons.every(r => !r.canRun)).toBe(true);
    expect(new Set(reasons.map(r => r.unavailableBecause)).size).toBe(6);
    expect(reasons[2]!.evidence).toBe("not_current");
    expect(publicCard({ ...source, aliasOf: { evidenceState: "passed" }, evidenceState: "no_admitted_evidence" })).not.toHaveProperty("aliasOf");
  });
});
