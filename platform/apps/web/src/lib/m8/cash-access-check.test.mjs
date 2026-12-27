import assert from "node:assert/strict";
import test from "node:test";
import { accessGate, accessLostRecovery, projectAccess, runAccess, runWithheldRecovery } from "./cash-access-check.ts";

const ok = (data) => ({ ok: true, status: 200, data, headers: new Headers() });
const no = (status, error = "x") => ({ ok: false, status, error });
const projects = ok({ projectIds: ["portfolio"] });

test("a project is granted only when the owner lists it and its runs", () => {
  assert.deepEqual(projectAccess("portfolio", projects, ok({ runs: [] })), { state: "granted", projectIds: ["portfolio"], runs: [] });
  assert.equal(projectAccess("", projects, null).state, "granted");
  assert.equal(projectAccess("other", projects, ok({ runs: [] })).state, "lost");
  assert.equal(projectAccess("portfolio", no(403), ok({ runs: [] })).state, "lost");
  assert.equal(projectAccess("portfolio", projects, no(403, "cash_project_permission_required")).state, "lost");
  assert.equal(projectAccess("portfolio", projects, no(401)).state, "signed_out");
  assert.equal(projectAccess("portfolio", no(403, "verified_identity_required"), no(403)).state, "signed_out");
  for (const status of [0, 500, 502, 503]) {
    assert.equal(projectAccess("portfolio", no(status), ok({ runs: [] })).state, "unanswered");
    assert.equal(projectAccess("portfolio", projects, no(status)).state, "unanswered");
  }
});

test("a refused or different run is not kept, and no answer is not a refusal", () => {
  const open = { runId: "r", manifestId: "m", receiptSha: "s" };
  const record = { runId: "r", manifest: { manifestId: "m", body: { scope: { projectId: "portfolio" } } }, receipt: { artifact: { sha256: "s" } }, input: { projectId: "portfolio" } };
  assert.equal(runAccess(open, "portfolio", ok(record)), "kept");
  assert.equal(runAccess(open, "other", ok(record)), "changed");
  assert.equal(runAccess(open, "portfolio", ok({ ...record, receipt: null })), "changed");
  assert.equal(runAccess(open, "portfolio", ok({ ...record, manifest: { ...record.manifest, manifestId: "n" } })), "changed");
  assert.equal(runAccess(open, "portfolio", no(403, "cash_use_not_authorized")), "refused");
  assert.equal(runAccess(open, "portfolio", no(404)), "refused");
  assert.equal(runAccess(open, "portfolio", no(401)), "signed_out");
  assert.equal(runAccess(open, "portfolio", no(0)), "unanswered");
});

test("several return events start one check, and nothing checks without an absence", () => {
  const gate = accessGate();
  assert.equal(gate.begin(), null);
  assert.equal(gate.leave(), true);
  assert.equal(gate.leave(), false);
  const check = gate.begin();
  assert.notEqual(check, null);
  assert.equal(gate.begin(), null);
  assert.equal(gate.finish(check, true), true);
  assert.equal(gate.begin(), null, "an answered check does not repeat");
});

test("leaving again discards the check in progress; an unanswered one may be repeated by the reader", () => {
  const gate = accessGate();
  gate.leave();
  const first = gate.begin();
  gate.leave();
  assert.equal(gate.isCurrent(first), false);
  const second = gate.begin();
  assert.equal(gate.finish(first, true), false, "a late answer cannot reveal the page");
  assert.equal(gate.finish(second, false), true);
  assert.notEqual(gate.begin(), null);
});

test("recoveries say what was removed and name no error code", () => {
  assert.match(accessLostRecovery("portfolio").detail, /project portfolio.*removed from this page/);
  assert.match(runWithheldRecovery("r", "portfolio", "refused").detail, /access to project portfolio was checked and is current/);
  assert.equal(runWithheldRecovery("r", "portfolio", "changed").action, "Choose a run");
});
