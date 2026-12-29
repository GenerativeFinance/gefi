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
 * Before either mode, the runner's own identity, measured by the caller at replay time, must equal the admitted
 * manifest: producer bytes (and any second producer), producer version, environment and source.
 *
 * A deterministic report that does not reproduce, a mismatch outside the declared metrics, unavailable or corrupt
 * bytes, changed inputs, a changed runner identity, or a replay the repository blocks is invalid or missing evidence,
 * and fails the gate. It never changes the admitted experiment outcome.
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
/**
 * #1228: a declared wall-clock value that is not one measured duration. While GFM_REPLAY_WALL_CLOCK_ENFORCED is
 * true, each finding refuses the replay with its own reason.
 */
export type WallClockFinding = {
  experimentId: string; metricId: string; side: "stored" | "rerun";
  reason: "metric_absent" | "metric_duplicated" | "value_missing" | "value_not_a_number" | "value_not_finite" | "value_negative";
};
/**
 * Whether an invalid wall-clock value refuses the replay (and so fails the financial lane), or is only recorded in
 * the lane summary. The owner approved the refusal on 22 Dec 2026 (#1228). Valid durations have no upper bound.
 */
export const GFM_REPLAY_WALL_CLOCK_ENFORCED = true;
export type GfmReplay = {
  experimentId: string; resultId: string; receiptId: string;
  retrieval: { artifactDigestVerified: true; sha256: string; bytes: number };
  classification: GfmReplayClassification; wallClockMetrics: readonly string[];
  /** Invalid declared wall-clock values on either side; always empty for a deterministic report. */
  wallClockFindings: readonly WallClockFinding[];
  receipt: ReplayReceipt;
};

/**
 * Each declared wall-clock metric must appear exactly once with one finite, non-negative number. JSON has no
 * infinity literal, but JSON.parse reads an overflowing literal such as 1e400 as Infinity. No upper bound is applied.
 */
export function wallClockFindings(experimentId: string, bytes: Uint8Array, side: WallClockFinding["side"],
  wallClock: readonly string[]): WallClockFinding[] {
  const report = JSON.parse(new TextDecoder().decode(bytes)) as { metrics?: unknown };
  const metrics = Array.isArray(report.metrics) ? report.metrics as Record<string, unknown>[] : [];
  return wallClock.flatMap(metricId => {
    const entries = metrics.filter(m => m !== null && typeof m === "object" && m.id === metricId);
    const found = (reason: WallClockFinding["reason"]) => [{ experimentId, metricId, side, reason }];
    if (entries.length === 0) return found("metric_absent");
    if (entries.length > 1) return found("metric_duplicated");
    if (!Object.hasOwn(entries[0], "value")) return found("value_missing");
    const value = entries[0].value;
    if (typeof value !== "number") return found("value_not_a_number");
    if (!Number.isFinite(value)) return found("value_not_finite");
    if (value < 0) return found("value_negative");
    return [];
  });
}

/** Value of each report metric with the declared wall-clock values removed. */
function stable(bytes: Uint8Array, wallClock: readonly string[]) {
  const report = JSON.parse(new TextDecoder().decode(bytes)) as { metrics: { id: string; value: unknown }[] };
  return canonical({ ...report, metrics: report.metrics.map(m => wallClock.includes(m.id) ? { ...m, value: "wall-clock" } : m) });
}

/** What the replay runner measured about itself just before replaying, independently of the admitted manifest. */
export type ReplayRunnerIdentity = {
  sourceRevision: string; sourceDigest: string; environmentDigest: string;
  engine: RunManifest["body"]["engine"]; modelVersionId: string;
  /** Second producers the measure executes (module, sha256), as producerIdentity binds them. */
  additional: { module: string; sha256: string }[];
};

