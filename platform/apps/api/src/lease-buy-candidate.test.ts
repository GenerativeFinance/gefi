import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkLeaseBuyOutput, leaseBuyCandidate as candidate } from "./lease-buy-candidate.js";
import { supportsValuationVersion } from "./valuation-producer.js";

const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url));
const source = (name: string) => readFileSync(join(quant, "gefi_quant", `${name}.py`));
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const producerFile = readFileSync(fileURLToPath(new URL("./valuation-producer.ts", import.meta.url)), "utf8");
const relativeImports = (name: string) => [...source(name).toString().matchAll(/^from \.([a-z_]+) import/gm)].map(match => match[1]!);
const reference = JSON.parse(readFileSync(join(quant, "tests/reference_studies/lease-buy-2026-12-04-inputs.json"), "utf8")) as
  { module: string; entry: string; cases: { id: string; input: Record<string, unknown>; checks: { path: string; expected: unknown }[] }[] };
// Like the other api suites, fall back to the runner's python3 so CI never reports these as skipped.
const python = process.env.TEST_LEASE_BUY_PYTHON ?? execFileSync("python3", ["-c", "import sys;print(sys.executable)"], { encoding: "utf8" }).trim();

/** The producer's isolated module set: `__init__`, `cash`, the module and its declared dependencies only. */
function runIsolated(input: Record<string, unknown>, dependencies: readonly string[]) {
  const dir = mkdtempSync(join(tmpdir(), "gefi-lease-buy-"));
  try {
    mkdirSync(join(dir, "gefi_quant"));
    for (const name of ["__init__", "cash", candidate.module, ...dependencies]) copyFileSync(join(quant, "gefi_quant", `${name}.py`), join(dir, "gefi_quant", `${name}.py`));
    const program = "import importlib,json,sys\nsys.path.insert(0,sys.argv[1])\nm=importlib.import_module('gefi_quant.'+sys.argv[2])\n" +
      "json.dump(getattr(m,sys.argv[3])(json.load(sys.stdin)),sys.stdout,separators=(',',':'),allow_nan=False)";
    return JSON.parse(execFileSync(python, ["-I", "-c", program, dir, candidate.module, candidate.entry], { input: JSON.stringify(input) }).toString());
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe("GF-M47 pins and output rule (#159)", () => {
  it("pins the current declaration and module bytes", () => {
    expect(sha256(readFileSync(join(quant, "declarations", `${candidate.tag}.json`)))).toBe(candidate.declarationDigest);
    for (const [name, hash] of Object.entries(candidate.moduleHashes)) expect(sha256(source(name)), name).toBe(hash);
    // Shared modules must carry the same approved hash the dispatcher already pins.
    for (const name of candidate.dependencies) expect(producerFile).toContain(`${name}: "${candidate.moduleHashes[name]}"`);
    expect(reference.module).toBe(candidate.module);
    expect(reference.entry).toBe(candidate.entry);
  });

  it("declares exactly the module's relative-import closure beyond cash", () => {
    const seen = new Set<string>(), queue = [candidate.module as string];
    while (queue.length) for (const name of relativeImports(queue.shift()!)) if (!seen.has(name)) { seen.add(name); queue.push(name); }
    seen.delete("cash");
    expect([...seen].sort()).toEqual([...candidate.dependencies].sort());
  });

  const output = { model: "GF-M47", modelVersion: candidate.tag, experimentStatus: "not_run", assurance: "unsupported_complete_workload",
    currency: "USD", minorDigits: 2, leasePresentCostMinor: "100", buyPresentCostMinor: "80",
    leaseMinusBuyExactMinor: { numerator: "20", denominator: "1" }, lowerPresentCost: "buy" };
  const money = { currency: "USD", minorDigits: 2 };

  it("accepts an output bound to the tag and money context, including a rounded tie decided by the exact difference", () => {
    expect(checkLeaseBuyOutput(candidate.tag, money, output)).toBe("computed");
    expect(checkLeaseBuyOutput(candidate.tag, money, { ...output, leasePresentCostMinor: "80",
      leaseMinusBuyExactMinor: { numerator: "1", denominator: "3" }, lowerPresentCost: "buy" })).toBe("computed");
    expect(checkLeaseBuyOutput(candidate.tag, money, { ...output, leasePresentCostMinor: "80",
      leaseMinusBuyExactMinor: { numerator: "0", denominator: "1" }, lowerPresentCost: "equal" })).toBe("computed");
  });

  it.each([
    ["another version", { ...output, modelVersion: "lease-buy-0.9.0" }, money],
    ["another model", { ...output, model: "GF-M38" }, money],
    ["another currency", output, { currency: "EUR", minorDigits: 2 }],
    ["other minor digits", output, { currency: "USD", minorDigits: 0 }],
    ["a ranking that contradicts the difference", { ...output, lowerPresentCost: "lease" }, money],
    ["an experiment claim", { ...output, experimentStatus: "passed" }, money],
    ["a non-integer minor amount", { ...output, buyPresentCostMinor: "80.5" }, money],
    ["a missing difference", { ...output, leaseMinusBuyExactMinor: undefined }, money],
    ["a request without money context", output, {}],
  ])("refuses %s", (_label, candidateOutput, input) => {
    expect(() => checkLeaseBuyOutput(candidate.tag, input, candidateOutput)).toThrow("valuation_output_identity_mismatch");
  });

  it("runs every public reference case in the isolated module set: computed outputs pass, refusals keep their code", () => {
    const outcomes = reference.cases.map(study => {
      const refusal = study.checks.find(check => check.path === "errorCode")?.expected as string | undefined;
      if (refusal) {
        expect(() => runIsolated(study.input, candidate.dependencies), study.id).toThrow(refusal);
        return "refused";
      }
      return checkLeaseBuyOutput(candidate.tag, study.input, runIsolated(study.input, candidate.dependencies));
    });
    expect(outcomes).toEqual(["computed", "computed", "computed", "computed", "refused", "refused"]);
  });

  it("fails to import with #713's dependency list, which omits debt", () => {
    expect(() => runIsolated(reference.cases[0]!.input, ["discounting"])).toThrow(/No module named 'gefi_quant\.debt'/);
  });

  it("is offered by the dispatcher with exactly these pins", () => {
    expect(supportsValuationVersion(candidate.versionId)).toBe(true);
    const start = producerFile.indexOf(`"${candidate.versionId}": {`), entry = producerFile.slice(start, producerFile.indexOf("\n  },", start));
    for (const pin of [`sourceRevision: "${candidate.sourceRevision}"`, `definitionId: "${candidate.definitionId}"`, `module: "${candidate.module}"`,
      `entry: "${candidate.entry}"`, `tag: "${candidate.tag}"`, `declarationDigest: "${candidate.declarationDigest}"`,
      `dependencies: ${JSON.stringify(candidate.dependencies).replaceAll(",", ", ")}`]) expect(entry).toContain(pin);
    expect(producerFile).toContain(`lease_buy: "${candidate.moduleHashes.lease_buy}"`);
  });

  it.each([
    ["a period without its date", (i: any) => { delete i.periods[0].date; }, "INPUT_FIELDS"],
    ["a missing valuation date", (i: any) => { i.valuationDate = null; }, "INVALID_DATE"],
    ["an impossible valuation date", (i: any) => { i.valuationDate = "2026-02-30"; }, "INVALID_DATE"],
    ["a period date off the regular grid", (i: any) => { i.periods[0].date = "2026-01-02"; }, "REGULAR_DATE_GRID_REQUIRED"],
  ])("refuses %s with a typed code (queue 02-046)", (_label, change, code) => {
    const input = structuredClone(reference.cases[0]!.input);
    change(input);
    expect(() => runIsolated(input, candidate.dependencies)).toThrow(code);
  });
});
