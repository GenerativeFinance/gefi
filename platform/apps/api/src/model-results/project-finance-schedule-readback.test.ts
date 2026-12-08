import { beforeAll, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DOMAIN_VERSION, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { PROJECT_SCHEDULE_ROLE, readProjectFinanceSchedule, type ProjectSchedulePorts } from "./project-finance-schedule-readback.js";

type Sample = { id: string; input: Record<string, any>; output: Record<string, any> };
let exported: { cases: Sample[]; missingDefinitionInput: Record<string, any>; missingDefinitionOutcome: { code: string; field: string }; sources: Record<string,string> };
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const dir = process.env.TEST_PROJECT_SCHEDULE_EVIDENCE;
beforeAll(() => {
  exported = JSON.parse(execFileSync(process.env.GEFI_SCHEDULE_PYTHON ?? "python3", ["tests/export_project_schedule_cases.py"], { cwd: fileURLToPath(quant), encoding: "utf8" }));
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "producer-fixtures.json"), JSON.stringify(exported, null, 2) + "\n", { flag: "wx" }); }
});
const scope = { tenantId: "synthetic-project-schedules", projectId: "project-schedule-fixture" };
const admission: Admission = { subjectId: "synthetic-schedule-reader", tenantId: scope.tenantId,
  projectIds: [scope.projectId], permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(value: T): T => structuredClone(value);
async function fixture(id = "base") {
  const sample = clone(exported.cases.find(c => c.id === id)!);
  const producer = readFileSync(new URL("gefi_quant/project_finance.py", quant));
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: "model-project-finance-modeler",
    modelVersionId: "project-finance-1_0_0", sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(quant), encoding: "utf8" }).trim(),
    sourceDigest: await digest("schedule-test-sources", exported.sources), environmentDigest: "b".repeat(64),
    engine: { id: "gefi_quant-project-finance", sha256: await bytesDigest(producer), bytes: producer.length, mediaType: "text/x-python" },
    datasets: [], transforms: [], numericalSemanticsId: "project-finance-1_0_0", parameters: { scope: "synthetic_schedule_conformance", input: sample.input },
    policies: ["c".repeat(64)], ceilings: { cpuSeconds: 10, memoryBytes: 134217728, wallSeconds: 10, artifactBytes: 4194304, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" });
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
  await runs.admit(admission, manifest);
  const now = "2026-12-08T00:00:00Z";
  const attempt = { id: `schedule-attempt-${id}`, runId: `schedule-run-${id}`, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: now };
  runs.attempt(admission, attempt);
  const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, output: sample.output }));
  const receipt: OutputReceipt = { id: `schedule-receipt-${id}`, scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    modelVersionId: manifest.body.modelVersionId, artifact: { id: `schedule-artifact-${id}`, mediaType: "application/json", bytes: bytes.length, sha256: await bytesDigest(bytes) }, createdAt: now };
  await runs.recordOutput(admission, receipt, bytes);
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: `schedule-provenance-${id}`, version: "v1", scope, manifestId: manifest.manifestId,
    criteria: [{ id: "fixture-serialization", metricId: "fixture-serialization", unit: "fixtures", operator: "eq", threshold: 1,
      description: "Synthetic producer fixture serialized for schedule metadata checks; not GF-M42 financial acceptance." }], requiredArtifactRoles: [PROJECT_SCHEDULE_ROLE], requiredSuite: false };
  const criteriaDigest = await evidence.registerPlan(admission, plan);
  const status = sample.output.computationStatus === "computed" ? "passed" : "blocked";
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `schedule-result-${id}`, experimentId: plan.id, experimentVersion: plan.version,
    scope, wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: manifest.body.sourceRevision, status,
      ...(status === "blocked" ? { reason: sample.output.computationStatus } : {}) }, attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
    environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
    metrics: [{ id: "fixture-serialization", value: 1, unit: "fixtures", denominator: 1, interval: null }], artifacts: [{ role: PROJECT_SCHEDULE_ROLE, receiptId: receipt.id }],
    suite: null, processExitCode: 0, startedAt: now, completedAt: now, states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Public synthetic component fixture. No service activation, registry version approval, lender policy or durable admission claim."] };
  await evidence.ingest(admission, result);
  let access = clone(admission);
  const ports: ProjectSchedulePorts = {
    getResult: async (_scope, resultId) => evidence.get(access, resultId),
    getRun: async (_scope, runId) => { expect(runId).toBe(attempt.runId); return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) }; },
    retrieveArtifact: async (_scope, resultId, role) => { expect([resultId, role]).toEqual([result.id, PROJECT_SCHEDULE_ROLE]); evidence.get(access, resultId); return { receipt: runs.receipt(access, receipt.id), bytes: clone(bytes) }; },
  };
  const selected = { scope, resultId: result.id, modelVersionId: manifest.body.modelVersionId };
  async function candidate(input: Record<string, any>, change: Record<string, unknown> = {}) { return buildManifest({ ...clone(manifest.body), parameters: { ...manifest.body.parameters, input }, ...change }); }
  return { sample, manifest, receipt, result, bytes, attempt, ports, selected, candidate, revoke: () => { access = { ...access, permissions: [] }; } };
}
function retain(name: string, value: unknown) { if (dir) writeFileSync(join(dir, `${name}.json`), JSON.stringify(value, null, 2) + "\n", { flag: "wx" }); }

