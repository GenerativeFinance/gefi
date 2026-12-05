import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION } from "../service-contracts";
import { EvidenceRepository } from "./evidence";
import { ManifestRepository, buildManifest } from "./manifests";
import { admission, artifact, createdAt, manifestBody } from "./fixtures";
import { DOMAIN_VERSION, bytesDigest, digest } from "./common";

/**
 * #72/#73 adversarial admission. Every rejection names its reason, and a rejected envelope leaves no trace:
 * history, lineage and receipts are unchanged, and the honest result is still admissible afterwards.
 */
async function world() {
  const runs = new ManifestRepository();
  const evidence = new EvidenceRepository(runs);
  async function run(n: number, parameters: Record<string, unknown>) {
    const manifest = await runs.admit(admission, await buildManifest({ ...manifestBody, parameters }));
    runs.attempt(admission, { id: `attempt-${n}`, runId: `run-${n}`, manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
    const bytes = new TextEncoder().encode(`measured-output-${n}`);
    await runs.recordOutput(admission, { id: `receipt-${n}`, scope: manifestBody.scope, runId: `run-${n}`, attemptId: `attempt-${n}`, manifestId: manifest.manifestId,
      modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, sha256: await bytesDigest(bytes), bytes: bytes.length }, createdAt }, bytes);
    const plan = { schemaVersion: DOMAIN_VERSION, id: `GF-M0${n}`, version: "v1", scope: manifestBody.scope, manifestId: manifest.manifestId,
      criteria: [{ id: "criterion-1", metricId: "latency", unit: "ms", operator: "lte" as const, threshold: 10, description: "Synthetic fixture only" }],
      requiredArtifactRoles: ["metrics"], requiredSuite: true };
    const criteriaDigest = await evidence.registerPlan(admission, plan);
    const result = { schemaVersion: DOMAIN_VERSION, id: `result-${n}`, experimentId: plan.id, experimentVersion: plan.version, scope: manifestBody.scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: `run-${n}`, status: "passed", sourceRevision: manifestBody.sourceRevision },
      attemptId: `attempt-${n}`, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: manifestBody.environmentDigest, dataVersions: [],
      configurationDigest: await digest("configuration", parameters), criteriaDigest,
      metrics: [{ id: "latency", value: 5, unit: "ms", denominator: 1, interval: null }], artifacts: [{ role: "metrics", receiptId: `receipt-${n}` }],
      suite: { collected: 1, passed: 1, failed: 0, skipped: 0 }, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
      states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic adversarial fixture; not model execution."] };
    return { manifest, plan, result };
  }
  const one = await run(1, { seed: 1 });
  const two = await run(2, { seed: 2 });
  // The second run is admitted honestly, so the first run's envelope can be mixed against real neighbouring evidence.
  await evidence.ingest(admission, two.result);
  return { runs, evidence, one, two };
}

type World = Awaited<ReturnType<typeof world>>;
const clone = <T>(value: T): any => structuredClone(value);

async function rejectedWithoutTrace(w: World, candidate: unknown, reason: string | RegExp, context = admission) {
  const before = { history: w.evidence.history(admission, "GF-M01").length, lineage: w.runs.lineage(admission, w.one.manifest.manifestId).length };
  await expect(w.evidence.ingest(context, candidate)).rejects.toThrow(reason);
  expect(w.evidence.history(admission, "GF-M01")).toHaveLength(before.history);
  expect(w.runs.lineage(admission, w.one.manifest.manifestId)).toHaveLength(before.lineage);
  expect(() => w.evidence.get(admission, w.one.result.id)).toThrow("not_found");
  // Nothing the rejected envelope carried blocks the honest result.
  expect((await w.evidence.ingest(admission, w.one.result)).wire.status).toBe("passed");
}

describe("cross-run mixing", () => {
  it("refuses an artifact receipt produced by another run's attempt", async () => {
    const w = await world(); const r = clone(w.one.result); r.artifacts = [{ role: "metrics", receiptId: "receipt-2" }];
    await rejectedWithoutTrace(w, r, "artifact_lineage_mismatch");
  });
  it("refuses an envelope naming another run for this attempt", async () => {
    const w = await world(); const r = clone(w.one.result); r.wire.runId = "run-2";
    await rejectedWithoutTrace(w, r, "attempt_lineage_mismatch");
  });
  it("refuses another manifest's attempt under this manifest", async () => {
    const w = await world(); const r = clone(w.one.result); r.attemptId = "attempt-2";
    await rejectedWithoutTrace(w, r, "attempt_lineage_mismatch");
  });
  it("refuses a result that moves to another run's manifest under this plan", async () => {
    const w = await world(); const r = clone(w.one.result); r.manifestId = w.two.manifest.manifestId;
    await rejectedWithoutTrace(w, r, "stale_result_identity");
  });
  it("refuses a second result for an attempt that already has one", async () => {
    const w = await world(); const r = clone(w.two.result); r.id = "result-2-again";
    await expect(w.evidence.ingest(admission, r)).rejects.toThrow("attempt_result_exists");
    expect(w.evidence.history(admission, "GF-M02").map((x) => x.id)).toEqual(["result-2"]);
  });
});

describe("malformed envelopes", () => {
  for (const [name, mutate] of [
    ["unknown status", (r: any) => { r.wire.status = "succeeded"; }],
    ["missing wire envelope", (r: any) => { delete r.wire; }],
    ["unknown top-level field", (r: any) => { r.trusted = true; }],
    ["foreign schema version", (r: any) => { r.schemaVersion = "gefi.domain.v0"; }],
    ["non-digest manifest id", (r: any) => { r.manifestId = "manifest-1"; }],
    ["negative suite count", (r: any) => { r.suite.failed = -1; }],
    ["inconsistent suite counts", (r: any) => { r.suite.collected = 2; }],
    ["completion before start", (r: any) => { r.startedAt = "2026-12-02T00:00:00Z"; }],
    ["non-finite metric", (r: any) => { r.metrics[0].value = Number.POSITIVE_INFINITY; }],
    ["duplicate artifact role", (r: any) => { r.artifacts.push({ ...r.artifacts[0] }); }],
    ["empty limitations", (r: any) => { r.limitations = []; }],
    ["producer manifest claim", (r: any) => { r.wire.manifest = { accepted: true }; }],
  ] as const) it(`rejects ${name} before any lookup`, async () => {
    const w = await world(); const r = clone(w.one.result); mutate(r);
    await rejectedWithoutTrace(w, r, /./);
  });
  it("rejects non-object envelopes", async () => {
    const w = await world();
    for (const value of [null, "result-1", 1, [], JSON.stringify(w.one.result)]) await expect(w.evidence.ingest(admission, value)).rejects.toThrow();
    expect(w.evidence.history(admission, "GF-M01")).toHaveLength(0);
  });
});

describe("missing artifacts and substituted digests", () => {
  it("refuses a receipt that was never recorded", async () => {
    const w = await world(); const r = clone(w.one.result); r.artifacts = [{ role: "metrics", receiptId: "receipt-absent" }];
    await rejectedWithoutTrace(w, r, "not_found");
  });
  it("refuses a passed result missing the plan's required role", async () => {
    const w = await world(); const r = clone(w.one.result); r.artifacts = [{ role: "log", receiptId: "receipt-1" }];
    await rejectedWithoutTrace(w, r, "required_artifact_missing");
  });
  for (const [name, mutate] of [
    ["environment digest", (r: any, w: World) => { r.environmentDigest = "e".repeat(64); }],
    ["configuration digest of another run", async (r: any) => { r.configurationDigest = await digest("configuration", { seed: 2 }); }],
    ["criteria digest", (r: any) => { r.criteriaDigest = "f".repeat(64); }],
    ["data snapshot list", (r: any) => { r.dataVersions = ["snapshot-substituted"]; }],
  ] as const) it(`refuses a substituted ${name}`, async () => {
    const w = await world(); const r = clone(w.one.result); await mutate(r, w);
    await rejectedWithoutTrace(w, r, "stale_result_identity");
  });
  it("refuses output bytes that do not match the receipt digest and keeps the receipt unrecorded", async () => {
    const w = await world();
    w.runs.attempt(admission, { id: "attempt-1b", runId: "run-1", manifestId: w.one.manifest.manifestId, parentAttemptId: "attempt-1", createdAt });
    const honest = new TextEncoder().encode("honest");
    const receipt = { id: "receipt-1b", scope: manifestBody.scope, runId: "run-1", attemptId: "attempt-1b", manifestId: w.one.manifest.manifestId,
      modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, sha256: await bytesDigest(honest), bytes: honest.length }, createdAt };
    await expect(w.runs.recordOutput(admission, receipt, new TextEncoder().encode("forged"))).rejects.toThrow();
    expect(() => w.runs.receipt(admission, "receipt-1b")).toThrow("not_found");
  });
  it("exports the digest bound to the receipt, not one the envelope could carry", async () => {
    const w = await world(); await w.evidence.ingest(admission, w.one.result);
    const publisher = { ...admission, permissions: [...admission.permissions, "evidence:publish"] };
    const exported = w.evidence.export(publisher, "result-1", () => true) as { artifacts: { sha256: string }[] };
    expect(exported.artifacts).toEqual([{ role: "metrics", sha256: await bytesDigest(new TextEncoder().encode("measured-output-1")) }]);
  });
});

