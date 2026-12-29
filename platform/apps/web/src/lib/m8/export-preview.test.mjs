import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft, calculateSessionRun, initialRuns } from "./model-workspace.ts";
import { comparisonReportExport } from "./report-comparison.ts";
import { exportPreviewRows } from "./export-preview.ts";

const [baseline] = initialRuns();
const result = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
assert.ok(result.ok);
const local = result.run;
const draft = { choice: "changes_requested", reason: "Growth of 3% is not sourced yet." };
// The local run's own random name can contain "RUN-2291" (LOCAL-RUN-22912582-…), so it is taken out before the search.
const withoutLocalName = (data) => JSON.stringify(data).replaceAll(local.id, "");
const value = (rows, field) => rows.find((row) => row.field === field)?.value;

test("single scope: no comparison fields and none of the baseline's numbers", () => {
  const file = comparisonReportExport(local, draft, false, undefined);
  assert.equal(file.comparison, null);
  assert.equal(file.comparisonReport, null);
  const text = withoutLocalName(file);
  assert.doesNotMatch(text, /RUN-2291/);
  assert.doesNotMatch(text, /1196313/);
  const rows = exportPreviewRows(file);
  assert.equal(value(rows, "comparison"), "null · No comparison run is included.");
  assert.equal(value(rows, "comparisonReport"), "null");
  assert.ok(rows.every((row) => !row.field.startsWith("comparison.")));
  assert.doesNotMatch(withoutLocalName(rows), /RUN-2291|1,196,313/);
  assert.equal(value(rows, "summary.closing"), "USD −927,715");
  assert.equal(value(rows, "summary.runway"), "20 months");
  assert.equal(value(rows, "summary.firstNegative"), "Sep 2028 (USD −179,205)");
  assert.match(value(rows, "periods"), /^24 monthly rows, Jan 2027–Dec 2028/);
});

test("comparison scope against RUN-2291 states the signed difference and the changed input", () => {
  const file = comparisonReportExport(local, draft, false, baseline);
  assert.equal(Math.round(file.comparison.closingDifference), -2124028);
  const rows = exportPreviewRows(file);
  assert.equal(value(rows, "comparison.closingDifference"), `${local.id} minus RUN-2291 closing cash = USD −2,124,028`);
  assert.match(value(rows, "comparisonReport.changedInputs"), /A-03 Revenue growth: 3% per month → 6% per month \(base → comparison\)/);
  assert.match(value(rows, "comparisonReport.checks"), /Model: matches/);
});

test("the reviewer note appears only when it is included", () => {
  const without = exportPreviewRows(comparisonReportExport(local, draft, false, baseline));
  assert.doesNotMatch(JSON.stringify(without), /not sourced/);
  assert.equal(value(without, "unsubmittedDecisionDraftInclusion"), "excluded");
  const withNote = exportPreviewRows(comparisonReportExport(local, draft, true, baseline));
  assert.equal(value(withNote, "unsubmittedDecisionDraft.reason"), draft.reason);
  assert.equal(value(withNote, "unsubmittedDecisionDraft.status"), "unsubmitted; not a review decision");
  const none = exportPreviewRows(comparisonReportExport(local, undefined, true, baseline));
  assert.equal(value(none, "unsubmittedDecisionDraftInclusion"), "none_in_session");
});
