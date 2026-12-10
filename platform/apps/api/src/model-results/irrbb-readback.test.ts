import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { IRRBB_ARTIFACT_ROLE, readIrrbbResult, type IrrbbReadPorts } from "./irrbb-readback.js";

// Uses the shared manifest/evidence validators with in-memory stores and the
// frozen GF-M82 reference observations. The authorized PostgreSQL run, restart
// and denial path is packages/db/tests/irrbb-runs.test.ts.
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/irrbb-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
const study = JSON.parse(readFileSync(new URL("tests/reference_studies/irrbb-2026-12-04-observed.json", quant), "utf8"));
type Case = { id: string; input: Record<string, any>; observed: Record<string, any> };
const computed: Case[] = study.cases.filter((c: Case) => c.observed.computationStatus === "computed");
const reference = computed.find(c => c.id === "reference-parallel-shocks")!;
const scope = { tenantId: "synthetic-irrbb-tenant", projectId: "synthetic-irrbb-project" };
const context: Admission = { subjectId: "synthetic-irrbb-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

async function admitted(row: Case, output: unknown = row.observed, engineSha256: string = declaration.producer.sha256) {
  const configuration = { id: "irrbb-1_0_0-declaration", sha256: await bytesDigest(declarationBytes), bytes: declarationBytes.length, mediaType: "application/json" };
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: declaration.modelDefinitionId,
    modelVersionId: "irrbb-1_0_0", sourceRevision: "0".repeat(40), sourceDigest: await digest("irrbb-source", { producer: engineSha256 }),
    environmentDigest: await digest("environment", { python: "synthetic" }),
    engine: { id: "gefi_quant-irrbb", sha256: engineSha256, bytes: 1, mediaType: "text/x-python" },
    datasets: [], transforms: [], numericalSemanticsId: "irrbb-1_0_0", parameters: { input: row.input, configuration },
    policies: [configuration.sha256], ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: 15, artifactBytes: 4194304,
      gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" });
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
  await runs.admit(context, clone(manifest));
  const attempt = { id: `attempt-${row.id}`, runId: `run-${row.id}`, manifestId: manifest.manifestId, parentAttemptId: null,
    createdAt: "2026-12-09T00:00:00.000Z" };
  runs.attempt(context, clone(attempt));
  const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    modelVersionId: "irrbb-1_0_0", output }));
  const receipt: OutputReceipt = { id: `receipt-${row.id}`, scope, runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, modelVersionId: "irrbb-1_0_0",
    artifact: { id: `artifact-${row.id}`, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" },
    createdAt: "2026-12-09T00:00:01.000Z" };
  await runs.recordOutput(context, clone(receipt), bytes);
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: `irrbb-readback-${row.id}`, version: "v1", scope,
    manifestId: manifest.manifestId, criteria: [{ id: "producer-output", metricId: "producer-output", unit: "outputs",
      operator: "eq", threshold: 1, description: "A retained producer output, not GF-M82 acceptance." }],
    requiredArtifactRoles: [IRRBB_ARTIFACT_ROLE], requiredSuite: false };
  const criteriaDigest = await evidence.registerPlan(context, clone(plan));
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `result-${row.id}`, experimentId: plan.id,
    experimentVersion: plan.version, scope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: manifest.body.sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: manifest.body.environmentDigest,
    dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
    metrics: [{ id: "producer-output", value: 1, unit: "outputs", denominator: 1, interval: null }],
    artifacts: [{ role: IRRBB_ARTIFACT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: attempt.createdAt, completedAt: receipt.createdAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Synthetic consumer-test attempt; not GF-M82 acceptance or ALM policy approval."] };
  await evidence.ingest(context, clone(result));
  let access = context;
  const ports: IrrbbReadPorts = {
    getResult: async (s, id) => { authorize(access, s, "evidence:read"); return evidence.get(access, id); },
    getRun: async (s, runId) => {
      authorize(access, s, "runs:read");
      if (runId !== attempt.runId) throw new Error("not_found");
      return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) };
    },
    retrieveArtifact: async (s, id, role) => {
      authorize(access, s, "evidence:read");
      const reference = evidence.get(access, id).artifacts.find(a => a.role === role);
      if (!reference) throw new Error("not_found");
      return { receipt: runs.receipt(access, reference.receiptId), bytes };
    },
  };
  return { ports, receipt, selection: { scope, resultId: result.id, modelVersionId: "irrbb-1_0_0" as const },
    setAccess: (value: Admission) => { access = value; } };
}