describe("stale versions", () => {
  it("refuses an unregistered experiment version", async () => {
    const w = await world(); const r = clone(w.one.result); r.experimentVersion = "v0";
    await rejectedWithoutTrace(w, r, "not_found");
  });
  it("refuses a result scored against superseded criteria under a newer plan version", async () => {
    const w = await world();
    await w.evidence.registerPlan(admission, { ...w.one.plan, version: "v2", criteria: [{ ...w.one.plan.criteria[0], threshold: 4 }] });
    const r = clone(w.one.result); r.experimentVersion = "v2";
    await rejectedWithoutTrace(w, r, "stale_result_identity");
  });
  it("refuses a stale source revision", async () => {
    const w = await world(); const r = clone(w.one.result); r.wire.sourceRevision = "b".repeat(40);
    await rejectedWithoutTrace(w, r, "stale_result_identity");
  });
  it("refuses re-registering a plan version with different criteria", async () => {
    const w = await world();
    await expect(w.evidence.registerPlan(admission, { ...w.one.plan, criteria: [{ ...w.one.plan.criteria[0], threshold: 100 }] })).rejects.toThrow("plan_version_exists");
  });
});

describe("unauthorized access", () => {
  for (const [name, context] of [
    ["another tenant", { ...admission, tenantId: "tenant-b" }],
    ["a project outside the admission", { ...admission, projectIds: ["project-b"] }],
    ["a read-only subject", { ...admission, permissions: admission.permissions.filter((p) => p !== "evidence:write") }],
    ["an anonymous subject", { ...admission, subjectId: "" }],
  ] as const) it(`refuses ingestion by ${name} without revealing whether the plan exists`, async () => {
    const w = await world();
    await rejectedWithoutTrace(w, clone(w.one.result), /^not_found$/, context);
  });
  it("hides admitted evidence and receipts from other tenants and from subjects without read permission", async () => {
    const w = await world();
    expect(() => w.evidence.get({ ...admission, tenantId: "tenant-b" }, "result-2")).toThrow("not_found");
    expect(() => w.evidence.get({ ...admission, permissions: ["evidence:write"] }, "result-2")).toThrow("not_found");
    expect(w.evidence.history({ ...admission, projectIds: ["project-b"] }, "GF-M02")).toEqual([]);
    expect(() => w.runs.receipt({ ...admission, tenantId: "tenant-b" }, "receipt-2")).toThrow("not_found");
    expect(() => w.evidence.export(admission, "result-2", () => true)).toThrow("not_found");
  });
});

