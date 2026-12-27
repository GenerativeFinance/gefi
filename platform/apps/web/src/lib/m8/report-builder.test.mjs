import assert from "node:assert/strict";
import test from "node:test";
import {
  draftFile, draftIssues, exportState, reportingPeriod, riskGroups, selectionMoved, SOURCE_CHANGE, sourceCatalog, startDraft, stillNeeded, TEMPLATES, totalRefusal,
} from "./report-builder.ts";
import { initialRuns } from "./model-workspace.ts";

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

const runs = initialRuns();
const pair = (base = "RUN-2291", comparison = "RUN-2292", list = runs) => ({ base, comparison, runs: list });

test("a scenario comparison cites the selected base and comparison runs at pinned versions and carries the difference", () => {
  const scenario = pair();
  const d = ready(startDraft("scenario_comparison", scenario));
  assert.deepEqual(d.sources, ["RUN-2291", "RUN-2292"]);
  assert.deepEqual(draftIssues(d, scenario), []);
  assert.equal(exportState(d, null, [], scenario), "not_generated");
  const p = preview(d);
  assert.equal(exportState(d, p, [], scenario), "ready");
  const file = draftFile(p, [], scenario);
  assert.deepEqual(file.sources.map((s) => [s.id, s.version]), [
    ["RUN-2291", "MDL-0007 v1.3 · ASM-0007 v4 · demo fixture"],
    ["RUN-2292", "MDL-0007 v1.3 · ASM-0007 v4 + A-03 override · demo fixture"],
  ]);
  assert.equal(file.comparison.base, "RUN-2291");
  assert.equal(file.comparison.comparison, "RUN-2292");
  assert.match(file.comparison.headline, /^Base RUN-2291 closes .* than comparison RUN-2292\.$/);
  assert.deepEqual(file.comparison.changedInputs.map((c) => c.id), ["A-03"]);
  assert.equal(typeof file.comparison.closingDifferenceUsd, "number");
});

test("the scenario file carries each run's own result and the dates it covers", () => {
  const scenario = pair();
  const d = ready(startDraft("scenario_comparison", scenario));
  const file = draftFile(preview(d), [], scenario);
  assert.equal(file.period, "Jan 2027–Dec 2028 (24 periods) · Monthly horizon of the two cited runs");
  assert.deepEqual(
    file.comparison.runs.map((r) => [r.role, r.runId, Math.round(r.closingUsd), r.runwayMonths, r.firstMonthBelowZero]),
    [["Base", "RUN-2291", 1_196_313, "24+", null], ["Comparison", "RUN-2292", -1_446_713, "19", "Aug 2028"]],
  );
  assert.equal(file.comparison.runs[0].closingUsd - file.comparison.runs[1].closingUsd, file.comparison.closingDifferenceUsd);
  // Runs that cannot be compared get no dates and no figures.
  const same = pair("RUN-2291", "RUN-2291");
  assert.equal(reportingPeriod(startDraft("scenario_comparison", same), same), "Monthly horizon of the two cited runs");
});

test("the comparison of the selected runs is offered first, and a new draft says what it still needs", () => {
  assert.deepEqual(Object.keys(TEMPLATES), ["scenario_comparison", "model_evidence", "portfolio_scenario"]);
  const d = startDraft("scenario_comparison", pair());
  assert.equal(stillNeeded(draftIssues(d, pair())), "a purpose");
  assert.equal(stillNeeded(draftIssues({ ...d, title: " ", visibility: "named" }, pair())), "a title, a purpose, a named recipient");
  assert.equal(stillNeeded(draftIssues(startDraft("portfolio_scenario"))), "a purpose, sources it can cite");
  assert.equal(stillNeeded(draftIssues(ready(d), pair())), "");
});

test("a cited run that is no longer in the tab blocks generation and names the reload limit", () => {
  const local = { ...runs[1], id: "RUN-LOCAL-1", origin: "local_session" };
  const before = pair("RUN-2291", "RUN-LOCAL-1", [...runs, local]);
  const d = ready(startDraft("scenario_comparison", before));
  assert.equal(sourceCatalog(before, d.sources)["RUN-LOCAL-1"].version, "MDL-0007 v1.3 · ASM-0007 v4 + A-03 override · local session");
  assert.equal(exportState(d, preview(d), [], before), "ready");
  const after = pair("RUN-2291", "RUN-LOCAL-1", runs);
  const issues = draftIssues(d, after);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /^RUN-LOCAL-1 \(cash-flow run\) no longer exists: Browser-local runs are cleared on reload/);
  assert.equal(exportState(d, preview(d), [], after), "blocked");
});

test("a same-run or incompatible pair blocks with the comparison's own reason and no difference", () => {
  const same = pair("RUN-2291", "RUN-2291");
  const d = ready(startDraft("scenario_comparison", same));
  assert.equal(exportState(d, null, [], same), "blocked");
  assert.match(draftIssues(d, same).at(-1).message, /needs two different runs\.$/);

  const other = { ...runs[1], id: "RUN-OTHER", modelVersion: "1.4" };
  const mixed = pair("RUN-2291", "RUN-OTHER", [...runs, other]);
  const m = ready(startDraft("scenario_comparison", mixed));
  const issues = draftIssues(m, mixed);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /No difference is calculated\.$/);
  assert.equal(exportState(m, preview(m), [], mixed), "blocked");
});

test("changing the page selection after generation marks the comparison preview stale and withholds the download", () => {
  const d = ready(startDraft("scenario_comparison", pair()));
  const p = preview(d);
  const moved = pair("RUN-2291", "DEMO-UPSIDE-08");
  assert.equal(selectionMoved(d, moved), true);
  assert.equal(exportState(d, p, [], moved), "stale");
  assert.equal(exportState(d, p, [], pair()), "ready");
  const next = ready(startDraft("scenario_comparison", moved));
  assert.deepEqual(next.sources, ["RUN-2291", "DEMO-UPSIDE-08"]);
  assert.equal(exportState(next, null, [], moved), "not_generated");
  // Other templates ignore the page selection.
  const m = ready(startDraft("model_evidence"));
  assert.equal(exportState(m, preview(m), [], moved), "ready");
  assert.equal(SOURCE_CHANGE.scenario_comparison, undefined);
});