it("reads every computed reference case with EVE, NII and gap reconciled and kept separate", async () => {
  expect(computed.length).toBeGreaterThanOrEqual(4);
  for (const row of computed) {
    const f = await admitted(row);
    const read = await readIrrbbResult(f.ports, f.selection);
    expect(read).toMatchObject({ receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256, currency: row.input.currency,
      baseCurvePpm: row.input.baseCurvePpm, eve: { treatment: "run_off" }, nii: { treatment: row.input.balanceSheetTreatment,
        horizonPeriods: row.input.niiHorizonPeriods }, repricingGap: row.observed.repricingGap,
      unevaluated: { supervisoryOutlierTest: "not_evaluated", behaviouralAssumptions: "supplied_not_estimated" } });
    expect(read.eve.byShock.map(s => s.shockId)).toEqual(["base", ...row.input.shocks.map((s: { id: string }) => s.id)]);
    expect(read.eve.byShock[0]!.deltaEveMinor).toBe("0");
    expect(read.nii.byShock[0]!.deltaNiiMinor).toBe("0");
    // Sections never carry each other's measures.
    for (const shock of read.eve.byShock) expect(Object.keys(shock).sort()).toEqual(["deltaEveMinor", "eveMinor", "shockId", "shockedCurvePpm"]);
    for (const shock of read.nii.byShock) expect(Object.keys(shock).sort()).toEqual(["deltaNiiMinor", "niiMinor", "shockId"]);
    expect(canonical(read.output)).toBe(canonical(row.observed));
  }
  const up = (await readIrrbbResult((await admitted(reference)).ports, (await admitted(reference)).selection)).eve.byShock[1]!;
  expect(up).toMatchObject({ shockId: "up200", shockedCurvePpm: reference.input.baseCurvePpm.map((r: number) => r + 20000) });
  const floored = computed.find(c => c.id === "floored-down-shock")!;
  const down = (await readIrrbbResult((await admitted(floored)).ports, (await admitted(floored)).selection)).eve.byShock;
  expect(down.slice(1).every(s => s.shockedCurvePpm.every(rate => rate >= floored.input.floorPpm))).toBe(true);
});

it("refuses outputs whose curve, measures or gap do not reconcile with the manifest input", async () => {
  const tampered = async (mutate: (output: any) => void, code: string) => {
    const output = clone(reference.observed);
    mutate(output);
    const f = await admitted(reference, output);
    await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow(`irrbb_${code}`);
  };
  await tampered(o => { o.results[1].shockedCurvePpm[0] += 1; }, "curve_binding");
  await tampered(o => { o.results.reverse(); }, "curve_binding");
  await tampered(o => { o.results[1].eveMinor = String(BigInt(o.results[1].eveMinor) + 1n); }, "eve_reconciliation");
  await tampered(o => { o.results[1].deltaEveMinor = o.results[1].eveMinor; }, "eve_reconciliation");
  await tampered(o => { o.results[1].instruments[0].horizonInterest.numerator = "1"; }, "nii_reconciliation");
  await tampered(o => { o.results[2].deltaNiiMinor = String(BigInt(o.results[2].deltaNiiMinor) + 1n); }, "nii_reconciliation");
  await tampered(o => { o.behaviouralSensitivity[1].deltaEveBehaviouralMinor = "0"; }, "sensitivity_reconciliation");
  await tampered(o => { o.repricingGap[1].cumulativeGapMinor = "0"; }, "gap_reconciliation");
  await tampered(o => { o.repricingGap.pop(); }, "gap_reconciliation");
  await tampered(o => { o.balanceSheetTreatment.nii = "constant_balance_sheet"; }, "configuration_mismatch");
  await tampered(o => { o.configurationSha256 = "0".repeat(64); }, "configuration_mismatch");
  await tampered(o => { o.modelVersion = "irrbb-1.1.0"; }, "output_schema");
  // Another case's output under this manifest is another input's result.
  const other = computed.find(c => c.id === "constant-balance-sheet-nii")!;
  const crossed = await admitted(reference, other.observed);
  await expect(readIrrbbResult(crossed.ports, crossed.selection)).rejects.toThrow("irrbb_configuration_mismatch");
});

it("refuses another engine, another version and a reader without current evidence rights", async () => {
  const engine = await admitted(reference, reference.observed, "f".repeat(64));
  await expect(readIrrbbResult(engine.ports, engine.selection)).rejects.toThrow("irrbb_model_identity");
  const f = await admitted(reference);
  await expect(readIrrbbResult(f.ports, { ...f.selection, modelVersionId: "irrbb-gap-ledger-1_0_0" as never })).rejects.toThrow();
  f.setAccess({ ...context, permissions: ["runs:read"] });
  await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow("not_found");
});
