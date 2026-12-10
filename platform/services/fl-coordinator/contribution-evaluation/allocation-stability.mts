import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import { fedAvg, linearMseLoss } from "../../../../infrastructure/cloudflare/packages/federation/src/aggregator.js";
import { tmcShapley } from "../../../../infrastructure/cloudflare/packages/federation/src/shapley.js";
import type { PlaintextUpdate } from "../../../../infrastructure/cloudflare/packages/federation/src/types.js";
import protocol from "./allocation-stability-protocol.json" with { type: "json" };

type Scores = Record<string, number>;
type Identity = keyof typeof protocol.participants;

const [registration, output, extra] = process.argv.slice(2);
if (!registration || !/^[a-f0-9]{40}$/.test(registration) || !output || extra) {
  throw new Error("Usage: tsx allocation-stability.mts <registration-commit-sha> <new-output-path>");
}
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const protocolPath = fileURLToPath(new URL("./allocation-stability-protocol.json", import.meta.url));
const protocolBytes = readFileSync(protocolPath);
git("merge-base", "--is-ancestor", registration, "HEAD");
if (!git("show", registration + ":" + relative(root, protocolPath)).equals(protocolBytes)) {
  throw new Error("Protocol differs from its registered bytes");
}

const kernel = "infrastructure/cloudflare/packages/federation/src/";
const files = ["shapley.ts", "aggregator.ts", "prng.ts", "types.ts"].map((name) => kernel + name);
const worker = "infrastructure/cloudflare/workers/api/src/handlers/federation/";
const sourceDigests = Object.fromEntries([...files, worker + "rounds.ts", worker + "score-evidence.ts"].map((path) => {
  const registered = git("show", protocol.baseRevision + ":" + path);
  if (files.includes(path) && !registered.equals(readFileSync(join(root, path)))) {
    throw new Error("Kernel differs from registered source: " + path);
  }
  return [path, sha256(registered)];
}));

const checks: { metric: string; expected: number; observed: number; passed: boolean }[] = [];
function check(metric: string, observed: number, expected: number) {
  checks.push({ metric, expected, observed, passed: Math.abs(observed - expected) <= protocol.metrics.absoluteTolerance });
}
const referenceX = protocol.referenceRows.predictorInput.map((x) => Float64Array.of(x));
const referenceY = Float64Array.from(protocol.referenceRows.syntheticOutcome);
const baselineMse = linearMseLoss(Float64Array.of(0), referenceX, referenceY);
const referenceGain = (coefficient: number) => baselineMse - linearMseLoss(Float64Array.of(coefficient), referenceX, referenceY);
check("reference.zeroPredictorMse", baselineMse, protocol.referenceRows.zeroPredictorMse);
const standalone = Object.fromEntries(Object.entries(protocol.participants).map(([id, definition]) => {
  const observed = referenceGain(definition.coefficient);
  check("reference.standalone." + id, observed, definition.expectedStandaloneMseGain);
  return [id, observed];
}));

function byOwner(participants: PlaintextUpdate[], scores: Scores) {
  const totals: Scores = {};
  for (const { participantId, tenantId } of participants) {
    totals[tenantId] = (totals[tenantId] ?? 0) + scores[participantId]!;
  }
  return totals;
}

