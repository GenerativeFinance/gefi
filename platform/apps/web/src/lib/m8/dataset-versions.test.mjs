// Run with: node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/dataset-versions.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { Dataset, DataPolicy, SnapshotBody } from "@gefi/schemas/domain/datasets";
import { digest } from "@gefi/schemas/domain/common";
import {
  VERSIONS, RESULTS, TASK, versionByKey, recordedDecision, permittedOutputs, currentAuthorization, inputStatus,
  nextAction, comparisonFor, compareVersions, resultLineage, catalogueMetadata, draftReadiness, revocationAt, resultsFor,
} from "./dataset-versions.ts";
import { createMetadataDraft } from "./data-workspace.ts";

const TODAY = "2026-12-05T00:00:00Z";

test("every catalogue record satisfies the shared contracts and its digests reproduce", async () => {
  for (const v of VERSIONS) {
    Dataset.parse(v.dataset);
    DataPolicy.parse(v.recordedPolicy);
    SnapshotBody.parse(v.snapshot.body);
    assert.equal(await digest("dataset-snapshot", v.snapshot.body), v.snapshot.snapshotDigest, v.key);
    assert.equal(await digest("data-policy", v.recordedPolicy), v.recordedPolicyDigest, v.key);
    assert.equal(v.snapshot.body.policyDigest, v.recordedPolicyDigest, `${v.key} snapshot binds its recorded policy`);
    assert.equal(await digest("data-schema", v.dataset.fields), v.snapshot.body.schemaDigest, v.key);
  }
  for (const r of RESULTS) {
    const v = VERSIONS.find((x) => x.snapshot.body.id === r.binding.snapshotId);
    assert.equal(r.binding.snapshotDigest, v.snapshot.snapshotDigest, r.id);
  }
});

test("DS-0102 v3 answers from recorded terms and never claims current authorization", () => {
  const v = versionByKey("DS-0102@3");
  assert.equal(v.snapshot.body.parentSnapshotId, "DS-0102-v2");
  assert.deepEqual(permittedOutputs(v), ["aggregate_metrics"]);
  assert.equal(recordedDecision(v, v.snapshot.body.asOf).status, "permitted");
  const current = currentAuthorization(v);
  assert.equal(current.status, "unavailable");
  assert.equal(current.missing.length, 4);
  assert.match(current.missing[0], /owner API can check an exact snapshot.*this demo does not call it/);
  const status = inputStatus(v, TODAY);
  assert.deepEqual(status.blockers, []);
  assert.match(status.verdict, /^Not decided/);
  assert.deepEqual(nextAction(v, TODAY), {
    href: "/federations?dataset=DS-0102%403", label: "Check MDL-0012 v0.5 readiness with DS-0102 v3", kind: "proceed" });
});

test("journey: a corrected version replaces an earlier one", () => {
  const v2 = versionByKey("DS-0102@2");
  assert.match(inputStatus(v2, TODAY).blockers[0], /Superseded by DS-0102 v3/);
  assert.equal(nextAction(v2, TODAY).href, "/data?dataset=DS-0102%403&compare=DS-0102%402");
  const diff = compareVersions(versionByKey("DS-0102@3"), v2);
  assert.match(diff.correction, /312 historical repayment dates/);
  assert.equal(diff.comparable, true);
  const old = resultLineage(RESULTS.find((r) => r.id === "EVAL-0431"), TODAY);
  assert.equal(old.consumedKey, "DS-0102@2");
  assert.equal(old.atCompletion.status, "permitted");
  assert.equal(old.today.recordedAllows, false);
});

test("journey: permission expires after a completed run", () => {
  const lineage = resultLineage(RESULTS.find((r) => r.id === "FR-112"), TODAY);
  assert.equal(lineage.consumedKey, "DS-0108@5");
  assert.equal(lineage.atCompletion.status, "permitted");
  assert.match(lineage.today.blockers.join(" "), /recorded policy expired 2026-12-01/);
  assert.equal(lineage.existingArtifactAction, "require_review");
  assert.equal(nextAction(versionByKey("DS-0108@5"), TODAY).kind, "review");
  // On the day before expiry the same input was still allowed by its recorded terms.
  assert.deepEqual(inputStatus(versionByKey("DS-0108@5"), "2026-11-30T00:00:00Z").blockers, []);
});

test("journey: a schema mismatch prevents a new calculation", () => {
  const v2 = versionByKey("DS-0111@2");
  assert.match(inputStatus(v2, TODAY).blockers.join(" "), /Schema mismatch: MDL-0012 v0\.5 needs loan_status_12m/);
  assert.equal(nextAction(v2, TODAY).kind, "review");
  const diff = compareVersions(v2, versionByKey("DS-0111@1"));
  assert.deepEqual(diff.removed, ["loan_status_12m (repaid | default | open)"]);
  assert.equal(diff.comparable, false);
  assert.equal(resultLineage(RESULTS.find((r) => r.id === "FR-104"), TODAY).consumedKey, "DS-0111@1");
});

