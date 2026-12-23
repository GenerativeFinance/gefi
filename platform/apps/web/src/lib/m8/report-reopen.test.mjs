import assert from "node:assert/strict";
import test from "node:test";
import { baselineDraft, calculateSessionRun, initialRuns } from "./model-workspace.ts";
import { comparisonReportExport } from "./report-comparison.ts";
import { reopenReport } from "./report-reopen.ts";

const baseline = initialRuns().find((r) => r.id === "RUN-2291");
const threePercent = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1).run;
const file = (run, compare, decision, include = false) => JSON.stringify(comparisonReportExport(run, decision, include, compare), null, 2);

test("the 3% export reopens to USD −927,715, 20 months and its own run", () => {
  const result = reopenReport(file(threePercent));
  assert.equal(result.ok, true);
  const r = result.report;
  assert.equal(r.runId, threePercent.id);
  assert.match(r.runId, /^LOCAL-RUN-[0-9a-f-]{36}$/);
  assert.equal(r.growth, 0.03);
  assert.equal(Math.round(r.closing), -927715);
  assert.equal(r.runway, 20);
  assert.equal(r.reproduced, true);
  assert.deepEqual(r.findings, []);
  assert.equal(r.comparison, null);
  assert.equal(r.assumptionVersion, "ASM-0007 session revision 1");
});

test("a comparison file reproduces the base side and the recorded delta", () => {
  const result = reopenReport(file(threePercent, baseline));
  assert.equal(result.ok, true);
  const c = result.report.comparison;
  assert.equal(c.baseRunId, threePercent.id);
  assert.equal(c.comparisonRunId, "RUN-2291");
  assert.equal(c.direction, "base_lower");
  assert.equal(Math.round(c.recomputedDifference), -927715 - 1196313);
  assert.equal(c.holds, true);
  assert.match(c.note, /does not carry RUN-2291's inputs/);
});

test("an edited file is reopened but reported as not reproduced", () => {
  const data = JSON.parse(file(threePercent));
  data.periods[19].cash += 1000;
  data.summary.closing = 5;
  const r = reopenReport(JSON.stringify(data)).report;
  assert.equal(r.reproduced, false);
  assert.match(r.findings[0], /^Aug 2028: the file records/);
  assert.match(r.findings[1], /Recorded closing cash USD 5; its inputs give USD −927,715/);
  const tampered = JSON.parse(file(threePercent, baseline));
  tampered.comparison.closingDifference = 0;
  assert.equal(reopenReport(JSON.stringify(tampered)).report.comparison.holds, false);
});

test("foreign or broken files are refused with a next step", () => {
  const cases = [
    ["not json", /not JSON/],
    [JSON.stringify({ format: "other" }), /not a GeFi local report/],
    [JSON.stringify({ ...JSON.parse(file(baseline)), modelId: "MDL-0012" }), /Only MDL-0007 v1.3/],
    [JSON.stringify({ ...JSON.parse(file(baseline)), runId: "<script>" }), /no readable run ID/],
    [JSON.stringify({ ...JSON.parse(file(baseline)), assumptions: JSON.parse(file(baseline)).assumptions.slice(1) }), /Input A-01/],
    [JSON.stringify({ ...JSON.parse(file(baseline)), periods: [] }), /24 months/],
    ["x".repeat(1_000_001), /larger than/],
  ];
  for (const [text, message] of cases) {
    const r = reopenReport(text);
    assert.equal(r.ok, false);
    assert.match(r.error, message);
  }
});

test("draft inclusion is reported as recorded", () => {
  const decision = { choice: "approve", reason: "Board pack" };
  assert.match(reopenReport(file(threePercent, undefined, decision, true)).report.draftInclusion, /Includes unsubmitted review text/);
  assert.match(reopenReport(file(threePercent, undefined, decision, false)).report.draftInclusion, /text was left out/);
  assert.match(reopenReport(file(threePercent)).report.draftInclusion, /No review draft text/);
});

test("the recorded-against-recomputed rows list each value with both numbers", () => {
  const r = reopenReport(file(threePercent, baseline)).report;
  assert.equal(r.rechecked, true);
  assert.deepEqual(r.rows.map((row) => [row.name, row.recorded, row.recomputed, row.match]), [
    ["Closing cash, Dec 2028", "USD −927,715", "USD −927,715", "Yes"],
    ["Runway", "20 months", "20 months", "Yes"],
    ["First month below zero", "Sep 2028 (USD −179,205)", "Sep 2028 (USD −179,205)", "Yes"],
    [`Difference, ${threePercent.id} minus RUN-2291`, "USD −2,124,028", "USD −2,124,028", "Yes"],
  ]);
  assert.equal(r.assumptions.find((a) => a.id === "A-03").value, 0.03);
  const tampered = JSON.parse(file(threePercent, baseline));
  tampered.summary.closing = -680627;
  tampered.comparison.closingDifference = -680627 - 1196313;
  const t = reopenReport(JSON.stringify(tampered)).report;
  assert.equal(t.reproduced, false);
  assert.deepEqual(t.rows[0], { name: "Closing cash, Dec 2028", recorded: "USD −680,627", recomputed: "USD −927,715", match: "No" });
  assert.equal(t.rows[3].recorded, "USD −1,876,940");
  assert.equal(t.rows[3].recomputed, "USD −2,124,028");
  assert.equal(t.rows[3].match, "No");
});

test("another MDL-0007 version is shown as recorded, not rechecked, and never recalculated", () => {
  const data = { ...JSON.parse(file(threePercent, baseline)), modelVersion: "1.2" };
  data.summary.closing = -680627;
  const result = reopenReport(JSON.stringify(data));
  assert.equal(result.ok, true);
  const r = result.report;
  assert.equal(r.rechecked, false);
  assert.equal(r.reproduced, false);
  assert.equal(r.modelVersion, "1.2");
  assert.equal(r.closing, null);
  assert.ok(r.rows.every((row) => row.recomputed === null && row.match === "Not rechecked"));
  assert.equal(r.rows[0].recorded, "USD −680,627");
  assert.doesNotMatch(JSON.stringify(r.rows), /927,715/);
});
