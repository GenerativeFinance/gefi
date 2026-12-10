import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { matchesCurrentDatasetBindings } from "../../../apps/api/src/dataset-rights.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { digest } from "../../schemas/src/domain/common.js";
import { postgresRepository } from "../src/repository.js";

const url = process.env.TEST_DATASET_DATABASE_URL;
const tenantId = "11111111-1111-4111-8111-111111111111";
const tenantB = "33333333-3333-4333-8333-333333333333";
const userId = "22222222-2222-4222-8222-222222222222";
const scope = { tenantId, projectId: "portfolio" };
const principal = { organizationId: tenantId, subject: "github|10558" };
const dataset = { schemaVersion: "gefi.domain.v1", id: "ledger", scope, providerId: "participant",
  name: "Timestamped ledger", storageBoundary: "participant_local", fields: [{ name: "balance", type: "string", unit: "minor_units" }],
};
const policy = { schemaVersion: "gefi.domain.v1", id: "ledger-policy", datasetId: dataset.id, scope, providerId: dataset.providerId,
  version: 1, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2026-12-31T00:00:00Z",
  retentionUntil: "2026-12-01T00:00:00Z", revoked: false, permittedUses: ["evaluation", "derived_artifact"],
  permittedOutputs: ["aggregate_metrics", "raw_records", "derived_artifact"], existingArtifactAction: "quarantine",
};
const first = { schemaVersion: "gefi.domain.v1", id: "vintage-1", datasetId: dataset.id, scope, providerId: dataset.providerId,
  contentDigest: "b".repeat(64), asOf: "2026-01-05T00:00:00Z",
  interval: { start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z" },
  records: [{ id: "private_commitment_1", eventTime: "2026-01-02T00:00:00Z", availableAt: "2026-01-03T00:00:00Z", vintageId: "v1" }],
  parentSnapshotId: null, correctionReason: null, quality: [{ checkId: "timestamps", status: "passed", limitation: "Fixture metadata only" }],
};

describe.runIf(url)("durable dataset scope and correction lineage", () => {
  const sql = postgres(url!);
  const repository = postgresRepository(url!);
  const other = postgresRepository(url!);
  let now = new Date("2026-01-10T00:00:00Z");
  const left = createProvisionedDatasetRepository(repository, principal, () => now);
  const right = createProvisionedDatasetRepository(other, principal, () => now);
  const schemaDigest = digest("data-schema", dataset.fields);

  beforeAll(async () => {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values (${tenantId},'Dataset fixture','dataset-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${userId},'dataset@example.test','Provider',${principal.subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${tenantId},${userId},'developer')`;
    await sql`insert into organizations(id,name,slug) values (${tenantB},'Foreign dataset fixture','foreign-dataset-fixture')`;
    await sql`insert into memberships(organization_id,user_id,role) values (${tenantB},${userId},'developer')`;
    await sql`insert into domain_projects(organization_id,id) values (${tenantId},'portfolio'), (${tenantId},'other'), (${tenantB},'portfolio')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
      values (${tenantId},'portfolio',${userId},ARRAY['datasets:read','datasets:write']),
        (${tenantId},'other',${userId},ARRAY['datasets:read']), (${tenantB},'portfolio',${userId},ARRAY['datasets:read','datasets:write'])`;
    await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
      values (${tenantId},'portfolio',${userId},'participant')`;

  });
  afterAll(async () => { await Promise.all([sql.end(), repository.close(), other.close()]); });

  it("keeps immutable versioned rights and separates provider and project permissions", async () => {
    await expect(left.register({ ...dataset, providerId: "different" })).rejects.toThrow("dataset_provider_permission_required");
    await left.register(dataset);
    const writes = await Promise.allSettled([left.policy(policy), right.policy(policy)]);
    expect(writes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const policyDigest = await digest("data-policy", policy);
    await expect(right.resolvePolicy({ ...scope, projectId: "other" }, policyDigest)).rejects.toThrow("not_found");
    await expect(right.resolvePolicy(scope, policyDigest)).resolves.toEqual(policy);
    const foreign = createProvisionedDatasetRepository(other, { ...principal, organizationId: tenantB }, () => now);
    await expect(foreign.register({ ...dataset, scope: { ...scope, tenantId: tenantB } })).rejects.toThrow("dataset_provider_permission_required");
    await sql`update domain_dataset_provider_grants set revoked_at=now() where organization_id=${tenantId}`;
    try { await expect(right.policy({ ...policy, version: 2 })).rejects.toThrow("dataset_provider_permission_required"); }
    finally { await sql`update domain_dataset_provider_grants set revoked_at=null where organization_id=${tenantId}`; }
    await expect(sql`update domain_dataset_policies set version=99`).rejects.toMatchObject({ code: "23514" });
  });

  it("preserves corrections and enforces event-time and participant-local boundaries", async () => {
    const original = { ...first, schemaDigest: await schemaDigest, policyDigest: await digest("data-policy", policy) };
    const snapshot = await left.snapshot(original);
    await expect(right.snapshot({ ...original, id: "missing-parent", parentSnapshotId: "unknown", correctionReason: "Fix" })).rejects.toThrow("not_found");
    await expect(right.snapshot({ ...original, id: "same-asof", parentSnapshotId: first.id, correctionReason: "Fix" })).rejects.toThrow("invalid_correction_lineage");
    expect(() => right.snapshot({ ...original, id: "future-record", records: [{ ...first.records[0], availableAt: "2026-01-20T00:00:00Z" }] })).toThrow();
    const corrected = await right.snapshot({ ...original, id: "vintage-2", asOf: "2026-01-06T00:00:00Z", contentDigest: "c".repeat(64),
      parentSnapshotId: first.id, correctionReason: "Reconciled ledger posting" });
    expect(corrected.snapshotDigest).not.toBe(snapshot.snapshotDigest);
    await expect(right.resolve(scope, first.id)).resolves.toEqual(snapshot);
    await expect(right.admitUse(scope, first.id, "evaluation", "raw_records")).resolves.toMatchObject({ status: "blocked", reason: "raw_data_stays_local" });
    for (const use of ["training", "synthetic_release", "marketplace_redistribution"] as const) {
      await expect(right.admitUse(scope, first.id, use, "aggregate_metrics")).resolves.toMatchObject({ status: "blocked" });
    }
    const decision = await right.admitUse(scope, first.id, "derived_artifact", "derived_artifact");
    expect(decision.status).toBe("permitted");
    if (decision.status !== "permitted") throw new Error("expected fixture rights");
    const binding = decision.binding;
    expect(await repository.transaction(tenantId, async state =>
      matchesCurrentDatasetBindings(state, scope, [binding], "derived_artifact", "derived_artifact", now))).toBe(true);
    await expect(sql`update domain_dataset_snapshots set snapshot_digest=${"0".repeat(64)}`).rejects.toMatchObject({ code: "23514" });
    now = new Date("2026-12-02T00:00:00Z");
    await expect(right.admitUse(scope, first.id, "evaluation", "aggregate_metrics")).resolves.toMatchObject({
      status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: "quarantine",
    });
  });

  it("applies revocation to prior and corrected vintages while preserving prior policy history", async () => {
    now = new Date("2026-01-10T00:00:00Z");
    await left.policy({ ...policy, version: 2, revoked: true, existingArtifactAction: "require_review" });
    await expect(right.resolvePolicy(scope, await digest("data-policy", policy))).resolves.toEqual(policy);
    for (const id of [first.id, "vintage-2"]) {
      await expect(right.admitUse(scope, id, "evaluation", "aggregate_metrics")).resolves.toMatchObject({
        status: "blocked", existingArtifactAction: "require_review",
      });
    }
  });

  it("keeps identical dataset, policy and snapshot IDs usable in the other organization after revocation", async () => {
    const foreignScope = { ...scope, tenantId: tenantB };
    const foreign = createProvisionedDatasetRepository(other, { ...principal, organizationId: tenantB }, () => now);
    await sql`insert into domain_dataset_provider_grants (organization_id,project_id,user_id,provider_id)
      values (${tenantB},${foreignScope.projectId},${userId},${dataset.providerId})`;
    await foreign.register({ ...dataset, scope: foreignScope });
    const foreignPolicy = { ...policy, scope: foreignScope };
    await foreign.policy(foreignPolicy);
    const snapshot = await foreign.snapshot({ ...first, scope: foreignScope, schemaDigest: await schemaDigest,
      policyDigest: await digest("data-policy", foreignPolicy), contentDigest: "e".repeat(64) });
    expect((await foreign.resolve(foreignScope, first.id)).snapshotDigest).toBe(snapshot.snapshotDigest);
    expect((await left.resolve(scope, first.id)).snapshotDigest).not.toBe(snapshot.snapshotDigest);
    await expect(left.resolvePolicy(scope, await digest("data-policy", foreignPolicy))).rejects.toThrow("not_found");
    await expect(left.admitUse(scope, first.id, "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status: "blocked" });
    await expect(foreign.admitUse(foreignScope, first.id, "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status: "permitted" });
  });

  it("serves scoped provider metadata and current use decisions without revealing record identities", async () => {
    const security: ApiSecurity = {
      mode: "authenticated", audience: "dataset-fixture",
      verifyIdentity: async () => ({ active: true, credential_type: "user", claims: { iss: "https://github.com", sub: principal.subject,
        aud: "dataset-fixture", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }),
    };
    const app = createApp(repository, tenantId, security);
    const unrelated = createApp(other, tenantB, security);
    const path = "/v1/projects/portfolio/datasets";
    const headers = { Authorization: "Bearer gho_datasetFixture" };
    expect((await app.request(path)).status).toBe(401);
    const list = await app.request(path, { headers });
    expect(list.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await list.json()).toMatchObject({ datasets: [{ id: "ledger", storageBoundary: "participant_local" }], next: null });
    expect(await (await app.request(path + "?after=ledger", { headers })).json()).toEqual({ datasets: [], next: null });
    const detail = await (await app.request(path + "/ledger", { headers })).json();
    expect(detail).toMatchObject({ policy: { version: 2, revoked: true }, snapshots: [
      { id: "vintage-1", recordCount: 1, parentSnapshotId: null },
      { id: "vintage-2", recordCount: 1, parentSnapshotId: "vintage-1" },
    ], next: null });
    expect(JSON.stringify(detail)).not.toContain("private_commitment_1");
    expect((await app.request("/v1/projects/other/datasets/ledger", { headers })).status).toBe(404);
    const otherTenant = await unrelated.request(path + "/ledger", { headers });
    expect(otherTenant.status).toBe(200);
    expect(await otherTenant.json()).toMatchObject({ policy: { version: 1, revoked: false },
      snapshots: [{ id: "vintage-1", parentSnapshotId: null }] });
    expect((await unrelated.request(path + "/ledger?snapshotId=vintage-2", { headers })).status).toBe(404);
    const selected = path + "/ledger?snapshotId=vintage-2";
    const retained = await right.resolve(scope, "vintage-2");
    const selectedMetadata = {
      id: retained.body.id, datasetId: dataset.id, snapshotDigest: retained.snapshotDigest,
      schemaDigest: retained.body.schemaDigest, policyDigest: retained.body.policyDigest,
      parentSnapshotId: first.id, recordCount: 1,
    };
    const metadataResponse = await app.request(selected, { headers });
    expect(metadataResponse.status).toBe(200);
    expect(metadataResponse.headers.get("Cache-Control")).toBe("private, no-store");
    const metadata = await metadataResponse.json();
    expect(metadata).toMatchObject({ snapshot: selectedMetadata, decision: null });
    expect(metadata.snapshot).not.toHaveProperty("records");
    expect(JSON.stringify(metadata)).not.toContain("private_commitment_1");
    expect((await app.request(selected + "&use=evaluation", { headers })).status).toBe(400);

    const evaluation = selected + "&use=evaluation&output=aggregate_metrics";
    const expired = { ...policy, version: 3, expiresAt: "2026-02-01T00:00:00Z", retentionUntil: "2099-12-01T00:00:00Z" };
    await left.policy(expired);
    expect(await (await app.request(evaluation, { headers })).json()).toMatchObject({
      snapshot: selectedMetadata, policy: { version: 3, revoked: false },
      decision: { status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: "quarantine" },
    });

    const active = { ...expired, version: 4, expiresAt: "2099-12-01T00:00:00Z" };
    await left.policy(active);
    expect(await (await app.request(evaluation, { headers })).json()).toMatchObject({
      snapshot: selectedMetadata,
      decision: { status: "permitted", boundary: "participant_local", permittedOutput: "aggregate_metrics",
        binding: { datasetId: dataset.id, snapshotId: retained.body.id, snapshotDigest: retained.snapshotDigest,
          schemaDigest: retained.body.schemaDigest, policyDigest: await digest("data-policy", active) },
      },
    });
    expect(await (await app.request(selected + "&use=evaluation&output=raw_records", { headers })).json()).toMatchObject({
      snapshot: selectedMetadata, decision: { status: "blocked", reason: "raw_data_stays_local" },
    });

    await left.policy({ ...active, version: 5, revoked: true, existingArtifactAction: "require_review" });
    expect(await (await app.request(evaluation, { headers })).json()).toMatchObject({
      snapshot: selectedMetadata, policy: { version: 5, revoked: true },
      decision: { status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: "require_review" },
    });
    expect(await (await app.request(selected, { headers })).json()).toMatchObject({ snapshot: selectedMetadata, decision: null });

    await sql`update domain_project_grants set revoked_at=now() where organization_id=${tenantId} and project_id='portfolio' and user_id=${userId}`;
    for (const url of [selected, evaluation]) {
      const denied = await app.request(url, { headers });
      expect(denied.status).toBe(404);
      expect(await denied.json()).toEqual({ error: "not_found" });
    }
  });
});