it("binds schedule source paths to actual shared manifest/result/attempt/receipt identities", async () => {
  const f = await fixture(), read = await readProjectFinanceSchedule(f.ports, f.selected);
  expect(read.binding).toMatchObject({ resultId: f.result.id, runId: f.attempt.runId, attemptId: f.attempt.id, receiptId: f.receipt.id,
    manifestId: f.manifest.manifestId, configurationDigest: f.result.configurationDigest, artifactSha256: await bytesDigest(f.bytes), producerVersion: "project-finance-1.0.0" });
  expect(read.retained.construction).toMatchObject({ status: "phase_grid_only", namedMilestoneRevisions: "not_in_existing_input",
    modeledOperationStart: { date: "2027-01-01", sourcePath: "/parameters/input/periods/1/startDate" }, contractualCommercialOperationDate: "not_in_existing_input" });
  expect(read.retained.debt.facilities[0]).toMatchObject({ id: "loan", maturityDate: "2028-12-31", sourcePath: "/parameters/input/facilities/0",
    contractualTenor: null, contractualOriginationDate: "not_in_existing_input", firstScheduledDraw: { date: "2026-01-01" }, scheduledDrawToMaturityDays: 1095 });
  expect(read.retained.observationSchedule.dates.map(d => d.date)).toEqual(["2028-01-01", "2028-12-31"]);
  expect(read.retained.covenants).toMatchObject({ status: "definitions_in_configuration_only", approval: "not_established", separatePolicyRevision: "not_in_existing_input" });
  expect(read.coverageAssessment).toBe("not_performed_use_819_readback");
  retain("base-shared-readback", { manifest: f.manifest, attempt: f.attempt, receipt: f.receipt, result: f.result, artifactContent: new TextDecoder().decode(f.bytes), readback: read });
});

it("moved modeled operation start is a new configuration, without relabeling retained results or debt maturity", async () => {
  const f = await fixture(), previous = clone(f.sample.output);
  const candidate = await f.candidate(exported.cases.find(c => c.id === "moved-modeled-operation-start")!.input);
  const read = await readProjectFinanceSchedule(f.ports, f.selected, candidate);
  expect(read.retained.construction.modeledOperationStart?.date).toBe("2027-01-01");
  expect(read.comparison!.projection.construction.modeledOperationStart?.date).toBe("2028-01-01");
  expect(read.comparison!.configurationDigest).not.toBe(read.binding.configurationDigest);
  expect(read.comparison!.changedDomains).toContain("construction");
  expect(read.comparison!.changedDomains).toContain("observationSchedule");
  expect(read.comparison!.changedDomains).not.toContain("debt");
  expect(read.comparison!.status).toBe("different_configuration_retained_result_not_current");
  expect(read.comparison!.execution).toBe("not_established_by_candidate_manifest");
  expect(f.sample.output).toEqual(previous);
  retain("moved-operation-candidate", { originalManifest: f.manifest, candidate, readback: read });
});

