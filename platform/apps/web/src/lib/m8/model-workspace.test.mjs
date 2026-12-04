import { test } from "node:test";
import assert from "node:assert/strict";
import { ASM_0007_V4 } from "./fixtures.ts";
import {
  calculateSessionRun,
  filterModels,
  initialRuns,
  inputSignature,
  readRegistry,
  reportBundle,
  sourceBoundExplanation,
  summarizeRun,
} from "./model-workspace.ts";
const raw = () =>
  Object.fromEntries(ASM_0007_V4.map((a) => [a.id, String(a.value)]));

test("persisted and unknown sources cannot fall back to fixtures", () => {
  assert.equal(readRegistry("persisted", {}).kind, "unavailable");
  assert.equal(readRegistry("typo", {}).kind, "unavailable");
  assert.equal(readRegistry("demo", {}).items.length, 6);
});
test("registry filters are jointly scoped, searchable and deterministically sorted", () => {
  assert.equal(
    filterModels({ project: "PRJ-014", class: "predictive" }).length,
    0,
  );
  assert.deepEqual(
    filterModels({ q: " ATLAS Ana ", project: "PRJ-014", sort: "name" }).map(
      (m) => m.id,
    ),
    ["MDL-0007"],
  );
  assert.equal(filterModels({ class: "generative" })[0].id, "MDL-0015");
});
test("blank, non-finite, unsupported rates and margin cannot create a run", () => {
  for (const [id, value] of [
    ["A-01", ""],
    ["A-02", "Infinity"],
    ["A-03", "-1"],
    ["A-04", "1.1"],
    ["A-05", "-4"],
    ["A-06", "1e999"],
  ]) {
    const result = calculateSessionRun({ ...raw(), [id]: value }, 1);
    assert.equal(result.ok, false, `${id} ${value}`);
    assert.ok(result.errors[id]);
  }
});
test("zero and negative-growth supported inputs remain valid without NaN", () => {
  const result = calculateSessionRun(
    { ...raw(), "A-01": "0", "A-02": "0", "A-03": "-0.5", "A-04": "0" },
    1,
  );
  assert.ok(result.ok);
  assert.equal(summarizeRun(result.run).runway, "0");
  assert.equal(summarizeRun(result.run).reconciled, true);
});
test("new local revisions preserve historical fixture snapshots and exact calculation lineage", () => {
  const fixtures = initialRuns();
  const oldSignature = fixtures[0].signature;
  const result = calculateSessionRun({ ...raw(), "A-03": "0.03" }, 1);
  assert.ok(result.ok);
  assert.equal(result.run.modelVersion, "1.3");
  assert.match(result.run.id, /^LOCAL-RUN-[a-f0-9-]{36}$/);
  assert.notEqual(result.run.id, calculateSessionRun({ ...raw(), "A-03": "0.03" }, 1).run.id);
  assert.equal(fixtures[0].signature, oldSignature);
  assert.equal(
    fixtures[0].assumptions.find((a) => a.id === "A-03").value,
    0.06,
  );
  assert.throws(() => {
    result.run.periods[0].cash = 0;
  }, TypeError);
  assert.notEqual(inputSignature(result.run.assumptions), oldSignature);
});
test("explanation and downloadable report reference the same actual run values and scope", () => {
  for (const run of initialRuns()) {
    const explanation = sourceBoundExplanation(run);
    const report = reportBundle(run);
    const summary = summarizeRun(run);
    assert.equal(explanation.closing, run.periods.at(-1).cash);
    assert.equal(explanation.runId, run.id);
    assert.equal(report.summary.closing, summary.closing);
    assert.equal(report.runId, explanation.runId);
    assert.equal(report.periods.length, 24);
    assert.equal(report.review, "not_recorded");
    assert.equal(report.verification, "not_integrated");
  }
});

test("extreme finite inputs cannot publish imprecise monetary outputs",()=>{ const result=calculateSessionRun({...raw(),"A-02":"1000000000000","A-03":"1"},1);assert.equal(result.ok,false);assert.ok(result.errors._form); });
test("an unsubmitted review draft is exported only by explicit choice", async () => {
  const { reportExport, initialRuns } = await import("./model-workspace.ts");
  const run = initialRuns()[0];
  const draft = { choice: "request_changes", reason: "Check source dates before any release." };
  const off = JSON.stringify(reportExport(run, draft, false));
  assert.ok(!off.includes(draft.reason) && !off.includes(draft.choice));
  assert.equal(JSON.parse(off).unsubmittedDecisionDraftInclusion, "excluded");
  const on = reportExport(run, draft, true);
  assert.equal(on.unsubmittedDecisionDraft.reason, draft.reason);
  assert.equal(on.unsubmittedDecisionDraft.runId, run.id);
  assert.equal(on.unsubmittedDecisionDraftInclusion, "included_by_user_choice");
  const none = reportExport(run, undefined, true);
  assert.equal(none.unsubmittedDecisionDraft, null);
  assert.equal(none.unsubmittedDecisionDraftInclusion, "none_in_session");
  assert.equal(on.runId, run.id);
  assert.equal(on.summary.closing, JSON.parse(off).summary.closing);
});
