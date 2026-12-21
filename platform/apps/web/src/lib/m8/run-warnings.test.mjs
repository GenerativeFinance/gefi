import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft, calculateSessionRun, initialRuns } from "./model-workspace.ts";
import { calculationWarnings, comparedRunWarnings } from "./run-warnings.ts";

const runAt = (growth) => {
  const result = calculateSessionRun({ ...baselineDraft(), "A-03": growth }, 1);
  assert.ok(result.ok);
  return result.run;
};

test("the baseline returns no warning", () => {
  const [baseline] = initialRuns();
  assert.deepEqual(calculationWarnings(baseline), []);
});

test("the 3% run warns about the last 4 month-ends, Sep – Dec 2028, with a growing shortfall", () => {
  assert.deepEqual(calculationWarnings(runAt("3")), [
    {
      code: "cash_below_zero_at_end",
      message:
        "Cash is below zero for the last 4 month-ends of the period (Sep – Dec 2028) and the shortfall grows each month. No financing is modelled.",
    },
  ]);
});

test("RUN-2292 warns about the last 5 month-ends, Aug – Dec 2028", () => {
  const [, downside] = initialRuns();
  const [warning] = calculationWarnings(downside);
  assert.match(warning.message, /^Cash is below zero for the last 5 month-ends of the period \(Aug – Dec 2028\) and the shortfall grows each month\./);
});

test("a run that recovers before the end has no trailing warning; a shrinking shortfall does not claim growth", () => {
  const recovering = { periods: [{ label: "Jan 2027", cash: -1 }, { label: "Feb 2027", cash: 5 }] };
  assert.deepEqual(calculationWarnings(recovering), []);
  const shrinking = { periods: [{ label: "Nov 2028", cash: -10 }, { label: "Dec 2028", cash: -5 }] };
  assert.equal(
    calculationWarnings(shrinking)[0].message,
    "Cash is below zero for the last 2 month-ends of the period (Nov – Dec 2028). No financing is modelled.",
  );
  const single = { periods: [{ label: "Nov 2028", cash: 1 }, { label: "Dec 2028", cash: -5 }] };
  assert.equal(
    calculationWarnings(single)[0].message,
    "Cash is below zero for the last month-end of the period (Dec 2028). No financing is modelled.",
  );
});

test("a comparison run's warning travels with it, named by role and run ID", () => {
  const [baseline, downside] = initialRuns();
  const warnings = comparedRunWarnings(baseline, downside);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].role, "Comparison");
  assert.equal(warnings[0].runId, "RUN-2292");
  assert.match(warnings[0].message, /last 5 month-ends of the period \(Aug – Dec 2028\)/);
  const local = runAt("3");
  assert.deepEqual(comparedRunWarnings(local, baseline).map((w) => [w.role, w.runId]), [["Base", local.id]]);
  assert.deepEqual(comparedRunWarnings(downside, downside).map((w) => w.role), ["Base"]);
  assert.deepEqual(comparedRunWarnings(baseline), []);
});
