import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, it } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { readPortfolioResult, reconcilePortfolioOutput, type PortfolioReadPorts, type PortfolioSelection } from "./portfolio-readback.js";
import { supportsValuationVersion } from "../valuation-producer.js";
import { valuationAvailability } from "../valuation-runs.js";
import { createMemoryStore } from "@gefi/db";
import { ModelVersion } from "@gefi/schemas/domain/models";

const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/portfolio-optimiser-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
type Sample = { id: string; input: Record<string, any>; output: Record<string, any>; expected: Record<string, any> };
type Exported = { startedAt: string; completedAt: string; python: string; platform: string; cases: Sample[]; frozenCases: Sample[] };
let exported: Exported;
beforeAll(() => {
  exported = JSON.parse(execFileSync(process.env.TEST_PORTFOLIO_PYTHON ?? "python3", [
    "-B", new URL("../../../../evaluation/portfolio_result_readback.py", import.meta.url).pathname, "--export-only",
  ], { encoding: "utf8", timeout: 15000 }));
  const dir = process.env.TEST_PORTFOLIO_EVIDENCE_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "producer-export.json"), JSON.stringify(exported, null, 2) + "\n", { flag: "wx" });
    const paths = ["apps/api/src/model-results/portfolio-readback.ts", "apps/api/src/model-results/portfolio-readback.test.ts",
      "evaluation/portfolio_result_readback.py", "evaluation/fixtures/gfm02-result-readback-v1.json",
      "evaluation/tests/test_portfolio_result_readback.py"];
    writeFileSync(join(dir, "validation-source.json"), JSON.stringify({
      sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(quant), encoding: "utf8" }).trim(),
      node: process.version, sources: paths.map(path => ({ path,
        sha256: createHash("sha256").update(readFileSync(new URL(`../../../../${path}`, import.meta.url))).digest("hex") })),
    }, null, 2) + "\n", { flag: "wx" });
  }
});
const scope = { tenantId: "synthetic-portfolio-tenant", projectId: "synthetic-portfolio-project" };
const context: Admission = { subjectId: "synthetic-portfolio-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

// Reuse shared in-memory admission for NEW serialization controls. No original
// GF-M02 attempt or final population is executed, adopted or replaced.
async function admitted(sample: Sample, mutate?: (sample: Sample) => void, manifestPatch: Record<string, unknown> = {}, envelopePatch: Record<string, unknown> = {}) {
  const row = clone(sample); mutate?.(row);
  const blocked = row.output.computationStatus === "infeasible";
  const role = blocked ? "valuation_diagnostic" : "valuation_result";
  const configuration = { id: "portfolio-optimiser-1_0_0-declaration", sha256: await bytesDigest(declarationBytes), bytes: declarationBytes.length, mediaType: "application/json" };
  const parameters = { scope: "synthetic_ecl_serialization_control", input: row.input, configuration };
  const runtime = { python: exported.python, platform: exported.platform };
  const producer = readFileSync(new URL("gefi_quant/portfolio_optimiser.py", quant));
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
    modelDefinitionId: declaration.modelDefinitionId, modelVersionId: declaration.producer.modelVersionId,
    sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(quant), encoding: "utf8" }).trim(),
    sourceDigest: await digest("portfolio-source-pins", { producer: declaration.producer.sha256, dependencies: declaration.producer.dependencies }),
    environmentDigest: await digest("environment", runtime),
    engine: { id: "gefi_quant-portfolio_optimiser", sha256: await bytesDigest(producer), bytes: producer.length, mediaType: "text/x-python" },
    datasets: [], transforms: [], numericalSemanticsId: "portfolio-optimiser-1_0_0", parameters,
    policies: [await bytesDigest(declarationBytes)], ceilings: { cpuSeconds: 10, memoryBytes: 268435456,
      wallSeconds: 15, artifactBytes: 4194304, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none", ...manifestPatch });
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
  await runs.admit(context, clone(manifest));
  const attempt = { id: `readback-attempt-${row.id}`, runId: `readback-run-${row.id}`, manifestId: manifest.manifestId,
    parentAttemptId: null, createdAt: exported.startedAt };
  runs.attempt(context, clone(attempt));
  const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, output: row.output, ...envelopePatch }));
  const receipt: OutputReceipt = { id: `readback-receipt-${row.id}`, scope, runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId,
    artifact: { id: `readback-artifact-${row.id}`, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" },
    createdAt: exported.completedAt };
  await runs.recordOutput(context, clone(receipt), bytes);
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: "portfolio-output-readback", version: "v1", scope,
    manifestId: manifest.manifestId, criteria: [{ id: "producer-output", metricId: "producer-output", unit: "outputs",
      operator: "eq", threshold: 1, description: "An actual serialized producer output, not historical model acceptance." }],
    requiredArtifactRoles: [role], requiredSuite: false };
  const criteriaDigest = await evidence.registerPlan(context, clone(plan));
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `readback-result-${row.id}`,
    experimentId: plan.id, experimentVersion: plan.version, scope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: blocked ? "blocked" : "passed", reason: blocked ? "infeasible" : "numerical_output_validated", sourceRevision: manifest.body.sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
    environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
    metrics: blocked ? [] : [{ id: "producer-output", value: 1, unit: "outputs", denominator: 1, interval: null }],
    artifacts: [{ role: role, receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: exported.startedAt, completedAt: exported.completedAt,
    states: { computation: blocked ? "blocked" : "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Public synthetic consumer-test attempt only; not GF-M02 historical admission, regime-risk evaluation or project activation."] };
  await evidence.ingest(context, clone(result));
  let access = context;
  const ports: PortfolioReadPorts = {
    getResult: async (requestedScope, id) => { authorize(access, requestedScope, "evidence:read"); return evidence.get(access, id); },
    getRun: async (requestedScope, runId) => {
      authorize(access, requestedScope, "runs:read");
      if (runId !== attempt.runId) throw new Error("not_found");
      return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) };
    },
    retrieveArtifact: async (requestedScope, id, role) => {
      authorize(access, requestedScope, "evidence:read");
      const stored = evidence.get(access, id), reference = stored.artifacts.find(a => a.role === role);
      if (!reference) throw new Error("not_found");
      return { receipt: runs.receipt(access, reference.receiptId), bytes };
    },
  };
  const selection: PortfolioSelection = { scope, resultId: result.id, modelVersionId: "portfolio-optimiser-1_0_0" };
  return { ports, selection, manifest, attempt, receipt, result, bytes, runs, evidence, setAccess: (value: Admission) => { access = value; } };
}

