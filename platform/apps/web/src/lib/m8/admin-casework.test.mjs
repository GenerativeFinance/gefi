import assert from "node:assert/strict";
import test from "node:test";
import { ACTION_RULES, INITIAL_CASES, SECURITY_CASE_ID, SUPPORT_CASE_ID, act, caseSelection, availableActions, casesIn, lastFor, readSupportTab,
  saveSupportTab, startCasework, supportCaseSelection } from "./admin-casework.ts";

const outcome = (s, id) => lastFor(s, id)?.outcome;

test("the three queues are separate and every case names exact resources and a scope", () => {
  const s = startCasework();
  assert.deepEqual(casesIn(s, "moderation").map((c) => c.id), ["MOD-0031"]);
  assert.deepEqual(casesIn(s, "security").map((c) => c.id), ["SEC-0004"]);
  assert.deepEqual(casesIn(s, "support").map((c) => c.id), ["SUP-0118", "SUP-0120", "SUP-0123"]);
  for (const c of INITIAL_CASES) {
    assert.ok(c.resources.length > 0 && c.resources.every((r) => /^[A-Za-z]+-\d+$/.test(r.id)), c.id);
    assert.ok(c.timeline.length > 0 && c.scope.length > 0, c.id);
  }
  // Moderation never offers model approval or dataset rights decisions.
  assert.match(casesIn(s, "moderation")[0].scope, /Governance/);
});

test("moderation: reason required, appeal by the author only, decided by a different moderator", () => {
  let s = startCasework();
  s = act(s, "sam", "MOD-0031", { type: "hide", reason: "spam" });
  assert.equal(outcome(s, "MOD-0031"), "no_permission");
  s = act(s, "kenji", "MOD-0031", { type: "hide", reason: "" });
  assert.equal(outcome(s, "MOD-0031"), "reason_required");
  s = act(s, "kenji", "MOD-0031", { type: "hide", reason: "performance_claim" });
  assert.equal(s.cases["MOD-0031"].status, "hidden");
  s = act(s, "kenji", "MOD-0031", { type: "appeal" });
  assert.equal(outcome(s, "MOD-0031"), "not_author");
  s = act(s, "author", "MOD-0031", { type: "appeal" });
  assert.equal(s.cases["MOD-0031"].status, "appealed");
  s = act(s, "kenji", "MOD-0031", { type: "restore" });
  assert.equal(outcome(s, "MOD-0031"), "same_admin");
  assert.equal(s.cases["MOD-0031"].status, "appealed");
  s = act(s, "ana", "MOD-0031", { type: "restore" });
  assert.equal(s.cases["MOD-0031"].status, "restored");
  assert.deepEqual(availableActions(s.cases["MOD-0031"]), []);
  assert.match(lastFor(s, "MOD-0031").message, /No notice was delivered/);
});

test("an appeal keeps the original decision, post and reason through a refused and successful review", () => {
  const id = "MOD-0031";
  const hidden = act(startCasework(), "kenji", id, { type: "hide", reason: "performance_claim" });
  const decision = hidden.cases[id].moderationDecision;
  assert.deepEqual(decision, { id: "MOD-0031-D1", resourceId: "POST-0412", moderatorId: "kenji", reason: "Unsupported performance claim" });
  const appealed = act(hidden, "author", id, { type: "appeal" });
  assert.equal(appealed.cases[id].appealOf, decision.id);
  const refused = act(appealed, "kenji", id, { type: "uphold" });
  assert.equal(refused.cases[id], appealed.cases[id]);
  const restored = act(refused, "ana", id, { type: "restore" });
  assert.deepEqual(restored.cases[id].moderationDecision, decision);
  assert.equal(restored.cases[id].appealOf, decision.id);

  const mismatched = { ...appealed, cases: { ...appealed.cases, [id]: { ...appealed.cases[id], appealOf: "another-decision" } } };
  const result = act(mismatched, "ana", id, { type: "restore" });
  assert.equal(outcome(result, id), "not_now");
  assert.equal(result.cases[id].status, "appealed");
});

