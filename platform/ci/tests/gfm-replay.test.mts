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
const COMMON = new TextEncoder().encode("def computed(): pass\n");
const CURVE = { module: "gefi_quant.black_variance_curve", sha256: "c".repeat(64) };

async function fixture(experimentId: string, original: Uint8Array) {
  const runs = new ManifestRepository();
  const manifest = await runs.admit(admission, await buildManifest({ ...manifestBody, modelVersionId: "montecarlo-1_0_0", engine: ENGINE,
    parameters: { experimentId, protocolSha256: await bytesDigest(PROTOCOL),
      measurement: { module: "m.py", sha256: await bytesDigest(MEASUREMENT), dependencies: [{ module: "common.py", sha256: await bytesDigest(COMMON) }] },
      producer: { module: "gefi_quant.montecarlo", additional: [{ ...CURVE, study: "curve", version: "curve-1.0.0" }] } } }));
  runs.attempt(admission, { id: `${experimentId}-attempt-1`, runId: experimentId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const receipt = await runs.recordOutput(admission, { id: `${experimentId}-receipt-1`, scope: manifestBody.scope, runId: experimentId,
    attemptId: `${experimentId}-attempt-1`, manifestId: manifest.manifestId, modelVersionId: "montecarlo-1_0_0",
    artifact: { id: "report", sha256: await bytesDigest(original), bytes: original.length, mediaType: "application/json" }, createdAt }, original);
  return { runs, manifest, receipt };
}

/** The runner's self-measured identity; each test changes one field. */
const RUNNER = { sourceRevision: manifestBody.sourceRevision, sourceDigest: manifestBody.sourceDigest, environmentDigest: manifestBody.environmentDigest,
  engine: ENGINE, modelVersionId: "montecarlo-1_0_0", additional: [CURVE] };
const INPUTS = { protocol: PROTOCOL, measurement: MEASUREMENT, dependencies: [{ module: "common.py", bytes: COMMON }] };

async function replay(experimentId: string, original: Uint8Array, again: Uint8Array, change: Record<string, unknown> = {}) {
  const { runs, manifest, receipt } = await fixture(experimentId, original);
  const replays = await replayGfmExperiments({
    runs, context: admission, admitted: [{ id: `${experimentId}-result-1`, experimentId, manifest, receipt }],
    inputs: () => INPUTS, stored: () => original, execute: () => again, runner: async () => RUNNER,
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
  // Inputs read again must equal the frozen ones: protocol, measurement module and every evaluation file it imports.
  for (const inputs of [{ ...INPUTS, protocol: new TextEncoder().encode('{"experimentId":"y"}') }, { ...INPUTS, measurement: new TextEncoder().encode("changed\n") },
    { ...INPUTS, dependencies: [{ module: "common.py", bytes: new TextEncoder().encode("def computed(): return 1\n") }] }, { ...INPUTS, dependencies: [] }]) {
    await assert.rejects(replay("GF-M38", original, original, { inputs: () => inputs }), /gfm_replay_input_changed:GF-M38/);
  }
  // The runner's own identity must be the admitted one, in both modes; an approximate rerun is not a way around it.
  for (const experimentId of ["GF-M38", "GF-M88"]) {
    for (const [field, value, reason] of [["engine", { ...ENGINE, sha256: "e".repeat(64) }, "engine"], ["modelVersionId", "montecarlo-1_1_0", "model_version"],
      ["additional", [{ ...CURVE, sha256: "e".repeat(64) }], "additional_producer"], ["additional", [], "additional_producer"],
      ["environmentDigest", "e".repeat(64), "environment"], ["sourceRevision", "e".repeat(40), "source"], ["sourceDigest", "e".repeat(64), "source"]] as const) {
      await assert.rejects(replay(experimentId, original, original, { runner: async () => ({ ...RUNNER, [field]: value }) }),
        new RegExp(`gfm_replay_identity_changed:${experimentId}:${reason}$`));
    }
  }
  await assert.rejects(replay("GF-M38", original, original, { execute: () => { throw new Error("runner crashed"); } }),
    /gfm_replay_not_reproduced:GF-M38:runner_or_output_admission_failed/);
  await assert.rejects(replay("GF-M38", original, original, { allowAccess: () => false }), /source_policy_denied/);
});

test("the wall-clock declaration equals what the registered protocols describe", () => {
  const folder = new URL("../../evaluation/gfm_protocols/", import.meta.url);
  const protocols = readdirSync(folder).filter(name => name.endsWith(".json"))
    .map(name => JSON.parse(readFileSync(new URL(name, folder), "utf8")));
  assert.equal(protocols.length, 47);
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
