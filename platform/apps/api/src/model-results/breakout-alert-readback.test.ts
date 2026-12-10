import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { BREAKOUT_ALERT_ROLE, BREAKOUT_PRODUCER_SHA256, readBreakoutAlert, type BreakoutAlertReadPorts } from "./breakout-alert-readback.js";

type Sample = { id: string; input: Record<string, any>; decisions: any[]; artifact: Record<string, any> };
let exported: { cases: Sample[]; fixtureSha256: string }, startedAt: string, completedAt: string;
let execution: Record<string, string>;
const root = new URL("../../../../", import.meta.url);
const producer = readFileSync(new URL("services/quant-engine/gefi_quant/breakout.py", root));
beforeAll(() => {
  startedAt = new Date().toISOString();
  const raw = JSON.parse(execFileSync(process.env.TEST_BREAKOUT_PYTHON ?? "python3", ["-B",
    new URL("evaluation/gfm53_alert_records.py", root).pathname], {
    encoding: "utf8", timeout: 15000, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, PYTHONPATH: new URL("services/quant-engine", root).pathname },
  }));
  exported = raw.result; execution = raw.execution;
  completedAt = new Date().toISOString();
});
const scope = { tenantId: "synthetic-breakout-tenant", projectId: "synthetic-breakout-project" };
const admission: Admission = { subjectId: "synthetic-research-reader", tenantId: scope.tenantId,
  projectIds: [scope.projectId], permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const hash = (v: unknown) => bytesDigest(new TextEncoder().encode(canonical(v)));

/** Actual shared validators and byte-verified receipts, using synthetic memory
 * repositories. Not a durable admission, human decision issuer or activation. */
async function admitted(mutate?: (s: Sample) => void) {
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
  const plans = new Map<string, { plan: ExperimentPlan; criteriaDigest: string }>();
  const fixtures = new Map<string, any>();
  let access = admission;
  expect(await bytesDigest(producer)).toBe(BREAKOUT_PRODUCER_SHA256);
  for (const original of exported.cases) {
    const s = clone(original); mutate?.(s);
    const a = s.artifact;
    const params = { scope: a.scope, input: s.input, context: a.context, policy: a.policy, calendar: a.calendar, decisions: s.decisions };
    const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: "model-breakout-signal-engine", modelVersionId: "breakout-1_0_0",
      sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      sourceDigest: BREAKOUT_PRODUCER_SHA256, environmentDigest: await digest("environment", {
        node: process.version, python: execution.python, platform: execution.platform, method: "public-synthetic-readback" }),
      engine: { id: "breakout-reference", sha256: BREAKOUT_PRODUCER_SHA256, bytes: producer.length, mediaType: "text/x-python" },
      datasets: [], transforms: [], numericalSemanticsId: "gfm53-alert-records-v1", parameters: params,
      policies: [await hash(a.policy)], requestedAssurance: "none",
      ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: 15, artifactBytes: 1048576, gpuCount: 0, spendingMicros: "0" } });
    await runs.admit(admission, clone(manifest));
    const attempt = { id: a.evaluation.attemptId, runId: a.evaluation.runId, parentAttemptId: a.evaluation.parentAttemptId,
      manifestId: manifest.manifestId, createdAt: startedAt };
    runs.attempt(admission, clone(attempt));
    const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, output: a }));
    const receipt: OutputReceipt = { id: "alert-receipt-" + s.id, scope, runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, createdAt: completedAt,
      artifact: { id: "alert-artifact-" + s.id, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" } };
    await runs.recordOutput(admission, clone(receipt), bytes);
    if (!plans.has(manifest.manifestId)) {
      const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: "alert-readback-" + s.id, version: "v1", scope,
        manifestId: manifest.manifestId, criteria: [{ id: "artifact-present", metricId: "artifact-present", unit: "artifacts", operator: "eq", threshold: 1,
          description: "Output readback transport only; model-specific event evidence is separately checked by the consumer." }],
        requiredArtifactRoles: [BREAKOUT_ALERT_ROLE], requiredSuite: false };
      plans.set(manifest.manifestId, { plan, criteriaDigest: await evidence.registerPlan(admission, plan) });
    }
    const { plan, criteriaDigest } = plans.get(manifest.manifestId)!;
    const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: "alert-result-" + s.id, experimentId: plan.id, experimentVersion: plan.version,
      scope, manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: attempt.parentAttemptId,
      wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: manifest.body.sourceRevision },
      environmentDigest: manifest.body.environmentDigest, configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest, dataVersions: [],
      metrics: [{ id: "artifact-present", value: 1, unit: "artifacts", denominator: 1, interval: null }],
      artifacts: [{ role: BREAKOUT_ALERT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
      startedAt, completedAt, states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Synthetic in-memory consumer attempt; artifact-present pass is not human approval, GF-M53 statistical acceptance or permission to execute."] };
    await evidence.ingest(admission, clone(result));
    const ports: BreakoutAlertReadPorts = {
      getResult: async (requested, id) => { authorize(access, requested, "evidence:read"); return evidence.get(access, id); },
      getRun: async (requested, id) => {
        authorize(access, requested, "runs:read"); if (id !== attempt.runId) throw new Error("not_found");
        return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) };
      },
      retrieveArtifact: async (requested, id, role) => {
        authorize(access, requested, "evidence:read");
        const ref = evidence.get(access, id).artifacts.find(r => r.role === role); if (!ref) throw new Error("not_found");
        return { receipt: runs.receipt(access, ref.receiptId), bytes };
      },
    };
    fixtures.set(s.id, { sample: s, manifest, attempt, bytes, receipt, result, ports,
      selection: { scope, resultId: result.id, recordId: a.records[0].recordId } });
  }
  return { fixtures, runs, evidence, revoke: () => { access = { ...admission, permissions: [] }; } };
}

