import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { checkExecutionEvidence, executionSources, selectExecutionRecord, exactRatio } from "./execution-receipt.ts";

const clone = value => JSON.parse(JSON.stringify(value));
test("web-only build assets retain the exact original bytes without external build-context imports", () => {
  for (const [index, name] of ["report", "protocol", "worked"].entries()) {
    const source = executionSources.reference.sources[index];
    const bundled = readFileSync(new URL(`./execution-receipt-assets/${name}.json`, import.meta.url));
    assert.equal(createHash("sha256").update(bundled).digest("hex"), source.sha256);
    assert.deepEqual(bundled, readFileSync(new URL(`../../../../../${source.path}`, import.meta.url)));
  }
  assert.deepEqual(readFileSync(new URL("./execution-receipt-assets/reference.json", import.meta.url)),
    readFileSync(new URL("../../../../../evaluation/fixtures/gfm73-execution-reader-v1.json", import.meta.url)));
  const imports = readFileSync(new URL("./execution-receipt.ts", import.meta.url), "utf8");
  assert.doesNotMatch(imports, /from ["']\.\.\//);
});
test("all twelve retained learned rows keep parent quantities, horizon and exact policy identity together", async () => {
  const evidence = await checkExecutionEvidence(clone(executionSources));
  for (const expected of executionSources.reference.expected) {
    const id = `${executionSources.report.attemptId}/${expected.key}/learned`;
    const { status, record } = selectExecutionRecord(evidence, id);
    assert.equal(status, "available");
    for (const key of ["requestedQuantity", "executedQuantity", "unfilledQuantity", "horizonMs", "policyVersion"])
      assert.equal(record[key], expected[key], `${id} ${key}`);
    assert.equal(record.unit, "shares");
    assert.equal(record.plannedHorizonBuckets, 2);
    assert.equal(record.bucketDurationMs, 250);
    assert.equal(record.policySourceSha, "87958dd7d8326da6dafc786bcc7587faa7e4e529");
    assert.equal(record.requestedQuantity, record.executedQuantity + record.unfilledQuantity);
    assert.equal(record.trajectory.reduce((sum, step) => sum + step.executedShares, 0), record.executedQuantity);
    assert.ok(record.benchmark.label.includes("TWAP"));
  }
  assert.equal(evidence.records.length, 13);
});
test("an incomplete replay is not an interrupted attempt, and expired intent is not a second parent order", async () => {
  const evidence = await checkExecutionEvidence();
  const row = scenario => evidence.records.find(r => r.scenario === scenario && r.simulator === "displayed-book");
  assert.equal(row("shallow-rally").status, "incomplete_unfilled");
  assert.equal(row("no-liquidity").executedQuantity, 0);
  assert.equal(row("no-liquidity").unfilledQuantity, 10);
  const latency = row("latency-selloff");
  assert.equal(latency.requestedQuantity, 10);
  assert.equal(latency.trajectory.reduce((sum, step) => sum + step.proposedShares, 0), 15);
  assert.equal(latency.executedQuantity, 10);
  assert.equal(latency.status, "complete");
});
test("interrupted fixture keeps its open remainder and has no benchmark, cost, or admitted attempt", async () => {
  const evidence = await checkExecutionEvidence();
  const interrupted = evidence.records.at(-1);
  assert.equal(interrupted.status, "interrupted");
  assert.deepEqual([interrupted.requestedQuantity, interrupted.executedQuantity, interrupted.unfilledQuantity], [10, 2, 8]);
  assert.equal(interrupted.horizonMs, 500);
  assert.equal(interrupted.observedBuckets, 1);
  assert.equal(interrupted.benchmark, null);
  assert.equal(interrupted.shortfallMinor, null);
  assert.equal(interrupted.penalizedCostBps, null);
  assert.match(interrupted.attemptId, /No admitted attempt/);
  assert.equal(evidence.admission, "not_admitted");
});
test("round-trip preserves one selected result and every ratio without number coercion", async () => {
  const evidence = await checkExecutionEvidence();
  assert.deepEqual(JSON.parse(JSON.stringify(evidence)), evidence);
  const record = evidence.records[0];
  assert.equal(exactRatio(record.shortfallMinor), "300/7");
  assert.equal(exactRatio(record.penalizedCostBps), "3000/7");
  assert.equal(exactRatio({ numerator: "900719925474099312345", denominator: "7" }), "900719925474099312345/7");
});
for (const key of ["report", "protocol", "worked", "reference"]) test(`missing ${key} withholds the entire result`, async () => {
  const input = clone(executionSources); delete input[key];
  await assert.rejects(checkExecutionEvidence(input), new RegExp(`Missing ${key}`));
});
for (const [label, change] of [
  ["policy version", source => source.report.policy.version = "execution-policy-1.0.0"],
  ["horizon", source => source.protocol.computeBounds.bucketsPerCase = 3],
  ["parent quantity", source => source.protocol.order.quantity = 11],
  ["executed quantity", source => source.report.rows[0].filledShares = 9],
  ["invented interrupted benchmark", source => source.reference.interrupted.benchmark = { cost: 0 }],
  ["substituted policy export", source => source.worked.observedOutput.modelVersion = "new-version"],
]) test(`mismatched ${label} is refused, without silently relabeling retained evidence`, async () => {
  const input = clone(executionSources); change(input);
  await assert.rejects(checkExecutionEvidence(input), /Mismatched/);
});
test("selection miss and rapid switches cannot keep another record's quantities or benchmark", async () => {
  const evidence = await checkExecutionEvidence();
  for (let i = 0; i < 20; i++) {
    assert.equal(selectExecutionRecord(evidence, evidence.records[0].id).record.executedQuantity, 10);
    const missing = selectExecutionRecord(evidence, "not-retained");
    assert.equal(missing.status, "unavailable"); assert.equal(missing.record, undefined);
    assert.equal(selectExecutionRecord(evidence, evidence.records.at(-1).id).record.benchmark, null);
  }
});
test("readback leaves frozen artifacts and experiment outcomes unchanged", async () => {
  const input = clone(executionSources), before = JSON.stringify(input);
  const evidence = await checkExecutionEvidence(input);
  assert.equal(JSON.stringify(input), before);
  assert.ok(Object.isFrozen(evidence));
  assert.ok(Object.isFrozen(evidence.records[0]));
  assert.equal(evidence.comparisonStatus, "passed");
  assert.equal(evidence.empiricalStatus, "not_run");
  assert.equal(evidence.uncertainty, "unmeasured_synthetic_design");
  for (const source of evidence.sources) {
    const bytes = readFileSync(new URL(`../../../../../${source.path}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha256);
  }
});
