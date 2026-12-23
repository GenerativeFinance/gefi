// G01-S09 / G01-S15: Home's start state, the resume card's result line and the workspace role line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateSessionRun, baselineDraft, initialRuns, summarizeRun, signedUsd } from "./model-workspace.ts";
import { homeStart, homeAccess, resumeResult, resumeResultText, reloadedText, workspaceRoleText } from "./home-start.ts";

const localRun = (growth) => {
  const result = calculateSessionRun({ ...baselineDraft(), "A-03": growth }, 1);
  assert.ok(result.ok);
  return result.run;
};

test("a run in this tab is resumed; a reload that cleared one says so; otherwise first use", () => {
  assert.deepEqual(homeStart({ hasLocalRun: true, reloaded: true, markedRunId: "LOCAL-RUN-a1" }), { kind: "returning" });
  assert.deepEqual(homeStart({ hasLocalRun: false, reloaded: true, markedRunId: "LOCAL-RUN-88b1fd41" }), { kind: "reloaded", runId: "LOCAL-RUN-88b1fd41" });
  assert.deepEqual(homeStart({ hasLocalRun: false, reloaded: false, markedRunId: "LOCAL-RUN-88b1fd41" }), { kind: "first" });
  assert.deepEqual(homeStart({ hasLocalRun: false, reloaded: true, markedRunId: null }), { kind: "first" });
  // Only a browser-local run ID is named; anything else in storage is ignored.
  assert.deepEqual(homeStart({ hasLocalRun: false, reloaded: true, markedRunId: "<b>RUN-2291</b>" }), { kind: "first" });
  assert.equal(reloadedText("LOCAL-RUN-88b1fd41"), "LOCAL-RUN-88b1fd41 existed only in the previous page load and cannot be resumed. Start again from the local sample.");
});

test("the resume result line comes from the run's own periods (3% growth: 20 months, Sep 2028, -927,715)", () => {
  const run = localRun("3");
  const summary = summarizeRun(run);
  const result = resumeResult(run);
  assert.equal(result.runway, `${summary.runway} months`);
  assert.equal(result.firstNegative, summary.firstNegative.label);
  assert.equal(result.closing, `${signedUsd(summary.closing)} USD`);
  assert.deepEqual(result, { runway: "20 months", firstNegative: "Sep 2028", closing: "−927,715 USD", end: "Dec 2028" });
  assert.equal(resumeResultText(run), "Runway 20 months · first month below zero: Sep 2028 · closing cash Dec 2028: −927,715 USD");
});

test("a run that never goes below zero says so instead of naming a month", () => {
  const [baseline] = initialRuns();
  const result = resumeResult(baseline);
  assert.equal(summarizeRun(baseline).firstNegative, undefined);
  assert.equal(result.runway, "24+ months");
  assert.equal(result.firstNegative, "None through Dec 2028");
});

test("the access answer maps to Home's states; offline overrides everything", () => {
  const body = { roles: ["Owner"], projectIds: ["alpha"] };
  assert.deepEqual(homeAccess(200, body, true), { kind: "member", ...body });
  assert.deepEqual(homeAccess(200, null, true), { kind: "unknown" });
  assert.deepEqual(homeAccess(401, null, true), { kind: "signed_out" });
  assert.deepEqual(homeAccess(403, null, true), { kind: "denied" });
  assert.deepEqual(homeAccess(503, null, true), { kind: "unknown" });
  assert.deepEqual(homeAccess(null, null, true), { kind: "unknown" });
  assert.deepEqual(homeAccess(200, body, false), { kind: "offline" });
});

test("workspace roles are shown as returned, never replaced by the demo perspective", () => {
  const one = workspaceRoleText({ kind: "member", roles: ["Owner"], projectIds: [] });
  assert.equal(one.label, "Your workspace role: Owner");
  assert.match(one.notes.at(-1), /does not specify a project role, a permission list or authority to change access/);
  const several = workspaceRoleText({ kind: "member", roles: ["Owner", "Reviewer"], projectIds: [] });
  assert.equal(several.label, "Your workspace roles: Owner, Reviewer");
  assert.match(several.notes[0], /There is no active role to pick\./);
  assert.equal(workspaceRoleText({ kind: "member", roles: [], projectIds: [] }).label, "Your workspace role: Not available");
  assert.equal(workspaceRoleText({ kind: "signed_out" }).label, "Your workspace role: Not signed in");
  for (const kind of ["unknown", "offline", "checking", "denied"]) assert.equal(workspaceRoleText({ kind }), null, kind);
  for (const access of [{ kind: "signed_out" }, { kind: "member", roles: ["Owner"], projectIds: [] }])
    assert.doesNotMatch(JSON.stringify(workspaceRoleText(access)), /Model builder|Demo perspective/);
});
