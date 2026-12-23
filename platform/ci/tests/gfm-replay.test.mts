import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { bytesDigest } from "../../packages/schemas/src/domain/common.ts";
import { admission, createdAt, manifestBody } from "../../packages/schemas/src/domain/fixtures.ts";
import { buildManifest, ManifestRepository } from "../../packages/schemas/src/domain/manifests.ts";
import { checkWallClockDeclaration, GFM_REPLAY_WALL_CLOCK_ENFORCED, replayGfmExperiments, WALL_CLOCK_METRICS, wallClockFindings } from "../gfm-replay.mts";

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

// #1228: reports whose declared wall-clock entry is not one finite, non-negative number. Raw JSON text, so that
// 1e400 reaches JSON.parse and becomes Infinity, and "no value key" is distinct from a null value.
const raw = (entries: string) => new TextEncoder().encode(`{"experimentId":"x","metrics":[{"id":"residual","value":0}${entries}]}\n`);
const INVALID: [string, Uint8Array, string][] = [
  ["negative", raw(',{"id":"simulation-runtime","value":-1}'), "value_negative"],
  ["null", raw(',{"id":"simulation-runtime","value":null}'), "value_not_a_number"],
  ["string", raw(',{"id":"simulation-runtime","value":"fast"}'), "value_not_a_number"],
  ["overflowing literal", raw(',{"id":"simulation-runtime","value":1e400}'), "value_not_finite"],
  ["no value key", raw(',{"id":"simulation-runtime"}'), "value_missing"],
  ["metric absent", raw(""), "metric_absent"],
  ["metric duplicated", raw(',{"id":"simulation-runtime","value":0.04},{"id":"simulation-runtime","value":0.04}'), "metric_duplicated"],
];

test("an invalid declared wall-clock value is refused by default, with its experiment, metric, side and reason", async () => {
  assert.equal(GFM_REPLAY_WALL_CLOCK_ENFORCED, true, "the owner approved the refusal on 22 Dec 2026 (#1228)");
  const recordOnly = { enforceWallClockValues: false };
  const valid = report(0, 0.05);
  for (const [label, invalid, reason] of INVALID) {
    const finding = (side: string) => ({ experimentId: "GF-M88", metricId: "simulation-runtime", side, reason });
    if (reason.startsWith("metric_")) {
      // An absent or duplicated entry changes the report's shape, so one side alone is already refused by the
      // existing comparison. Both sides alike pass it, and only the wall-clock check catches them.
      await assert.rejects(replay("GF-M88", valid, invalid, recordOnly), /gfm_replay_not_reproduced:GF-M88:outside_declared_wall_clock_metrics$/, label);
      const both = (await replay("GF-M88", invalid, invalid, recordOnly)).replays[0];
      assert.equal(both.classification, "reproduced_except_wall_clock", label);
      assert.deepEqual(both.wallClockFindings, [finding("stored"), finding("rerun")], label);
    } else {
      // Rerun side: the stored report is valid. Masking makes both sides compare equal, so the rerun is still
      // classified reproduced_except_wall_clock when only recording; the finding is what reports it.
      const rerun = (await replay("GF-M88", valid, invalid, recordOnly)).replays[0];
      assert.equal(rerun.classification, "reproduced_except_wall_clock", label);
      assert.deepEqual(rerun.wallClockFindings, [finding("rerun")], label);
      // Stored side: the admitted report itself carries the invalid value; the rerun is valid.
      const stored = (await replay("GF-M88", invalid, valid, recordOnly)).replays[0];
      assert.deepEqual(stored.wallClockFindings, [finding("stored")], label);
    }
    // By default each is refused, also when both sides are alike, with a reason distinct from outside_declared_wall_clock_metrics.
    await assert.rejects(replay("GF-M88", valid, invalid),
      new RegExp(`gfm_replay_not_reproduced:GF-M88:invalid_wall_clock_value:simulation-runtime:rerun:${reason}$`), label);
    await assert.rejects(replay("GF-M88", invalid, valid),
      new RegExp(`gfm_replay_not_reproduced:GF-M88:invalid_wall_clock_value:simulation-runtime:stored:${reason}$`), label);
    await assert.rejects(replay("GF-M88", invalid, invalid),
      new RegExp(`gfm_replay_not_reproduced:GF-M88:invalid_wall_clock_value:simulation-runtime:stored:${reason}$`), label);
  }
});

test("a different valid duration is still reproduced_except_wall_clock, with or without enforcement", async () => {
  for (const enforceWallClockValues of [false, true]) {
    const { replays } = await replay("GF-M88", report(0, 0.05), report(0, 0.04), { enforceWallClockValues });
    assert.equal(replays[0].classification, "reproduced_except_wall_clock");
    assert.deepEqual(replays[0].wallClockFindings, []);
  }
  // Zero is a valid measured duration; 1e300 is finite and non-negative, so no upper bound is applied (owner decision 2).
  for (const value of [0, 1e300]) assert.deepEqual(wallClockFindings("GF-M88", report(0, value), "rerun", ["simulation-runtime"]), []);
  // A deterministic report has no masked metric and therefore no finding, even with enforcement on.
  const deterministic = await replay("GF-M38", raw(',{"id":"simulation-runtime","value":-1}'), raw(',{"id":"simulation-runtime","value":-1}'),
    { enforceWallClockValues: true });
  assert.deepEqual([deterministic.replays[0].classification, deterministic.replays[0].wallClockFindings], ["exact_reproduction", []]);
});

test("existing wall-clock refusals keep their reasons when enforcement is on", async () => {
  const original = encode({ experimentId: "x", metrics: [{ id: "residual", value: 0 }, { id: "simulation-runtime", value: 0.04 }] });
  for (const changed of [
    encode({ experimentId: "x", metrics: [{ id: "residual", value: 1 }, { id: "simulation-runtime", value: 0.04 }] }),
    encode({ experimentId: "x", metrics: [{ id: "residual", value: 0 }, { id: "simulation-runtime", value: 0.04, denominator: 2 }] }),
    encode({ experimentId: "x", metrics: [{ id: "residual", value: 0 }, { id: "simulation-runtime", value: 0.04, unit: "seconds" }] }),
  ]) {
    await assert.rejects(replay("GF-M88", original, changed, { enforceWallClockValues: true }),
      /gfm_replay_not_reproduced:GF-M88:outside_declared_wall_clock_metrics$/);
  }
  await assert.rejects(replay("GF-M38", report(0, 0.04), report(0, 0.05), { enforceWallClockValues: true }),
    /gfm_replay_not_reproduced:GF-M38:output_digest_mismatch$/);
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