test("security: a stale case refuses writes until the latest state is read; the directory can fail and recover", () => {
  let s = startCasework();
  s = act(s, "kenji", "SEC-0004", { type: "contain" });
  assert.equal(outcome(s, "SEC-0004"), "no_permission");
  s = act(s, "sam", "SEC-0004", { type: "contain" });
  assert.equal(outcome(s, "SEC-0004"), "conflict");
  s = { ...s, directoryAvailable: false };
  s = act(s, "sam", "SEC-0004", { type: "review_latest" });
  assert.equal(outcome(s, "SEC-0004"), "service_unavailable");
  assert.equal(s.cases["SEC-0004"].seenVersion, 1);
  s = { ...s, directoryAvailable: true };
  s = act(s, "sam", "SEC-0004", { type: "review_latest" });
  assert.equal(s.cases["SEC-0004"].seenVersion, 2);
  assert.ok(!availableActions(s.cases["SEC-0004"]).includes("review_latest"));
  s = act(s, "sam", "SEC-0004", { type: "contain" });
  assert.equal(s.cases["SEC-0004"].status, "suspension_proposed");
  assert.match(lastFor(s, "SEC-0004").message, /No account was suspended/);
});

test("support: access is explained not granted, claims are routed, deletion is never performed", () => {
  let s = startCasework();
  s = act(s, "viewer", "SUP-0118", { type: "explain_access" });
  assert.equal(outcome(s, "SUP-0118"), "no_permission");
  s = act(s, "kenji", "SUP-0118", { type: "explain_access" });
  assert.match(lastFor(s, "SUP-0118").message, /no grant on FR-118.*cannot grant/);
  s = act(s, "sam", "SUP-0120", { type: "route_claim_review" });
  assert.equal(s.cases["SUP-0120"].status, "routed");
  s = act(s, "sam", "SUP-0123", { type: "delete_profile_data" });
  assert.equal(outcome(s, "SUP-0123"), "not_available");
  s = act(s, "sam", "SUP-0123", { type: "start_identity_check" });
  s = act(s, "sam", "SUP-0123", { type: "delete_profile_data" });
  assert.equal(outcome(s, "SUP-0123"), "not_available");
  assert.equal(s.cases["SUP-0123"].status, "identity_pending");
  assert.ok(ACTION_RULES.delete_profile_data.planned);
});

test("no successful message claims a delivered notice, completed deletion or applied suspension", () => {
  let s = startCasework();
  const steps = [
    ["kenji", "MOD-0031", { type: "hide", reason: "spam" }], ["author", "MOD-0031", { type: "appeal" }], ["ana", "MOD-0031", { type: "uphold" }],
    ["sam", "SEC-0004", { type: "review_latest" }], ["sam", "SEC-0004", { type: "false_positive" }],
    ["kenji", "SUP-0118", { type: "escalate_owner" }], ["sam", "SUP-0123", { type: "start_identity_check" }],
  ];
  for (const [a, c, x] of steps) s = act(s, a, c, x);
  for (const e of s.log.filter((e) => e.outcome === "done")) {
    assert.doesNotMatch(e.message, /\b(email sent|notified|was deleted|is suspended|verified identity)\b/i, e.message);
  }
  assert.equal(s.log.filter((e) => e.outcome === "done").length, steps.length);
});

test("support detail selects only the exact fixture ID and never falls back to a different case", () => {
  assert.equal(supportCaseSelection(), "queues");
  assert.equal(supportCaseSelection(SUPPORT_CASE_ID), "support");
  for (const value of ["", "sup-0118", "SUP-0120", "SUP-9999", [SUPPORT_CASE_ID, "SUP-0120"]]) {
    assert.equal(supportCaseSelection(value), "unavailable");
  }
});

