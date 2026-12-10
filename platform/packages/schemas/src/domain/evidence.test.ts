import { expect, it } from "vitest";
import { CONTRACT_VERSION } from "../service-contracts";
import { Criterion, EvidenceRepository, ExperimentPlan, ExperimentResult, evaluate } from "./evidence";
import { ManifestRepository, buildManifest } from "./manifests";
import { admission, artifact, createdAt, manifestBody } from "./fixtures";
import { DOMAIN_VERSION, bytesDigest, digest } from "./common";
import example from "../../../../domain/examples/experiment-evidence.v1.json";
import runExample from "../../../../domain/examples/run-manifest.v1.json";

async function setup() {
  const runs = new ManifestRepository();
  const manifest = await runs.admit(admission, await buildManifest(manifestBody));
  runs.attempt(admission, { id: "attempt-1", runId: "run-1", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const bytes = new TextEncoder().encode("measured-output");
  await runs.recordOutput(admission, { id: "receipt-1", scope: manifestBody.scope, runId: "run-1", attemptId: "attempt-1", manifestId: manifest.manifestId, modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, sha256: await bytesDigest(bytes), bytes: bytes.length }, createdAt }, bytes);
  const repository = new EvidenceRepository(runs);
  const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M01", version: "v1", scope: manifestBody.scope, manifestId: manifest.manifestId, criteria: [{ id: "criterion-1", metricId: "latency", unit: "ms", operator: "lte", threshold: 10, description: "Synthetic fixture only" }], requiredArtifactRoles: ["metrics"], requiredSuite: true };
  const criteriaDigest = await repository.registerPlan(admission, plan);
  const result = { schemaVersion: DOMAIN_VERSION, id: "result-1", experimentId: plan.id, experimentVersion: plan.version, scope: manifestBody.scope,
    wire: { schemaVersion: CONTRACT_VERSION, runId: "run-1", status: "passed", sourceRevision: manifestBody.sourceRevision },
    attemptId: "attempt-1", parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: manifestBody.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", manifestBody.parameters), criteriaDigest,
    metrics: [{ id: "latency", value: 5, unit: "ms", denominator: 1, interval: null }], artifacts: [{ role: "metrics", receiptId: "receipt-1" }], suite: { collected: 1, passed: 1, failed: 0, skipped: 0 }, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic integration test; not GF-M01 model execution."] };
  return { repository, runs, result, manifest };
}
it("ingests actual receipt-bound observations and exports a deliberate authorized bundle", async () => {
  const { repository, result } = await setup();
  await repository.ingest(admission, result);
  const publisher = { ...admission, permissions: [...admission.permissions, "evidence:publish"] };
  expect(() => repository.export(publisher, result.id, () => false)).toThrow("publication_policy_denied");
  expect(() => repository.export(publisher, result.id, () => "approved" as unknown as boolean)).toThrow("publication_policy_denied");
  const bundle = JSON.stringify(repository.export(publisher, result.id, () => true));
  expect(bundle).toContain("latency"); expect(bundle).not.toContain("proofUri"); expect(bundle).not.toContain("processExitCode");
  expect(() => repository.get({ ...admission, tenantId: "tenant-b" }, result.id)).toThrow("not_found");
  await expect(repository.ingest(admission, result)).rejects.toThrow("attempt_result_exists");
});
for (const [name, mutate] of [
  ["missing required artifact", (r: any) => { r.artifacts = []; }],
  ["zero collected tests", (r: any) => { r.suite = { collected: 0, passed: 0, failed: 0, skipped: 0 }; }],
  ["missing observation", (r: any) => { r.metrics[0].value = null; }],
  ["stale source", (r: any) => { r.wire.sourceRevision = "b".repeat(40); }],
  ["changed criteria", (r: any) => { r.criteriaDigest = "f".repeat(64); }],
  ["wrong artifact lineage", (r: any) => { r.artifacts[0].receiptId = "missing"; }],
  ["producer proof success", (r: any) => { r.states.proof = "passed"; }],
  ["contradictory outcome", (r: any) => { r.metrics[0].value = 20; }],
  ["overlapping uncertainty", (r: any) => { r.metrics[0].interval = [0, 20]; }],
  ["unapproved review", (r: any) => { r.states.review = "approved"; }],
] as const) it(`rejects ${name}`, async () => {
  const { repository, result } = await setup(); const candidate = structuredClone(result); mutate(candidate);
  await expect(repository.ingest(admission, candidate)).rejects.toThrow();
});
it("preserves failed attempts when an inconclusive retry arrives", async () => {
  const { repository, runs, result, manifest } = await setup();
  const failed = structuredClone(result); failed.wire.status = "failed"; failed.metrics[0].value = 20;
  await repository.ingest(admission, failed);
  runs.attempt(admission, { id: "attempt-2", runId: "run-1", manifestId: manifest.manifestId, parentAttemptId: "attempt-1", createdAt });
  const retry = { ...result, id: "result-2", attemptId: "attempt-2", parentAttemptId: "attempt-1", wire: { ...result.wire, status: "inconclusive" }, metrics: [{ ...result.metrics[0], value: null }], artifacts: [], suite: null };
  await repository.ingest(admission, retry);
  expect(repository.history(admission, "GF-M01").map((r) => r.wire.status)).toEqual(["failed", "inconclusive"]);
});
it("does not treat expected values as not_run observations", async () => {
  const { result } = await setup();
  expect(ExperimentResult.safeParse({ ...result, wire: { ...result.wire, status: "not_run" } }).success).toBe(false);
});

it("round-trips the unexecuted v1 consumer example through admission", async () => {
  const runs = new ManifestRepository();
  await runs.admit(admission, runExample.manifest);
  const repository = new EvidenceRepository(runs);
  await repository.registerPlan(admission, example.plan);
  expect(await repository.ingest(admission, example.result)).toEqual(example.result);
});

it("states the registered strict interval rules exactly with lt/gt, leaving the inclusive operators unchanged", () => {
  const outcome = (operator: string, interval: [number, number] | null, value = interval ? interval[0] : 0) => evaluate(
    { criteria: [Criterion.parse({ id: "c", metricId: "m", unit: "u", operator, threshold: 0, description: "boundary" })] } as ExperimentPlan,
    [{ id: "m", value, unit: "u", denominator: null, interval }]);
  // Registered interval_below_zero: passed if upper < 0, failed if lower > 0, otherwise inconclusive (#633).
  const below = (interval: [number, number]) => interval[1] < 0 ? "passed" : interval[0] > 0 ? "failed" : "inconclusive";
  const above = (interval: [number, number]) => interval[0] > 0 ? "passed" : interval[1] < 0 ? "failed" : "inconclusive";
  const cases: [number, number][] = [[-0.2, -0.1], [-0.2, 0], [-0.2, 0.1], [0, 0], [0, 0.1], [0.1, 0.2], [-Number.MIN_VALUE, 0], [0, Number.MIN_VALUE]];
  for (const interval of cases) {
    expect([interval, outcome("lt", interval)]).toEqual([interval, below(interval)]);
    expect([interval, outcome("gt", interval)]).toEqual([interval, above(interval)]);
  }
  // The boundary #633 found: the inclusive projection passes [-0.2, 0]; the strict rule does not.
  expect([outcome("lte", [-0.2, 0]), outcome("lt", [-0.2, 0])]).toEqual(["passed", "inconclusive"]);
  expect([outcome("gte", [0, 0.1]), outcome("gt", [0, 0.1])]).toEqual(["passed", "inconclusive"]);
  // A point value at the threshold reaches it, so a strict criterion stays inconclusive there.
  expect([outcome("lt", null, 0), outcome("gt", null, 0), outcome("lt", null, -1), outcome("gt", null, -1)]).toEqual(["inconclusive", "inconclusive", "passed", "failed"]);
  // Inclusive operators keep their meaning.
  expect([outcome("lte", [-0.2, 0]), outcome("lte", [0.1, 0.2]), outcome("gte", [-0.2, -0.1]), outcome("eq", [0, 0])]).toEqual(["passed", "failed", "failed", "passed"]);
  expect(() => Criterion.parse({ id: "c", metricId: "m", unit: "u", operator: "lt-or-eq", threshold: 0, description: "x" })).toThrow();
});
