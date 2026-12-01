import { expect, it } from "vitest";
import { DatasetRepository, SnapshotBody } from "./datasets";
import { DOMAIN_VERSION, digest } from "./common";
import { admission, scope } from "./fixtures";

async function setup() {
  const repository = new DatasetRepository();
  const dataset = repository.register(admission, { schemaVersion: DOMAIN_VERSION, id: "dataset-1", scope, providerId: "provider-1", name: "synthetic", storageBoundary: "participant_local", fields: [{ name: "value", type: "number", unit: "USD" }] });
  const policy = { schemaVersion: DOMAIN_VERSION, id: "policy-1", datasetId: dataset.id, scope, providerId: dataset.providerId, version: 1, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", retentionUntil: "2027-01-01T00:00:00Z", revoked: false, permittedUses: ["training"], permittedOutputs: ["commitment", "raw_records"], existingArtifactAction: "quarantine" };
  const policyDigest = await repository.policy(admission, policy);
  const body = { schemaVersion: DOMAIN_VERSION, id: "snapshot-1", datasetId: dataset.id, scope, providerId: dataset.providerId, contentDigest: "a".repeat(64), schemaDigest: await digest("data-schema", dataset.fields), policyDigest, asOf: "2026-12-01T00:00:00Z", interval: { start: "2026-01-01T00:00:00Z", end: "2026-12-01T00:00:00Z" }, records: [{ id: "record-1", eventTime: "2026-06-01T00:00:00Z", availableAt: "2026-06-02T00:00:00Z", vintageId: "v1" }], quality: [{ checkId: "synthetic-structure", status: "passed", limitation: "Synthetic metadata only" }], parentSnapshotId: null, correctionReason: null };
  await repository.snapshot(admission, body);
  return { repository, body, policy };
}
it("binds snapshot schema, rights and correction lineage without rewriting history", async () => {
  const { repository, body } = await setup();
  const original = repository.resolve(admission, body.id);
  const corrected = await repository.snapshot(admission, { ...body, id: "snapshot-2", asOf: "2026-12-02T00:00:00Z", parentSnapshotId: body.id, correctionReason: "Synthetic correction", contentDigest: "b".repeat(64) });
  expect(corrected.snapshotDigest).not.toBe(original.snapshotDigest);
  expect(repository.resolve(admission, body.id)).toEqual(original);
});
it("separates training, evaluation, redistribution and raw-local boundaries", async () => {
  const { repository, body } = await setup(); const now = body.asOf;
  expect((await repository.admitUse(admission, body.id, "training", "commitment", now)).status).toBe("permitted");
  for (const use of ["evaluation", "synthetic_release", "derived_artifact", "marketplace_redistribution"] as const)
    expect((await repository.admitUse(admission, body.id, use, "commitment", now)).status).toBe("blocked");
  expect((await repository.admitUse(admission, body.id, "training", "raw_records", now)).status).toBe("blocked");
  expect(() => repository.resolve({ ...admission, tenantId: "tenant-b" }, body.id)).toThrow("not_found");
});
it("applies revocation and expiry to new work with explicit existing-artifact handling", async () => {
  const { repository, body, policy } = await setup();
  expect((await repository.admitUse(admission, body.id, "training", "commitment", "2028-01-01T00:00:00Z")).status).toBe("blocked");
  await repository.policy(admission, { ...policy, id: "policy-2", version: 2, revoked: true });
  const decision = await repository.admitUse(admission, body.id, "training", "commitment", body.asOf);
  expect(decision.status).toBe("blocked"); expect(decision).toHaveProperty("existingArtifactAction", "quarantine");
  await expect(repository.policy(admission, policy)).rejects.toThrow("policy_version_must_increase");
  expect(repository.resolvePolicy(admission, body.policyDigest).revoked).toBe(false);
  expect(() => repository.resolvePolicy({ ...admission, tenantId: "tenant-b" }, body.policyDigest)).toThrow("not_found");
});
for (const [name, change] of [["future availability", { records: [{ id: "r", eventTime: "2026-06-01T00:00:00Z", availableAt: "2027-01-01T00:00:00Z", vintageId: "v1" }] }], ["correction without reason", { parentSnapshotId: "snapshot-1" }], ["private records in metadata", { rawRecords: [123] }]] as const)
  it(`rejects ${name}`, async () => { const { body } = await setup(); expect(SnapshotBody.safeParse({ ...body, ...change }).success).toBe(false); });
it("does not overwrite a snapshot under concurrent admissions", async () => {
  const { repository, body } = await setup();
  const correction = { ...body, id: "snapshot-race", asOf: "2026-12-02T00:00:00Z", parentSnapshotId: body.id, correctionReason: "Synthetic concurrent correction" };
  const outcomes = await Promise.allSettled([repository.snapshot(admission, correction), repository.snapshot(admission, { ...correction, contentDigest: "d".repeat(64) })]);
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  expect(repository.resolve(admission, body.id).body.contentDigest).toBe(body.contentDigest);
});