test("support tab readback preserves the exact case, completed timeline and action scope", () => {
  const initial = startCasework();
  const attempted = act({ ...initial, directoryAvailable: false }, "kenji", SUPPORT_CASE_ID, { type: "explain_access" });
  assert.equal(readSupportTab(saveSupportTab(attempted, "viewer")).actorId, "viewer");
  assert.deepEqual(readSupportTab(saveSupportTab(attempted, "viewer")).state.cases[SUPPORT_CASE_ID], initial.cases[SUPPORT_CASE_ID]);
  const done = act({ ...attempted, directoryAvailable: true }, "kenji", SUPPORT_CASE_ID, { type: "explain_access" });
  const unrelated = act(done, "sam", "SUP-0120", { type: "route_claim_review" });
  const restored = readSupportTab(saveSupportTab(unrelated, "sam"));
  assert.equal(restored.actorId, "sam");
  assert.deepEqual(restored.state.cases[SUPPORT_CASE_ID], done.cases[SUPPORT_CASE_ID]);
  assert.deepEqual(availableActions(restored.state.cases[SUPPORT_CASE_ID]), []);
  assert.deepEqual(restored.state.cases["SUP-0120"], initial.cases["SUP-0120"]);
  assert.equal(restored.state.log.length, 1);
  assert.equal(restored.state.log[0].caseId, SUPPORT_CASE_ID);
});

test("malformed storage and responses without demo support permission cannot manufacture a completed case", () => {
  for (const invalid of ["{", "null", JSON.stringify({ actorId: "stranger", response: { actorId: "viewer", action: "explain_access" } }),
    JSON.stringify({ actorId: "stranger", response: { actorId: "kenji", action: "delete_profile_data" } })]) {
    assert.deepEqual(readSupportTab(invalid), { actorId: "kenji", state: startCasework() });
  }
});

test("security route selects only SEC-0004 exactly and support selection is unchanged", () => {
  assert.equal(caseSelection(SECURITY_CASE_ID), "security");
  assert.equal(caseSelection(SUPPORT_CASE_ID), "support");
  for (const value of ["sec-0004", "SEC-0005", " SEC-0004", [SECURITY_CASE_ID, SUPPORT_CASE_ID]]) {
    assert.equal(caseSelection(value), "unavailable");
  }
  assert.equal(supportCaseSelection, caseSelection);
});

test("security steps survive a resource visit and reload only through permitted replay", () => {
  const initial = startCasework();
  const denied = act(initial, "kenji", SECURITY_CASE_ID, { type: "review_latest" });
  assert.equal(denied.log.at(-1).outcome, "no_permission");
  const conflict = act(initial, "sam", SECURITY_CASE_ID, { type: "contain" });
  assert.equal(conflict.log.at(-1).outcome, "conflict");
  const reviewed = act(conflict, "sam", SECURITY_CASE_ID, { type: "review_latest" });
  const proposed = act(reviewed, "sam", SECURITY_CASE_ID, { type: "contain" });
  const restored = readSupportTab(saveSupportTab(proposed, "sam"));
  assert.deepEqual(restored.state.cases[SECURITY_CASE_ID], proposed.cases[SECURITY_CASE_ID]);
  assert.deepEqual(restored.state.log.map((e) => [e.caseId, e.action, e.outcome]),
    [[SECURITY_CASE_ID, "review_latest", "done"], [SECURITY_CASE_ID, "contain", "done"]]);
  assert.deepEqual(availableActions(restored.state.cases[SECURITY_CASE_ID]), []);
  // Refusals are not stored, so a conflict or denial is never replayed as progress.
  assert.deepEqual(JSON.parse(saveSupportTab(denied, "kenji")).security, []);
});

test("forged security steps without permission, in a stale order or unknown are not replayed", () => {
  const initial = startCasework();
  const store = (security) => JSON.stringify({ actorId: "sam", response: null, security });
  for (const forged of [
    [{ actorId: "kenji", action: "review_latest" }],
    [{ actorId: "viewer", action: "false_positive" }],
    [{ actorId: "sam", action: "contain" }],
    [{ actorId: "sam", action: "delete_profile_data" }],
    "not-a-list",
  ]) {
    assert.deepEqual(readSupportTab(store(forged)).state.cases[SECURITY_CASE_ID], initial.cases[SECURITY_CASE_ID]);
  }
  const partial = readSupportTab(store([{ actorId: "sam", action: "review_latest" }, { actorId: "viewer", action: "contain" }]));
  assert.deepEqual(partial.state.log.map((e) => e.action), ["review_latest"]);
});
