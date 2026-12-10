import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkExecutionEvidence, executionSources, selectExecutionRecord } from "./execution-receipt.ts";

const fixture = JSON.parse(readFileSync(new URL("../../../../../evaluation/fixtures/gfm73-comparison-parity-v1.json", import.meta.url)));
const copy = value => JSON.parse(JSON.stringify(value));
const scenario = source => source.protocol.scenarios.find(row => row.id === fixture.scenario);
const nativeRow = (source, policy) => source.report.rows.find(row => row.scenarioId === fixture.scenario &&
  row.simulator === fixture.simulator && row.policy === policy);

test("accepted paper comparison preserves independently reconciled incomplete learned, arrival and TWAP results", async () => {
  const source = copy(executionSources), before = JSON.stringify(source);
  const evidence = await checkExecutionEvidence(source);
  const { record } = selectExecutionRecord(evidence, `${source.report.attemptId}/${fixture.scenario}/${fixture.simulator}/learned`);
  assert.equal(record.requestedQuantity, fixture.configuration.order.quantity);
  assert.equal(record.horizonMs, 500);
  assert.equal(record.plannedHorizonBuckets, 2);
  assert.equal(record.bucketDurationMs, 250);
  assert.deepEqual(scenario(source).book, fixture.configuration.book);
  assert.equal(record.policyVersion, source.worked.observedOutput.modelVersion);
  for (const [policy, expected] of Object.entries(fixture.expected)) {
    const row = nativeRow(source, policy);
    assert.equal(row.filledShares + row.unfilledShares, 10);
    assert.deepEqual(row.buckets.map(step => step.bucket), [0, 1]);
    for (const [field, value] of Object.entries(expected)) {
      const actual = field === "buckets" ? row.buckets.map(step =>
        Object.fromEntries(Object.keys(value[0]).map(key => [key, step[key]]))) : row[field];
      assert.deepEqual(actual, value, `${policy}/${field}`);
    }
  }
  assert.equal(record.executedQuantity, 7);
  assert.equal(record.unfilledQuantity, 3);
  assert.equal(record.benchmark.executedQuantity, 7);
  assert.equal(record.benchmark.unfilledQuantity, 3);
  assert.deepEqual(record.benchmark.penalizedCostBps, { numerator: "346641", denominator: "125" });
  assert.deepEqual(nativeRow(source, "arrival").penalizedCostBps, { numerator: "652601", denominator: "125" });
  assert.equal(evidence.empiricalStatus, "not_run");
  assert.equal(evidence.admission, "not_admitted");
  assert.equal(JSON.stringify(source), before);
});

const incomparable = [
  ["different initial parent quantity", source => { source.protocol.order.quantity = 20; }],
  ["different horizon bucket count", source => { source.protocol.computeBounds.bucketsPerCase = 1; }],
  ["same bucket count with a different elapsed horizon", source => { source.reference.clock.bucketDurationMs = 500; }],
  ["zero-spread substitute", source => { scenario(source).book.halfSpread = [0, 0]; }],
  ["changed fee model", source => { scenario(source).book.feeBps = "0"; }],
  ["changed response delay", source => { scenario(source).book.latency = 1; }],
  ["removed residual penalty", source => { source.protocol.completionPenaltyBps = "0"; }],
  ["changed terminal mark for incomplete shares", source => { source.protocol.terminalReference = "Arrival mark replaces terminal mark"; }],
  ["filled-notional denominator", source => { source.protocol.metrics.cost = "Divide cost by filled notional only"; }],
  ["complete-orders-only benchmark population", source => { source.protocol.metrics.tail = "Discard unfinished orders from means and tails"; }],
  ["missing incomplete benchmark records", source => {
    source.report.rows = source.report.rows.filter(row => row.scenarioId !== fixture.scenario || row.simulator !== fixture.simulator);
  }],
  ["same-scenario TWAP from a different simulator", source => {
    const wanted = nativeRow(source, "twap");
    const other = source.report.rows.find(row => row.scenarioId === fixture.scenario && row.simulator === "linear-impact" && row.policy === "twap");
    Object.assign(wanted, other, { simulator: fixture.simulator });
  }],
  ["per-benchmark configuration override", source => { nativeRow(source, "twap").configuration = { spread: "none", completionPenaltyBps: "0" }; }],
  ["absent spread information", source => { delete scenario(source).book.halfSpread; }],
  ["absent incomplete-order policy", source => { delete source.protocol.completionPenaltyBps; }],
  ["different #755 test population with the same 7/10 fill count", source => {
    const other = source.worked.observedOutput.test.records[0].schedules.learned;
    assert.deepEqual([other.filledShares, other.unfilledShares], [7, 3]);
    assert.equal(source.worked.observedOutput.horizonBuckets, 2);
    assert.equal(source.worked.input.order.quantity, 10);
    source.report = copy(source.worked.observedOutput);
  }],
];
for (const [label, change] of incomparable) test(`existing reader withholds incomparable configuration: ${label}`, async () => {
  const source = copy(executionSources);
  change(source);
  const supplied = JSON.stringify(source);
  await assert.rejects(checkExecutionEvidence(source), /Mismatched .* artifact/);
  assert.equal(JSON.stringify(source), supplied, "rejection must not repair/relabel input or recalculate costs");
});

test("incomparability checks preserve complete historical source objects and accepted costs", async () => {
  const before = JSON.stringify(executionSources);
  for (const [, change] of incomparable) {
    const source = copy(executionSources);
    change(source);
    await assert.rejects(checkExecutionEvidence(source));
  }
  const evidence = await checkExecutionEvidence();
  const selected = evidence.records.find(row => row.scenario === fixture.scenario && row.simulator === fixture.simulator);
  assert.deepEqual(selected.penalizedCostBps, fixture.expected.learned.penalizedCostBps);
  assert.equal(JSON.stringify(executionSources), before);
});
