// #102: blockers stay distinct, each participant's failure names its owner and recovery, and dropout/recovery
// only changes the fixture count; it never produces a startable run.
import assert from "node:assert/strict";
import test from "node:test";
import { currentVersionKey, POLICY, federationState, participantReadiness } from "./federation-readiness.ts";
import { DATASETS } from "./data-workspace.ts";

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

test("a superseded roster version is rebound to its successor, never sent to connector recovery", () => {
  const harbor = DATASETS.find((d) => d.id === "DS-0102");
  assert.equal(participantReadiness(harbor, false).condition, "ready");
  const stale = participantReadiness({ ...harbor, supersededBy: "DS-0102@4" }, false);
  assert.equal(stale.condition, "superseded");
  assert.deepEqual(stale.failing, ["Stale version: superseded by DS-0102 v4; it is kept only to reproduce earlier results."]);
  assert.match(stale.recovery, /binds the current version, DS-0102 v4/);
  assert.doesNotMatch(stale.recovery, /connector/i);
  assert.equal(stale.nextOwner, "Federation operator (rebind the run to the current version)");
  // Superseded outranks the old version's own consent or connection failures, which are kept but not acted on first.
  const both = participantReadiness({ ...DATASETS.find((d) => d.id === "DS-0108"), supersededBy: "DS-0108@6" }, true);
  assert.equal(both.condition, "superseded");
  assert.ok(both.failing.length > 2, "every failing reason is still listed");
});

test("a version superseded twice is rebound to the latest version, never the stale intermediate", () => {
  const harbor = DATASETS.find((d) => d.id === "DS-0102");
  const v4 = { ...harbor, version: 4, supersededBy: "DS-0102@5" }, v5 = { ...harbor, version: 5 };
  const catalogue = [...DATASETS, v4, v5];
  const v3 = participantReadiness({ ...harbor, supersededBy: "DS-0102@4" }, false, catalogue);
  assert.equal(v3.condition, "superseded");
  assert.equal(currentVersionKey({ ...harbor, supersededBy: "DS-0102@4" }, catalogue), "DS-0102@5");
  assert.match(v3.recovery, /binds the current version, DS-0102 v5;/);
  assert.doesNotMatch(v3.recovery, /v4/);
  // The roster keeps the exact version it holds; only the recovery names the successor.
  assert.equal(v3.key, "DS-0102@3");
  // A successor the catalogue does not hold is named as given; a cycle stops instead of looping.
  assert.equal(currentVersionKey({ ...harbor, supersededBy: "DS-0102@9" }, catalogue), "DS-0102@9");
  const cyc = [{ ...harbor, version: 4, supersededBy: "DS-0102@5" }, { ...harbor, version: 5, supersededBy: "DS-0102@4" }];
  assert.ok(["DS-0102@4", "DS-0102@5"].includes(currentVersionKey({ ...harbor, supersededBy: "DS-0102@4" }, cyc)));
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

test("an unrelated dataset or a successor does not join the bound roster", () => {
  const harbor = DATASETS.find((dataset) => dataset.id === "DS-0102");
  const baseline = federationState();
  const catalogue = [
    ...DATASETS,
    { ...harbor, version: 4 },
    { ...harbor, id: "DS-unrelated" },
  ];
  const state = federationState({ catalogue });
  assert.deepEqual(state.participants.map((p) => p.key), baseline.participants.map((p) => p.key));
  assert.equal(state.eligible, 1);
});

test("a missing bound version remains in the denominator and a successor cannot stand in for it", () => {
  const harbor = DATASETS.find((dataset) => dataset.id === "DS-0102");
  const catalogue = [...DATASETS.filter((dataset) => dataset !== harbor), { ...harbor, version: 4 }];
  const state = federationState({ catalogue });
  assert.equal(state.participants.length, 4);
  assert.equal(state.eligible, 0);
  assert.equal(state.participants.find((p) => p.key === "DS-0102@3").condition, "metadata_unavailable");
  assert.match(state.blockers[0].title, /0 of 4 participants eligible, 3 required/);
  assert.match(state.blockers.find((b) => b.kind === "unavailable_metadata").detail, /DS-0102@3/);
  assert.ok(state.blockers.some((b) => b.kind === "service_not_integrated"));
});

test("ambiguous catalogue metadata for a bound key never counts toward quorum", () => {
  const harbor = DATASETS.find((dataset) => dataset.id === "DS-0102");
  for (const catalogue of [[...DATASETS, { ...harbor, rights: "missing_consent" }],
    [{ ...harbor, rights: "missing_consent" }, ...DATASETS]]) {
    const state = federationState({ catalogue });
    const bound = state.participants.find((p) => p.key === "DS-0102@3");
    assert.equal(state.eligible, 0);
    assert.equal(bound.condition, "metadata_unavailable");
    assert.match(bound.failing.join(" "), /ambiguous/i);
  }
});
