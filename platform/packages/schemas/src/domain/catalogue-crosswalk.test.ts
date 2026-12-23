import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import catalogue from "./catalogue.v1.json";
import { checkCrosswalk, proposeBySlug, publicCard, snapshotCount, type CrosswalkRow, type OutsideRecord } from "./catalogue-crosswalk";

const hash = (c: string) => c.repeat(64);
/** The historical screens, read from the committed build ledger. */
const ledger = readFileSync(new URL("../../../../../tasks/BUILD-LEDGER.md", import.meta.url), "utf8");
const screens = [...ledger.matchAll(/^\| \[.\] \| (\d+) \| ([^|]*?) \(`([a-z0-9-]+)`\)/gm)].map((m): OutsideRecord => ({ population: "historical_screen", originalId: m[1]!, locator: "tasks/BUILD-LEDGER.md", name: m[2]!, slug: m[3]!, definitionDigest: null }));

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