describe("tenant-scoped identifiers", () => {
  // The durable tables key attempts, receipts, plans and results by organization. The reference repositories must
  // agree: a second tenant may reuse every identifier, and nothing it does reveals or reserves the first tenant's.
  it("admits the same manifest, attempt, receipt, plan, result and replay identifiers in two tenants independently", async () => {
    const { ReplayRepository } = await import("./replay");
    const runs = new ManifestRepository(); const evidence = new EvidenceRepository(runs); const replay = new ReplayRepository(runs, () => true);
    const tenantB = { ...admission, tenantId: "tenant-b" };
    const admitted: Record<string, unknown> = {};
    for (const [context, tenantId] of [[admission, admission.tenantId], [tenantB, "tenant-b"]] as const) {
      const scope = { ...manifestBody.scope, tenantId };
      const manifest = await runs.admit(context, await buildManifest({ ...manifestBody, scope }));
      runs.attempt(context, { id: "attempt-1", runId: "run-1", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
      const bytes = new TextEncoder().encode(`output-${tenantId}`);
      await runs.recordOutput(context, { id: "receipt-1", scope, runId: "run-1", attemptId: "attempt-1", manifestId: manifest.manifestId,
        modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, sha256: await bytesDigest(bytes), bytes: bytes.length }, createdAt }, bytes);
      const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M01", version: "v1", scope, manifestId: manifest.manifestId,
        criteria: [{ id: "criterion-1", metricId: "latency", unit: "ms", operator: "lte" as const, threshold: 10, description: "Synthetic fixture only" }],
        requiredArtifactRoles: ["metrics"], requiredSuite: true };
      const criteriaDigest = await evidence.registerPlan(context, plan);
      const result = await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id: "result-1", experimentId: "GF-M01", experimentVersion: "v1", scope,
        wire: { schemaVersion: CONTRACT_VERSION, runId: "run-1", status: "passed", sourceRevision: manifestBody.sourceRevision },
        attemptId: "attempt-1", parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: manifestBody.environmentDigest, dataVersions: [],
        configurationDigest: await digest("configuration", manifestBody.parameters), criteriaDigest,
        metrics: [{ id: "latency", value: 5, unit: "ms", denominator: 1, interval: null }], artifacts: [{ role: "metrics", receiptId: "receipt-1" }],
        suite: { collected: 1, passed: 1, failed: 0, skipped: 0 }, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
        states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic tenant-isolation fixture."] });
      await replay.bind(context, "receipt-1", bytes, new Uint8Array(), { providerId: "synthetic", providerVersion: "v1", featureSnapshotDigest: null });
      const rerun = await replay.rerun(context, { mode: "exact_replay", receiptId: "receipt-1", runnerId: "absent", newAttemptId: "replay-1", derivedRunId: "derived-1", now: createdAt },
        bytes, new Uint8Array());
      admitted[tenantId] = { result: result.scope.tenantId, rerun: rerun.reason };
    }
    expect(admitted).toEqual({ "tenant-a": { result: "tenant-a", rerun: "backend_or_original_binding_unavailable" },
      "tenant-b": { result: "tenant-b", rerun: "backend_or_original_binding_unavailable" } });
    for (const [context, tenantId] of [[admission, "tenant-a"], [tenantB, "tenant-b"]] as const) {
      expect(evidence.get(context, "result-1").scope.tenantId).toBe(tenantId);
      expect(runs.receipt(context, "receipt-1").scope.tenantId).toBe(tenantId);
      expect(evidence.history(context, "GF-M01").map((r) => r.scope.tenantId)).toEqual([tenantId]);
      expect(replay.history(context, "receipt-1")).toHaveLength(1);
      const publisher = { ...context, permissions: [...context.permissions, "evidence:publish"] };
      expect((evidence.export(publisher, "result-1", () => true) as { artifacts: { sha256: string }[] }).artifacts[0].sha256)
        .toBe(await bytesDigest(new TextEncoder().encode(`output-${tenantId}`)));
    }
  });
});
