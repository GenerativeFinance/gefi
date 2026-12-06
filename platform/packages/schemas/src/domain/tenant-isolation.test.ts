import { describe, expect, it } from "vitest";
import { DatasetRepository } from "./datasets";
import { JobCoordinator } from "./jobs";
import { DOMAIN_VERSION, digest } from "./common";
import { admission, createdAt, manifestBody } from "./fixtures";

/**
 * #84/#85: the durable dataset and job tables key every record by organization. The reference repositories agree:
 * a second tenant may reuse every identifier, and nothing it does reveals, reserves or changes the first tenant's.
 */
const tenantB = { ...admission, tenantId: "tenant-b" };
const tenants = [[admission, admission.tenantId], [tenantB, "tenant-b"]] as const;

describe("dataset identifiers are tenant-scoped", () => {
  it("registers the same dataset, policy, snapshot and correction identifiers in two tenants independently", async () => {
    const repository = new DatasetRepository();
    for (const [context, tenantId] of tenants) {
      const scope = { ...manifestBody.scope, tenantId };
      const dataset = repository.register(context, { schemaVersion: DOMAIN_VERSION, id: "dataset-1", scope, providerId: "provider-1", name: `synthetic-${tenantId}`,
        storageBoundary: "participant_local", fields: [{ name: "value", type: "number", unit: "USD" }] });
      const policyDigest = await repository.policy(context, { schemaVersion: DOMAIN_VERSION, id: "policy-1", datasetId: "dataset-1", scope, providerId: "provider-1", version: 1,
        validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", retentionUntil: "2027-01-01T00:00:00Z", revoked: tenantId === "tenant-b",
        permittedUses: ["training"], permittedOutputs: ["commitment"], existingArtifactAction: "quarantine" });
      const body = { schemaVersion: DOMAIN_VERSION, id: "snapshot-1", datasetId: "dataset-1", scope, providerId: "provider-1", contentDigest: "a".repeat(64),
        schemaDigest: await digest("data-schema", dataset.fields), policyDigest, asOf: "2026-12-01T00:00:00Z", interval: { start: "2026-01-01T00:00:00Z", end: "2026-12-01T00:00:00Z" },
        records: [{ id: "record-1", eventTime: "2026-06-01T00:00:00Z", availableAt: "2026-06-02T00:00:00Z", vintageId: "v1" }],
        quality: [{ checkId: "synthetic-structure", status: "passed", limitation: "Synthetic metadata only" }], parentSnapshotId: null, correctionReason: null };
      await repository.snapshot(context, body);
      await repository.snapshot(context, { ...body, id: "snapshot-2", asOf: "2026-12-02T00:00:00Z", parentSnapshotId: "snapshot-1", correctionReason: "Synthetic correction" });
    }
    for (const [context, tenantId] of tenants) {
      expect(repository.get(context, "dataset-1").name).toBe(`synthetic-${tenantId}`);
      expect(repository.resolve(context, "snapshot-2").body.parentSnapshotId).toBe("snapshot-1");
      expect(repository.resolve(context, "snapshot-2").body.scope.tenantId).toBe(tenantId);
    }
    // Tenant B's revoked rights never leak into tenant A's decision, and the reverse.
    expect((await repository.admitUse(admission, "snapshot-1", "training", "commitment", "2026-12-03T00:00:00Z")).status).toBe("permitted");
    expect((await repository.admitUse(tenantB, "snapshot-1", "training", "commitment", "2026-12-03T00:00:00Z")).status).toBe("blocked");
  });
  it("refuses a correction whose parent exists only in another tenant", async () => {
    const repository = new DatasetRepository();
    const make = async (context: typeof admission, tenantId: string, parent: string | null) => {
      const scope = { ...manifestBody.scope, tenantId };
      const dataset = repository.register(context, { schemaVersion: DOMAIN_VERSION, id: `dataset-${tenantId}`, scope, providerId: "provider-1", name: "synthetic",
        storageBoundary: "participant_local", fields: [{ name: "value", type: "number", unit: "USD" }] });
      const policyDigest = await repository.policy(context, { schemaVersion: DOMAIN_VERSION, id: "policy-1", datasetId: dataset.id, scope, providerId: "provider-1", version: 1,
        validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", retentionUntil: "2027-01-01T00:00:00Z", revoked: false,
        permittedUses: ["training"], permittedOutputs: ["commitment"], existingArtifactAction: "quarantine" });
      return repository.snapshot(context, { schemaVersion: DOMAIN_VERSION, id: parent ? "snapshot-child" : "snapshot-parent", datasetId: dataset.id, scope, providerId: "provider-1",
        contentDigest: "a".repeat(64), schemaDigest: await digest("data-schema", dataset.fields), policyDigest, asOf: parent ? "2026-12-02T00:00:00Z" : "2026-12-01T00:00:00Z",
        interval: { start: "2026-01-01T00:00:00Z", end: "2026-12-01T00:00:00Z" }, records: [{ id: "record-1", eventTime: "2026-06-01T00:00:00Z", availableAt: "2026-06-02T00:00:00Z", vintageId: "v1" }],
        quality: [{ checkId: "synthetic-structure", status: "passed", limitation: "Synthetic metadata only" }], parentSnapshotId: parent, correctionReason: parent ? "Synthetic correction" : null });
    };
    await make(admission, admission.tenantId, null);
    await expect(make(tenantB, "tenant-b", "snapshot-parent")).rejects.toThrow("invalid_correction_lineage");
  });
});

describe("job identifiers are tenant-scoped", () => {
  const spec = (tenantId: string) => ({ schemaVersion: DOMAIN_VERSION, id: "job-1", idempotencyKey: "request-1", scope: { ...manifestBody.scope, tenantId }, runId: "run-1",
    manifestId: "a".repeat(64), ceilings: { ...manifestBody.ceilings, wallSeconds: 60 }, inputBytes: 5, maxInputBytes: 10, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 5 });
  it("admits and runs the same job identifier in two tenants without either seeing or advancing the other", async () => {
    const jobs = new JobCoordinator({ cpuSlots: 2, memoryBytes: 4096, gpuCount: 0 }, () => true);
    for (const [context, tenantId] of tenants) expect((await jobs.admit(context, spec(tenantId), createdAt)).spec.scope.tenantId).toBe(tenantId);
    const leaseA = jobs.reserve(admission, "job-1", createdAt);
    expect(jobs.get(tenantB, "job-1").stage).toBe("queued");
    expect(() => jobs.advance(tenantB, "job-1", leaseA.fence, "evaluating", createdAt)).toThrow("stale_worker_lease");
    expect(jobs.get(admission, "job-1").stage).toBe("preparing");
    const leaseB = jobs.reserve(tenantB, "job-1", createdAt);
    expect(leaseB.spec.scope.tenantId).toBe("tenant-b");
  });
  it("still shares one bounded capacity pool across tenants", async () => {
    const jobs = new JobCoordinator({ cpuSlots: 1, memoryBytes: 2048, gpuCount: 0 }, () => true);
    for (const [context, tenantId] of tenants) await jobs.admit(context, spec(tenantId), createdAt);
    jobs.reserve(admission, "job-1", createdAt);
    expect(() => jobs.reserve(tenantB, "job-1", createdAt)).toThrow("capacity_reserved");
  });
});
