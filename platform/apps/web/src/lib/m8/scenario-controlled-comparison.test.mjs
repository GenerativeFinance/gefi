import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { CONTROLLED_PAIR_SHA256, decodeControlledPair, verifyControlledPair, monthlyClosingQuantiles, readPairSelection, receiptsReduction, ranked } from "./scenario-controlled-comparison.ts";
const bytes = readFileSync(new URL("../../../public/scenario-stress-worked-pair.json", import.meta.url));
const raw = () => JSON.parse(bytes);

test("supplied worked bytes and both full input digests verify, preserving not_run scope", async () => {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), CONTROLLED_PAIR_SHA256);
  const pair = await verifyControlledPair(bytes);
  assert.equal(pair.usedRegisteredHoldout, false);
  for (const value of Object.values(pair.variants)) {
    assert.equal(value.input.history.length, 60);
    assert.equal(value.output.paths.length, 40);
    assert.equal(value.output.experimentStatus, "not_run");
    assert.equal(value.output.assurance, "unsupported_complete_workload");
  }
  assert.equal(receiptsReduction(pair), "20.0%");
  const normal = BigInt(pair.variants.normal.output.cumulativeNetMinorQuantiles["0.5"]);
  const stress = BigInt(pair.variants.stress.output.cumulativeNetMinorQuantiles["0.5"]);
  assert.equal(stress - normal, -1194089n);
  assert.equal(normal - stress, 1194089n);
  assert.equal(monthlyClosingQuantiles(pair.variants.normal.output)[5].p50, 9770441n);
  assert.equal(monthlyClosingQuantiles(pair.variants.stress.output)[5].p50, 8576352n);
});
test("complete comparison validation never mutates either input or paths", () => {
  const input = raw(), snapshot = structuredClone(input);
  decodeControlledPair(input);
  assert.deepEqual(input, snapshot);
});
test("matching input/history/seed and producer identity cannot be silently reassigned", () => {
  for (const [field, value] of [["seed", 8], ["currency", "EUR"], ["paths", 0], ["method", "seasonal_naive_bootstrap"], ["openingCashMinor", "5000001"]]) {
    const pair = raw(); pair.variants.stress.input[field] = value;
    assert.throws(() => decodeControlledPair(pair), undefined, field);
  }
  const source = raw(); source.variants.stress.input.history[0].receiptsMinor = "1000001";
  assert.throws(() => decodeControlledPair(source), /history/);
  const version = raw(); version.variants.stress.output.modelVersion = "cashflow-generator-1.3.0";
  assert.throws(() => decodeControlledPair(version));
});
test("incomplete, missing, negative and invalid int64 cash records are refused", () => {
  for (const value of [undefined, null, "", "-1", "9223372036854775808"]) {
    const pair = raw(); pair.variants.stress.output.paths[0].receiptsMinor[0] = value;
    assert.throws(() => decodeControlledPair(pair));
  }
  const incomplete = raw(); incomplete.variants.normal.output.paths[0].paymentsMinor.pop();
  assert.throws(() => decodeControlledPair(incomplete));
  const empty = raw(); empty.variants.normal.output.paths = [];
  assert.throws(() => decodeControlledPair(empty));
});
test("independent exact cash, nearest-rank and crossing recomputation catch corrupt outputs", () => {
  for (const corrupt of [p => p.variants.normal.output.paths[0].closingCashMinor[0] = "5711060", p => p.variants.stress.output.cumulativeNetMinorQuantiles["0.05"] = "3576352", p => p.variants.stress.output.projectedZeroCash.pathsCrossing = 1, p => p.meanSixMonthReceiptsMinor.normal.numerator = "47763518", p => p.stressToNormalMeanReceiptsRatio.numerator = "76421610"]) {
    const pair = raw(); corrupt(pair); assert.throws(() => decodeControlledPair(pair));
  }
});
test("calendar cutoffs, reporting boundaries and each input/output condition are bound", () => {
  for (const corrupt of [p => p.variants.normal.input.history[59].month = "2025-01", p => p.variants.stress.output.horizonMonths[1] = "2025-03", p => p.variants.stress.input.condition[0] = false, p => p.variants.stress.output.condition[0] = false, p => p.variants.normal.input.condition = [true, true, true, true, true, true]]) {
    const pair = raw(); corrupt(pair); assert.throws(() => decodeControlledPair(pair));
  }
});
test("rank convention includes zero and negative observations without Number conversion", () => {
  const values = [9223372036854775807n, -5n, 0n, 1n];
  assert.equal(ranked(values, .05), -5n);
  assert.equal(ranked(values, .5), 0n);
  assert.equal(ranked(values, .95), 9223372036854775807n);
  assert.deepEqual(values, [9223372036854775807n, -5n, 0n, 1n]);
  assert.throws(() => ranked([], .5)); assert.throws(() => ranked(values, 0)); assert.throws(() => ranked(values, NaN));
});
test("altered, truncated or reformatted wire bytes fail before publishing any result", async () => {
  for (const changed of [Buffer.concat([bytes, Buffer.from("\n")]), bytes.subarray(0, bytes.length - 5), Buffer.from(JSON.stringify(raw()))]) await assert.rejects(verifyControlledPair(changed), /bytes do not match/);
});

test("URL selection binds both comparison roles and the exact trajectory without consuming unrelated run hints", () => {
  assert.deepEqual(readPairSelection(new URLSearchParams("run=RUN-2291&compare=RUN-2292")), {
    kind: "ready", base: "stress", comparison: "normal", path: 1,
  });
  assert.deepEqual(readPairSelection(new URLSearchParams("workedBase=normal&workedCompare=stress&workedPath=40")), {
    kind: "ready", base: "normal", comparison: "stress", path: 40,
  });
});

test("explicit incomplete, incompatible and ambiguous selections never fall back to a different comparison", () => {
  for (const query of ["workedBase=normal", "workedCompare=stress", "workedBase=&workedCompare=stress"]) {
    assert.equal(readPairSelection(new URLSearchParams(query)).kind, "incomplete");
  }
  for (const query of [
    "workedBase=normal&workedCompare=normal", "workedBase=normal&workedCompare=unrelated",
    "workedBase=normal&workedBase=stress&workedCompare=stress", "workedPath=41", "workedPath=1&workedPath=2",
  ]) assert.equal(readPairSelection(new URLSearchParams(query)).kind, "incompatible", query);
});
