// Characterization of the reference dataset contract for #85 (queue 02-022, 02-023, 02-024).
// Synthetic fixtures only. These tests pin current behaviour; they change no source and decide no policy.
import { describe, expect, it } from "vitest";
import { DatasetRepository, evaluateUse } from "./datasets";
import { DOMAIN_VERSION, digest } from "./common";
import { admission, scope } from "./fixtures";

const fields = [{ name: "value", type: "number" as const, unit: "USD" }];
async function setup(policyChange: Record<string, unknown> = {}, withPolicy = true) {
  const repository = new DatasetRepository();
  const dataset = repository.register(admission, { schemaVersion: DOMAIN_VERSION, id: "dataset-1", scope, providerId: "provider-1", name: "synthetic",
    storageBoundary: "tenant", fields });
  const policy = { schemaVersion: DOMAIN_VERSION, id: "policy-1", datasetId: dataset.id, scope, providerId: dataset.providerId, version: 1,
    validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", retentionUntil: "2027-01-01T00:00:00Z", revoked: false,
    permittedUses: ["training"], permittedOutputs: ["commitment"], existingArtifactAction: "quarantine", ...policyChange };
  const policyDigest = withPolicy ? await repository.policy(admission, policy as never) : "f".repeat(64);
  const body = { schemaVersion: DOMAIN_VERSION, id: "snapshot-1", datasetId: dataset.id, scope, providerId: dataset.providerId,
    contentDigest: "a".repeat(64), schemaDigest: await digest("data-schema", fields), policyDigest, asOf: "2026-12-01T00:00:00Z",
    interval: { start: "2026-01-01T00:00:00Z", end: "2026-12-01T00:00:00Z" },
    records: [{ id: "record-1", eventTime: "2026-06-01T00:00:00Z", availableAt: "2026-06-02T00:00:00Z", vintageId: "v1" }],
    quality: [{ checkId: "synthetic-structure", status: "passed", limitation: "Synthetic metadata only" }],
    parentSnapshotId: null as string | null, correctionReason: null as string | null };
  if (withPolicy) await repository.snapshot(admission, body);
  return { repository, body, policy };
}
const correction = (body: Awaited<ReturnType<typeof setup>>["body"], id: string, parent: string, asOf: string, content: string) =>
  ({ ...body, id, asOf, parentSnapshotId: parent, correctionReason: `Synthetic correction ${id}`, contentDigest: content.repeat(64) });

describe("02-022: schemaDigest across snapshots of one schema", () => {
  it("is the same digest of the dataset fields for every snapshot, whatever their content", async () => {
    const { repository, body } = await setup();
    await repository.snapshot(admission, { ...body, id: "snapshot-independent", asOf: "2026-12-03T00:00:00Z", contentDigest: "c".repeat(64) });
    await repository.snapshot(admission, correction(body, "snapshot-2", "snapshot-1", "2026-12-02T00:00:00Z", "b"));
    const digests = ["snapshot-1", "snapshot-2", "snapshot-independent"].map(id => repository.resolve(admission, id).body.schemaDigest);
    expect(new Set(digests)).toEqual(new Set([await digest("data-schema", fields)]));
  });

  it("refuses a snapshot that claims another schema digest for the same dataset", async () => {
    const { repository, body } = await setup();
    const other = await digest("data-schema", [{ name: "value", type: "number", unit: "EUR" }]);
    await expect(repository.snapshot(admission, { ...body, id: "snapshot-other-schema", schemaDigest: other })).rejects.toThrow("snapshot_binding_mismatch");
  });
});

describe("02-023: a correction points to its immutable predecessor", () => {
  it("keeps the predecessor's bytes and digest, and chains corrections of corrections", async () => {
    const { repository, body } = await setup();
    const original = repository.resolve(admission, "snapshot-1");
    const second = await repository.snapshot(admission, correction(body, "snapshot-2", "snapshot-1", "2026-12-02T00:00:00Z", "b"));
    const third = await repository.snapshot(admission, correction(body, "snapshot-3", "snapshot-2", "2026-12-03T00:00:00Z", "c"));
    expect(second.body.parentSnapshotId).toBe("snapshot-1");
    expect(third.body.parentSnapshotId).toBe("snapshot-2");
    expect(repository.resolve(admission, "snapshot-1")).toEqual(original);
    expect(Object.isFrozen(repository.resolve(admission, "snapshot-1").body)).toBe(true);
  });

  it.each([
    ["an unknown predecessor", "snapshot-missing", "2026-12-02T00:00:00Z"],
    ["a predecessor that is not older", "snapshot-1", "2026-12-01T00:00:00Z"],
  ])("refuses %s", async (_label, parent, asOf) => {
    const { repository, body } = await setup();
    await expect(repository.snapshot(admission, correction(body, "snapshot-bad", parent, asOf, "d"))).rejects.toThrow("invalid_correction_lineage");
  });

  it("refuses to replace a predecessor under its own id", async () => {
    const { repository, body } = await setup();
    await expect(repository.snapshot(admission, { ...body, contentDigest: "e".repeat(64) })).rejects.toThrow("snapshot_exists");
  });
});

