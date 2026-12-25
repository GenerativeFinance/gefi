import assert from "node:assert/strict";
import test from "node:test";
import { baselineDraft, calculateSessionRun, initialRuns, reportExport } from "./model-workspace.ts";
import { comparisonReport } from "./report-comparison.ts";
import { citation, runName, withRunNames } from "./run-name.ts";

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

test("three or more changed inputs give a count and a revision, so two runs stay apart", () => {
  const changes = { "A-03": "4", "A-04": "70", "A-06": "2" };
  assert.equal(runName(local(changes, 1)), "Custom run 1, 3 inputs changed");
  assert.equal(runName(local(changes, 2)), "Custom run 2, 3 inputs changed");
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