test("journey: a predecessor is inaccessible to the current project", () => {
  const v1 = versionByKey("DS-0120@1");
  assert.match(inputStatus(v1, TODAY).blockers[0], /Not accessible to SME Credit Pilot/);
  const lineage = resultLineage(RESULTS.find((r) => r.id === "FR-117"), TODAY);
  assert.equal(lineage.canRead, false);
  assert.equal(lineage.atCompletion, null, "no recorded terms are shown for an unreadable snapshot");
  assert.equal(lineage.bindingMatches, true);
  assert.equal(nextAction(v1, TODAY).href, "/data?dataset=DS-0120%402&compare=DS-0120%401");
  assert.ok(!catalogueMetadata().some((d) => d.id === "DS-0120" && d.version === 1));
});

test("metadata drafts state what is retained and that no raw records are read", () => {
  const made = createMetadataDraft({ name: "Ledger", owner: "Custodian", currency: "USD", columns: "amount:number:USD,loan_status_12m:string:status",
    eventTime: "2026-11-30T00:00:00Z", availableTime: "2026-12-01T00:00:00Z", location: "Local", license: "Pending", artifactOrigin: "provider-release-1",
    storageBoundary: "participant_local", requestedPurpose: "training", publicationTime: "2026-12-03T00:00:00Z" });
  assert.ok(made.ok);
  const r = draftReadiness(made.dataset);
  assert.equal(r.readsRawRecords, false);
  assert.equal(r.retained.length, 8);
  assert.ok(r.steps.slice(0, -1).every((s) => /no HTTP route/.test(s.contract)));
  assert.match(r.steps.at(-1).contract, /Owner API dataset detail.*this draft is not connected/);
  assert.equal(TASK.intendedOutput, "aggregate_metrics");
});

test("selected-version comparison stays inside the readable dataset and does not substitute an unavailable request", () => {
  const selected = versionByKey("DS-0120@2");
  assert.equal(comparisonFor(selected, "DS-0120@1"), undefined);
  assert.equal(comparisonFor(selected, "DS-0102@3"), undefined);
  assert.equal(comparisonFor(versionByKey("DS-0102@3"), "DS-0102@2").key, "DS-0102@2");
  assert.equal(comparisonFor(versionByKey("DS-0120@1"), selected.key), undefined);
  assert.match(currentAuthorization(versionByKey("DS-0120@1")).missing[2], /outside this demo project's readable scope/);
});

test("a later revoking policy blocks new calculations and quarantines a result that used the version while permitted", async () => {
  const v = versionByKey("DS-0124@1");
  const r = resultsFor("DS-0124")[0];
  assert.equal(r.id, "FR-121");
  // The revocation is a later version of the same policy, in the shared contract, with its own digest.
  const later = DataPolicy.parse(v.revocation.policy);
  assert.equal(later.id, v.recordedPolicy.id);
  assert.equal(later.version, v.recordedPolicy.version + 1);
  assert.equal(later.revoked, true);
  assert.equal(v.revocation.policyDigest, await digest("data-policy", later));
  assert.notEqual(v.revocation.policyDigest, v.recordedPolicyDigest);
  assert.equal(v.snapshot.body.policyDigest, v.recordedPolicyDigest, "the snapshot keeps the policy it was created under");

  // Before the notice: the recorded terms still allow it, and nothing is revoked.
  const before = "2026-12-01T00:00:00Z";
  assert.equal(revocationAt(v, before), null);
  assert.deepEqual(inputStatus(v, before).blockers, []);
  assert.equal(nextAction(v, before).kind, "proceed");

  // From the notice: the recorded terms are unchanged, but a new calculation may not use the version.
  assert.equal(recordedDecision(v, TODAY).status, "permitted");
  const status = inputStatus(v, TODAY);
  assert.equal(status.verdict, "No. A new calculation cannot use this version.");
  assert.deepEqual(status.blockers, [
    "Revoked: LIC-D-0124 v2 revokes the terms this snapshot was created under (recorded 2026-12-03). Cedar Merchant Services withdrew the evaluation and training permission for this snapshot.",
  ]);
  assert.equal(status.current, "not evaluated");
  assert.equal(nextAction(v, TODAY).href, "/data?dataset=DS-0124%401#results-DS-0124");

  // The completed result keeps its binding; its outputs take the revoking policy's action.
  const lineage = resultLineage(r, TODAY);
  assert.equal(lineage.bindingMatches, true);
  assert.equal(lineage.atCompletion.status, "permitted");
  assert.equal(lineage.existingArtifactAction, "quarantine");
  assert.equal(lineage.revokedBy.policy.version, 2);
  assert.equal(lineage.revokedAfterCompletion, true);
  assert.equal(resultLineage(r, before).existingArtifactAction, null);

  // Other versions are untouched.
  assert.equal(resultLineage(resultsFor("DS-0108")[0], TODAY).revokedBy, null);
  assert.equal(resultLineage(resultsFor("DS-0108")[0], TODAY).existingArtifactAction, "require_review");
});
