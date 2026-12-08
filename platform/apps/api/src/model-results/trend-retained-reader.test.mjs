// Test-only transport fixtures for #163. Times, scope and receipt IDs below are
// synthetic adapter-test values, never historical attempt metadata or admission.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { DOMAIN_VERSION, digest } from "@gefi/schemas/domain/common";
import { evaluate } from "@gefi/schemas/domain/evidence";
import { buildManifest, ManifestRepository } from "@gefi/schemas/domain/manifests";
import { admission, manifestBody } from "@gefi/schemas/domain/fixtures";
import { discoverRegisteredStudies } from "../../../../ci/registered-studies.mts";
import { experimentCoverage } from "../../../../ci/experiment-coverage.mts";
import { checkExperimentReceipt } from "../../../web/src/lib/m8/experiment-receipt.ts";

const platform = new URL("../../../../", import.meta.url);
const load = path => readFileSync(new URL(path, platform));
const sha = raw => createHash("sha256").update(raw).digest("hex");
const protocolBytes = load("evaluation/protocols/gfm51-trend-following-v1.json");
const protocol = JSON.parse(protocolBytes);
const finalBytes = load("evaluation/results/gfm51-trend-following/final-attempt-1.json");
const retained = JSON.parse(finalBytes);
const pins = JSON.parse(load("evaluation/fixtures/gfm51-retained-artifacts-v1.json"));
const fixtureAt = "2026-12-08T00:00:00Z"; // adapter fixture only; archive execution times are absent

function discovery(reports = { "final-attempt-1.json": retained,
  "development-attempt-1.json": JSON.parse(load("evaluation/results/gfm51-trend-following/development-attempt-1.json")) }) {
  const root = mkdtempSync(join(tmpdir(), "gefi-m51-reader-"));
  try {
    mkdirSync(join(root, "protocols"));
    mkdirSync(join(root, "results/gfm51-trend-following"), { recursive: true });
    writeFileSync(join(root, "protocols/gfm51-trend-following-v1.json"), protocolBytes);
    for (const [file, value] of Object.entries(reports))
      writeFileSync(join(root, "results/gfm51-trend-following", file), JSON.stringify(value));
    return discoverRegisteredStudies({ protocols: join(root, "protocols"), results: join(root, "results") }).studies[0];
  } finally { rmSync(root, { recursive: true, force: true }); }
}

async function fixture() {
  const sourcePath = "platform/evaluation/results/gfm51-trend-following/final-attempt-1.json";
  assert.equal(sha(finalBytes), pins.files[sourcePath]);
  const manifest = await buildManifest({ ...manifestBody,
    modelDefinitionId: "model-trend-following-engine", modelVersionId: "trend-following-1_0_0",
    sourceRevision: retained.sourceRevision, sourceDigest: retained.sourceTreeSha256,
    environmentDigest: await digest("environment", retained.environment),
    engine: { id: "trend-following-1_0_0", sha256: retained.producerSha256["gefi_quant.trend_following"],
      bytes: load("services/quant-engine/gefi_quant/trend_following.py").length, mediaType: "text/x-python" },
    parameters: { testOnly: true, historicalAdmission: false, strategy: protocol.strategy,
      selection: retained.selection.chosen, baseline: protocol.engine.baseline,
      protocolSha256: retained.protocolSha256, reportedDatasetDigests: retained.datasetSha256 },
    // Empty: no admitted dataset snapshots were supplied by #803. Never invent them.
    datasets: [], ceilings: { ...manifestBody.ceilings, artifactBytes: 1048576 },
  });
  const runs = new ManifestRepository();
  await runs.admit(admission, manifest);
  const attempt = runs.attempt(admission, { id: "fixture-m51-final-1", runId: "fixture-m51-readback",
    manifestId: manifest.manifestId, parentAttemptId: null, createdAt: fixtureAt });
  const receipt = await runs.recordOutput(admission, { id: "fixture-m51-archive", scope: manifest.body.scope,
    runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    modelVersionId: manifest.body.modelVersionId, createdAt: fixtureAt,
    artifact: { id: "m51-final-archive", sha256: sha(finalBytes), bytes: finalBytes.length, mediaType: "application/json" },
  }, finalBytes);
  const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M51", version: "v1", scope: manifest.body.scope,
    manifestId: manifest.manifestId, criteria: retained.contract.criteria,
    requiredArtifactRoles: ["retained-research-report"], requiredSuite: false };
  const result = { schemaVersion: DOMAIN_VERSION, id: "fixture-m51-result", experimentId: "GF-M51", experimentVersion: "v1",
    scope: manifest.body.scope, manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: null,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: retained.sourceRevision,
      status: retained.contract.states.computation },
    environmentDigest: manifest.body.environmentDigest, dataVersions: [],
    configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest: await digest("criteria", plan.criteria),
    metrics: retained.contract.metrics, states: retained.contract.states,
    artifacts: [{ role: "retained-research-report", receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: fixtureAt, completedAt: fixtureAt,
    limitations: [...retained.contract.limitations,
      "Test-only adapter envelope: no historical execution times, authorized snapshot, durable admission or product availability asserted."],
  };
  return { bundle: { manifest, plan, result, attempt, receipts: [receipt] }, runs, receipt };
}

