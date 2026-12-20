import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { canonical } from "../../packages/schemas/src/domain/common.ts";
import { archivePaths, readLiquidityEvidence, type LiquidityEvidencePins } from "../gfm07-liquidity-evidence.mts";

const primary = "balanced-accuracy-difference";
const producer = "gefi_quant.liquidity_stress";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "gefi-gfm07-evidence-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path: string, contents: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
    return hash(contents);
  };
  const protocol = {
    id: "gfm07-liquidity-early-warning", version: "v1", experimentId: "GF-M07", registration: "registered",
    criteria: [{ id: primary, metricId: primary, unit: "balanced_accuracy", operator: "gte", threshold: Number.MIN_VALUE, description: "positive lower bound" }],
    engine: { modules: { [producer]: "liquidity-stress-1.0.0" } },
    dgp: { version: "fixture-v1", seeds: { development: 12, final: 23 } },
    bootstrap: { level: 0.95, unit: "firm", minimumClusters: 4, replications: 20 },
    partitions: { training: { firms: 3 }, holdout: { firms: 4 } },
    warning: { horizonDays: 30 }, selection: { rule: "first training maximum" },
    scenarios: [{ id: "mild" }, { id: "severe" }],
  };
  const source = {
    archiveRevision: "a".repeat(40), registrationRevision: "b".repeat(40),
    protocolBytesSha256: write(archivePaths.protocol, JSON.stringify(protocol)),
    protocolSha256: hash(canonical(protocol)),
    runnerSha256: write(archivePaths.runner, "fixture runner"),
    generatorSha256: write(archivePaths.generator, "fixture generator"),
    generatorParamsSha256: hash("fixture parameters"),
    producerSha256: write(archivePaths.producer, "fixture producer"),
  };
  function attempt(stage: "development" | "final") {
    const development = stage === "development";
    const outcome = development ? "passed" as const : "inconclusive" as const;
    const datasetSha256 = { training: hash(stage + " training"), holdout: hash(stage + " holdout") };
    const sourceRevision = development ? source.registrationRevision : "c".repeat(40);
    const sourceTreeSha256 = hash(stage + " source tree");
    const interval = { lower: development ? 0.1 : -0.1, upper: 0.4 };
    const metric = { value: 0.25, interval, unit: "balanced_accuracy", denominator: 4 };
    const report = {
      experimentId: protocol.experimentId, protocolId: protocol.id, protocolVersion: protocol.version,
      protocolSha256: source.protocolSha256, protocolCommit: source.registrationRevision,
      stage, attempt: 1, seed: protocol.dgp.seeds[stage], treeDirty: false,
      sourceRevision, sourceTreeSha256, datasetSha256,
      generatorVersion: protocol.dgp.version, generatorParamsSha256: source.generatorParamsSha256,
      producerVersions: protocol.engine.modules, producerSha256: { [producer]: source.producerSha256 },
      population: { training: { firms: 3 }, holdout: { firms: 4, realisedFailWithinHorizon: 2 } },
      bootstrap: { ...protocol.bootstrap, clusters: 4 },
      selection: {
        grid: [
          { level: 0, scenarioId: "mild", firms: 3, ladderBalancedAccuracy: 0.5, baselineBalancedAccuracy: 0.5 },
          { level: 1, scenarioId: "severe", firms: 3, ladderBalancedAccuracy: 0.75, baselineBalancedAccuracy: 0.5 },
        ],
        rule: protocol.selection.rule, ladderLevel: 1, ladderScenario: "severe", baselineLevel: 0, baselineScenario: "mild",
      },
      holdout: { firms: 4, realisedFailures: 2,
        ladder: { truePositive: 2, trueNegative: 1, falsePositive: 1, falseNegative: 0, balancedAccuracy: 0.75 },
        baseline: { truePositive: 1, trueNegative: 1, falsePositive: 1, falseNegative: 1, balancedAccuracy: 0.5 } },
      metrics: { [primary]: metric },
      contract: { criteria: protocol.criteria,
        metrics: [{ ...metric, id: primary, interval: [interval.lower, interval.upper] }],
        states: { computation: outcome as string }, criterionOutcomes: { [primary]: outcome } },
      notComputed: { "LCR/NSFR": "regulatory ratios need an approved jurisdiction rule pack; the producer returns null" },
    };
    const sha256 = write(archivePaths[stage], JSON.stringify(report));
    return { report, binding: { sha256, outcome, sourceRevision, sourceTreeSha256, datasetSha256 } };
  }
  const development = attempt("development");
  const final = attempt("final");
  const expected: LiquidityEvidencePins = { ...source, attempts: { development: development.binding, final: final.binding } };
  const rewriteFinal = (change: (report: typeof final.report) => void) => {
    // Give deliberate mutations matching test pins to exercise the semantic
    // checks after the independent byte check. The public CLI uses fixed pins.
    change(final.report);
    expected.attempts.final.sha256 = write(archivePaths.final, JSON.stringify(final.report));
  };
  return { root, expected, write, rewriteFinal };
}