it("round-trips all six evaluations and each accepted/dismissed record through shared result readback", async () => {
  const f = await admitted();
  for (const row of f.fixtures.values()) {
    const reads = [];
    for (const record of row.sample.artifact.records) {
      const read = await readBreakoutAlert(row.ports, { ...row.selection, recordId: record.recordId });
      expect(read.alert).toEqual(record); expect(read.artifactSha256).toBe(await bytesDigest(row.bytes));
      expect(read.modelVersion).toBe("breakout-1.0.0"); reads.push(read);
    }
    if (process.env.TEST_BREAKOUT_EVIDENCE_DIR) {
      mkdirSync(process.env.TEST_BREAKOUT_EVIDENCE_DIR, { recursive: true });
      writeFileSync(join(process.env.TEST_BREAKOUT_EVIDENCE_DIR, row.sample.id + ".json"), JSON.stringify({
        manifest: row.manifest, attempt: row.attempt, result: row.result, receipt: row.receipt,
        artifactContent: new TextDecoder().decode(row.bytes), readbacks: reads }, null, 2) + "\n", { flag: "wx" });
    }
  }
});
it("retains the first identity after a real shared retry and a corrected-input run", async () => {
  const f = await admitted(), first = f.fixtures.get("first"), second = f.fixtures.get("second"), corrected = f.fixtures.get("corrected");
  const old = await readBreakoutAlert(first.ports, first.selection);
  const retry = await readBreakoutAlert(second.ports, second.selection), correction = await readBreakoutAlert(corrected.ports, corrected.selection);
  expect(retry.manifestId).toBe(old.manifestId); expect(retry.parentAttemptId).toBe(old.attemptId);
  expect(retry.alert.recordId).not.toBe(old.alert.recordId); expect(retry.alert.occurrenceKey).toBe(old.alert.occurrenceKey);
  expect(correction.manifestId).not.toBe(old.manifestId); expect(correction.alert.levelPrice).toBe("10.700000000000");
  expect(correction.sourceSha256).not.toBe(old.sourceSha256); expect(correction.parentAttemptId).toBeNull();
  expect(await readBreakoutAlert(first.ports, first.selection)).toEqual(old);
  expect(f.evidence.history(admission, "alert-readback-first")).toHaveLength(2);
  await expect(f.evidence.ingest(admission, first.result)).rejects.toThrow("attempt_result_exists");
  expect(f.runs.receipt(admission, first.receipt.id)).toEqual(first.receipt);
});
it("preserves independent prior-only levels, observation and confirmation dates", async () => {
  const { fixtures } = await admitted(), first = fixtures.get("first");
  const read = await readBreakoutAlert(first.ports, first.selection);
  expect(read.alert).toMatchObject({ levelPrice: "10.600000000000", closePrice: "10.800000000000",
    eventDate: "2027-02-04", stateObservedAt: "2027-02-06", disposition: "accepted" });
  expect(read.alert.priorBars.map(b => b.date)).toEqual(["2027-02-01", "2027-02-02", "2027-02-03"]);
});
it("exposes expiry, pending and gaps separately without inventing confirmation", async () => {
  const { fixtures } = await admitted();
  const expired = fixtures.get("expired"), gap = fixtures.get("gap"), pending = fixtures.get("pending");
  expect((await readBreakoutAlert(expired.ports, expired.selection)).alert).toMatchObject({ availability: "expired", signalState: "confirmed", expiresAt: "2027-02-08" });
  expect((await readBreakoutAlert(gap.ports, gap.selection)).alert).toMatchObject({ availability: "data_gap", missingSessions: ["2027-02-05"] });
  expect((await readBreakoutAlert(pending.ports, pending.selection)).alert).toMatchObject({ availability: "pending", stateObservedAt: null });
});
it("refuses rehashed record substitutions and premature confirmation claims", async () => {
  for (const mutate of [(a: any) => { a.records[0].levelPrice = "10.800000000000"; },
    (a: any) => { a.records[0].stateObservedAt = "2027-02-04"; },
    (a: any) => { a.records[0].priorBars[0].high = "999"; },
    (a: any) => { a.records[0].disposition = "dismissed"; }]) {
    const { fixtures } = await admitted(s => { if (s.id === "first") mutate(s.artifact); });
    const row = fixtures.get("first");
    await expect(readBreakoutAlert(row.ports, row.selection)).rejects.toThrow("record_evidence");
  }
});
it("refuses a fully rehashed native event with an invented pre-event level", async () => {
  const { fixtures } = await admitted(s => { if (s.id === "first") s.artifact.producerOutput.events[0].levelPrice = "10.800000000000"; });
  const row = fixtures.get("first");
  // A transport-correct artifact alone is not sufficient model evidence.
  await expect(readBreakoutAlert(row.ports, row.selection)).rejects.toThrow("source_binding");
  const s = clone(row.sample); s.artifact.outputSha256 = await hash(s.artifact.producerOutput);
  const g = await admitted(v => { if (v.id === "first") v.artifact = s.artifact; }), forged = g.fixtures.get("first");
  await expect(readBreakoutAlert(forged.ports, forged.selection)).rejects.toThrow("native_event_evidence");
});
it("rejects acceptance of expired, gap and pending records even with newly admitted bytes", async () => {
  const { fixtures } = await admitted(s => { if (["expired", "gap", "pending"].includes(s.id)) {
    s.decisions[0].disposition = "accepted"; s.artifact.records[0].disposition = "accepted";
  } });
  for (const id of ["expired", "gap", "pending"]) {
    const row = fixtures.get(id); await expect(readBreakoutAlert(row.ports, row.selection)).rejects.toThrow("acceptance_unavailable");
  }
});
it("rejects missing provenance and mismatched producer/configuration versions", async () => {
  for (const mutate of [(s: Sample) => { delete s.artifact.context.sourceVersion; },
    (s: Sample) => { s.artifact.producerOutput.modelVersion = "breakout-2.0.0"; },
    (s: Sample) => { s.artifact.configurationSha256 = "0".repeat(64); }]) {
    const { fixtures } = await admitted(s => { if (s.id === "first" || s.id === "second") mutate(s); });
    const row = fixtures.get("first"); await expect(readBreakoutAlert(row.ports, row.selection)).rejects.toThrow();
  }
});
it("refuses wrong selected result/record and delayed responses for another evaluation", async () => {
  const { fixtures } = await admitted(), first = fixtures.get("first"), second = fixtures.get("second");
  await expect(readBreakoutAlert(first.ports, { ...first.selection, recordId: second.selection.recordId })).rejects.toThrow("selection_mismatch");
  await expect(readBreakoutAlert({ ...second.ports, getResult: async () => first.result }, second.selection)).rejects.toThrow("result_identity");
});
it("refuses damaged bytes and mismatched receipt/run identities", async () => {
  const { fixtures } = await admitted(), row = fixtures.get("first");
  for (const patch of [{ bytes: new TextEncoder().encode("{}") }, { receipt: { ...row.receipt, modelVersionId: "wrong" } },
    { receipt: { ...row.receipt, runId: "other-run" } }]) {
    const ports = { ...row.ports, retrieveArtifact: async () => ({ receipt: row.receipt, bytes: row.bytes, ...patch }) };
    await expect(readBreakoutAlert(ports, row.selection)).rejects.toThrow();
  }
});
it("enforces project access including revocation during the artifact read", async () => {
  const f = await admitted(), row = f.fixtures.get("first");
  await expect(readBreakoutAlert(row.ports, { ...row.selection, scope: { ...scope, projectId: "other-project" } })).rejects.toThrow("not_found");
  const ports = { ...row.ports, retrieveArtifact: async (...args: Parameters<BreakoutAlertReadPorts["retrieveArtifact"]>) => {
    const result = await row.ports.retrieveArtifact(...args); f.revoke(); return result;
  } };
  await expect(readBreakoutAlert(ports, row.selection)).rejects.toThrow("not_found");
});