it("the joint owner's operating-driver delay leaves modeled start, financing and observation dates fixed", async () => {
  const f = await fixture(), delayed = await fixture("driver-delay-fixed-calendar");
  const original = await readProjectFinanceSchedule(f.ports, f.selected);
  const current = await readProjectFinanceSchedule(delayed.ports, delayed.selected);
  expect(current.retained.construction.modeledOperationStart).toEqual(original.retained.construction.modeledOperationStart);
  expect(current.retained.debt).toEqual(original.retained.debt);
  expect(current.retained.observationSchedule.dates.map(d => d.date)).toEqual(original.retained.observationSchedule.dates.map(d => d.date));
  expect(current.rawComputationStatus).toBe("blocked_default_terms_required");
  expect(current.retained.observationSchedule.dates[1].observation).toBe("not_in_retained_output");
  retain("joint-driver-delay", { manifest: delayed.manifest, readback: current });
});

it("missing current covenant definition blocks only covenant interpretation/current review, preserving retained schedule facts", async () => {
  expect(exported.missingDefinitionOutcome).toEqual({ code: "INPUT_FIELDS", field: "projectFinance" });
  const f = await fixture(), candidate = await f.candidate(exported.missingDefinitionInput);
  const read = await readProjectFinanceSchedule(f.ports, f.selected, candidate);
  expect(read.retained.covenants.status).toBe("definitions_in_configuration_only");
  expect(read.comparison!.projection.covenants).toMatchObject({ status: "unavailable_missing_definition", missing: ["dscrDefinition"], approval: "not_established" });
  expect(read.comparison!.reviewStatus).toBe("blocked_covenant_definition");
  expect(read.comparison!.projection.construction.modeledOperationStart).toEqual(read.retained.construction.modeledOperationStart);
  expect(read.comparison!.projection.debt).toEqual(read.retained.debt);
  expect(read.comparison!.changedDomains).toEqual(["covenants"]);
  retain("missing-covenant-candidate", { originalManifest: f.manifest, candidate, producerRejection: exported.missingDefinitionOutcome, readback: read });
});

it("a moved-start actual producer prefix does not invent later observation or maturity coverage", async () => {
  const f = await fixture("moved-modeled-operation-start"), read = await readProjectFinanceSchedule(f.ports, f.selected);
  expect(read.rawResultStatus).toBe("blocked");
  expect(read.retained.construction.modeledOperationStart?.date).toBe("2028-01-01");
  expect(read.retained.observationSchedule.dates).toHaveLength(1);
  expect(read.retained.observationSchedule.dates[0]).toMatchObject({ date: "2028-12-31", observation: "not_in_retained_output" });
  expect(read.retained.debt.facilities[0].maturityDate).toBe("2028-12-31");
  expect(read.coverageAssessment).toBe("not_performed_use_819_readback");
  retain("moved-start-observed-prefix", { manifest: f.manifest, readback: read });
});

it("a pre-existing drawn loan without a scheduled draw has unknown origination/tenor, never a zero-day term", async () => {
  const f = await fixture(), input = clone(f.sample.input);
  input.facilities[0].openingPrincipalMinor = "80";
  input.periods.forEach((p: any) => p.debtActions.forEach((a: any) => { a.drawMinor = "0"; }));
  const candidate = await f.candidate(input), read = await readProjectFinanceSchedule(f.ports, f.selected, candidate);
  expect(read.comparison!.projection.debt.facilities[0]).toMatchObject({ contractualTenor: null, firstScheduledDraw: null, scheduledDrawToMaturityDays: null });
});

for (const key of ["cfadsDefinition", "llcrDefinition", "reservePolicy"]) it(`unsupported ${key} is scoped unavailable without promoting covenant compliance`, async () => {
  const f = await fixture(), input = clone(f.sample.input); input[key] = "unknown-policy";
  const read = await readProjectFinanceSchedule(f.ports, f.selected, await f.candidate(input));
  expect(read.comparison!.projection.covenants.status).toBe("unavailable_unsupported_definition");
  expect(read.comparison!.reviewStatus).toBe("blocked_covenant_definition");
});

for (const field of ["startDate", "phase", "maturityDate"]) it(`refuses substituted output ${field}, even with matching rehashed byte metadata`, async () => {
  const f = await fixture(), object = JSON.parse(new TextDecoder().decode(f.bytes));
  if (field === "startDate") object.output.periods[0].startDate = "2026-01-02";
  if (field === "phase") object.output.periods[0].phase = "operation";
  if (field === "maturityDate") object.output.periods[0].debt.facilities[0].maturityDate = "2029-01-01";
  const bytes = new TextEncoder().encode(canonical(object)), receipt = clone(f.receipt);
  receipt.artifact.sha256 = await bytesDigest(bytes); receipt.artifact.bytes = bytes.length;
  const ports = { ...f.ports, retrieveArtifact: async () => ({ receipt, bytes }) };
  await expect(readProjectFinanceSchedule(ports, f.selected)).rejects.toThrow(field === "maturityDate" ? "facility_terms" : "output_grid");
});

