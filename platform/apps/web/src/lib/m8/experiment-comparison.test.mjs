import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { comparisonIssue } from "./experiment-comparison.ts";

const evidence = JSON.parse(readFileSync(new URL("../../../scripts/fixtures/experiment-receipt-comparison.json", import.meta.url), "utf8"));

test("retained compatible receipts keep the pass and failure as separate outcomes", () => {
  const { baseline: left, comparison: right, foreign } = evidence;
  assert.equal(comparisonIssue(left, right), null);
  assert.deepEqual([left.result.wire.status, right.result.wire.status], ["passed", "failed"]);
  assert.equal(comparisonIssue(left, foreign), "The receipts belong to different recorded projects.");
});

test("a different experiment version cannot compare even with unchanged criteria", () => {
  const altered = structuredClone(evidence.comparison);
  altered.plan.version = altered.result.experimentVersion = "v2";
  const [left, right] = [evidence.baseline, altered];
  assert.equal(left.result.criteriaDigest, right.result.criteriaDigest);
  assert.equal(comparisonIssue(left, right), "The recorded experiment versions differ.");
});

test("a shared observation in different units cannot compare", () => {
  const [left, right] = structuredClone([evidence.baseline, evidence.comparison]);
  left.result.metrics.push({ id: "extra-duration", unit: "ms", denominator: null, value: 10, interval: null });
  right.result.metrics.push({ id: "extra-duration", unit: "seconds", denominator: null, value: 10, interval: null });
  assert.equal(comparisonIssue(left, right), "A shared metric uses different units.");
});
