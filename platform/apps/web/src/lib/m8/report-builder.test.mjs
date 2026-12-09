import assert from "node:assert/strict";
import test from "node:test";
import { draftFile, draftIssues, exportState, riskGroups, SOURCE_CHANGE, startDraft, totalRefusal } from "./report-builder.ts";

const ready = (d) => ({ ...d, purpose: "Brief the credit committee" });
const preview = (d, changesSeen = 0) => ({ draft: d, generatedAt: Date.UTC(2026, 11, 7, 12), changesSeen });

test("a model-evidence report needs a purpose, then generates and exports with pinned versions", () => {
  const draft = startDraft("model_evidence");
  assert.deepEqual(draftIssues(draft).map((i) => i.field), ["purpose"]);
  assert.equal(exportState(draft, null, []), "blocked");
  const d = ready(draft);
  assert.equal(exportState(d, null, []), "not_generated");
  const p = preview(d);
  assert.equal(exportState(d, p, []), "ready");
  const file = draftFile(p, []);
  assert.deepEqual(file.sources.map((s) => `${s.id} ${s.version}`), [
    "MDL-0012 v0.5 · sha256:7d1a…3c",
    "EVAL-0440 run 1 · evaluates MDL-0012 v0.5",
    "REV-0058 round 2 · open",
  ]);
  assert.equal(file.audience.delivered, false);
  assert.ok(file.labels.includes("demo fixture data"));
});

test("editing after generation means the file no longer exists until generated again", () => {
  const d = ready(startDraft("model_evidence"));
  const p = preview(d);
  assert.equal(exportState({ ...d, title: "Another title" }, p, []), "not_generated");
});

test("a missing source blocks the portfolio report until it is removed", () => {
  const d = ready(startDraft("portfolio_scenario"));
  const issues = draftIssues(d);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /^RB-0012 \(rebalance proposal\) no longer exists: Discarded with the demo session reset/);
  assert.equal(exportState(d, null, []), "blocked");
  const fixed = { ...d, sources: d.sources.filter((s) => s !== "RB-0012") };
  assert.deepEqual(draftIssues(fixed), []);
  assert.equal(exportState(fixed, preview(fixed), []), "ready");
});

test("a source change withholds the old report, then a regenerated file preserves its historical basis", () => {
  const d = ready(startDraft("model_evidence"));
  const change = { seq: 1, ...SOURCE_CHANGE.model_evidence };
  assert.equal(exportState(d, preview(d, 0), [change]), "stale");
  const historical = preview(d, 1);
  assert.equal(exportState(d, historical, [change]), "ready");
  assert.equal(draftFile(historical, [change]).sourceStatus, "historical");
  assert.deepEqual(draftFile(historical, [change]).sourceWarnings, [change.message]);
  assert.deepEqual(draftFile(historical, [change]).sources, draftFile(preview(d), []).sources);
  assert.deepEqual(draftFile(preview(d), [change]).sourceWarnings, []);
  // A change to another template's source does not touch this report.
  const other = { seq: 2, ...SOURCE_CHANGE.portfolio_scenario };
  assert.equal(exportState(d, preview(d, 1), [change, other]), "ready");
});

test("visibility: public is refused, named needs people", () => {
  const d = ready(startDraft("model_evidence"));
  assert.match(draftIssues({ ...d, visibility: "public" })[0].message, /public link is not available/);
  assert.equal(draftIssues({ ...d, visibility: "named" })[0].field, "recipients");
  assert.deepEqual(draftIssues({ ...d, visibility: "named", recipients: ["Tomás Weber"] }), []);
  const file = draftFile(preview({ ...d, visibility: "workspace", recipients: ["Tomás Weber"] }), []);
  assert.deepEqual(file.audience.recipients, [], "recipients only apply to named visibility");
});

test("VaR figures are grouped by horizon and confidence and never totalled", () => {
  const all = ["VAR-1D-95", "VAR-10D-99", "VAR-1D-95-NVDA", "VAR-1D-95-VTI"];
  assert.deepEqual(riskGroups(all).map((g) => [g.basis, g.figures.length]), [["1-day, 95%", 3], ["10-day, 99%", 1]]);
  assert.match(totalRefusal(all), /different horizons or confidence levels \(1-day, 95% and 10-day, 99%\)/);
  assert.match(totalRefusal(["VAR-1D-95-NVDA", "VAR-1D-95-VTI"]), /VaR is not additive/);
  const d = ready({ ...startDraft("portfolio_scenario"), sources: ["PF-01"], risk: all });
  assert.ok(draftFile(preview(d), []).riskFigures.every((g) => g.total === null));
});

test("a report cannot describe an evaluation without its model and evaluation citations", () => {
  const modelOnly = { ...ready(startDraft("model_evidence")), sources: ["MDL-0012"] };
  assert.equal(exportState(modelOnly, null, []), "blocked");
  assert.match(draftIssues(modelOnly)[0].message, /requires both MDL-0012 and its evaluation/);
  const withoutReview = { ...modelOnly, sources: ["MDL-0012", "EVAL-0440"] };
  assert.equal(exportState(withoutReview, preview(withoutReview), []), "ready");
  assert.match(draftFile(preview(withoutReview), []).methodology, /Review record omitted/);
});
