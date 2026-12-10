import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, it } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { ECL_ARTIFACT_ROLE, readEclResult, type EclReadPorts, type EclSelection } from "./ecl-readback.js";

const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/ecl-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
type Sample = { id: string; input: Record<string, unknown>; output: Record<string, any>; origin: string; expectedAllowanceMinor?: string };
type Exported = { startedAt: string; completedAt: string; python: string; platform: string; pins: Record<string, string>; cases: Sample[] };
let exported: Exported;
beforeAll(() => {
  const python = process.env.TEST_ECL_PYTHON ?? "python3";
  exported = JSON.parse(execFileSync(python, ["-B", "tests/export_ecl_readback_cases.py"], {
    cwd: fileURLToPath(quant), env: { ...process.env, PYTHONPATH: ".:tests" }, encoding: "utf8", timeout: 15000, maxBuffer: 2 * 1024 * 1024,
  }));
  if (process.env.TEST_ECL_EVIDENCE_DIR) {
    // Explicit opt-in, public synthetic bytes only. Refuse to overwrite evidence.
    mkdirSync(process.env.TEST_ECL_EVIDENCE_DIR);
    writeFileSync(join(process.env.TEST_ECL_EVIDENCE_DIR, "producer-replay.json"), JSON.stringify(exported, null, 2) + "\n", { flag: "wx" });
    const paths = ["apps/api/src/model-results/ecl-readback.ts", "apps/api/src/model-results/ecl-readback.test.ts",
      "services/quant-engine/tests/export_ecl_readback_cases.py"];
    writeFileSync(join(process.env.TEST_ECL_EVIDENCE_DIR, "validation-source.json"), JSON.stringify({
      sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(quant), encoding: "utf8" }).trim(),
      node: process.version, sources: paths.map(path => ({ path,
        sha256: createHash("sha256").update(readFileSync(new URL(`../../../../${path}`, import.meta.url))).digest("hex") })),
    }, null, 2) + "\n", { flag: "wx" });
  }
});
const scope = { tenantId: "synthetic-ecl-tenant", projectId: "synthetic-ecl-project" };
const context: Admission = { subjectId: "synthetic-ecl-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Use the actual shared admission/readback validators, not an output-shaped mock.
 * This is a new consumer-test attempt, NOT GF-M81 v1's historical experiment.
 */
async function admitted(sample: Sample, mutate?: (sample: Sample) => void, manifestPatch: Record<string, unknown> = {}, envelopePatch: Record<string, unknown> = {}) {
  const row = clone(sample); mutate?.(row);
  const configuration = { id: "ecl-1_0_0-declaration", sha256: await bytesDigest(declarationBytes), bytes: declarationBytes.length, mediaType: "application/json" };
  const parameters = { scope: "synthetic_ecl_serialization_control", input: row.input, configuration };
  const runtime = { python: exported.python, platform: exported.platform };
  const producer = readFileSync(new URL("gefi_quant/ecl.py", quant));
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
    modelDefinitionId: declaration.modelDefinitionId, modelVersionId: declaration.producer.modelVersionId,
    sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(quant), encoding: "utf8" }).trim(),
    sourceDigest: await digest("ecl-source-pins", { producer: declaration.producer.sha256, dependencies: declaration.producer.dependencies }),
    environmentDigest: await digest("environment", runtime),
    engine: { id: "gefi_quant-ecl", sha256: await bytesDigest(producer), bytes: producer.length, mediaType: "text/x-python" },
    datasets: [], transforms: [], numericalSemanticsId: "ecl-1_0_0", parameters,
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
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: "ecl-output-readback", version: "v1", scope,
    manifestId: manifest.manifestId, criteria: [{ id: "producer-output", metricId: "producer-output", unit: "outputs",
      operator: "eq", threshold: 1, description: "An actual serialized producer output, not historical model acceptance." }],
    requiredArtifactRoles: [ECL_ARTIFACT_ROLE], requiredSuite: false };
  const criteriaDigest = await evidence.registerPlan(context, clone(plan));
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `readback-result-${row.id}`,
    experimentId: plan.id, experimentVersion: plan.version, scope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: manifest.body.sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
    environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
    metrics: [{ id: "producer-output", value: 1, unit: "outputs", denominator: 1, interval: null }],
    artifacts: [{ role: ECL_ARTIFACT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: exported.startedAt, completedAt: exported.completedAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Public synthetic consumer-test attempt only; not GF-M81 v1 re-admission, calibration, policy review or authorized production activation."] };
  await evidence.ingest(context, clone(result));
  let access = context;
  const ports: EclReadPorts = {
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
  const selection: EclSelection = { scope, resultId: result.id, modelVersionId: "ecl-1_0_0", framework: row.input.framework as "cecl" | "ifrs9" };
  return { ports, selection, manifest, attempt, receipt, result, bytes, runs, evidence, setAccess: (value: Admission) => { access = value; } };
}
function retain(f: Awaited<ReturnType<typeof admitted>>, readback: Awaited<ReturnType<typeof readEclResult>>, caseId: string) {
  const dir = process.env.TEST_ECL_EVIDENCE_DIR;
  if (dir) writeFileSync(join(dir, `${caseId}.json`), JSON.stringify({
    scope: "public_synthetic_numerical_readback_not_activation", manifest: f.manifest, attempt: f.attempt,
    receipt: f.receipt, result: f.result, artifactContent: new TextDecoder().decode(f.bytes), readback,
  }, null, 2) + "\n", { flag: "wx" });
}

it("round-trips all five accepted frozen computed outputs through shared admission and readback", async () => {
  const rows = exported.cases.filter(c => c.origin === "frozen_reference_replay"); expect(rows).toHaveLength(5);
  for (const row of rows) {
    const f = await admitted(row), read = await readEclResult(f.ports, f.selection);
    expect(read.output).toEqual(row.output);
    expect(read.artifactSha256).toBe(await bytesDigest(f.bytes));
    expect(read).toMatchObject({ resultId: f.result.id, attemptId: f.result.attemptId, receiptId: f.receipt.id,
      framework: row.input.framework, modelVersionId: "ecl-1_0_0" });
    retain(f, read, row.id);
  }
});
it("preserves IFRS 9 stage, reason, default horizon and measurement including stage 3", async () => {
  const row = exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!;
  const f = await admitted(row), read = await readEclResult(f.ports, f.selection);
  expect((read.output as Sample["output"]).exposures.map((r: any) => [r.stage, r.horizonPeriods, r.measurement]))
    .toEqual([[1, 1, "twelve_month"], [2, 2, "lifetime"], [3, 0, "lifetime_credit_impaired"]]);
  expect((read.output as Sample["output"]).exposures.map((r: any) => r.stageReasons)).toEqual(row.output.exposures.map((r: any) => r.stageReasons));
});
it("refuses either framework substitution and a wrong selected version", async () => {
  for (const framework of ["cecl", "ifrs9"] as const) {
    const f = await admitted(exported.cases.find(c => c.input.framework === framework)!);
    await expect(readEclResult(f.ports, { ...f.selection, framework: framework === "cecl" ? "ifrs9" : "cecl" })).rejects.toThrow("ecl_framework_mismatch");
    await expect(readEclResult(f.ports, { ...f.selection, modelVersionId: "ecl-2_0_0" } as unknown as EclSelection)).rejects.toThrow();
  }
});
it("preserves both frameworks' 9007199254740993 minor units exactly, including bridge and stage total", async () => {
  for (const row of exported.cases.filter(c => c.expectedAllowanceMinor)) {
    const f = await admitted(row), read = await readEclResult(f.ports, f.selection), out = read.output as Sample["output"];
    expect(out.allowanceMinor).toBe("9007199254740993");
    expect(out.bridge).toEqual({ openingMinor: "9007199254741095",
      movements: row.input.framework === "cecl" ? { remeasurement: "-2", derecognised: "-100" } : { transfer_stage_1_to_2: "-2", derecognised: "-100" },
      closingMinor: "9007199254740993", residualMinor: "0" });
    expect(out.stageAllowancesMinor).toEqual(row.input.framework === "cecl" ? null : { "1": "0", "2": "9007199254740993", "3": "0" });
    expect(out.exactWeightedEcl).toEqual({ numerator: "9007199254740993", denominator: "1" });
    retain(f, read, row.id);
  }
});
it("retains monthly default horizons and per-exposure half-even postings", async () => {
  const row = exported.cases.find(c => c.id === "ifrs9-monthly-horizons")!;
  const f = await admitted(row), read = await readEclResult(f.ports, f.selection), out = read.output as Sample["output"];
  // 12*.001*.5*100=.6 ->1; 24*.001*.5*100=1.2 ->1; impaired .5*100=50.
  expect(out.exposures.map((r: any) => [r.stage, r.horizonPeriods, r.allowanceMinor])).toEqual([[1, 12, "1"], [2, 24, "1"], [3, 0, "50"]]);
  expect(out.allowanceMinor).toBe("52");
  expect(out.postingRoundingResidual).toEqual({ numerator: "1", denominator: "5" });
  retain(f, read, row.id);
});
it("rejects altered stages, horizons and framework-specific nullability even with fresh valid receipts", async () => {
  const ifrs = exported.cases.find(c => c.input.framework === "ifrs9")!, cecl = exported.cases.find(c => c.input.framework === "cecl")!;
  for (const [row, change] of [
    [ifrs, (r: Sample) => { r.output.exposures[0].stage = 2; }],
    [ifrs, (r: Sample) => { r.output.exposures[0].horizonPeriods = 4; }],
    [ifrs, (r: Sample) => { r.output.exposures[1].horizonPeriods = 1; }],
    [ifrs, (r: Sample) => { r.output.stageAllowancesMinor = null; }],
    [cecl, (r: Sample) => { r.output.exposures[0].stage = 1; }],
    [cecl, (r: Sample) => { r.output.stageAllowancesMinor = { "1": "0", "2": "0", "3": "0" }; }],
  ] as const) { const f = await admitted(row, change); await expect(readEclResult(f.ports, f.selection)).rejects.toThrow(); }
});
it("rejects altered monetary totals, movement attribution and stage amounts instead of trusting residual=0", async () => {
  const row = exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!;
  for (const change of [
    (r: Sample) => { r.output.allowanceMinor = "1"; },
    (r: Sample) => { r.output.bridge.openingMinor = "0"; },
    (r: Sample) => { r.output.bridge.movements.derecognised = "0"; },
    (r: Sample) => { r.output.stageAllowancesMinor["1"] = "1"; },
    (r: Sample) => { r.output.allowanceMinor = 1; },
  ]) { const f = await admitted(row, change); await expect(readEclResult(f.ports, f.selection)).rejects.toThrow(); }
  // Unsafe numeric money is refused even earlier by the shared serializer.
  await expect(admitted(row, r => { r.output.allowanceMinor = 9007199254740992; })).rejects.toThrow("noncanonical_number");
});
it("rejects missing output provenance, version or configuration while preserving shared envelope checks", async () => {
  const row = exported.cases[0];
  for (const change of [
    (r: Sample) => { delete r.output.configurationSha256; },
    (r: Sample) => { r.output.configurationSha256 = "f".repeat(64); },
    (r: Sample) => { delete r.output.sourceIdentityStatus; },
    (r: Sample) => { r.output.modelVersion = "ecl-2.0.0"; },
    (r: Sample) => { r.output.framework = "cecl"; },
  ]) { const f = await admitted(row, change); await expect(readEclResult(f.ports, f.selection)).rejects.toThrow(); }
  const f = await admitted(row);
  for (const patch of [{ environmentDigest: undefined }, { manifestId: "f".repeat(64) }, { configurationDigest: "f".repeat(64) }]) {
    await expect(readEclResult({ ...f.ports, getResult: async () => ({ ...f.result, ...patch }) }, f.selection)).rejects.toThrow();
  }
});
it("rejects byte, receipt, input and engine substitutions through the actual shared bindings", async () => {
  const f = await admitted(exported.cases[0]);
  await expect(readEclResult({ ...f.ports, retrieveArtifact: async () => ({ receipt: f.receipt, bytes: new TextEncoder().encode("{}") }) }, f.selection)).rejects.toThrow("ecl_artifact_identity");
  await expect(readEclResult({ ...f.ports, retrieveArtifact: async () => ({ receipt: { ...f.receipt, modelVersionId: "other" }, bytes: f.bytes }) }, f.selection)).rejects.toThrow("ecl_receipt_identity");
  for (const patch of [{ engine: { ...f.manifest.body.engine, sha256: "a".repeat(64) } }, { modelVersionId: "ecl-2_0_0" }]) {
    const substituted = await admitted(exported.cases[0], undefined, patch);
    await expect(readEclResult(substituted.ports, substituted.selection)).rejects.toThrow("ecl_model_identity");
  }
  for (const parameters of [{ input: exported.cases[0].input }, { configuration: f.manifest.body.parameters.configuration }]) {
    const missing = await admitted(exported.cases[0], undefined, { parameters });
    await expect(readEclResult(missing.ports, missing.selection)).rejects.toThrow();
  }
  for (const envelopePatch of [{ runId: "other" }, { attemptId: "other" }, { manifestId: "f".repeat(64) }, { modelVersionId: "ecl-2_0_0" }]) {
    const changed = await admitted(exported.cases[0], undefined, {}, envelopePatch);
    await expect(readEclResult(changed.ports, changed.selection)).rejects.toThrow("ecl_artifact_binding");
  }
  await expect(admitted(exported.cases[0], undefined, { environmentDigest: undefined })).rejects.toThrow();
  await expect(f.runs.recordOutput(context, { ...f.receipt, id: "bad-bytes" }, new Uint8Array([0]))).rejects.toThrow("artifact_digest_or_size_mismatch");
});
it("rechecks read permission after delayed bytes and refuses cross-project/tenant selection", async () => {
  const f = await admitted(exported.cases[0]);
  await expect(readEclResult({ ...f.ports, retrieveArtifact: async (...args) => {
    const artifact = await f.ports.retrieveArtifact(...args);
    f.setAccess({ ...context, permissions: context.permissions.filter(p => p !== "evidence:read") }); return artifact;
  } }, f.selection)).rejects.toThrow("not_found");
  f.setAccess(context);
  for (const other of [{ ...scope, projectId: "foreign" }, { ...scope, tenantId: "foreign" }]) {
    await expect(readEclResult(f.ports, { ...f.selection, scope: other })).rejects.toThrow("not_found");
  }
});
it("retains the original producer/declaration/frozen hashes and separate registered outcome", async () => {
  for (const [path, hash] of Object.entries(exported.pins)) expect(await bytesDigest(readFileSync(new URL(path, quant)))).toBe(hash);
  expect(exported.pins["gefi_quant/ecl.py"]).toBe(declaration.producer.sha256);
  expect(exported.pins["tests/reference_studies/ecl-2026-12-04-inputs.json"]).toBe(declaration.evidence.primary.inputs.sha256);
  expect(exported.pins["tests/reference_studies/ecl-2026-12-04-observed.json"]).toBe(declaration.evidence.primary.observations.sha256);
  expect(declaration.evidence.primary).toMatchObject({ cases: 8, executions: 25, experimentStatus: "passed" });
});

// #193 (queue 02-027, 02-028): units and policy version survive reopen; a computed zero is not a blocked outcome.
const runEcl = (input: unknown) => JSON.parse(execFileSync(process.env.TEST_ECL_PYTHON ?? "python3", ["-B", "-c",
  "import json,sys; from gefi_quant.ecl import ecl; print(json.dumps(ecl(json.load(sys.stdin)), sort_keys=True))"],
  { cwd: fileURLToPath(quant), env: { ...process.env, PYTHONPATH: ".:tests" }, input: JSON.stringify(input), encoding: "utf8" }));

it("reporting-period units and ECL policy version survive reopen and a tampered unit is refused", async () => {
  for (const row of exported.cases.filter(c => c.origin === "frozen_reference_replay")) {
    const f = await admitted(row), out = (await readEclResult(f.ports, f.selection)).output as Sample["output"];
    expect({ reportingDate: out.reportingDate, currency: out.currency, minorDigits: out.minorDigits })
      .toEqual({ reportingDate: row.input.reportingDate, currency: row.input.currency, minorDigits: row.input.minorDigits });
    expect(out.modelVersion).toBe("ecl-1.0.0");
    expect(out.configurationSha256).toBe(await bytesDigest(new TextEncoder().encode(canonical(row.input))));
  }
  const row = exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!;
  for (const change of [
    (r: Sample) => { r.output.reportingDate = "2027-03-31"; },
    (r: Sample) => { r.output.currency = r.input.currency === "USD" ? "EUR" : "USD"; },
    (r: Sample) => { r.output.minorDigits = (r.input.minorDigits as number) === 2 ? 0 : 2; },
  ]) { const f = await admitted(row, change); await expect(readEclResult(f.ports, f.selection)).rejects.toThrow("ecl_configuration_mismatch"); }
});

it("a computed zero allowance reads back as zero while a blocked payload is refused, never read as zero", async () => {
  const base = exported.cases.find(c => c.id === "cecl-straight-line-reversion")!;
  const input = clone(base.input) as any;
  for (const e of input.exposures) for (const s of Object.keys(e.marginalPd)) e.marginalPd[s] = e.marginalPd[s].map(() => "0");
  input.policy.historicalLossRate = "0";
  const zero: Sample = { id: "candidate-zero", input, output: runEcl(input), origin: "candidate" };
  expect(zero.output.computationStatus).toBe("computed");
  const f = await admitted(zero), out = (await readEclResult(f.ports, f.selection)).output as Sample["output"];
  expect(out.allowanceMinor).toBe("0");
  expect(out.bridge).toEqual({ openingMinor: "40000", movements: { remeasurement: "-40000" }, closingMinor: "0", residualMinor: "0" });
  const blockedInput = { ...clone(base.input), requestedAssurance: "proof_required" };
  const blocked: Sample = { id: "candidate-blocked", input: blockedInput, output: runEcl(blockedInput), origin: "candidate" };
  expect(blocked.output).toMatchObject({ computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY" });
  expect(blocked.output).not.toHaveProperty("allowanceMinor");
  // A blocked payload under a passed result, or a blocked output under the computed input, is refused.
  const b = await admitted(blocked); await expect(readEclResult(b.ports, b.selection)).rejects.toThrow();
  const swapped = await admitted(base, r => { r.output = clone(blocked.output); });
  await expect(readEclResult(swapped.ports, swapped.selection)).rejects.toThrow();
});

it("keeps baseline and adverse ECL distinguishable after a retained read and refuses swapped or reweighted scenarios (#193)", async () => {
  const row = exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!;
  expect((row.input as any).scenarios).toEqual([{ id: "base", weight: "0.6" }, { id: "down", weight: "0.4" }]);
  const f = await admitted(row), out = (await readEclResult(f.ports, f.selection)).output as Sample["output"];
  expect(out.scenarioOnlyEcl).toEqual(row.output.scenarioOnlyEcl);
  expect(out.scenarioOnlyEcl.base).not.toEqual(out.scenarioOnlyEcl.down);
  for (const change of [
    (r: Sample) => { const s = r.output.scenarioOnlyEcl; [s.base, s.down] = [s.down, s.base]; },
    (r: Sample) => { for (const e of r.output.exposures) [e.scenarioEcl.base, e.scenarioEcl.down] = [e.scenarioEcl.down, e.scenarioEcl.base];
      const s = r.output.scenarioOnlyEcl; [s.base, s.down] = [s.down, s.base]; },
    (r: Sample) => { r.output.scenarioOnlyEcl = { baseline: r.output.scenarioOnlyEcl.base, adverse: r.output.scenarioOnlyEcl.down }; },
    (r: Sample) => { delete r.output.scenarioOnlyEcl.down; },
    (r: Sample) => { r.output.exactWeightedEcl = { numerator: "1", denominator: "1" }; },
  ]) { const g = await admitted(row, change); await expect(readEclResult(g.ports, g.selection)).rejects.toThrow("ecl_scenario_reconciliation"); }
  // A zero-weight adverse scenario is still reported under its own label and does not move the allowance.
  const zero = exported.cases.find(c => c.id === "downturn-weight-zero")!;
  const z = await admitted(zero), zout = (await readEclResult(z.ports, z.selection)).output as Sample["output"];
  expect(zout.scenarioOnlyEcl.down).not.toEqual(zout.scenarioOnlyEcl.base);
  expect(zout.exactWeightedEcl).toEqual(zout.scenarioOnlyEcl.base);
  const relabelled = await admitted(zero, r => { const s = r.output.scenarioOnlyEcl; [s.base, s.down] = [s.down, s.base]; });
  await expect(readEclResult(relabelled.ports, relabelled.selection)).rejects.toThrow("ecl_scenario_reconciliation");
});

it("reconciles a rounding-sensitive probability-weighted sum in fixture minor units (#193)", async () => {
  const row = exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!;
  // Independent arithmetic on the fixture's own units: 0.6 x 50,760,000/121 + 0.4 x 67,500,000/121 = 57,456,000/121 minor,
  // about 474,842.98; the per-exposure half-even postings total 474,843, a +3/121 posting residual.
  expect(row.output.scenarioOnlyEcl).toEqual({ base: { numerator: "50760000", denominator: "121" }, down: { numerator: "67500000", denominator: "121" } });
  expect(row.output.exactWeightedEcl).toEqual({ numerator: "57456000", denominator: "121" });
  expect([row.output.allowanceMinor, row.output.postingRoundingResidual]).toEqual(["474843", { numerator: "3", denominator: "121" }]);
  const f = await admitted(row);
  expect(((await readEclResult(f.ports, f.selection)).output as Sample["output"]).allowanceMinor).toBe("474843");
  // Posting one exposure a minor unit the other way, with every total and bridge line made consistent, is still refused:
  // the posting no longer equals the half-even rounding of that exposure's exact weighted amount.
  const shifted = await admitted(row, r => {
    const e = r.output.exposures[0], up = (v: string) => (BigInt(v) - 1n).toString();
    e.allowanceMinor = up(e.allowanceMinor); r.output.allowanceMinor = up(r.output.allowanceMinor);
    r.output.bridge.closingMinor = up(r.output.bridge.closingMinor);
    const old = (r.input.priorAllowances as { id: string; stage: number | null }[]).find(p => p.id === e.id);
    const key = !old ? "new_exposures" : old.stage !== e.stage ? `transfer_stage_${old.stage}_to_${e.stage}` : "remeasurement";
    r.output.bridge.movements[key] = up(r.output.bridge.movements[key]);
    if (r.output.stageAllowancesMinor) r.output.stageAllowancesMinor[String(e.stage)] = up(r.output.stageAllowancesMinor[String(e.stage)]);
    r.output.postingRoundingResidual = { numerator: "-118", denominator: "121" };
  });
  await expect(readEclResult(shifted.ports, shifted.selection)).rejects.toThrow("ecl_scenario_reconciliation");
});

it("an empty exposure cohort is a typed refusal with no result, never a computed zero (#193)", async () => {
  const base = exported.cases.find(c => c.id === "cecl-straight-line-reversion")!;
  const input = { ...clone(base.input), exposures: [], priorAllowances: [] };
  const refusal = JSON.parse(execFileSync(process.env.TEST_ECL_PYTHON ?? "python3", ["-B", "-c", [
    "import json, sys", "from gefi_quant.cash import NumericalError", "from gefi_quant.ecl import ecl",
    "try:\n    r = ecl(json.load(sys.stdin))\nexcept NumericalError as e:\n    r = {'errorCode': e.code, 'field': e.field}",
    "print(json.dumps(r, sort_keys=True))"].join("\n")],
    { cwd: fileURLToPath(quant), input: JSON.stringify(input), env: { ...process.env, PYTHONPATH: "." } }).toString());
  // Serialized like the frozen study's refusals: only a code and a field.
  expect(refusal).toEqual({ errorCode: "EXPOSURE_LIMIT", field: "exposures" });
  // A computed zero claimed for the empty cohort is refused by the reader's input projection.
  const forged = await admitted({ ...base, id: "empty-cohort", input }, r => { r.output.exposures = []; r.output.allowanceMinor = "0"; });
  await expect(readEclResult(forged.ports, forged.selection)).rejects.toThrow();
});

// #193 L2 regressions. #1179 pins the producer exactly on the SICR ratio and DPD backstop; these read those outputs back.
const boundary = (origination: string, dpd: number) => {
  const input = clone(exported.cases.find(c => c.id === "dpd-backstop-transfer")!.input) as any;
  Object.assign(input.exposures.find((e: any) => e.id === "loan-b"), { originationLifetimePd: origination, daysPastDue: dpd });
  return { id: `boundary-${origination.replace(".", "_")}-${dpd}`, input, output: runEcl(input), origin: "candidate" } as Sample;
};

it("reads back #1179's threshold-boundary staging under its effective rule and refuses a revised rule under the retained output (#193)", async () => {
  for (const [sample, stage, reasons, allowance, residual, movements] of [
    [boundary("0.037", 0), 2, ["lifetime_pd_ratio"], "482776", { numerator: "-104", denominator: "121" },
      { derecognised: "-5000", new_exposures: "440000", transfer_stage_1_to_2: "17776" }],
    [boundary("0.0371", 29), 1, ["no_significant_increase"], "474843", { numerator: "3", denominator: "121" },
      { derecognised: "-5000", new_exposures: "440000", remeasurement: "455", transfer_stage_1_to_2: "9388" }],
  ] as const) {
    const f = await admitted(sample), read = await readEclResult(f.ports, f.selection), out = read.output as Sample["output"];
    const b = out.exposures.find((e: any) => e.id === "loan-b");
    expect([b.stage, b.stageReasons]).toEqual([stage, reasons]);
    expect([out.allowanceMinor, out.postingRoundingResidual, out.bridge.movements]).toEqual([allowance, residual, movements]);
    expect(Object.keys(out.scenarioOnlyEcl).sort()).toEqual(["base", "down"]);
    expect((f.manifest.body.parameters.input as any).policy).toEqual({ stageAssignment: "lifetime_pd_ratio_rule", sicrLifetimePdRatio: "2", dpdBackstop: 30 });
    expect(out.configurationSha256).toBe(await bytesDigest(new TextEncoder().encode(canonical(sample.input))));
    // The same retained output under a revised staging rule or relabelled scenarios is not this result.
    for (const change of [
      (r: Sample) => { (r.input as any).policy.sicrLifetimePdRatio = "2.0001"; },
      (r: Sample) => { (r.input as any).policy.dpdBackstop = 29; },
      (r: Sample) => { (r.input as any).policy.stageAssignment = "supplied"; },
      (r: Sample) => { for (const s of (r.input as any).scenarios) s.id = s.id === "base" ? "down" : "base"; },
    ]) { const g = await admitted(sample, change); await expect(readEclResult(g.ports, g.selection)).rejects.toThrow("ecl_configuration_mismatch"); }
  }
});

it("reads equal decimal weight spellings exactly and refuses numeric weights or amounts instead of coercing them (#193)", async () => {
  const base = exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!;
  const padded = clone(base.input) as any; padded.scenarios = [{ id: "base", weight: "0.600" }, { id: "down", weight: "0.400000000000" }];
  const sample: Sample = { id: "padded-weights", input: padded, output: runEcl(padded), origin: "candidate" };
  const f = await admitted(sample), out = (await readEclResult(f.ports, f.selection)).output as Sample["output"];
  for (const key of ["allowanceMinor", "exactWeightedEcl", "scenarioOnlyEcl", "postingRoundingResidual", "bridge", "exposures"]) expect(out[key], key).toEqual(base.output[key]);
  expect(out.configurationSha256).not.toBe(base.output.configurationSha256);
  // The producer refuses a JSON-number weight; a stored one is refused by the reader rather than read as 0.6.
  const numeric = clone(base.input) as any; numeric.scenarios = [{ id: "base", weight: 0.6 }, { id: "down", weight: 0.4 }];
  const refusal = (() => { try { execFileSync(process.env.TEST_ECL_PYTHON ?? "python3", ["-B", "-c",
    "import json,sys; from gefi_quant.ecl import ecl; ecl(json.load(sys.stdin))"], { cwd: fileURLToPath(quant),
    env: { ...process.env, PYTHONPATH: "." }, input: JSON.stringify(numeric), stdio: "pipe" }); return ""; }
    catch (error) { return String((error as { stderr?: Buffer }).stderr); } })();
  expect(refusal).toContain("NumericalError: INVALID_DECIMAL: base");
  for (const change of [
    (r: Sample) => { r.output.exactWeightedEcl = { numerator: 57456000, denominator: 121 }; },
    (r: Sample) => { r.output.exposures[0].weightedEcl = { numerator: Number(r.output.exposures[0].weightedEcl.numerator), denominator: r.output.exposures[0].weightedEcl.denominator }; },
    (r: Sample) => { r.output.postingRoundingResidual = { numerator: "6", denominator: "242" }; },
  ]) { const g = await admitted(base, change); await expect(readEclResult(g.ports, g.selection)).rejects.toThrow(); }
  // A stored numeric weight is refused at the input projection, before the configuration digest is even compared.
  const g = await admitted(base, r => { (r.input as any).scenarios = numeric.scenarios; });
  await expect(readEclResult(g.ports, g.selection)).rejects.toThrow(/"scenarios",\s*0,\s*"weight"/);
});

it("a blocked (inapplicable) result keeps its incomplete status and is refused by the result-state gate itself (#193)", async () => {
  const blockedInput = { ...clone(exported.cases.find(c => c.id === "reference-ifrs9-stages-bridge")!.input), requestedAssurance: "proof_required" };
  const blocked: Sample = { id: "state-blocked", input: blockedInput, output: runEcl(blockedInput), origin: "candidate" };
  expect(blocked.output).toMatchObject({ computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY", experimentStatus: "not_run" });
  const f = await admitted(blocked);
  const attempt = { ...f.attempt, id: "state-blocked-attempt-2", runId: "state-blocked-run-2" };
  f.runs.attempt(context, clone(attempt));
  const stored = await f.evidence.ingest(context, { ...clone(f.result), id: "state-blocked-result", attemptId: attempt.id,
    wire: { ...f.result.wire, runId: attempt.runId, status: "blocked", reason: "UNSUPPORTED_CAPABILITY: proof_required" },
    metrics: [], artifacts: [], processExitCode: 0, states: { ...f.result.states, computation: "blocked" } });
  for (const resultId of [stored.id]) {
    await expect(readEclResult(f.ports, { ...f.selection, resultId })).rejects.toThrow("ecl_computed_result_required");
    expect(f.evidence.get(context, resultId)).toMatchObject({ wire: { status: "blocked" }, states: { computation: "blocked", proof: "not_run" }, artifacts: [] });
  }
  // The same gate holds if a store reports a passed wire with a non-passed computation state.
  await expect(readEclResult({ ...f.ports, getResult: async () => ({ ...f.result, states: { ...f.result.states, computation: "inconclusive" } }) }, f.selection)).rejects.toThrow();
});
