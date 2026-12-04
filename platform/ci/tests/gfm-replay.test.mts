import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { bytesDigest } from "../../packages/schemas/src/domain/common.ts";
import { admission, createdAt, manifestBody } from "../../packages/schemas/src/domain/fixtures.ts";
import { buildManifest, ManifestRepository } from "../../packages/schemas/src/domain/manifests.ts";
import { checkWallClockDeclaration, replayGfmExperiments, WALL_CLOCK_METRICS } from "../gfm-replay.mts";

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value, null, 2) + "\n");
const report = (residual: number, runtime: number) =>
  encode({ experimentId: "x", metrics: [{ id: "residual", value: residual }, { id: "simulation-runtime", value: runtime }] });
const PROTOCOL = new TextEncoder().encode('{"experimentId":"x"}');
const MEASUREMENT = new TextEncoder().encode("def measure(): pass\n");
const ENGINE = { id: "gefi_quant-montecarlo", sha256: "d".repeat(64), bytes: 4096, mediaType: "text/x-python" };

async function fixture(experimentId: string, original: Uint8Array) {
  const runs = new ManifestRepository();
  const manifest = await runs.admit(admission, await buildManifest({ ...manifestBody, modelVersionId: "montecarlo-1_0_0", engine: ENGINE,
    parameters: { experimentId, protocolSha256: await bytesDigest(PROTOCOL), measurement: { module: "m.py", sha256: await bytesDigest(MEASUREMENT) } } }));
  runs.attempt(admission, { id: `${experimentId}-attempt-1`, runId: experimentId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const receipt = await runs.recordOutput(admission, { id: `${experimentId}-receipt-1`, scope: manifestBody.scope, runId: experimentId,
    attemptId: `${experimentId}-attempt-1`, manifestId: manifest.manifestId, modelVersionId: "montecarlo-1_0_0",
    artifact: { id: "report", sha256: await bytesDigest(original), bytes: original.length, mediaType: "application/json" }, createdAt }, original);
  return { runs, manifest, receipt };
}

async function replay(experimentId: string, original: Uint8Array, again: Uint8Array, change: Record<string, unknown> = {}) {
  const { runs, manifest, receipt } = await fixture(experimentId, original);
  const replays = await replayGfmExperiments({
    runs, context: admission, admitted: [{ id: `${experimentId}-result-1`, experimentId, manifest, receipt }],
    inputs: () => ({ protocol: PROTOCOL, measurement: MEASUREMENT }), stored: () => original, execute: () => again,
    runner: { sourceRevision: manifestBody.sourceRevision, sourceDigest: manifestBody.sourceDigest, environmentDigest: manifestBody.environmentDigest,
      engine: () => ENGINE },
    ...change,
  });
  return { replays, runs, manifest };
}

test("replays a deterministic report exactly as a new attempt linked to the original", async () => {
  const original = report(0, 0.04);
  const { replays, runs, manifest } = await replay("GF-M38", original, report(0, 0.04));
  assert.equal(replays[0].classification, "exact_reproduction");
  assert.deepEqual([replays[0].receipt.mode, replays[0].receipt.status, replays[0].receipt.outputMatch], ["exact_replay", "passed", true]);
  assert.deepEqual(replays[0].retrieval, { artifactDigestVerified: true, sha256: await bytesDigest(original), bytes: original.length });
  // The original attempt is untouched; the replay is a child attempt of it.
  assert.deepEqual(runs.lineage(admission, manifest.manifestId).map(a => [a.id, a.parentAttemptId]),
    [["GF-M38-attempt-1", null], ["GF-M38-replay-1", "GF-M38-attempt-1"]]);
  // Any byte change in a deterministic report is a failed reproduction, never an outcome change.
  await assert.rejects(replay("GF-M38", original, report(0, 0.05)), /gfm_replay_not_reproduced:GF-M38:output_digest_mismatch/);
});

test("reruns a report with a declared wall-clock metric without claiming exact reproduction", async () => {
  const { replays, runs } = await replay("GF-M88", report(0, 0.04), report(0, 0.05));
  assert.equal(replays[0].classification, "reproduced_except_wall_clock");
  assert.deepEqual(replays[0].wallClockMetrics, ["simulation-runtime"]);
  assert.deepEqual([replays[0].receipt.mode, replays[0].receipt.status, replays[0].receipt.outputMatch, replays[0].receipt.reason],
    ["approximate_rerun", "inconclusive", null, "new_attempt_no_exact_reproduction_claim"]);
  // The rerun is a separate derived run with its own attempt; it does not continue or replace the original attempt.
  assert.equal(runs.receipt(admission, "GF-M88-replay-1-output").runId, "GF-M88-replay");
  assert.deepEqual(runs.lineage(admission, replays[0].receipt.manifestId).map(a => [a.id, a.runId, a.parentAttemptId]),
    [["GF-M88-attempt-1", "GF-M88", null], ["GF-M88-replay-1", "GF-M88-replay", null]]);
  // Any other changed value is still a failed reproduction.
  await assert.rejects(replay("GF-M88", report(0, 0.04), report(1, 0.04)), /gfm_replay_not_reproduced:GF-M88:outside_declared_wall_clock_metrics/);
});

test("rejects unavailable or corrupt stored bytes, changed inputs, another engine and denied access", async () => {
  const original = report(0, 0.04);
  await assert.rejects(replay("GF-M38", original, original, { stored: () => report(0, 0.041) }), /historical_artifact_unavailable_or_corrupt/);
  await assert.rejects(replay("GF-M38", original, original, { stored: () => undefined }), /historical_artifact_unavailable_or_corrupt/);
  await assert.rejects(replay("GF-M38", original, original,
    { inputs: () => ({ protocol: new TextEncoder().encode('{"experimentId":"y"}'), measurement: MEASUREMENT }) }), /gfm_replay_input_changed:GF-M38/);
  await assert.rejects(replay("GF-M38", original, original,
    { inputs: () => ({ protocol: PROTOCOL, measurement: new TextEncoder().encode("changed\n") }) }), /gfm_replay_input_changed:GF-M38/);
  // A producer module changed since admission cannot give an exact replay.
  await assert.rejects(replay("GF-M38", original, original, { runner: { sourceRevision: manifestBody.sourceRevision,
    sourceDigest: manifestBody.sourceDigest, environmentDigest: manifestBody.environmentDigest, engine: () => ({ ...ENGINE, sha256: "e".repeat(64) }) } }),
  /gfm_replay_not_reproduced:GF-M38:exact_engine_environment_or_determinism_unavailable/);
  await assert.rejects(replay("GF-M38", original, original, { execute: () => { throw new Error("runner crashed"); } }),
    /gfm_replay_not_reproduced:GF-M38:runner_or_output_admission_failed/);
  await assert.rejects(replay("GF-M38", original, original, { allowAccess: () => false }), /source_policy_denied/);
});

test("the wall-clock declaration equals what the registered protocols describe", () => {
  const folder = new URL("../../evaluation/gfm_protocols/", import.meta.url);
  const protocols = readdirSync(folder).filter(name => name.endsWith(".json"))
    .map(name => JSON.parse(readFileSync(new URL(name, folder), "utf8")));
  assert.equal(protocols.length, 41);
  checkWallClockDeclaration(protocols);
  assert.deepEqual(Object.keys(WALL_CLOCK_METRICS).sort(), ["GF-M88", "GF-M89"]);
  const gfm88 = protocols.find(p => p.experimentId === "GF-M88");
  const other = protocols.find(p => p.experimentId === "GF-M38");
  // A protocol describing an undeclared wall-clock metric, or a declared one turned into a criterion, is rejected.
  assert.throws(() => checkWallClockDeclaration([{ ...other, descriptiveMetrics: [...other.descriptiveMetrics,
    { metricId: "t", unit: "seconds", method: "wall-clock seconds" }] }, gfm88, protocols.find(p => p.experimentId === "GF-M89")]),
  /gfm_replay_declaration_mismatch:GF-M38/);
  assert.throws(() => checkWallClockDeclaration([{ ...gfm88, criteria: [...gfm88.criteria, { metricId: "simulation-runtime" }] }]),
    /gfm_replay_declaration_mismatch:GF-M88/);
  assert.throws(() => checkWallClockDeclaration([gfm88]), /gfm_replay_declaration_mismatch:GF-M89/);
});
