// #99: the comparison answers which input moved cash below zero and when, from the exact run periods.
import assert from "node:assert/strict";
import test from "node:test";
import { comparisonOutcome } from "./comparison-outcome.ts";
import { initialRuns, summarizeRun } from "./model-workspace.ts";

const [baseline, downside] = initialRuns();

test("a shortfall in one run names its first negative month and the inputs that differ", () => {
  const outcome = comparisonOutcome(baseline, downside);
  assert.equal(outcome.sameRun, false);
  assert.deepEqual(outcome.changed.map((a) => a.id), ["A-03"]);
  const [base, comparison] = outcome.rows;
  assert.equal(base.closing, summarizeRun(baseline).closing);
  assert.equal(base.firstNegative, null);
  assert.equal(comparison.firstNegative, "Aug 2028");
  assert.equal(comparison.firstNegative, summarizeRun(downside).firstNegative.label);
  assert.equal(
    outcome.shortfall,
    "Cash first goes below zero in Aug 2028 under RUN-2292 (comparison) only; RUN-2291 stays at or above zero through Dec 2028. The only inputs that differ: A-03 Revenue growth.",
  );
});

test("swapping the runs keeps the same facts with the roles exchanged", () => {
  const forward = comparisonOutcome(baseline, downside);
  const swapped = comparisonOutcome(downside, baseline);
  assert.deepEqual(swapped.rows.map((r) => r.runId), forward.rows.map((r) => r.runId).reverse());
  assert.deepEqual(swapped.rows.map((r) => r.firstNegative), forward.rows.map((r) => r.firstNegative).reverse());
});

test("comparing a run with itself is stated, not shown as a zero difference", () => {
  const outcome = comparisonOutcome(baseline, baseline);
  assert.equal(outcome.sameRun, true);
  assert.match(outcome.shortfall, /^Base and comparison are both RUN-2291\. A comparison needs two different runs, so no difference is calculated and no zero is shown as a result\.$/);
});