test("GF-M51 reader preserves nomination, costs, interval and inconclusive decision after JSON round-trip", async () => {
  const { bundle } = await fixture();
  const checked = await checkExperimentReceipt(JSON.parse(JSON.stringify(bundle)));
  // ReceiptSummary displays wire.status and states.computation, and iterates these exact metrics.
  assert.equal(checked.result.wire.status, "inconclusive");
  assert.equal(checked.result.states.computation, "inconclusive");
  assert.equal(evaluate(checked.plan, checked.result.metrics), "inconclusive");
  assert.deepEqual(checked.result.metrics, retained.contract.metrics);
  assert.deepEqual(checked.manifest.body.parameters.selection, { rule: "time_series_momentum", fastBars: 1, slowBars: 250 });
  assert.equal(checked.manifest.body.parameters.strategy.costBpsPerUnitTurnover, 5);
  assert.equal(checked.plan.criteria[0].threshold, Number.MIN_VALUE);
  assert.deepEqual(checked.result.metrics.find(m => m.id === "sharpe-difference").interval,
    [-0.16637651784937882, 0.29085863921150834]);
});

test("GF-M51 reader refuses missing receipts, wrong attempts and promoted wire status", async () => {
  const { bundle } = await fixture();
  for (const mutate of [
    b => { b.receipts = []; },
    b => { b.receipts[0].attemptId = "another-attempt"; },
    b => { b.result.wire.status = "passed"; b.result.states.computation = "passed"; },
    b => { b.result.experimentVersion = "v2"; },
    b => { b.result.metrics.find(m => m.id === "sharpe-difference").interval = [0.01, 0.3]; },
  ]) {
    const changed = structuredClone(bundle);
    mutate(changed);
    await assert.rejects(checkExperimentReceipt(changed));
  }
});

test("GF-M51 byte boundary refuses changed or size-mismatched retained report", async () => {
  const { runs, receipt } = await fixture();
  const changed = Buffer.from(finalBytes);
  changed[0] ^= 1;
  await assert.rejects(runs.recordOutput(admission, { ...receipt, id: "changed-archive" }, changed), /artifact_digest_or_size_mismatch/);
  await assert.rejects(runs.recordOutput(admission, { ...receipt, id: "truncated-archive" }, finalBytes.subarray(1)), /artifact_digest_or_size_mismatch/);
});

test("GF-M51 reader remains metadata-only: absence of all artifact metadata is not a byte-validation receipt", async () => {
  const { bundle } = await fixture();
  bundle.result.artifacts = [];
  bundle.receipts = [];
  // Existing generic reader permits an inconclusive metadata-only record. The
  // pinned Python artifact audit, not this reader, enforces this study's files.
  const record = await checkExperimentReceipt(bundle);
  assert.equal(record.result.wire.status, "inconclusive");
  assert.equal(record.receipts.length, 0);
});

test("GF-M51 shared discovery and coverage display the final decision without implying admission", () => {
  const study = discovery();
  assert.deepEqual(study.outcome, { attempt: "final-attempt-1.json", recordedStatus: "inconclusive", kind: "final" });
  assert.deepEqual(study.attempts.map(a => [a.stage, a.recordedStatus, a.contract.recomputedStatus]),
    [["development", "inconclusive", "inconclusive"], ["final", "inconclusive", "inconclusive"]]);
  const coverage = experimentCoverage({
    catalogue: JSON.parse(load("packages/schemas/src/domain/catalogue.v1.json")),
    context: admission, runs: null, evidence: null, sourceRevision: pins.sourceHead,
    referenceResultIds: [], experimentResultIds: [], protocols: {}, studies: [study],
  });
  const model = coverage.models.find(m => m.experimentId === "GF-M51");
  assert.equal(model.registeredStudies[0].outcome.recordedStatus, retained.contract.states.computation);
  assert.equal(model.registeredStudies[0].admission, "not_admitted");
  assert.equal(model.experiment, null);
  assert.equal(model.availability.effective, "unavailable");
});

test("GF-M51 missing final never displays development as final; mismatched artifacts are refused", () => {
  const development = JSON.parse(load("evaluation/results/gfm51-trend-following/development-attempt-1.json"));
  assert.equal(discovery({ "development-attempt-1.json": development }).outcome, null);
  for (const [change, code] of [
    [r => { r.protocolSha256 = "0".repeat(64); }, /study_protocol_changed/],
    [r => { r.experimentId = "GF-M52"; }, /study_identity_mismatch/],
    [r => { r.contract.states.computation = "passed"; }, /study_outcome_contradiction/],
    [r => { r.contract.criterionOutcomes["sharpe-difference"] = "passed"; }, /study_outcome_contradiction/],
  ]) {
    const changed = structuredClone(retained); change(changed);
    assert.throws(() => discovery({ "final-attempt-1.json": changed }), code);
  }
});
