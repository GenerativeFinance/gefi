import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft, calculateSessionRun, initialRuns } from "./model-workspace.ts";
import {
  AUTHORIZED_VS_LOCAL,
  RESULT_KINDS,
  RESULT_KIND_ORDER,
  comparisonResultKind,
  runAxes,
  runResultKind,
} from "./result-kind.ts";

test("exactly five result kinds, each with its exact chip text", () => {
  assert.deepEqual(RESULT_KIND_ORDER, ["historical_study", "research_specification", "demo_fixture", "browser_local", "authorized_run"]);
  assert.deepEqual(Object.keys(RESULT_KINDS).sort(), [...RESULT_KIND_ORDER].sort());
  assert.deepEqual(RESULT_KIND_ORDER.map(kind => [RESULT_KINDS[kind].label, RESULT_KINDS[kind].chipText]), [
    ["Historical study", "Historical study · read only"],
    ["Research specification", "Research specification · no result"],
    ["Demo fixture", "Demo fixture"],
    ["Browser-local", "Calculated in this tab · not saved"],
    ["Authorized run", "Authorized run · saved"],
  ]);
});

test("only the authorized run is not available today, and its copy says what is not connected", () => {
  assert.deepEqual(RESULT_KIND_ORDER.filter(kind => !RESULT_KINDS[kind].available), ["authorized_run"]);
  assert.match(RESULT_KINDS.authorized_run.reviewAllowed, /not connected/);
  assert.match(RESULT_KINDS.authorized_run.export, /not connected/);
});

test("the authorized run copy speaks for these pages only, because other pages read stored cash runs", () => {
  const { tag, reviewAllowed, export: exported, rows } = RESULT_KINDS.authorized_run;
  assert.equal(tag, "Not on these pages");
  for (const text of [reviewAllowed, exported]) {
    assert.match(text, /the demo pages are not connected/);
    assert.doesNotMatch(text, /service is not connected/);
  }
  const today = new Map(rows).get("Today");
  assert.doesNotMatch(today, /Saved runs are not connected/);
  assert.match(today, /authorized cash page, for people with access to the project/);
});

test("explanatory copy carries no design commentary or issue numbers", () => {
  const text = JSON.stringify([RESULT_KINDS, AUTHORIZED_VS_LOCAL]);
  assert.doesNotMatch(text, /#\d|proposed|observed|fixture ·|△/i);
});

test("fixture runs are demo fixtures and runs calculated in the tab are browser-local", () => {
  for (const run of initialRuns()) assert.equal(runResultKind(run), "demo_fixture", run.id);
  const local = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  assert.equal(runResultKind(local.run), "browser_local");
});

test("a comparison takes the more private label, in either order", () => {
  const pairs = [
    ["browser_local", "demo_fixture", "browser_local"],
    ["authorized_run", "browser_local", "browser_local"],
    ["demo_fixture", "authorized_run", "authorized_run"],
    ["demo_fixture", "demo_fixture", "demo_fixture"],
  ];
  for (const [a, b, expected] of pairs) {
    assert.equal(comparisonResultKind(a, b), expected, `${a} vs ${b}`);
    assert.equal(comparisonResultKind(b, a), expected, `${b} vs ${a}`);
  }
});

test("the header labels of a runway page name the data of the runs it shows and never read as simulation or paper trading", () => {
  const local = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  const [baseline, downside] = initialRuns();
  const labels = (...runs) => runAxes(...runs).map(({ label, value }) => `${label}: ${value}`);
  const rest = ["Compute: Local calculation", "Verification: Not integrated", "Environment: Research"];
  assert.deepEqual(labels(baseline), ["Data: Demo fixture", ...rest]);
  assert.deepEqual(labels(baseline, downside), ["Data: Demo fixture", ...rest]);
  assert.deepEqual(labels(local.run), ["Data: Calculated in this tab · not saved", ...rest]);
  assert.deepEqual(labels(baseline, local.run), ["Data: Calculated in this tab · not saved", ...rest]);
});

test("a runway page that cannot open its run names no data and no calculation in the header labels", () => {
  assert.deepEqual(runAxes(undefined, initialRuns()[0]).map(({ label, value }) => `${label}: ${value}`),
    ["Data: Run not resolved", "Compute: None", "Verification: Not integrated", "Environment: Research"]);
});
