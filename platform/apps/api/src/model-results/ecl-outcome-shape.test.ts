// GF-M81 outcome shapes pinned against the frozen public studies (#193, queue 02-051..02-054, 02-056, 02-057).
// Shape only: no dispatcher entry, activation or storage mapping is assumed or changed here. How a blocked outcome
// is stored, and what input provenance an activation needs, stay with their owners.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Row = { id: string; input: Record<string, any>; observed: Record<string, any> };
const study = JSON.parse(readFileSync(new URL("../../../../services/quant-engine/tests/reference_studies/ecl-2026-12-04-observed.json",
  import.meta.url), "utf8")) as { cases: Row[] };
const computed = study.cases.filter(row => row.observed.computationStatus === "computed");
const blocked = study.cases.filter(row => row.observed.computationStatus === "blocked");
const refused = study.cases.filter(row => "errorCode" in row.observed);
const integerMinor = /^(?:0|-?[1-9][0-9]*)$/;

describe("GF-M81 frozen outcome shapes", () => {
  it("covers every public case exactly once", () => {
    expect([computed.length, blocked.length, refused.length]).toEqual([5, 1, 2]);
    expect(computed.length + blocked.length + refused.length).toBe(study.cases.length);
  });

  it("names GF-M81 and ecl-1.0.0 on every result, computed or blocked (02-052)", () => {
    for (const row of [...computed, ...blocked]) {
      expect(row.observed, row.id).toMatchObject({ model: "GF-M81", modelVersion: "ecl-1.0.0", experimentStatus: "not_run",
        assurance: "unsupported_complete_workload" });
    }
  });

  it("uses lowercase statuses, the caller's money context and integer minor units on computed results (02-053)", () => {
    for (const row of computed) {
      expect(row.observed.computationStatus).toBe("computed");
      expect({ currency: row.observed.currency, minorDigits: row.observed.minorDigits }, row.id)
        .toEqual({ currency: row.input.currency, minorDigits: row.input.minorDigits });
      expect(row.observed.allowanceMinor, row.id).toMatch(integerMinor);
      expect(row.observed.reportingDate).toBe(row.input.reportingDate);
    }
  });

  it("keeps CECL and IFRS 9 results apart: framework, configuration digest and stage fields (02-051)", () => {
    const byFramework = (framework: string) => computed.filter(row => row.input.framework === framework);
    expect(byFramework("cecl").length).toBeGreaterThan(0);
    expect(byFramework("ifrs9").length).toBeGreaterThan(0);
    for (const row of computed) expect(row.observed.framework, row.id).toBe(row.input.framework);
    expect(new Set(computed.map(row => row.observed.configurationSha256)).size).toBe(computed.length);
    for (const row of byFramework("cecl")) expect(row.observed.stageAllowancesMinor, row.id).toBeNull();
    for (const row of byFramework("ifrs9")) expect(row.observed.stageAllowancesMinor, row.id).not.toBeNull();
  });

  it("pins the blocked outcome as having no money context or amount (02-054)", () => {
    const [row] = blocked;
    expect(row!.id).toBe("proof-required-blocked");
    expect(Object.keys(row!.observed).sort()).toEqual(["assurance", "code", "computationStatus", "configurationSha256",
      "experimentStatus", "model", "modelVersion", "sourceIdentityStatus"]);
    expect(row!.observed).toMatchObject({ computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY" });
    for (const absent of ["currency", "minorDigits", "allowanceMinor", "framework"]) expect(row!.observed).not.toHaveProperty(absent);
  });

  it("keeps refusals as typed codes with no result fields", () => {
    expect(refused.map(row => [row.id, row.observed.errorCode])).toEqual([
      ["framework-crossover-rejected", "INPUT_FIELDS"], ["scenario-weights-not-one", "SCENARIO_WEIGHTS_SUM"]]);
    for (const row of refused) expect(Object.keys(row.observed).sort()).toEqual(["errorCode", "field"]);
  });

  it("reports caller-declared source identity and no dataset snapshot revision on every result (02-056)", () => {
    for (const row of [...computed, ...blocked]) {
      expect(row.observed.sourceIdentityStatus, row.id).toBe("caller_declared_not_registry_verified");
      for (const key of ["snapshotId", "snapshotDigest", "datasetId", "datasetRevision"]) expect(row.observed, row.id).not.toHaveProperty(key);
    }
  });

  it("matches the retained readbacks, including #935's CECL policy-revision receipts, to the frozen computed shape", () => {
    const root = new URL("../../../../evaluation/results/ecl-retained-result-validation/current-readbacks/", import.meta.url);
    const keys = Object.keys(computed[0]!.observed).sort();
    const retained = readdirSync(root).filter(name => name.endsWith(".json"))
      .map(name => ({ name, archive: JSON.parse(readFileSync(new URL(name, root), "utf8")) }))
      .filter(({ archive }) => typeof archive.artifactContent === "string");
    expect(retained.map(r => r.name)).toEqual(expect.arrayContaining(["cecl-immediate-reversion.json", "cecl-straight-line-reversion.json"]));
    for (const { name, archive } of retained) {
      const output = JSON.parse(archive.artifactContent).output, input = archive.manifest.body.parameters.input;
      expect(Object.keys(output).sort(), name).toEqual(keys);
      expect(output, name).toMatchObject({ model: "GF-M81", modelVersion: "ecl-1.0.0", computationStatus: "computed",
        experimentStatus: "not_run", assurance: "unsupported_complete_workload", framework: input.framework,
        currency: input.currency, minorDigits: input.minorDigits, reportingDate: input.reportingDate,
        sourceIdentityStatus: "caller_declared_not_registry_verified" });
      expect(output.allowanceMinor, name).toMatch(integerMinor);
      expect(output.stageAllowancesMinor === null, name).toBe(input.framework === "cecl");
      expect(archive.receipt.modelVersionId, name).toBe("ecl-1_0_0");
    }
  });
});

