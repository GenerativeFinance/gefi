import { canonical, type Admission } from "@gefi/schemas/domain/common";
import { DatasetRepository } from "@gefi/schemas/domain/datasets";
import { CURRENT_PROJECT, VERSIONS, type CatalogueVersion } from "./dataset-versions";

export const providerProposalFixtureId = "PROPOSAL-FIXTURE-0102";

// The proposal dates and history are a worked example. The input snapshots and policy
// are the existing synthetic catalogue records, with their original admitted identities.
const revisions = [
  { revision: "1", source: "DS-0102@1", snapshotDigest: "3b5573ce640e36c0fd5e9e5ac42e3f745af5bdbf2a89d55003f557cb6f5baa87",
    submittedAt: "2026-03-02T12:00:00Z", checkedAt: null, output: "aggregate_metrics" },
  { revision: "2", source: "DS-0102@2", snapshotDigest: "f78109d0ae7949774018f423f12ca9fbdd978ce5589977569d398613246835fc",
    submittedAt: "2026-08-05T12:00:00Z", checkedAt: "2026-08-05T12:15:00Z", output: "raw_records" },
  { revision: "3", source: "DS-0102@3", snapshotDigest: "bc4800a723c3d1017975e5ac59030ec6012d81cd5f6c9889fe3f1f211ea97943",
    submittedAt: "2026-11-19T12:00:00Z", checkedAt: "2026-11-19T12:15:00Z", output: "aggregate_metrics" },
] as const;

export const providerProposalRevisionIds = revisions.map(({ revision }) => revision);
export const providerProposalHref = (revision: string) => `/data/provider-proposals?revision=${encodeURIComponent(revision)}`;

const fixtureAccess: Admission = {
  subjectId: "synthetic-provider-proposal-reader",
  tenantId: CURRENT_PROJECT.tenantId,
  projectIds: [CURRENT_PROJECT.projectId],
  permissions: ["datasets:read", "datasets:write"],
};

export async function readProviderProposalFixture(revision: string, catalogue: readonly CatalogueVersion[] = VERSIONS) {
  const index = revisions.findIndex(item => item.revision === revision);
  if (index === -1) return null;
  const selected = revisions[index];
  const admitted = new DatasetRepository();
  let policyDigest: string | undefined;

  // A corrected snapshot requires its admitted parent. Check full snapshot hashes
  // before considering the status or history for the selected revision.
  for (const entry of revisions.slice(0, index + 1)) {
    const source = catalogue.find(item => item.key === entry.source);
    if (!source || source.snapshot.snapshotDigest !== entry.snapshotDigest) throw new Error("proposal_snapshot_mismatch");
    if (!policyDigest) {
      admitted.register(fixtureAccess, source.dataset);
      policyDigest = await admitted.policy(fixtureAccess, source.recordedPolicy);
    }
    if (source.recordedPolicyDigest !== policyDigest ||
        canonical(source.recordedPolicy) !== canonical(admitted.resolvePolicy(fixtureAccess, policyDigest))) {
      throw new Error("proposal_policy_mismatch");
    }
    if (canonical(source.dataset) !== canonical(admitted.get(fixtureAccess, source.dataset.id))) {
      throw new Error("proposal_dataset_mismatch");
    }
    const snapshot = await admitted.snapshot(fixtureAccess, source.snapshot.body);
    if (snapshot.snapshotDigest !== entry.snapshotDigest) throw new Error("proposal_snapshot_mismatch");
  }

  const source = catalogue.find(item => item.key === selected.source)!;
  const snapshot = source.snapshot.body;
  const policy = admitted.resolvePolicy(fixtureAccess, snapshot.policyDigest);
  const decision = selected.checkedAt
    ? await admitted.admitUse(fixtureAccess, snapshot.id, "evaluation", selected.output, selected.checkedAt)
    : null;
  const status = !decision ? "pending" : decision.status === "permitted" ? "eligible" : "refused";
  return {
    ...selected,
    proposalId: providerProposalFixtureId,
    status,
    reason: status === "eligible" ? "The recorded terms cover evaluation with aggregate metrics. This revision can proceed to review."
      : status === "refused" ? "The request asks to export raw records. The recorded policy permits aggregate metrics only, and this source is provider-local."
      : "The submission is recorded in the fixture. Its requested use is still awaiting a policy check.",
    snapshotId: snapshot.id,
    asOf: snapshot.asOf,
    schemaDigest: snapshot.schemaDigest,
    policyDigest: snapshot.policyDigest,
    recordedPolicy: `${policy.id} v${policy.version}`,
    storageBoundary: admitted.get(fixtureAccess, snapshot.datasetId).storageBoundary,
    decision,
  } as const;
}

export const providerProposalStatusLabel = { pending: "Pending policy check", refused: "Refused", eligible: "Eligible for review" } as const;

/** One comparison row per revision, each read through the same identity checks; a revision that fails them reads as unavailable. */
export async function providerProposalRows(catalogue: readonly CatalogueVersion[] = VERSIONS) {
  return Promise.all(providerProposalRevisionIds.map(async revision => {
    const read = await readProviderProposalFixture(revision, catalogue).catch(() => null);
    return read
      ? { revision, available: true as const, source: read.source, output: read.output, submittedAt: read.submittedAt, checkedAt: read.checkedAt, outcome: providerProposalStatusLabel[read.status] }
      : { revision, available: false as const };
  }));
}
