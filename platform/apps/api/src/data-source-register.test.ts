import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DataSourceEntry, parseRegister, policyExceedsSource } from "@gefi/schemas/domain/data-sources";
import { DATA_SOURCE_REGISTER_DIR, loadDataSourceRegister } from "./data-source-register.js";

const platform = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const registerDir = DATA_SOURCE_REGISTER_DIR;
const files = readdirSync(registerDir).filter((name) => name.endsWith(".json")).sort();
const raw = files.map((name) => JSON.parse(readFileSync(join(registerDir, name), "utf8")) as Record<string, any>);
const byId = loadDataSourceRegister();
const register = [...byId.values()];
const mutate = (id: string, change: (entry: Record<string, any>) => void) => {
  const copy = structuredClone(raw.find((entry) => entry.id === id)!); change(copy); return copy;
};

describe("source-terms register (#1252)", () => {
  it("validates every entry, one file per id", () => {
    expect(files).toEqual(register.map((entry) => `${entry.id}.json`).sort());
    expect([...byId.keys()].sort()).toEqual([
      "ecb-yield-curve-aaa-svensson", "eng28-synthetic-cashflow-generator", "noaa-marinecadastre-ais",
      "operator-cash-fixture", "tenant-supplied", "usda-fgis-grain-inspections",
    ]);
    for (const entry of register) for (const path of entry.committedRecords) expect(existsSync(join(platform, path)), path).toBe(true);
  });

  it("links the owner's answer and records no legal review, which has not happened", () => {
    for (const entry of register) {
      expect(entry.legalReview).toEqual({ status: "not_reviewed", reference: null, reviewedAt: null });
      expect(entry.decision.issue).toBe(1257);
      expect(entry.decision.status).toBe("answered");
      expect(entry.decision.note).toMatch(/issues\/1257#issuecomment-\d+\).*Counsel has not reviewed/);
      expect(entry.redistribution).toBe(false);
    }
  });

  it("gives the committed ECB, USDA and NOAA records no permitted use", () => {
    for (const id of ["ecb-yield-curve-aaa-svensson", "usda-fgis-grain-inspections", "noaa-marinecadastre-ais"]) {
      const entry = byId.get(id)!;
      expect(entry.kind).toBe("public");
      expect([entry.permittedUses, entry.permittedOutputs, entry.usesBasis]).toEqual([[], [], "none"]);
      expect(entry.committedRecords.length).toBeGreaterThan(0);
    }
  });

  it("keeps today's snapshot policies within their sources", () => {
    // authorized-cash-fixture.mjs policy and the admitGeneratedSnapshot ceiling.
    expect(policyExceedsSource(byId.get("operator-cash-fixture")!, { permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact", "aggregate_metrics"] })).toBeNull();
    expect(policyExceedsSource(byId.get("eng28-synthetic-cashflow-generator")!, { permittedUses: ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"] })).toBeNull();
    expect(policyExceedsSource(byId.get("tenant-supplied")!, { permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"] })).toBeNull();
  });

  it("reports a policy granting more than its source", () => {
    expect(policyExceedsSource(byId.get("ecb-yield-curve-aaa-svensson")!, { permittedUses: ["evaluation"], permittedOutputs: ["aggregate_metrics"] }))
      .toEqual({ uses: ["evaluation"], outputs: ["aggregate_metrics"], redistribution: false });
    expect(policyExceedsSource(byId.get("operator-cash-fixture")!, { permittedUses: ["derived_artifact"], permittedOutputs: ["raw_records"] }))
      .toEqual({ uses: [], outputs: ["raw_records"], redistribution: true });
    expect(policyExceedsSource(byId.get("eng28-synthetic-cashflow-generator")!, { permittedUses: ["marketplace_redistribution"], permittedOutputs: ["aggregate_metrics"] }))
      .toEqual({ uses: ["marketplace_redistribution"], outputs: [], redistribution: true });
  });

  it.each([
    ["a public source permitting a use without approved review", mutate("ecb-yield-curve-aaa-svensson", (e) => { e.permittedUses = ["evaluation"]; e.usesBasis = "legal_review"; })],
    ["an approval without its reference", mutate("ecb-yield-curve-aaa-svensson", (e) => { e.legalReview.status = "approved"; })],
    ["an unreviewed source carrying a review date", mutate("usda-fgis-grain-inspections", (e) => { e.legalReview.reviewedAt = "2026-12-14"; })],
    ["redistribution of a tenant source without approval", mutate("tenant-supplied", (e) => { e.redistribution = true; })],
    ["redistribution of a public source without approval", mutate("noaa-marinecadastre-ais", (e) => { e.redistribution = true; })],
    ["raw_records output when redistribution is false", mutate("operator-cash-fixture", (e) => { e.permittedOutputs.push("raw_records"); })],
    ["marketplace_redistribution when redistribution is false", mutate("tenant-supplied", (e) => { e.permittedUses.push("marketplace_redistribution"); })],
    ["a fixture claiming legal review as its basis", mutate("operator-cash-fixture", (e) => { e.usesBasis = "legal_review"; })],
    ["terms with neither URL nor reference", mutate("operator-cash-fixture", (e) => { e.terms.reference = null; })],
    ["a terms digest and a missing reason together", mutate("noaa-marinecadastre-ais", (e) => { e.terms.textSha256 = "0".repeat(64); })],
    ["an unknown field", mutate("tenant-supplied", (e) => { e.licence = "any"; })],
    ["an unknown data use", mutate("tenant-supplied", (e) => { e.permittedUses = ["resale"]; })],
  ])("refuses %s", (_name, entry) => {
    expect(DataSourceEntry.safeParse(entry).success).toBe(false);
  });

  it("lets a repository-owned fixture redistribute its own fictional records", () => {
    const entry = mutate("operator-cash-fixture", (e) => { e.redistribution = true; e.permittedOutputs.push("raw_records"); });
    expect(DataSourceEntry.safeParse(entry).success).toBe(true);
  });

  it("refuses duplicate ids and a provider claimed by two sources", () => {
    expect(() => parseRegister([...raw, raw[0]])).toThrow(/duplicate source id/);
    const second = mutate("operator-cash-fixture", (e) => { e.id = "second-fixture"; });
    expect(() => parseRegister([...raw, second])).toThrow(/provider fixture claimed/);
  });
});
