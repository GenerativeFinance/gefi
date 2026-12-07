import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonical, DOMAIN_VERSION } from "../packages/schemas/src/domain/common.ts";
import { ExperimentPlan, Metric, evaluate, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";

const study = "gfm07-liquidity-early-warning";
const producer = "gefi_quant.liquidity_stress";
const primary = "balanced-accuracy-difference";
const stages = ["development", "final"] as const;
const methods = ["ladder", "baseline"] as const;
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

export const archivePaths = {
  protocol: `evaluation/protocols/${study}-v1.json`,
  runner: "evaluation/gfm07_liquidity_experiment.py",
  generator: "evaluation/synthetic_liquidity_firms_dgp.py",
  producer: "services/quant-engine/gefi_quant/liquidity_stress.py",
  development: `evaluation/results/${study}/development-attempt-1.json`,
  final: `evaluation/results/${study}/final-attempt-1.json`,
} as const;

export type LiquidityEvidencePins = {
  archiveRevision: string;
  registrationRevision: string;
  protocolBytesSha256: string;
  protocolSha256: string;
  runnerSha256: string;
  generatorSha256: string;
  generatorParamsSha256: string;
  producerSha256: string;
  attempts: Record<typeof stages[number], {
    sha256: string;
    sourceRevision: string;
    sourceTreeSha256: string;
    datasetSha256: { training: string; holdout: string };
    outcome: "passed" | "inconclusive";
  }>;
};

const pins: LiquidityEvidencePins = JSON.parse(readFileSync(new URL("gfm07-liquidity-evidence-pins.json", import.meta.url), "utf8"));

type StudyMetric = ExperimentResult["metrics"][number];

type Protocol = {
  id: string;
  version: string;
  experimentId: string;
  registration: string;
  criteria: ExperimentPlan["criteria"];
  engine: { modules: Record<string, string> };
  dgp: { version: string; seeds: Record<typeof stages[number], number> };
  bootstrap: { level: number; unit: string; minimumClusters: number; replications: number };
  partitions: { training: { firms: number }; holdout: { firms: number } };
  scenarios: { id: string }[];
  selection: { rule: string };
  warning: { horizonDays: number };
};

type Attempt = {
  experimentId: string;
  protocolId: string;
  protocolVersion: string;
  protocolSha256: string;
  protocolCommit: string;
  stage: string;
  attempt: number;
  seed: number;
  treeDirty: boolean;
  sourceRevision: string;
  sourceTreeSha256: string;
  generatorVersion: string;
  generatorParamsSha256: string;
  datasetSha256: { training: string; holdout: string };
  producerVersions: Record<string, string>;
  producerSha256: Record<string, string>;
  population: { training: { firms: number }; holdout: { firms: number; realisedFailWithinHorizon: number } };
  bootstrap: Protocol["bootstrap"] & { clusters: number };
  selection: Record<`${typeof methods[number]}Level`, number> & Record<`${typeof methods[number]}Scenario`, string> & {
    rule: string;
    grid: (Record<`${typeof methods[number]}BalancedAccuracy`, number> & { level: number; scenarioId: string; firms: number })[];
  };
  holdout: Record<typeof methods[number], {
    balancedAccuracy: number; truePositive: number; trueNegative: number; falsePositive: number; falseNegative: number;
  }> & { firms: number; realisedFailures: number };
  metrics: Record<string, Omit<StudyMetric, "id" | "interval"> & { interval: { lower: number; upper: number } | null }>;
  contract: {
    criteria: ExperimentPlan["criteria"]; metrics: unknown[];
    states: { computation: string }; criterionOutcomes: Record<string, string>;
  };
  notComputed: Record<string, string>;
};

function readArchiveBytes(root: string, path: string): Buffer {
  try {
    return readFileSync(join(root, path));
  } catch (error) {
    throw new Error(`required archive file unavailable: ${path}`, { cause: error });
  }
}

function readPinnedJson<T>(root: string, path: string, digest: string): T {
  const bytes = readArchiveBytes(root, path);
  let report: unknown;
  try {
    report = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new Error(`malformed archive JSON: ${path}`, { cause: error });
  }
  assert.ok(report && typeof report === "object" && !Array.isArray(report), `invalid archive object: ${path}`);
  assert.equal(sha256(bytes), digest, `archive SHA-256 mismatch: ${path}`);
  return report as T;
}

function checkSelection(protocol: Protocol, report: Attempt) {
  const { grid } = report.selection;
  assert.equal(grid.length, protocol.scenarios.length, "training scenario grid size mismatch");
  assert.equal(report.selection.rule, protocol.selection.rule, "registered selection rule mismatch");
  for (const [level, scenario] of protocol.scenarios.entries()) {
    assert.equal(grid[level].level, level, "scenario grid level mismatch");
    assert.equal(grid[level].scenarioId, scenario.id, "scenario grid identity mismatch");
    assert.equal(grid[level].firms, protocol.partitions.training.firms, "scenario grid training count mismatch");
  }
  for (const method of methods) {
    const field = `${method}BalancedAccuracy` as const;
    assert.ok(grid.every(row => Number.isFinite(row[field]) && row[field] >= 0 && row[field] <= 1), "invalid training balanced accuracy");
    const best = grid.reduce((first, row) => row[field] > first[field] ? row : first);
    assert.equal(report.selection[`${method}Level`], best.level, `${method} optimal training level mismatch`);
    assert.equal(report.selection[`${method}Scenario`], best.scenarioId, `${method} scenario identity mismatch`);
  }
}

function checkHoldout(protocol: Protocol, report: Attempt, metric: StudyMetric) {
  const firms = protocol.partitions.holdout.firms;
  const failures = report.holdout.realisedFailures;
  const nonfailures = firms - failures;
  assert.ok(Number.isSafeInteger(firms) && Number.isSafeInteger(failures) && failures > 0 && nonfailures > 0, "invalid holdout class counts");
  assert.deepEqual([
    report.population.holdout.firms, report.holdout.firms, report.bootstrap.clusters, metric.denominator,
  ], [firms, firms, firms, firms], "holdout denominator mismatch");
  assert.equal(report.population.holdout.realisedFailWithinHorizon, failures, "realised failure count mismatch");
  assert.equal(report.population.training.firms, protocol.partitions.training.firms, "training denominator mismatch");
  const { clusters: _clusters, ...bootstrap } = report.bootstrap;
  assert.deepEqual(bootstrap, protocol.bootstrap, "registered confidence interval specification mismatch");
  assert.ok(firms >= protocol.bootstrap.minimumClusters && metric.interval !== null, "missing confidence interval");
  for (const method of methods) {
    const { truePositive, trueNegative, falsePositive, falseNegative, balancedAccuracy } = report.holdout[method];
    assert.ok([truePositive, trueNegative, falsePositive, falseNegative].every(n => Number.isSafeInteger(n) && n >= 0), "invalid confusion counts");
    assert.equal(truePositive + falseNegative, failures, "holdout positive count mismatch");
    assert.equal(trueNegative + falsePositive, nonfailures, "holdout negative count mismatch");
    assert.equal(balancedAccuracy, (truePositive / failures + trueNegative / nonfailures) / 2, "balanced accuracy mismatch");
  }
  assert.equal(metric.value, report.holdout.ladder.balancedAccuracy - report.holdout.baseline.balancedAccuracy, "balanced accuracy difference mismatch");
  return { firms, realisedFailures: failures, confidenceLevel: protocol.bootstrap.level };
}

export function readLiquidityEvidence(platformRoot: string, expected = pins) {
  const protocol = readPinnedJson<Protocol>(platformRoot, archivePaths.protocol, expected.protocolBytesSha256);
  assert.deepEqual([protocol.id, protocol.experimentId, protocol.version, protocol.registration, protocol.warning.horizonDays],
    [study, "GF-M07", "v1", "registered", 30], "registered study identity mismatch");
  assert.equal(sha256(canonical(protocol)), expected.protocolSha256, "registered protocol canonical digest mismatch");
  const artifacts = { protocol: expected.protocolBytesSha256, runner: expected.runnerSha256,
    generator: expected.generatorSha256, producer: expected.producerSha256 };
  for (const key of ["runner", "generator", "producer"] as const) {
    assert.equal(sha256(readArchiveBytes(platformRoot, archivePaths[key])), artifacts[key], `archive SHA-256 mismatch: ${archivePaths[key]}`);
  }
  const plan = ExperimentPlan.parse({
    schemaVersion: DOMAIN_VERSION, id: protocol.experimentId, version: protocol.version,
    scope: { tenantId: "synthetic", projectId: "retained-research-readback" },
    manifestId: "0".repeat(64), criteria: protocol.criteria,
    requiredArtifactRoles: ["research-report"], requiredSuite: false,
  });
  const byStage = stages.map(stage => {
    const binding = expected.attempts[stage];
    const report = readPinnedJson<Attempt>(platformRoot, archivePaths[stage], binding.sha256);
    assert.deepEqual([report.experimentId, report.protocolId, report.protocolVersion, report.protocolSha256,
      report.protocolCommit, report.stage, report.attempt, report.seed, report.treeDirty],
    [protocol.experimentId, protocol.id, protocol.version, expected.protocolSha256, expected.registrationRevision,
      stage, 1, protocol.dgp.seeds[stage], false], `${stage} attempt or registration identity mismatch`);
    assert.deepEqual([report.sourceRevision, report.sourceTreeSha256, report.datasetSha256, report.generatorParamsSha256],
      [binding.sourceRevision, binding.sourceTreeSha256, binding.datasetSha256, expected.generatorParamsSha256], `${stage} attempt provenance mismatch`);
    assert.deepEqual(report.producerVersions, protocol.engine.modules, "producer version mismatch");
    assert.deepEqual(report.producerSha256, { [producer]: expected.producerSha256 }, "producer digest mismatch");
    assert.equal(report.generatorVersion, protocol.dgp.version, "generator version mismatch");

    assert.deepEqual(report.contract.criteria, plan.criteria, "registered criteria mismatch");
    const metrics = report.contract.metrics.map(value => Metric.parse(value));
    const metricIds = [...new Set(plan.criteria.map(c => c.metricId))].sort();
    assert.deepEqual(metrics.map(metric => metric.id).sort(), metricIds, "contract metric identities mismatch");
    assert.deepEqual(Object.keys(report.metrics).sort(), metricIds, "recorded metric identities mismatch");
    for (const metric of metrics) {
      const raw = report.metrics[metric.id];
      assert.deepEqual(metric, Metric.parse({ ...raw, id: metric.id,
        interval: raw.interval === null ? null : [raw.interval.lower, raw.interval.upper] }), `contract metric mismatch: ${metric.id}`);
    }
    const outcome = evaluate(plan, metrics);
    assert.equal(outcome, binding.outcome, `${stage} registered outcome mismatch`);
    assert.equal(report.contract.states.computation, outcome, `${stage} reported outcome mismatch`);
    assert.deepEqual(report.contract.criterionOutcomes, Object.fromEntries(plan.criteria.map(criterion => [
      criterion.id, evaluate({ ...plan, criteria: [criterion] }, metrics),
    ])), "registered criterion outcomes mismatch");

    const observation = metrics.find(metric => metric.id === primary);
    assert.ok(observation, "missing balanced accuracy difference");
    checkSelection(protocol, report);
    const holdout = checkHoldout(protocol, report, observation);
    assert.equal(report.notComputed["LCR/NSFR"], "regulatory ratios need an approved jurisdiction rule pack; the producer returns null", "regulatory scope mismatch");
    return {
      stage, attempt: report.attempt, outcome, seed: report.seed, reportSha256: binding.sha256,
      sourceRevision: report.sourceRevision, sourceTreeSha256: report.sourceTreeSha256, datasetSha256: report.datasetSha256,
      ...holdout, balancedAccuracyDifference: observation.value, confidenceInterval: observation.interval,
      ladderScenario: report.selection.ladderScenario, baselineScenario: report.selection.baselineScenario,
    };
  });
  return {
    experimentId: protocol.experimentId, archiveRevision: expected.archiveRevision, scope: "synthetic_30_day_cash_survival",
    protocolSha256: expected.protocolSha256, artifacts, attempts: byStage,
    regulatory: { LCR: null, NSFR: null, reason: "approved_jurisdiction_rule_pack_required" },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const platformRoot = process.argv[2] ?? fileURLToPath(new URL("../", import.meta.url));
  console.log(JSON.stringify(readLiquidityEvidence(platformRoot), null, 2));
}
