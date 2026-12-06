// #102: blockers stay distinct, each participant's failure names its owner and recovery, and dropout/recovery
// only changes the fixture count; it never produces a startable run.
import assert from "node:assert/strict";
import test from "node:test";
import { POLICY, federationState } from "./federation-readiness.ts";

test("the fixture run is blocked by quorum, authorization and the unintegrated service, in that order", () => {
  const state = federationState();
  assert.equal(state.eligible, 1);
  assert.deepEqual(state.blockers.map((b) => b.kind), ["insufficient_quorum", "missing_authorization", "incompatible_metadata", "service_not_integrated"]);
  assert.match(state.blockers[0].title, /1 of 4 participants eligible, 3 required/);
  assert.match(state.blockers.at(-1).detail, /not an outage/);
});

test("each participant keeps its exact version, first failing condition, recovery and owner", () => {
  const byKey = Object.fromEntries(federationState().participants.map((p) => [p.key, p]));
  assert.equal(byKey["DS-0102@3"].condition, "ready");
  assert.equal(byKey["DS-0108@5"].condition, "authorization");
  assert.equal(byKey["DS-0111@2"].condition, "authorization");
  assert.ok(byKey["DS-0111@2"].failing.some((r) => /Currency mismatch/.test(r)), "every failing reason is kept, not only the first");
  assert.equal(byKey["DS-0115@1"].condition, "authorization");
  assert.match(byKey["DS-0108@5"].nextOwner, /^Fjord Savings Bank custodian$/);
});

test("dropout removes the only eligible participant; restoring it returns to the same blocked state", () => {
  const dropped = federationState({ dropped: ["DS-0102"] });
  assert.equal(dropped.eligible, 0);
  const harbor = dropped.participants.find((p) => p.dataset.id === "DS-0102");
  assert.equal(harbor.condition, "connectivity");
  assert.match(harbor.recovery, /A fixture toggle cannot do this/);
  assert.deepEqual(federationState({ dropped: [] }), federationState());
  assert.ok(federationState().blockers.length > 0, "restoring never makes the run startable");
});

test("requiring proof adds a separate unsupported-verification blocker", () => {
  const kinds = federationState({ proofRequired: true }).blockers.map((b) => b.kind);
  assert.ok(kinds.includes("unsupported_verification"));
  assert.equal(new Set(kinds).size, kinds.length);
});

test("the policy separates participant-local inputs from what the coordinator receives", () => {
  assert.equal(POLICY.quorum, 3);
  assert.ok(POLICY.participantLocal.some((item) => /Raw/.test(item)));
  assert.ok(POLICY.shared.every((item) => !/raw|row|label|identifier/i.test(item)));
});
