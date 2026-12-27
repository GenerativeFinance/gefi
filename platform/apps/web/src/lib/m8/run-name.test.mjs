import assert from "node:assert/strict";
import test from "node:test";
import { baselineDraft, calculateSessionRun, initialRuns, reportExport } from "./model-workspace.ts";
import { comparisonReport } from "./report-comparison.ts";
import { citation, hasEnteredFigures, runName, withRunNames } from "./run-name.ts";

const local = (changes, sequence = 1) => {
  const result = calculateSessionRun({ ...baselineDraft(), ...changes }, sequence);
  assert.ok(result.ok);
  return result.run;
};
const [baseline] = initialRuns();

test("a local run is named after the inputs that differ from the sample", () => {
  assert.equal(runName(local({ "A-03": "3" })), "Custom 3% growth");
  assert.equal(runName(local({ "A-03": "2.5" })), "Custom 2.5% growth");
  assert.equal(runName(local({ "A-03": "4", "A-04": "70" })), "Custom 4% growth, 70% gross margin");
  assert.equal(runName(local({ "A-01": "5,000,000" })), "Custom USD 5,000,000 opening cash");
  assert.equal(runName(local({})), "Custom run, sample inputs");
});

test("three or more changed inputs give a count and the start of the run's own ID", () => {
  const run = local({ "A-03": "4", "A-04": "70", "A-06": "2" });
  assert.match(runName(run), /^Custom run [0-9a-f]{6}, 3 inputs changed$/);
  assert.ok(run.id.startsWith(`LOCAL-RUN-${runName(run).slice("Custom run ".length, "Custom run ".length + 6)}`));
});

test("two different runs in one tab never share a name", () => {
  // The calculator and the model builder number their own runs, so both of these are "session revision 1".
  const fromCalculator = local({ "A-03": "4", "A-04": "70", "A-06": "2" }, 1);
  const fromBuilder = local({ "A-03": "5", "A-04": "70", "A-06": "2" }, 1);
  assert.equal(fromCalculator.assumptionVersion, fromBuilder.assumptionVersion);
  assert.notEqual(runName(fromCalculator), runName(fromBuilder));
  // Amounts that differ in a far decimal are two runs, so they are two names.
  assert.notEqual(runName(local({ "A-01": "5000000.0001" })), runName(local({ "A-01": "5000000.0002" })));
});

test("a run holds entered figures as soon as one input is not the sample value", () => {
  const entered = local({ "A-03": "3" });
  assert.equal(hasEnteredFigures(entered), true);
  // Calculated here from the untouched sample inputs, and the two sample runs themselves.
  assert.equal(hasEnteredFigures(local({})), false);
  assert.equal(hasEnteredFigures(baseline), false);
  // A comparison with one entered side holds entered figures; without a comparison the second side is absent.
  assert.equal(hasEnteredFigures(baseline, entered), true);
  assert.equal(hasEnteredFigures(baseline, undefined), false);
});

test("fixtures keep their IDs and the name never carries a local run's ID", () => {
  for (const run of initialRuns()) assert.equal(runName(run), run.id);
  const run = local({ "A-03": "3" });
  assert.ok(!runName(run).includes("LOCAL-RUN"));
  assert.equal(citation(run, "D-05/24"), "D-05/24");
  assert.equal(citation(baseline, "D-05/24"), "RUN-2291/D-05/24");
});

test("sentences use the name; the exported file keeps the exact ID and no name", () => {
  const run = local({ "A-03": "3" });
  const report = comparisonReport(run, baseline);
  assert.equal(
    withRunNames(report.headline, [run, baseline]),
    "Base Custom 3% growth closes Dec 2028 USD 2,124,028 lower than comparison RUN-2291.",
  );
  const file = JSON.stringify(reportExport(run, undefined, false, baseline));
  assert.ok(file.includes(run.id));
  assert.ok(!file.includes("Custom 3% growth"));
});
