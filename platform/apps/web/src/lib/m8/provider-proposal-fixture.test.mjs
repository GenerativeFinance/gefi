import assert from "node:assert/strict";
import test from "node:test";
import { VERSIONS } from "./dataset-versions.ts";
import { readProviderProposalFixture } from "./provider-proposal-fixture.ts";

test("checks each submitted fixture revision against its own admitted snapshot and recorded use", async () => {
  const [pending, refused, eligible] = await Promise.all(["1", "2", "3"].map(key => readProviderProposalFixture(key)));
  assert.deepEqual([pending, refused, eligible].map(read => [
    read.proposalId, read.revision, read.status, read.snapshotId, read.submittedAt, read.checkedAt, read.output,
  ]), [
    ["PROPOSAL-FIXTURE-0102", "1", "pending", "DS-0102-v1", "2026-03-02T12:00:00Z", null, "aggregate_metrics"],
    ["PROPOSAL-FIXTURE-0102", "2", "refused", "DS-0102-v2", "2026-08-05T12:00:00Z", "2026-08-05T12:15:00Z", "raw_records"],
    ["PROPOSAL-FIXTURE-0102", "3", "eligible", "DS-0102-v3", "2026-11-19T12:00:00Z", "2026-11-19T12:15:00Z", "aggregate_metrics"],
  ]);
  assert.equal(pending.decision, null);
  assert.equal(refused.decision.reason, "rights_expired_revoked_or_incompatible");
  assert.equal(eligible.decision.snapshotDigest, eligible.snapshotDigest);
  assert.equal(eligible.decision.currentPolicyDigest, eligible.policyDigest);
  assert.equal(new Set([pending, refused, eligible].map(item => item.snapshotDigest)).size, 3);
  assert.deepEqual(await readProviderProposalFixture("2"), refused);
});

test("refuses substituted snapshot bytes, policy or provider boundary before returning proposal evidence", async () => {
  const altered = mutation => {
    const copy = structuredClone(VERSIONS);
    mutation(copy.find(row => row.key === "DS-0102@2"));
    return copy;
  };
  await assert.rejects(readProviderProposalFixture("2", altered(row => { row.snapshot.body.contentDigest = "0".repeat(64); })), /proposal_snapshot_mismatch/);
  await assert.rejects(readProviderProposalFixture("2", altered(row => { row.recordedPolicy.revoked = true; })), /proposal_policy_mismatch/);
  await assert.rejects(readProviderProposalFixture("2", altered(row => { row.dataset.storageBoundary = "tenant"; })), /proposal_dataset_mismatch/);
  await assert.rejects(readProviderProposalFixture("3", VERSIONS.filter(row => row.key !== "DS-0102@2")), /proposal_snapshot_mismatch/);
});

test("an unknown revision has no fallback evidence or history", async () => {
  assert.equal(await readProviderProposalFixture("4"), null);
  assert.equal(await readProviderProposalFixture("2,3"), null);
});

test("the revisions table is read through the same checks and says when a revision was not checked", async () => {
  const { providerProposalRows } = await import("./provider-proposal-fixture.ts");
  const rows = await providerProposalRows();
  assert.deepEqual(rows.map(row => [row.revision, row.source, row.checkedAt, row.outcome]), [
    ["1", "DS-0102@1", null, "Pending policy check"],
    ["2", "DS-0102@2", "2026-08-05T12:15:00Z", "Refused"],
    ["3", "DS-0102@3", "2026-11-19T12:15:00Z", "Eligible for review"],
  ]);
  const broken = await providerProposalRows(VERSIONS.filter(row => row.key !== "DS-0102@2"));
  assert.deepEqual(broken.map(row => row.available), [true, false, false]);
});