export async function replayGfmExperiments(opts: {
  runs: ManifestRepository; context: Admission;
  admitted: readonly { id: string; experimentId: string; manifest: RunManifest; receipt: OutputReceipt }[];
  /** The original execution's inputs, read again now: protocol file, measurement module and the files it imports. */
  inputs: (experimentId: string) => { protocol: Uint8Array; measurement: Uint8Array; dependencies: { module: string; bytes: Uint8Array }[] };
  /** The bytes stored for the admitted report (as written by admission). */
  stored: (experimentId: string) => Uint8Array | undefined;
  /** The replay runner's own identity, measured by the caller at replay time; never copied from the original manifest. */
  runner: (experimentId: string) => Promise<ReplayRunnerIdentity>;
  /** Executes the experiment again and returns the new report bytes. */
  execute: (experimentId: string) => Uint8Array | Promise<Uint8Array>;
  allowAccess?: (context: Admission, manifest: RunManifest, operation: "retrieve" | "rerun") => boolean;
  /** Refuse an invalid wall-clock value (true) or only record it (false). Defaults to GFM_REPLAY_WALL_CLOCK_ENFORCED. */
  enforceWallClockValues?: boolean;
}): Promise<readonly GfmReplay[]> {
  const replays = new ReplayRepository(opts.runs, opts.allowAccess ?? (() => true));
  const results: GfmReplay[] = [];
  for (const { id, experimentId, manifest, receipt } of opts.admitted) {
    const fail = (code: string, detail = "") => new Error(`${code}:${experimentId}${detail ? `:${detail}` : ""}`);
    const { protocol, measurement, dependencies } = opts.inputs(experimentId);
    // The inputs read now must be the ones frozen in the manifest before the original execution.
    const frozen = manifest.body.parameters as { protocolSha256?: string;
      measurement?: { sha256?: string; dependencies?: { module: string; sha256: string }[] };
      producer?: { additional?: { module: string; sha256: string }[] } };
    const dependencyIdentity = await Promise.all(dependencies.map(async d => ({ module: d.module, sha256: await bytesDigest(d.bytes) })));
    if (await bytesDigest(protocol) !== frozen.protocolSha256 || await bytesDigest(measurement) !== frozen.measurement?.sha256
        || canonical(dependencyIdentity) !== canonical(frozen.measurement?.dependencies ?? null)) {
      throw fail("gfm_replay_input_changed");
    }
    // The runner must be the admitted producer, environment and source. This is checked here for both modes: the
    // replay repository checks it itself only for an exact replay, and would admit an approximate rerun under any
    // identity as a new derived run.
    const runner = await opts.runner(experimentId);
    const changed = [
      runner.engine.sha256 !== manifest.body.engine.sha256 || runner.engine.id !== manifest.body.engine.id ? "engine" : "",
      runner.modelVersionId !== manifest.body.modelVersionId ? "model_version" : "",
      canonical(runner.additional) !== canonical((frozen.producer?.additional ?? []).map(({ module, sha256 }) => ({ module, sha256 }))) ? "additional_producer" : "",
      runner.environmentDigest !== manifest.body.environmentDigest ? "environment" : "",
      runner.sourceRevision !== manifest.body.sourceRevision || runner.sourceDigest !== manifest.body.sourceDigest ? "source" : "",
    ].filter(Boolean);
    if (changed.length) throw fail("gfm_replay_identity_changed", changed.join(","));
    await replays.bind(opts.context, receipt.id, protocol, measurement,
      { providerId: manifest.body.engine.id, providerVersion: manifest.body.modelVersionId, featureSnapshotDigest: null });
    // Exact-byte retrieval: the stored report must be the receipt's bytes.
    const retrieved = await replays.retrieveArtifact(opts.context, receipt.id, async () => opts.stored(experimentId));
    const wallClock = WALL_CLOCK_METRICS[experimentId] ?? [];
    const deterministic = wallClock.length === 0;
    let output: Uint8Array | undefined;
    replays.registerRunner({ id: `gfm-replay-${experimentId}`, modelVersionId: runner.modelVersionId,
      sourceRevision: runner.sourceRevision, sourceDigest: runner.sourceDigest, environmentDigest: runner.environmentDigest,
      engine: runner.engine, deterministic,
      execute: async () => (output = await opts.execute(experimentId)) });
    const replay = await replays.rerun(opts.context, { mode: deterministic ? "exact_replay" : "approximate_rerun", receiptId: receipt.id,
      runnerId: `gfm-replay-${experimentId}`, newAttemptId: `${experimentId}-replay-1`, derivedRunId: `${experimentId}-replay`,
      now: new Date().toISOString() }, protocol, measurement);
    // #1228: the masked values must each be one measured duration, on both sides. The refusal
    // takes precedence over the comparison, so a missing or duplicated metric is refused with its own reason.
    const findings = deterministic || !output ? [] : [...wallClockFindings(experimentId, retrieved.bytes, "stored", wallClock),
      ...wallClockFindings(experimentId, output, "rerun", wallClock)];
    if (findings.length && (opts.enforceWallClockValues ?? GFM_REPLAY_WALL_CLOCK_ENFORCED)) {
      const { metricId, side, reason } = findings[0];
      throw fail("gfm_replay_not_reproduced", `invalid_wall_clock_value:${metricId}:${side}:${reason}`);
    }
    if (deterministic) {
      if (replay.status !== "passed" || replay.outputMatch !== true) throw fail("gfm_replay_not_reproduced", replay.reason);
    } else if (replay.status !== "inconclusive" || replay.reason !== "new_attempt_no_exact_reproduction_claim" || !output
        || stable(output, wallClock) !== stable(retrieved.bytes, wallClock)) {
      throw fail("gfm_replay_not_reproduced", replay.status === "inconclusive" ? "outside_declared_wall_clock_metrics" : replay.reason);
    }
    results.push({ experimentId, resultId: id, receiptId: receipt.id,
      retrieval: { artifactDigestVerified: true, sha256: retrieved.output.artifact.sha256, bytes: retrieved.output.artifact.bytes },
      classification: deterministic ? "exact_reproduction" : "reproduced_except_wall_clock", wallClockMetrics: wallClock,
      wallClockFindings: immutable(findings), receipt: replay });
  }
  return immutable(results);
}