function evaluate(name: string, cohort: typeof protocol.cohorts[keyof typeof protocol.cohorts]) {
  const ids = cohort.orderedIdentities as Identity[];
  const participants: PlaintextUpdate[] = ids.map((participantId) => {
    const definition = protocol.participants[participantId];
    return { participantId, tenantId: definition.owner, vector: Float64Array.of(definition.coefficient), sampleCount: definition.declaredCount };
  });
  const coefficient = fedAvg(participants)[0]!;
  // The pinned Worker evaluates participant vectors against its own aggregate.
  // This fixture uses one coefficient and has fewer rows than the Worker's cap.
  const X = participants.slice(0, 32).map(({ vector }) => vector);
  const y = Float64Array.from(X, (row) => row[0]! * coefficient);
  const score = (order?: number[]) => {
    const totalSamples = participants.reduce((total, p) => total + p.sampleCount, 0) || 1;
    const { scores, permutationsSampled } = tmcShapley({
      participants, X, y, permutations: protocol.repetition.permutationsPerCall,
      ...(order ? { permutationsSource: () => [...order] } : {}),
    });
    return {
      count: Object.fromEntries(participants.map((p) => [p.participantId, p.sampleCount / totalSamples])),
      consensus: Object.fromEntries(ids.map((id, i) => [id, scores[i]!])),
      permutationsSampled,
    };
  };

  const repeats = Array.from({ length: protocol.repetition.defaultRepeats }, () => score());
  const first = repeats[0]!;
  const repeatDrift = (method: "count" | "consensus") => Math.max(...repeats.flatMap((result) =>
    ids.map((id) => Math.abs(result[method][id]! - first[method][id]!))));
  const countDrift = repeatDrift("count");
  const consensusDrift = repeatDrift("consensus");
  const ownerCountShares = byOwner(participants, first.count);
  const ownerConsensusScores = byOwner(participants, first.consensus);
  const consensusScoreSum = Object.values(first.consensus).reduce((total, value) => total + value, 0);
  const referenceMseGain = referenceGain(coefficient);
  const { expected } = cohort;

  check(name + ".aggregate", coefficient, expected.aggregate);
  check(name + ".referenceMseGain", referenceMseGain, expected.referenceMseGain);
  check(name + ".consensusScoreSum", consensusScoreSum, expected.consensusScoreSum);
  check(name + ".countRepeatDrift", countDrift, protocol.repetition.expectedMaxRepeatDrift);
  check(name + ".consensusRepeatDrift", consensusDrift, protocol.repetition.expectedMaxRepeatDrift);
  for (const [owner, value] of Object.entries(expected.ownerCountShares)) {
    check(name + ".ownerCountShare." + owner, ownerCountShares[owner]!, value);
  }
  for (const [i, result] of repeats.entries()) {
    check(name + ".repeat." + i + ".permutations", result.permutationsSampled, protocol.repetition.permutationsPerCall);
  }
  if ("consensusAllZero" in expected && expected.consensusAllZero) {
    for (const id of ids) check(name + ".zeroConsensus." + id, first.consensus[id]!, 0);
  }

  const stress = name === "baseline" ? protocol.repetition.baselineScheduleStress.map(({ order, expectedConsensusScores }, i) => {
    const result = score(order);
    for (const [id, value] of Object.entries(expectedConsensusScores)) {
      check("baseline.schedule." + i + "." + id, result.consensus[id]!, value);
    }
    check("baseline.schedule." + i + ".permutations", result.permutationsSampled, protocol.repetition.permutationsPerCall);
    return { order, consensus: result.consensus, permutationsSampled: result.permutationsSampled };
  }) : [];
  if (stress.length) {
    const alice = stress.map((result) => result.consensus.a!);
    check("baseline.aliceScheduleSpread", Math.max(...alice) - Math.min(...alice), protocol.repetition.expectedAliceScheduleSpread);
  }
  return { name, ids, coefficient, referenceMseGain, ownerCountShares, ownerConsensusScores, consensusScoreSum,
    repeatDrift: { count: countDrift, consensus: consensusDrift }, repeats, stress };
}

const cohorts = Object.entries(protocol.cohorts).map(([name, cohort]) => evaluate(name, cohort));
const baseline = cohorts.find(({ name }) => name === "baseline")!;
function difference(observed: Scores, initial: Scores) {
  const owners = new Set([...Object.keys(observed), ...Object.keys(initial)]);
  return Object.fromEntries(Array.from(owners, (owner) => [owner, (observed[owner] ?? 0) - (initial[owner] ?? 0)]));
}
const failedChecks = checks.filter(({ passed }) => !passed).length;
const result = {
  protocol: { id: protocol.id, registration, sha256: sha256(protocolBytes), sourceRevision: protocol.baseRevision },
  implementation: {
    revision: git("rev-parse", "HEAD").toString().trim(),
    runnerSha256: sha256(readFileSync(fileURLToPath(import.meta.url))),
    node: process.version,
    sourceDigests,
  },
  scope: protocol.scope,
  methods: protocol.methods,
  status: failedChecks === 0 ? "passed" : "failed",
  checkedMetrics: checks.length,
  failedChecks,
  observedModelValue: { scope: "fixed_synthetic_predictor_only", baselineMse, standaloneMseGain: standalone,
    financialOrDeployedModelValue: "not_measured" },
  privateEpsilon: null,
  defaultCalls: cohorts.reduce((total, cohort) => total + cohort.repeats.length, 0),
  explicitScheduleCalls: baseline.stress.length,
  permutationsSampled: cohorts.flatMap(({ repeats, stress }) => [...repeats, ...stress])
    .reduce((total, call) => total + call.permutationsSampled, 0),
  cohorts: cohorts.map((cohort) => ({
    ...cohort,
    changeFromBaseline: {
      ownerCountShares: difference(cohort.ownerCountShares, baseline.ownerCountShares),
      ownerConsensusScores: difference(cohort.ownerConsensusScores, baseline.ownerConsensusScores),
      referenceMseGain: cohort.referenceMseGain - baseline.referenceMseGain,
    },
  })),
  checks,
};
writeFileSync(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
if (failedChecks) process.exitCode = 1;
