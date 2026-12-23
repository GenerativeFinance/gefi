import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft, calculateSessionRun, initialRuns, summarizeRun } from "./model-workspace.ts";
import { comparisonReport, comparisonReportExport, compatibilityChecks, compatibilitySentence } from "./report-comparison.ts";

test("a comparison report names both runs, the direction and the inputs that differ", () => {
  const [baseline, downside] = initialRuns();
  const report = comparisonReport(baseline, downside);
  assert.equal(report.state, "comparable");
  assert.deepEqual(report.runs.map((r) => [r.role, r.runId]), [["Base", "RUN-2291"], ["Comparison", "RUN-2292"]]);
  const diff = summarizeRun(baseline).closing - summarizeRun(downside).closing;
  assert.equal(report.closingDifference, diff);
  assert.equal(report.direction, "base_higher");
  assert.equal(
    report.headline,
    `Base RUN-2291 closes Dec 2028 USD ${Math.abs(Math.round(diff)).toLocaleString("en-US")} higher than comparison RUN-2292.`,
  );
  assert.deepEqual(report.changedInputs.map((c) => c.id), ["A-03"]);
  assert.equal(report.changedInputs[0].base, "6% per month");
  assert.equal(report.changedInputs[0].comparison, "2% per month");
});

test("swapping the runs reverses direction and sign but not the magnitude", () => {
  const [baseline, downside] = initialRuns();
  const forward = comparisonReport(baseline, downside);
  const swapped = comparisonReport(downside, baseline);
  assert.equal(swapped.direction, "base_lower");
  assert.equal(swapped.closingDifference, -forward.closingDifference);
  assert.match(swapped.headline, /^Base RUN-2292 closes Dec 2028 USD [\d,]+ lower than comparison RUN-2291\.$/);
});

test("required fields match for the demo runs; assumption snapshots are recorded, not blocking", () => {
  const [baseline, downside] = initialRuns();
  const checks = compatibilityChecks(baseline, downside);
  assert.deepEqual(
    checks.filter((c) => c.required).map((c) => [c.field, c.same]),
    [["model", true], ["modelVersion", true], ["currency", true], ["horizon", true], ["periodBasis", true]],
  );
  const horizon = checks.find((c) => c.field === "horizon");
  assert.equal(horizon.base, "Jan 2027–Dec 2028 (24 periods)");
  const snapshot = checks.find((c) => c.field === "assumptionVersion");
  assert.equal(snapshot.same, false);
  assert.equal(snapshot.required, false);
});

test("a run over a different horizon is not compared and no difference is exported", () => {
  const [baseline, downside] = initialRuns();
  const shorter = { ...downside, id: "RUN-SHORT", periods: downside.periods.slice(0, 12) };
  const report = comparisonReport(baseline, shorter);
  assert.equal(report.state, "incompatible");
  assert.deepEqual(report.mismatches.map((m) => m.field), ["horizon"]);
  assert.equal("closingDifference" in report, false);
  assert.match(report.message, /horizon differs \(Jan 2027–Dec 2028 \(24 periods\) vs Jan 2027–Dec 2027 \(12 periods\)\)/);
  const file = comparisonReportExport(baseline, undefined, false, shorter);
  assert.equal(file.comparison, null);
  assert.equal(file.comparisonReport.state, "incompatible");
});

test("a run in another currency is not compared", () => {
  const [baseline, downside] = initialRuns();
  const eur = {
    ...downside,
    id: "RUN-EUR",
    assumptions: downside.assumptions.map((a) => (a.id === "A-01" ? { ...a, unit: "EUR" } : a)),
  };
  const report = comparisonReport(baseline, eur);
  assert.equal(report.state, "incompatible");
  assert.deepEqual(report.mismatches.map((m) => [m.field, m.base, m.comparison]), [["currency", "USD", "undeclared"]]);
});

test("the same run twice is refused, and a single-run file has no comparison", () => {
  const [baseline, downside] = initialRuns();
  assert.equal(comparisonReport(baseline, baseline).state, "same_run");
  const single = comparisonReportExport(baseline, undefined, false);
  assert.equal(single.comparison, null);
  assert.equal(single.comparisonReport, null);
  const both = comparisonReportExport(downside, undefined, false, baseline);
  assert.equal(both.comparison.closingDifference, both.comparisonReport.closingDifference);
  assert.equal(both.comparisonReport.runs[0].runId, "RUN-2292");
});

test("G02-S10 check statuses: matches, differs and recorded, differs and blocks", async () => {
  const { checkStatus } = await import("./report-comparison.ts");
  const { baselineDraft, calculateSessionRun } = await import("./model-workspace.ts");
  const [baseline] = initialRuns();
  const local = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  const checks = compatibilityChecks(local.run, baseline);
  assert.deepEqual(checks.map((c) => [c.field, checkStatus(c)]), [
    ["model", "matches"],
    ["modelVersion", "matches"],
    ["currency", "matches"],
    ["horizon", "matches"],
    ["periodBasis", "matches"],
    ["assumptionVersion", "differs, recorded"],
    ["origin", "differs, recorded"],
  ]);
  assert.equal(checkStatus({ same: false, required: true }), "differs, blocks comparison");
});

test("the compatibility sentence spells the count and names the input values that differ", () => {
  const [baseline, downside] = initialRuns();
  const local = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  const sentence = compatibilitySentence(local.run, baseline);
  assert.match(sentence, /^Model, model version, currency, horizon, period basis match\. Two things differ and are recorded: /);
  assert.match(sentence, /assumption snapshot \(A-03 is 3% per month against 6% per month\)/);
  assert.match(sentence, /; origin \(this browser tab only against demo fixture\)\.$/);
  assert.doesNotMatch(sentence, /\d things differ/);
  assert.match(compatibilitySentence(baseline, downside), /One thing differs and is recorded: assumption snapshot \(A-03 is 6% per month against 2% per month\)\.$/);
  assert.match(compatibilitySentence(baseline, baseline), /match\. Nothing else differs\.$/);
});