describe("02-024: expired, revoked, incompatible, missing and unknown permissions", () => {
  const now = "2026-12-01T00:00:00Z";
  it("blocks an expired and a revoked policy with the same reason, each naming the existing-artifact action", async () => {
    const expired = await setup();
    const atExpiry = await expired.repository.admitUse(admission, "snapshot-1", "training", "commitment", "2027-01-01T00:00:00Z");
    const revoked = await setup();
    await revoked.repository.policy(admission, { ...revoked.policy, id: "policy-2", version: 2, revoked: true, existingArtifactAction: "require_review" } as never);
    const afterRevocation = await revoked.repository.admitUse(admission, "snapshot-1", "training", "commitment", now);
    expect(atExpiry).toEqual({ status: "blocked", existingArtifactAction: "quarantine", reason: "rights_expired_revoked_or_incompatible" });
    expect(afterRevocation).toEqual({ status: "blocked", existingArtifactAction: "require_review", reason: "rights_expired_revoked_or_incompatible" });
    // The decision does not say which of the two happened; a reader tells them apart only from the stored policy.
    expect(revoked.repository.resolvePolicy(admission, revoked.body.policyDigest).revoked).toBe(false);
  });

  it("separates an incompatible use under an active policy by a null existing-artifact action", async () => {
    const { repository } = await setup();
    expect(await repository.admitUse(admission, "snapshot-1", "evaluation", "commitment", now))
      .toEqual({ status: "blocked", existingArtifactAction: null, reason: "rights_expired_revoked_or_incompatible" });
  });

  it("cannot reach policy_missing through the public API, and refuses an unknown snapshot outright", async () => {
    // snapshot() binds the current policy digest, so a snapshot without a policy is refused before admitUse could
    // report policy_missing. That branch only guards stores populated some other way.
    const { repository, body } = await setup({}, false);
    await expect(repository.snapshot(admission, body)).rejects.toThrow("snapshot_binding_mismatch");
    expect(() => repository.resolve(admission, "snapshot-unknown")).toThrow("not_found");
    await expect(repository.admitUse(admission, "snapshot-unknown", "training", "commitment", now)).rejects.toThrow("not_found");
  });
});

describe("#85 overnight: effective boundaries and metadata corrections", () => {
  it("treats validFrom as inclusive and expiresAt and retentionUntil as exclusive effective boundaries (#85)", async () => {
    const { policy } = await setup();
    const at = (now: string, p = policy) => evaluateUse(p as never, "training", "commitment", now);
    expect(at("2025-12-31T23:59:59.999Z")).toEqual({ status: "blocked", existingArtifactAction: "quarantine" });
    expect(at(policy.validFrom)).toEqual({ status: "permitted", existingArtifactAction: null });
    expect(at("2026-12-31T23:59:59.999Z")).toEqual({ status: "permitted", existingArtifactAction: null });
    expect(at(policy.expiresAt)).toEqual({ status: "blocked", existingArtifactAction: "quarantine" });
    // Retention ending before expiry closes new use at its own instant.
    const shortRetention = { ...policy, retentionUntil: "2026-07-01T00:00:00Z" };
    expect(at("2026-06-30T23:59:59.999Z", shortRetention).status).toBe("permitted");
    expect(at(shortRetention.retentionUntil, shortRetention)).toEqual({ status: "blocked", existingArtifactAction: "quarantine" });
  });
  it("keeps the original revision's data and metadata when a correction changes records and quality (#85)", async () => {
    const { repository, body } = await setup();
    const original = structuredClone(repository.resolve(admission, body.id));
    const correction = { ...body, id: "snapshot-corrected", asOf: "2026-12-03T00:00:00Z", parentSnapshotId: body.id,
      correctionReason: "Synthetic data and metadata correction", contentDigest: "c".repeat(64),
      records: [...body.records, { id: "record-2", eventTime: "2026-07-01T00:00:00Z", availableAt: "2026-07-02T00:00:00Z", vintageId: "v2" }],
      quality: [{ checkId: "synthetic-structure", status: "failed", limitation: "Synthetic corrected quality finding" }] };
    const corrected = await repository.snapshot(admission, correction);
    expect(repository.resolve(admission, body.id)).toEqual(original);
    expect(repository.resolve(admission, correction.id).body).toMatchObject({ parentSnapshotId: body.id,
      quality: correction.quality, records: correction.records, contentDigest: "c".repeat(64) });
    expect(corrected.snapshotDigest).not.toBe(original.snapshotDigest);
    await expect(repository.snapshot(admission, { ...correction, quality: body.quality })).rejects.toThrow();
  });
});
