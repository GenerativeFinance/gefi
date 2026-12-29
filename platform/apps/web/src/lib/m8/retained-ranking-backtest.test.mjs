import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rankingBacktest as result } from "./retained-ranking-backtest.ts";

function retainedArtifact(url, digest) {
  const [, path] = new URL(url).pathname.split(/\/blob\/[a-f0-9]{40}\/platform\/evaluation\//);
  const bytes = readFileSync(new URL("../../../../../evaluation/" + path, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
  return JSON.parse(bytes);
}

const report = retainedArtifact(result.reportUrl, result.reportSha256);
const protocol = retainedArtifact(result.protocolUrl, result.protocolSha256);

test("retained ranking detail identifies the exact final report, protocol and model", () => {
  assert.equal(result.model, "GF-M67");
  assert.equal(result.modelVersion, protocol.producer.ranking);
  assert.equal(result.experiment, report.experimentId);
  assert.equal(result.experiment, protocol.experimentId);
  assert.equal(result.attempt, "final-attempt-1");
  assert.equal(report.stage, "final");
  assert.equal(result.scope, "public_synthetic_walk_forward");
  assert.equal(result.status, "passed");
  assert.equal(result.status, report.status);
  assert.equal(result.status, report.contract.criterionOutcomes["net-spread-advantage"]);
  assert.match(result.protocolUrl, new RegExp(report.protocolCommit));
});

test("every displayed date comes from the scored final report and matches the registered window", () => {
  assert.equal(result.scoredWindows, 12);
  assert.equal(result.declaredWindows, 12);
  assert.equal(result.firms, 40);
  assert.deepEqual(result.windows.map(({ id, cutoff, start, end }) => [id, cutoff, start, end]),
    protocol.partitions.final.windows.map(({ id, cutoff, outcomeStart, outcomeEnd }) => [id, cutoff, outcomeStart, outcomeEnd]));
  for (const method of Object.values(report.methods)) {
    assert.deepEqual(method.periods.map((period) => [period.periodId, period.publishedCutoff, period.outcomeStartDate, period.outcomeEndDate]),
      result.windows.map(({ id, cutoff, start, end }) => [id, cutoff, start, end]));
  }
  assert.deepEqual(result.development, { windows: 6, start: "2027-01-05", end: "2027-06-25" });
  assert.equal(result.maxFilingAgeDays, 55);
});

test("retained spread, paired interval and cost all match the registered comparator", () => {
  assert.equal(protocol.comparison.primary, "globalWinsor");
  assert.equal(protocol.comparison.baseline, "momentumOnly");
  assert.equal(result.comparator.name, "Momentum-only");
  assert.equal(result.costPerLegReplacement * 10_000, 20);
  assert.equal(result.comparator.rule, protocol.comparison.rule);
  for (const method of [protocol.comparison.primary, protocol.comparison.baseline]) {
    for (const period of report.methods[method].periods) {
      const cost = result.costPerLegReplacement * (period.topTurnover + period.bottomTurnover);
      assert.ok(Math.abs(period.topMinusBottomNet - (period.topMinusBottom - cost)) < 1e-12);
    }
  }
  assert.equal((result.primary.netSpread * 10_000).toFixed(1), "257.7");
  assert.equal((result.comparator.netSpread * 10_000).toFixed(1), "140.8");
  assert.deepEqual([result.advantage.value, result.advantage.low, result.advantage.high].map((value) => (value * 10_000).toFixed(1)),
    ["116.9", "20.0", "234.2"]);
  assert.equal(result.advantage.confidence, 0.95);
});

test("each window row is the committed pair, and the difference is the report's own paired figure", () => {
  const model = report.methods[protocol.comparison.primary].periods;
  const other = report.methods[protocol.comparison.baseline].periods;
  assert.equal(result.windows.length, 12);
  result.windows.forEach((window, index) => {
    assert.equal(window.id, model[index].periodId);
    assert.equal(window.id, other[index].periodId);
    assert.equal(window.model.netSpread, model[index].topMinusBottomNet);
    assert.equal(window.comparator.netSpread, other[index].topMinusBottomNet);
    assert.equal(window.difference, report.pairedNetSpreadDifference[index]);
    assert.ok(Math.abs(window.model.netSpread - window.comparator.netSpread - window.difference) < 1e-12);
    for (const [leg, period] of [[window.model, model[index]], [window.comparator, other[index]]]) {
      assert.ok(Math.abs(leg.netSpread - (leg.grossSpread - leg.cost)) < 1e-12);
      assert.equal(leg.cost, result.costPerLegReplacement * (period.topTurnover + period.bottomTurnover));
      assert.deepEqual([leg.rankCorrelation, leg.topTurnover, leg.bottomTurnover, leg.rankAndSourceSha256],
        [period.rankInformationCoefficient, period.topTurnover, period.bottomTurnover, period.rankAndSourceSha256]);
      assert.match(leg.rankAndSourceSha256, /^[a-f0-9]{64}$/);
    }
    assert.notEqual(window.model.rankAndSourceSha256, window.comparator.rankAndSourceSha256);
    assert.deepEqual([window.tooNewExcluded, window.tooOldExcluded], [model[index].coverage.lookAheadObservationsExcluded, model[index].coverage.staleObservationsExcluded]);
  });
  const mean = result.windows.reduce((sum, window) => sum + window.difference, 0) / result.windows.length;
  assert.ok(Math.abs(mean - result.advantage.value) < 1e-12);
});

test("the model is behind the comparator in exactly four windows, and ahead does not mean a gain", () => {
  assert.deepEqual(result.windows.filter((window) => window.ahead === "comparator").map((window) => window.id), ["2028-01", "2028-02", "2028-04", "2028-11"]);
  assert.deepEqual(result.windows.filter((window) => window.ahead === "comparator").map((window) => (window.difference * 10_000).toFixed(1)), ["-63.8", "-129.3", "-90.6", "-19.7"]);
  assert.deepEqual(result.windowSummary, { modelAhead: 8, modelBehind: 4, modelNetLoss: ["2028-05", "2028-11"] });
  const may = result.windows.find((window) => window.id === "2028-05");
  assert.deepEqual([may.ahead, (may.model.netSpread * 10_000).toFixed(1)], ["model", "-48.1"]);
  assert.equal(result.windows.every((window) => window.ahead !== "neither"), true);
});

test("the names scored are the same in every window and the exclusions are the report's", () => {
  assert.deepEqual(result.names, { scored: 39, eligible: 40, partialFactorData: 1 });
  for (const method of Object.values(report.methods)) {
    for (const period of method.periods) {
      assert.deepEqual([period.coverage.ranked, period.coverage.universe, period.partialCoverageCount], [39, 40, 1]);
    }
  }
  assert.deepEqual([Math.min(...result.windows.map((window) => window.tooOldExcluded)), Math.max(...result.windows.map((window) => window.tooOldExcluded))], [0, 1160]);
  assert.deepEqual(result.limitations, report.limitations);
  assert.match(result.limitations.join(" "), /percentile interval is exploratory on a small declared sample/);
});

test("the development attempt's stored figures and digest match the committed file", () => {
  const stored = result.attempts.development;
  const development = retainedArtifact(stored.url, stored.sha256);
  const metric = development.contract.metrics.find((item) => item.id === "net-spread-advantage");
  assert.equal(development.stage, "development");
  assert.equal(development.experimentId, result.experiment);
  assert.equal(development.protocolSha256, result.protocolSha256);
  assert.equal(stored.status, development.status);
  assert.equal(stored.status, "inconclusive");
  assert.equal(stored.status, development.contract.criterionOutcomes["net-spread-advantage"]);
  assert.equal(stored.windows, development.contract.metrics.find((item) => item.id === "scored-window-share").denominator);
  assert.equal(stored.windows, result.development.windows);
  assert.deepEqual(stored.advantage, { value: metric.value, low: metric.interval[0], high: metric.interval[1] });
  assert.deepEqual([stored.advantage.value, stored.advantage.low, stored.advantage.high].map((value) => (value * 10_000).toFixed(1)), ["160.2", "-49.7", "326.9"]);
  // The final report names the revision that already held the development report.
  assert.match(stored.url, new RegExp(report.sourceRevision));
  assert.deepEqual(result.attempts.final, { attempt: "final-attempt-1", status: "passed", windows: 12 });
});

test("the other two variants are listed as sensitivity checks of the same study", () => {
  assert.deepEqual(result.sensitivity.map((item) => [item.name, (item.netSpread * 10_000).toFixed(1)]),
    [["Global unclipped multifactor", "182.0"], ["Sector-winsorized multifactor", "224.8"]]);
});
