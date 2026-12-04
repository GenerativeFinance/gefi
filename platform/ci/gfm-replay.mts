import { bytesDigest, canonical, immutable, type Admission } from "../packages/schemas/src/domain/common.ts";
import type { ManifestRepository, OutputReceipt, RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { ReplayRepository, type ReplayReceipt } from "../packages/schemas/src/domain/replay.ts";

/**
 * Replay of admitted GF-M experiment reports (#72/#91), through the existing ReplayRepository lifecycle.
 *
 * For every admitted report this run: binds the original input (protocol bytes) and context (measurement module
 * bytes) to the receipt; retrieves the admitted report bytes and verifies them against the receipt digest; then
 * executes the experiment again from the same checkout and classifies the outcome.
 *
 * Most reports are pure functions of their protocol and code, so they are replayed exactly (`exact_replay`, a new
 * attempt whose parent is the original attempt). A report that registers a wall-clock metric cannot reproduce that
 * value, so an exact replay is not claimed: it is rerun as `approximate_rerun` (a new derived run, `inconclusive` by
 * the repository's rule), and every value except the declared wall-clock metrics must still be identical.
 *
 * A deterministic report that does not reproduce, a mismatch outside the declared metrics, unavailable or corrupt
 * bytes, or a replay the repository blocks is invalid or missing evidence, and fails the gate. It never changes the
 * admitted experiment outcome.
 */

/** Report metrics that measure elapsed wall-clock time; each protocol's own `method` text says so. */
export const WALL_CLOCK_METRICS: Readonly<Record<string, readonly string[]>> = {
  "GF-M88": ["simulation-runtime"],
  "GF-M89": ["calibration-runtime"],
};

type ProtocolMetrics = { experimentId: string; criteria: { metricId: string }[]; descriptiveMetrics: { metricId: string; method?: string }[] };

/** The declaration must equal what the protocols themselves describe as wall-clock, so neither can drift. */
export function checkWallClockDeclaration(protocols: readonly ProtocolMetrics[]) {
  for (const protocol of protocols) {
    const described = protocol.descriptiveMetrics.filter(m => /wall-clock/i.test(m.method ?? "")).map(m => m.metricId).sort();
    const declared = [...(WALL_CLOCK_METRICS[protocol.experimentId] ?? [])].sort();
    // A criterion cannot be a wall-clock value: its outcome would not be reproducible.
    if (protocol.criteria.some(c => declared.includes(c.metricId)) || JSON.stringify(described) !== JSON.stringify(declared)) {
      throw new Error(`gfm_replay_declaration_mismatch:${protocol.experimentId}`);
    }
  }
  const known = new Set(protocols.map(p => p.experimentId));
  const unknown = Object.keys(WALL_CLOCK_METRICS).filter(id => !known.has(id));
  if (unknown.length) throw new Error(`gfm_replay_declaration_mismatch:${unknown.join(",")}`);
}

export type GfmReplayClassification = "exact_reproduction" | "reproduced_except_wall_clock";
export type GfmReplay = {
  experimentId: string; resultId: string; receiptId: string;
  retrieval: { artifactDigestVerified: true; sha256: string; bytes: number };
  classification: GfmReplayClassification; wallClockMetrics: readonly string[];
  receipt: ReplayReceipt;
};

/** Value of each report metric with the declared wall-clock values removed. */
function stable(bytes: Uint8Array, wallClock: readonly string[]) {
  const report = JSON.parse(new TextDecoder().decode(bytes)) as { metrics: { id: string; value: unknown }[] };
  return canonical({ ...report, metrics: report.metrics.map(m => wallClock.includes(m.id) ? { ...m, value: "wall-clock" } : m) });
}

export async function replayGfmExperiments(opts: {
  runs: ManifestRepository; context: Admission;
  admitted: readonly { id: string; experimentId: string; manifest: RunManifest; receipt: OutputReceipt }[];
  /** The original execution's input and context bytes, read again now: protocol file and measurement module. */
  inputs: (experimentId: string) => { protocol: Uint8Array; measurement: Uint8Array };
  /** The bytes stored for the admitted report (as written by admission). */
  stored: (experimentId: string) => Uint8Array | undefined;
  /** This run's own identity, which the replay runner reports; it is not copied from the original manifest. */
  runner: { sourceRevision: string; sourceDigest: string; environmentDigest: string;
    engine: (experimentId: string) => RunManifest["body"]["engine"] };
  /** Executes the experiment again and returns the new report bytes. */
  execute: (experimentId: string) => Uint8Array;
  allowAccess?: (context: Admission, manifest: RunManifest, operation: "retrieve" | "rerun") => boolean;
}): Promise<readonly GfmReplay[]> {
  const replays = new ReplayRepository(opts.runs, opts.allowAccess ?? (() => true));
  const results: GfmReplay[] = [];
  for (const { id, experimentId, manifest, receipt } of opts.admitted) {
    const fail = (code: string, detail = "") => new Error(`${code}:${experimentId}${detail ? `:${detail}` : ""}`);
    const { protocol, measurement } = opts.inputs(experimentId);
    // The inputs read now must be the ones frozen in the manifest before the original execution.
    const frozen = manifest.body.parameters as { protocolSha256?: string; measurement?: { sha256?: string } };
    if (await bytesDigest(protocol) !== frozen.protocolSha256 || await bytesDigest(measurement) !== frozen.measurement?.sha256) {
      throw fail("gfm_replay_input_changed");
    }
    await replays.bind(opts.context, receipt.id, protocol, measurement,
      { providerId: manifest.body.engine.id, providerVersion: manifest.body.modelVersionId, featureSnapshotDigest: null });
    // Exact-byte retrieval: the stored report must be the receipt's bytes.
    const retrieved = await replays.retrieveArtifact(opts.context, receipt.id, async () => opts.stored(experimentId));
    const wallClock = WALL_CLOCK_METRICS[experimentId] ?? [];
    const deterministic = wallClock.length === 0;
    let output: Uint8Array | undefined;
    replays.registerRunner({ id: `gfm-replay-${experimentId}`, modelVersionId: manifest.body.modelVersionId,
      sourceRevision: opts.runner.sourceRevision, sourceDigest: opts.runner.sourceDigest, environmentDigest: opts.runner.environmentDigest,
      engine: opts.runner.engine(experimentId), deterministic,
      execute: async () => (output = opts.execute(experimentId)) });
    const replay = await replays.rerun(opts.context, { mode: deterministic ? "exact_replay" : "approximate_rerun", receiptId: receipt.id,
      runnerId: `gfm-replay-${experimentId}`, newAttemptId: `${experimentId}-replay-1`, derivedRunId: `${experimentId}-replay`,
      now: new Date().toISOString() }, protocol, measurement);
    if (deterministic) {
      if (replay.status !== "passed" || replay.outputMatch !== true) throw fail("gfm_replay_not_reproduced", replay.reason);
    } else if (replay.status !== "inconclusive" || replay.reason !== "new_attempt_no_exact_reproduction_claim" || !output
        || stable(output, wallClock) !== stable(retrieved.bytes, wallClock)) {
      throw fail("gfm_replay_not_reproduced", replay.status === "inconclusive" ? "outside_declared_wall_clock_metrics" : replay.reason);
    }
    results.push({ experimentId, resultId: id, receiptId: receipt.id,
      retrieval: { artifactDigestVerified: true, sha256: retrieved.output.artifact.sha256, bytes: retrieved.output.artifact.bytes },
      classification: deterministic ? "exact_reproduction" : "reproduced_except_wall_clock", wallClockMetrics: wallClock, receipt: replay });
  }
  return immutable(results);
}