it("round-trips analytic, infeasible and near-singular actual producer artifacts through shared readback", async () => {
  for (const row of exported.cases) {
    const f = await admitted(row), read = await readPortfolioResult(f.ports, f.selection);
    expect(read.output).toEqual(row.output);
    expect(read.calculation).toBe(row.expected.state);
    expect(read.weightsAvailable).toBe(row.expected.state === "optimal");
    expect(read.evidenceState).toBe(row.expected.state === "optimal" ? "passed" : "blocked");
    expect(read.availability).toBe("retained_result_only_not_activation");
    expect(read.artifactSha256).toBe(await bytesDigest(f.bytes));
    const dir = process.env.TEST_PORTFOLIO_EVIDENCE_DIR;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${row.id}.json`), JSON.stringify({ scope: "synthetic_contract_readback_not_activation",
        input: row.input, manifest: f.manifest, attempt: f.attempt, receipt: f.receipt, result: f.result,
        artifactContent: new TextDecoder().decode(f.bytes), readback: read,
      }, null, 2) + "\n", { flag: "wx" });
    }
  }
});

it("analytical fractions, objective and capital exposures stay exact", async () => {
  const row = exported.cases.find(r => r.id === "analytic")!, f = await admitted(row);
  const read = await readPortfolioResult(f.ports, f.selection), output = read.output as Sample["output"];
  expect(output.weights.map((w: any) => w.weight)).toEqual([
    { numerator: "9", denominator: "13" }, { numerator: "4", denominator: "13" }]);
  expect(output.weights.map((w: any) => w.exposureMinor)).toEqual([
    { numerator: "900", denominator: "1" }, { numerator: "400", denominator: "1" }]);
  expect(output.objective).toEqual({ numerator: "9", denominator: "325" });
  expect(output.budgetResidual.numerator).toBe("0");
});

it("near-singular covariance retains exact weights, objective, zero PSD tolerance and no hidden ridge", async () => {
  const row = exported.cases.find(r => r.id === "near_singular")!, read = await reconcilePortfolioOutput(row.input, row.output);
  const out = read.output as Sample["output"];
  expect(out.weights.map((w: any) => w.weight)).toEqual([
    { numerator: "2", denominator: "3" }, { numerator: "1", denominator: "3" }]);
  expect(out.variance).toEqual({ numerator: "60000000001", denominator: "1500000000000" });
  expect(out.regularization).toBe("0"); expect(out.psdTolerance).toBe("0");
  const bad = clone(row.output); bad.variance.numerator = "60000000000";
  await expect(reconcilePortfolioOutput(row.input, bad)).rejects.toThrow("portfolio_objective_reconciliation");
});

it("infeasible outputs cannot fabricate weights or an objective", async () => {
  const row = exported.cases.find(r => r.id === "infeasible")!;
  const out = await reconcilePortfolioOutput(row.input, row.output);
  expect(out.weightsAvailable).toBe(false);
  expect((out.output as Sample["output"]).weights).toBeNull();
  expect((out.output as Sample["output"]).objective).toBeNull();
  const changed = clone(row.output); changed.weights = exported.cases[0].output.weights;
  await expect(reconcilePortfolioOutput(row.input, changed)).rejects.toThrow();
});

it("refuses budget, exposure, objective, bound report, unit and configuration substitutions", async () => {
  const row = exported.cases[0];
  for (const change of [
    (o: Sample["output"]) => { o.weights[0].weight.numerator = "8"; },
    (o: Sample["output"]) => { o.weights[0].exposureMinor.numerator = "899"; },
    (o: Sample["output"]) => { o.objective.numerator = "8"; },
    (o: Sample["output"]) => { o.constraintReport[0].slack.numerator = "0"; },
    (o: Sample["output"]) => { o.currency = "EUR"; },
    (o: Sample["output"]) => { o.configurationSha256 = "0".repeat(64); },
    (o: Sample["output"]) => { o.volatility += 1e-10; },
  ]) {
    const changed = clone(row.output); change(changed);
    await expect(reconcilePortfolioOutput(row.input, changed)).rejects.toThrow();
  }
});

it("refuses wrong selected model, source provenance, declaration and artifact envelope", async () => {
  const f = await admitted(exported.cases[0]);
  await expect(readPortfolioResult(f.ports, { ...f.selection, modelVersionId: "portfolio-optimiser-2_0_0" } as unknown as PortfolioSelection)).rejects.toThrow();
  for (const bad of [
    { ...f.ports, getResult: async () => ({ ...f.result, environmentDigest: "0".repeat(64) }) },
    { ...f.ports, getResult: async () => ({ ...f.result, dataVersions: ["unbound-snapshot"] }) },
    { ...f.ports, getRun: async () => ({ manifest: f.manifest, attempts: [] }) },
  ]) await expect(readPortfolioResult(bad, f.selection)).rejects.toThrow();
  const wrongDeclaration = await admitted(exported.cases[0], undefined,
    { parameters: { input: exported.cases[0].input, configuration: { id: "wrong", sha256: "0".repeat(64), bytes: declarationBytes.length, mediaType: "application/json" } } });
  await expect(readPortfolioResult(wrongDeclaration.ports, wrongDeclaration.selection)).rejects.toThrow("portfolio_declaration_identity");
  const wrongEnvelope = await admitted(exported.cases[0], undefined, {}, { runId: "another-run" });
  await expect(readPortfolioResult(wrongEnvelope.ports, wrongEnvelope.selection)).rejects.toThrow("portfolio_artifact_binding");
});

it("refuses missing bytes, mismatched receipt and changed bytes", async () => {
  const f = await admitted(exported.cases[0]);
  await expect(readPortfolioResult({ ...f.ports, retrieveArtifact: async () => { throw new Error("artifact_bytes_unavailable"); } }, f.selection))
    .rejects.toThrow("artifact_bytes_unavailable");
  for (const [receipt, bytes] of [
    [{ ...f.receipt, attemptId: "another-attempt" }, f.bytes],
    [f.receipt, f.bytes.slice(1)],
  ] as const) await expect(readPortfolioResult({ ...f.ports, retrieveArtifact: async () => ({ receipt, bytes }) }, f.selection)).rejects.toThrow();
});

it("rechecks current access after delayed bytes and rejects a foreign project", async () => {
  const f = await admitted(exported.cases[0]);
  const ports = { ...f.ports, retrieveArtifact: async (s: typeof scope, id: string, role: string) => {
    const data = await f.ports.retrieveArtifact(s, id, role);
    f.setAccess({ ...context, permissions: [] }); return data;
  } };
  await expect(readPortfolioResult(ports, f.selection)).rejects.toThrow();
  const other = await admitted(exported.cases[0]);
  await expect(readPortfolioResult(other.ports, { ...other.selection, scope: { ...scope, projectId: "foreign-project" } })).rejects.toThrow();
});

it("does not mutate input/output records", async () => {
  // The version runs in a project because of its registered experiment (valuation-producer.ts), not because of this reader.
  expect(supportsValuationVersion("portfolio-optimiser-1_0_0")).toBe(true);
  const row = exported.cases[0], before = clone(row);
  await reconcilePortfolioOutput(row.input, row.output);
  expect(row).toEqual(before);
});

it("preserves all nine original financial reference outputs, including mean variance, caps and turnover facets", async () => {
  expect(exported.frozenCases).toHaveLength(9);
  for (const row of exported.frozenCases) {
    const f = await admitted(row), read = await readPortfolioResult(f.ports, f.selection);
    expect(read.output).toEqual(row.output);
  }
});

it("private schema translation preserves every forbidden-field condition", async () => {
  const positive = exported.cases[0], negative = exported.cases[1];
  await expect(reconcilePortfolioOutput(positive.input, { ...positive.output, reason: "no_feasible_vertex_or_stationary_face" })).rejects.toThrow();
  for (const field of ["budgetResidual", "effectiveVariance", "expectedReturn", "oneWayTurnover", "variance", "volatility"]) {
    await expect(reconcilePortfolioOutput(negative.input, { ...negative.output, [field]: positive.output[field] })).rejects.toThrow();
  }
});

it("existing valuation consumer offers no portfolio run without a configured runtime", async () => {
  const f = await admitted(exported.cases[0]);
  const version = ModelVersion.parse({ schemaVersion: DOMAIN_VERSION, id: f.selection.modelVersionId,
    definitionId: declaration.modelDefinitionId, version: declaration.producer.version, engine: f.manifest.body.engine,
    configuration: f.manifest.body.parameters.configuration, environment: { id: "synthetic-readback-environment",
      sha256: f.manifest.body.environmentDigest, bytes: 1, mediaType: "application/json" },
    capabilities: ["deterministic"], acceptedEvidenceIds: [f.result.id] });
  expect(await valuationAvailability(createMemoryStore(), scope, version, undefined))
    .toEqual({ status: "blocked", reason: "valuation_runtime_unavailable" });
});

it("rejects mismatched asset alignment, future covariance, asymmetry and non-PSD covariance with exact comparisons", async () => {
  const row = exported.cases[0];
  for (const [mutate, code] of [
    [(i: Sample["input"]) => { i.market.covarianceAssetIds.reverse(); }, "portfolio_market_context"],
    [(i: Sample["input"]) => { i.market.covarianceAsOfDate = "2026-01-02"; }, "portfolio_market_context"],
    [(i: Sample["input"]) => { i.market.covariance[0][1] = "0.01"; }, "portfolio_covariance_asymmetric"],
    [(i: Sample["input"]) => { i.market.covariance = [["0.04", "0.2"], ["0.2", "0.09"]]; }, "portfolio_covariance_not_psd"],
  ] as const) {
    const input = clone(row.input); mutate(input);
    await expect(reconcilePortfolioOutput(input, row.output)).rejects.toThrow(code);
  }
});