test("separates the two attempts and keeps regulatory ratios unavailable", t => {
  const { root, expected } = fixture(t);
  const report = readLiquidityEvidence(root, expected);
  assert.deepEqual(report.attempts.map(a => [a.stage, a.outcome, a.firms, a.confidenceInterval, a.ladderScenario, a.baselineScenario]), [
    ["development", "passed", 4, [0.1, 0.4], "severe", "mild"],
    ["final", "inconclusive", 4, [-0.1, 0.4], "severe", "mild"],
  ]);
  assert.deepEqual(report.regulatory, { LCR: null, NSFR: null, reason: "approved_jurisdiction_rule_pack_required" });
});

test("fails when a final attempt is absent or malformed", t => {
  const { root, expected, write } = fixture(t);
  rmSync(join(root, archivePaths.final));
  assert.throws(() => readLiquidityEvidence(root, expected), /required archive file unavailable: .*final-attempt-1/);
  write(archivePaths.final, "{");
  assert.throws(() => readLiquidityEvidence(root, expected), /malformed archive JSON: .*final-attempt-1/);
});

test("fails on replaced report bytes or producer bytes", t => {
  const { root, expected, write, rewriteFinal } = fixture(t);
  const original = expected.attempts.final.sha256;
  rewriteFinal(report => { report.seed = 99; });
  const restoredPin = expected.attempts.final.sha256;
  expected.attempts.final.sha256 = original;
  assert.throws(() => readLiquidityEvidence(root, expected), /archive SHA-256 mismatch: .*final-attempt-1/);
  expected.attempts.final.sha256 = restoredPin;
  write(archivePaths.producer, "changed producer");
  assert.throws(() => readLiquidityEvidence(root, expected), /archive SHA-256 mismatch: .*liquidity_stress.py/);
});

test("rejects a stage swap or substituted data identity under matching bytes", async t => {
  await t.test("stage", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.stage = "development"; });
    assert.throws(() => readLiquidityEvidence(root, expected), /final attempt or registration identity mismatch/);
  });
  await t.test("holdout identity", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.datasetSha256 = { ...report.datasetSha256, holdout: hash("different holdout") }; });
    assert.throws(() => readLiquidityEvidence(root, expected), /final attempt provenance mismatch/);
  });
});

test("rejects malformed and mismatched intervals and denominators", async t => {
  await t.test("reversed interval", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.contract.metrics[0].interval = [0.4, -0.1]; });
    assert.throws(() => readLiquidityEvidence(root, expected), /invalid uncertainty interval/);
  });
  await t.test("different valid interval", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.contract.metrics[0].interval = [-0.2, 0.3]; });
    assert.throws(() => readLiquidityEvidence(root, expected), /contract metric mismatch/);
  });
  await t.test("wrong number of firms", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => {
      report.metrics[primary].denominator = 5;
      report.contract.metrics[0].denominator = 5;
    });
    assert.throws(() => readLiquidityEvidence(root, expected), /holdout denominator mismatch/);
  });
});

test("rejects a promoted outcome, a nonwinning scenario, or an asserted ratio", async t => {
  await t.test("promoted final", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.contract.states.computation = "passed"; });
    assert.throws(() => readLiquidityEvidence(root, expected), /final reported outcome mismatch/);
  });
  await t.test("wrong scenario", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.selection.baselineScenario = "severe"; });
    assert.throws(() => readLiquidityEvidence(root, expected), /baseline scenario identity mismatch/);
  });
  await t.test("asserted LCR or NSFR", t => {
    const { root, expected, rewriteFinal } = fixture(t);
    rewriteFinal(report => { report.notComputed["LCR/NSFR"] = "LCR and NSFR passed"; });
    assert.throws(() => readLiquidityEvidence(root, expected), /regulatory scope mismatch/);
  });
});
