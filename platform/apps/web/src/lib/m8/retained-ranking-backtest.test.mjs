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