it("rejects changed manifest input rather than binding an old artifact to a new COD", async () => {
  const f = await fixture(), edited = clone(f.manifest);
  (edited.body.parameters.input as any).periods[1].phase = "construction";
  await expect(readProjectFinanceSchedule({ ...f.ports, getRun: async () => ({ manifest: edited, attempts: [f.attempt] }) }, f.selected)).rejects.toThrow("manifest_digest_mismatch");
});
it("rejects artifact-byte corruption and a receipt from another attempt", async () => {
  const f = await fixture(), bytes = clone(f.bytes); bytes[0] ^= 1;
  await expect(readProjectFinanceSchedule({ ...f.ports, retrieveArtifact: async () => ({ receipt: f.receipt, bytes }) }, f.selected)).rejects.toThrow("artifact_identity");
  const receipt = { ...f.receipt, attemptId: "other-attempt" };
  await expect(readProjectFinanceSchedule({ ...f.ports, retrieveArtifact: async () => ({ receipt, bytes: f.bytes }) }, f.selected)).rejects.toThrow("receipt_identity");
});
it("rechecks current access after artifact read and emits no readback after revocation", async () => {
  const f = await fixture(), retrieve = f.ports.retrieveArtifact;
  await expect(readProjectFinanceSchedule({ ...f.ports, retrieveArtifact: async (...args) => { const artifact = await retrieve(...args); f.revoke(); return artifact; } }, f.selected)).rejects.toThrow("not_found");
});
it("rejects a candidate from another project", async () => {
  const f = await fixture(), candidate = await f.candidate(f.sample.input, { scope: { ...scope, projectId: "foreign" } });
  await expect(readProjectFinanceSchedule(f.ports, f.selected, candidate)).rejects.toThrow("candidate_identity");
});


it("a new source/environment binding never becomes the current result solely because inputs match", async () => {
  const f = await fixture(), candidate = await f.candidate(f.sample.input, { sourceRevision: "e".repeat(40), environmentDigest: "f".repeat(64),
    engine: { ...f.manifest.body.engine, sha256: "d".repeat(64) } });
  const read = await readProjectFinanceSchedule(f.ports, f.selected, candidate);
  expect(read.comparison!.configurationDigest).toBe(read.binding.configurationDigest);
  expect(read.comparison).toMatchObject({ status: "different_execution_binding_retained_result_not_current", sourceRevision: "e".repeat(40),
    environmentDigest: "f".repeat(64), engineDigest: "d".repeat(64), reviewStatus: "blocked_candidate_engine_review", changedDomains: [] });
});
it("a transport pass cannot mask a blocked project output", async () => {
  const f = await fixture("driver-delay-fixed-calendar");
  const result = clone(f.result); result.wire.status = "passed"; result.states.computation = "passed";
  await expect(readProjectFinanceSchedule({ ...f.ports, getResult: async () => result }, f.selected)).rejects.toThrow("result_status_mapping");
});


it("every dated/definition trace points to the exact value in the bound manifest body", async () => {
  const f = await fixture(), read = await readProjectFinanceSchedule(f.ports, f.selected);
  const resolve = (path: string) => path.split("/").slice(1).reduce<any>((value, key) => value[key], f.manifest.body);
  const operation = read.retained.construction.modeledOperationStart!;
  expect(resolve(operation.sourcePath)).toBe(operation.date);
  for (const facility of read.retained.debt.facilities) {
    expect(resolve(facility.maturitySourcePath)).toBe(facility.maturityDate);
    expect(resolve(facility.firstScheduledDraw!.sourcePath)).toBe(facility.firstScheduledDraw!.date);
    expect(resolve(facility.firstScheduledDraw!.actionSourcePath)).toBe("80");
  }
  for (const definition of Object.values(read.retained.covenants.definitions)) expect(resolve(definition.sourcePath)).toEqual(definition.value);
  for (const date of read.retained.observationSchedule.dates) expect(resolve(date.sourcePath)).toBe(date.date);
});
