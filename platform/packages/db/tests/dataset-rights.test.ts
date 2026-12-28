import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { matchesCurrentDatasetBindings } from "../../../apps/api/src/dataset-rights.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { postgresRepository } from "../src/repository.js";
import { loadDataSourceRegister } from "../../../apps/api/src/data-source-register.js";
import { sourceLapseListing } from "../../../apps/api/src/data-source-lapse.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";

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
  const left = createProvisionedDatasetRepository(repository, principal, () => now, TEST_SOURCES);
  const right = createProvisionedDatasetRepository(other, principal, () => now, TEST_SOURCES);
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
    const foreign = createProvisionedDatasetRepository(other, { ...principal, organizationId: tenantB }, () => now, TEST_SOURCES);
    await expect(foreign.register({ ...dataset, scope: { ...scope, tenantId: tenantB } })).rejects.toThrow("dataset_provider_permission_required");
    await sql`update domain_dataset_provider_grants set revoked_at=now() where organization_id=${tenantId}`;
    try { await expect(right.policy({ ...policy, version: 2 })).rejects.toThrow("dataset_provider_permission_required"); }
    finally { await sql`update domain_dataset_provider_grants set revoked_at=null where organization_id=${tenantId}`; }
    await expect(sql`update domain_dataset_policies set version=99`).rejects.toMatchObject({ code: "23514" });
  });

  it("preserves corrections and enforces event-time and participant-local boundaries", async () => {
    const original = { ...first, schemaDigest: await schemaDigest, policyDigest: await digest("data-policy", policy) };
    const snapshot = await left.snapshot(original, testSource());
    await expect(right.snapshot({ ...original, id: "missing-parent", parentSnapshotId: "unknown", correctionReason: "Fix" }, testSource())).rejects.toThrow("not_found");
    await expect(right.snapshot({ ...original, id: "same-asof", parentSnapshotId: first.id, correctionReason: "Fix" }, testSource())).rejects.toThrow("invalid_correction_lineage");
    expect(() => right.snapshot({ ...original, id: "future-record", records: [{ ...first.records[0], availableAt: "2026-01-20T00:00:00Z" }] }, testSource())).toThrow();
    const corrected = await right.snapshot({ ...original, id: "vintage-2", asOf: "2026-01-06T00:00:00Z", contentDigest: "c".repeat(64),
      parentSnapshotId: first.id, correctionReason: "Reconciled ledger posting" }, testSource());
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
    const foreign = createProvisionedDatasetRepository(other, { ...principal, organizationId: tenantB }, () => now, TEST_SOURCES);
    await sql`insert into domain_dataset_provider_grants (organization_id,project_id,user_id,provider_id)
      values (${tenantB},${foreignScope.projectId},${userId},${dataset.providerId})`;
    await foreign.register({ ...dataset, scope: foreignScope });
    const foreignPolicy = { ...policy, scope: foreignScope };
    await foreign.policy(foreignPolicy);
    const snapshot = await foreign.snapshot({ ...first, scope: foreignScope, schemaDigest: await schemaDigest,
      policyDigest: await digest("data-policy", foreignPolicy), contentDigest: "e".repeat(64) }, testSource());
    expect((await foreign.resolve(foreignScope, first.id)).snapshotDigest).toBe(snapshot.snapshotDigest);
    expect((await left.resolve(scope, first.id)).snapshotDigest).not.toBe(snapshot.snapshotDigest);
    await expect(left.resolvePolicy(scope, await digest("data-policy", foreignPolicy))).rejects.toThrow("not_found");
    await expect(left.admitUse(scope, first.id, "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status: "blocked" });
    await expect(foreign.admitUse(foreignScope, first.id, "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status: "permitted" });
  });

  it("serves scoped provider metadata and current use decisions without revealing record identities", async () => {
    const security: ApiSecurity = {
      mode: "authenticated", identityEnvironment: "dev", audience: "dataset-fixture",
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

// #85 dataset version governance. Synthetic metadata only: no real records or monetary values.
// Each case pins what the durable dataset repository does today when policy and snapshot versions interact.
// Block-scoped so its fixtures (a separate tenant) do not collide with the suite above; runs in the same postgres-datasets lane.
{
  const url = process.env.TEST_DATASET_DATABASE_URL;
  const tenantId = "85858585-8585-4585-8585-858585858585";
  const userId = "85858585-8585-4585-8585-000000000085";
  const scope = { tenantId, projectId: "governance" };
  const principal = { organizationId: tenantId, subject: "github|85085" };
  const base = { schemaVersion: "gefi.domain.v1", scope, providerId: "provider" } as const;
  const fields = [{ name: "amount", type: "number", unit: "minor_units" }];
  const dataset = (id: string) => ({ ...base, id, name: `Synthetic ${id}`, storageBoundary: "tenant", fields });
  const policy = (datasetId: string, version: number, overrides: Record<string, unknown> = {}) => ({ ...base, id: `${datasetId}-policy`,
    datasetId, version, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2026-12-31T00:00:00Z", retentionUntil: "2026-12-31T00:00:00Z",
    revoked: false, permittedUses: ["evaluation", "derived_artifact"], permittedOutputs: ["aggregate_metrics", "derived_artifact"],
    existingArtifactAction: "quarantine", ...overrides });
  const snapshot = async (datasetId: string, id: string, asOf: string, policyDigest: string, extra: Record<string, unknown> = {}) => ({
    ...base, id, datasetId, contentDigest: await digest("fixture-content", id), schemaDigest: await digest("data-schema", fields), policyDigest, asOf,
    interval: { start: "2025-12-01T00:00:00Z", end: "2025-12-31T00:00:00Z" },
    records: [{ id: `${id}-r1`, eventTime: "2025-12-02T00:00:00Z", availableAt: "2025-12-03T00:00:00Z", vintageId: id }],
    quality: [{ checkId: "synthetic", status: "passed", limitation: "Synthetic metadata only" }],
    parentSnapshotId: null, correctionReason: null, ...extra,
  });

  describe.runIf(url)("#85 dataset version governance (synthetic two-version fixtures)", () => {
    const sql = postgres(url!);
    const repository = postgresRepository(url!);
    let now = new Date("2026-02-01T00:00:00Z");
    const datasets = createProvisionedDatasetRepository(repository, principal, () => now, TEST_SOURCES);
    const row = async (id: string) => (await sql`select snapshot_digest, policy_digest, body from domain_dataset_snapshots
      where organization_id=${tenantId} and id=${"governance:" + id}`)[0];

    beforeAll(async () => {
      await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
      await sql`insert into organizations(id,name,slug) values (${tenantId},'Governance fixture','governance-fixture')`;
      await sql`insert into users(id,email,display_name,identity_subject) values (${userId},'gov@example.test','Provider',${principal.subject})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${tenantId},${userId},'developer')`;
      await sql`insert into domain_projects(organization_id,id) values (${tenantId},'governance')`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
        values (${tenantId},'governance',${userId},ARRAY['datasets:read','datasets:write'])`;
      await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
        values (${tenantId},'governance',${userId},'provider')`;
    });
    afterAll(async () => { await Promise.all([sql.end(), repository.close()]); });

    it("#85: an earlier-version policy rewrite is refused and leaves saved snapshot permission state intact", async () => {
      now = new Date("2026-02-01T00:00:00Z");
      await datasets.register(dataset("rewrite"));
      const v1 = policy("rewrite", 1);
      const v1Digest = await datasets.policy(v1);
      await datasets.snapshot(await snapshot("rewrite", "rw-1", "2026-01-10T00:00:00Z", v1Digest), testSource());
      const savedRow = await row("rw-1");
      const saved = await datasets.admitUse(scope, "rw-1", "derived_artifact", "derived_artifact");
      expect(saved).toMatchObject({ status: "permitted", binding: { policyDigest: v1Digest } });
      if (saved.status !== "permitted") throw new Error("fixture");

      const v2Digest = await datasets.policy(policy("rewrite", 2, { permittedUses: ["evaluation"] }));
      // Earlier version numbers (a rewrite of v1, or of v2 itself) are refused after v2 exists.
      for (const version of [1, 2]) {
        await expect(datasets.policy(policy("rewrite", version, { permittedUses: ["evaluation", "derived_artifact", "training"] })))
          .rejects.toThrow("policy_version_must_increase");
      }
      // A direct rewrite of the stored v1 body is refused by the database.
      await expect(sql`update domain_dataset_policies set policy = jsonb_set(policy, '{revoked}', 'true')
        where organization_id=${tenantId} and policy_digest=${v1Digest}`).rejects.toMatchObject({ code: "23514" });
      expect(await sql`select version from domain_dataset_policies where organization_id=${tenantId}
        and dataset_id='governance:rewrite' order by version`).toEqual([{ version: 1 }, { version: 2 }]);

      // The saved snapshot keeps its digest and the historical v1 policy digest; v1 still resolves unchanged.
      expect(await row("rw-1")).toEqual(savedRow);
      expect(savedRow.policy_digest).toBe(v1Digest);
      await expect(datasets.resolvePolicy(scope, v1Digest)).resolves.toEqual(v1);
      // The current decision follows v2 (derived_artifact withdrawn); the saved binding no longer matches current rights.
      await expect(datasets.admitUse(scope, "rw-1", "derived_artifact", "derived_artifact"))
        .resolves.toMatchObject({ status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: null });
      const evaluation = await datasets.admitUse(scope, "rw-1", "evaluation", "aggregate_metrics");
      expect(evaluation).toMatchObject({ status: "permitted", binding: { snapshotDigest: savedRow.snapshot_digest, policyDigest: v2Digest } });
      expect(await repository.transaction(tenantId, async state =>
        matchesCurrentDatasetBindings(state, scope, [saved.binding], "derived_artifact", "derived_artifact", now))).toBe(false);

      // v3 restores v1's terms verbatim (only the version differs): the saved v1 binding still does not match,
      // because a binding names the current policy digest, not the snapshot's historical one.
      const v3Digest = await datasets.policy(policy("rewrite", 3));
      const restored = await datasets.admitUse(scope, "rw-1", "derived_artifact", "derived_artifact");
      expect(restored).toMatchObject({ status: "permitted", binding: { policyDigest: v3Digest } });
      if (restored.status !== "permitted") throw new Error("fixture");
      expect(canonical({ ...restored.binding, policyDigest: v1Digest })).toBe(canonical(saved.binding));
      expect(await repository.transaction(tenantId, async state =>
        matchesCurrentDatasetBindings(state, scope, [saved.binding], "derived_artifact", "derived_artifact", now))).toBe(false);
      expect(await row("rw-1")).toEqual(savedRow);
    });

    it("#85: decision time must fall inside the current version's window; snapshot asOf is not checked against it", async () => {
      now = new Date("2026-02-01T00:00:00Z");
      await datasets.register(dataset("window"));
      const windowed = policy("window", 1, { validFrom: "2026-01-15T00:00:00Z", expiresAt: "2026-03-01T00:00:00Z", retentionUntil: "2026-03-01T00:00:00Z" });
      const digestV1 = await datasets.policy(windowed);
      // Observed: a snapshot whose asOf precedes the policy's validFrom is admitted and bound to that policy.
      const before = await datasets.snapshot(await snapshot("window", "win-before", "2026-01-05T00:00:00Z", digestV1), testSource());
      expect(before.body.policyDigest).toBe(digestV1);
      // Observed: so is a snapshot dated after the policy's expiry and after the repository clock.
      const after = await datasets.snapshot(await snapshot("window", "win-after", "2026-06-01T00:00:00Z", digestV1,
        { interval: { start: "2026-05-01T00:00:00Z", end: "2026-05-31T00:00:00Z" },
          records: [{ id: "win-after-r1", eventTime: "2026-05-02T00:00:00Z", availableAt: "2026-05-03T00:00:00Z", vintageId: "w" }] }), testSource());
      expect(after.body.asOf > windowed.expiresAt).toBe(true);
      // Enforced: the decision instant (repository clock) must lie in [validFrom, min(expiresAt, retentionUntil)).
      for (const [at, status] of [["2026-01-14T23:59:59.999Z", "blocked"], ["2026-01-15T00:00:00Z", "permitted"],
        ["2026-02-28T23:59:59.999Z", "permitted"], ["2026-03-01T00:00:00Z", "blocked"]] as const) {
        now = new Date(at);
        await expect(datasets.admitUse(scope, "win-before", "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status });
      }
      // The decision does not consider the snapshot's asOf: the post-expiry snapshot is permitted inside the window.
      now = new Date("2026-02-01T00:00:00Z");
      await expect(datasets.admitUse(scope, "win-after", "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status: "permitted" });
    });

    it("#85: two-version fixture records which policy and snapshot version takes precedence", async () => {
      now = new Date("2026-02-01T00:00:00Z");
      await datasets.register(dataset("history"));
      const v1Digest = await datasets.policy(policy("history", 1));
      const first = await datasets.snapshot(await snapshot("history", "hist-1", "2026-01-10T00:00:00Z", v1Digest), testSource());
      // Corrections must be later than their parent; the same or an earlier asOf is refused.
      for (const asOf of ["2026-01-10T00:00:00Z", "2026-01-09T00:00:00Z"]) {
        await expect(datasets.snapshot(await snapshot("history", `hist-bad-${asOf.slice(8, 10)}`, asOf, v1Digest,
          { parentSnapshotId: "hist-1", correctionReason: "Earlier edit" }), testSource())).rejects.toThrow("invalid_correction_lineage");
      }
      // A correction made after policy v2 must bind v2: lineage members carry different historical policy digests.
      const v2Digest = await datasets.policy(policy("history", 2, { permittedOutputs: ["aggregate_metrics"] }));
      await expect(datasets.snapshot(await snapshot("history", "hist-2", "2026-01-20T00:00:00Z", v1Digest,
        { parentSnapshotId: "hist-1", correctionReason: "Restated" }), testSource())).rejects.toThrow("snapshot_binding_mismatch");
      const second = await datasets.snapshot(await snapshot("history", "hist-2", "2026-01-20T00:00:00Z", v2Digest,
        { parentSnapshotId: "hist-1", correctionReason: "Restated" }), testSource());
      expect([first.body.policyDigest, second.body.policyDigest]).toEqual([v1Digest, v2Digest]);
      // Observed: a second correction of the same parent (a fork) is also admitted; nothing marks either as the head.
      await datasets.snapshot(await snapshot("history", "hist-2b", "2026-01-25T00:00:00Z", v2Digest,
        { parentSnapshotId: "hist-1", correctionReason: "Alternative restatement" }), testSource());

      // Policy precedence is the highest version, for every snapshot in the lineage, whatever its own historical digest.
      for (const id of ["hist-1", "hist-2", "hist-2b"]) {
        await expect(datasets.admitUse(scope, id, "evaluation", "derived_artifact")).resolves.toMatchObject({ status: "blocked" });
        await expect(datasets.admitUse(scope, id, "evaluation", "aggregate_metrics"))
          .resolves.toMatchObject({ status: "permitted", binding: { snapshotId: id, policyDigest: v2Digest } });
      }
      // Snapshot precedence: a corrected parent stays selectable and is listed by ID, not by lineage or asOf.
      const listed = await datasets.describe(scope, "history", {});
      expect("snapshots" in listed && listed.snapshots.map(s => [s.id, s.parentSnapshotId, s.policyDigest])).toEqual([
        ["hist-1", null, v1Digest], ["hist-2", "hist-1", v2Digest], ["hist-2b", "hist-1", v2Digest]]);

      // A higher version that is not yet valid takes precedence over a still-valid lower one.
      await datasets.policy(policy("history", 3, { validFrom: "2026-06-01T00:00:00Z" }));
      await expect(datasets.admitUse(scope, "hist-2", "evaluation", "aggregate_metrics"))
        .resolves.toMatchObject({ status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: "quarantine" });
      now = new Date("2026-06-01T00:00:00Z");
      await expect(datasets.admitUse(scope, "hist-2", "evaluation", "aggregate_metrics")).resolves.toMatchObject({ status: "permitted" });
    });
  });
}

describe.runIf(url)("snapshot source and retrieval binding (#1252)", () => {
  const sql = postgres(url!);
  const repository = postgresRepository(url!);
  const now = new Date("2026-02-01T00:00:00Z");
  const production = loadDataSourceRegister();
  const fixtureEntry = production.get("operator-cash-fixture")!;
  // Test-only registers: the production entries, with the operator fixture withdrawn in one.
  const withdrawn = new Map([...production, ["operator-cash-fixture", { ...fixtureEntry, withdrawnAt: "2026-01-15T00:00:00Z" }]]);
  const datasets = createProvisionedDatasetRepository(repository, principal, () => now, production);
  const withdrawnDatasets = createProvisionedDatasetRepository(repository, principal, () => now, withdrawn);
  const sourced = { ...dataset, id: "sourced", name: "Source-bound ledger", storageBoundary: "tenant" as const };
  const sourcedPolicy = { ...policy, id: "sourced-policy", datasetId: sourced.id, expiresAt: "2027-01-01T00:00:00Z",
    retentionUntil: "2027-01-01T00:00:00Z", permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact", "aggregate_metrics"] };
  const binding = { sourceId: "operator-cash-fixture", termsVersion: "repository-fixture-v1",
    retrieval: { retrievedAt: "2026-01-06T00:00:00.000Z", retrievedBy: "operator-cash-fixture", locator: "fixture://sourced/vintage-1", sha256: "c".repeat(64) } };
  let sourcedSchema = "";
  const body = (id: string, policyDigest: string) => ({ ...first, id, datasetId: sourced.id, policyDigest, schemaDigest: sourcedSchema });
  const counts = async () => {
    const [row] = await sql<{ snapshots: number; sources: number }[]>`select
      (select count(*)::int from domain_dataset_snapshots where organization_id=${tenantId}) as snapshots,
      (select count(*)::int from domain_dataset_snapshot_sources where organization_id=${tenantId}) as sources`;
    return row;
  };
  let policyDigest = "";

  beforeAll(async () => {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    // The suite above ends by revoking this grant; this suite needs it active again.
    await sql`update domain_project_grants set revoked_at=null where organization_id=${tenantId} and project_id='portfolio' and user_id=${userId}`;
    sourcedSchema = await digest("data-schema", sourced.fields);
    await datasets.register(sourced);
    policyDigest = await datasets.policy(sourcedPolicy);
  });
  afterAll(async () => { await Promise.all([sql.end(), repository.close()]); });

  it.each([
    ["no binding", undefined, "dataset_source_unregistered"],
    ["an unknown source", { ...binding, sourceId: "unlisted-vendor" }, "dataset_source_unregistered"],
    ["no retrieval record", { sourceId: binding.sourceId, termsVersion: binding.termsVersion }, "dataset_retrieval_required"],
    ["a retrieval without its byte digest", { ...binding, retrieval: { ...binding.retrieval, sha256: undefined } }, "dataset_retrieval_required"],
    ["a retrieval dated after admission", { ...binding, retrieval: { ...binding.retrieval, retrievedAt: "2026-03-01T00:00:00Z" } }, "dataset_retrieval_required"],
    ["superseded terms", { ...binding, termsVersion: "repository-fixture-v0" }, "dataset_source_withdrawn"],
    ["a public source with no permitted use", { ...binding, sourceId: "ecb-yield-curve-aaa-svensson", termsVersion: "escb-usage-policy-unreviewed" }, "dataset_policy_exceeds_source"],
  ])("refuses %s with its own code and writes nothing", async (_name, source, code) => {
    const before = await counts();
    await expect(datasets.snapshot(body("refused", policyDigest), source)).rejects.toThrow(code);
    expect(await counts()).toEqual(before);
  });

  it("refuses a withdrawn source and a policy exceeding its source, writing nothing", async () => {
    const before = await counts();
    await expect(withdrawnDatasets.snapshot(body("refused", policyDigest), binding)).rejects.toThrow("dataset_source_withdrawn");
    expect(await counts()).toEqual(before);
    const wider = await datasets.policy({ ...sourcedPolicy, version: 2, permittedOutputs: ["derived_artifact", "raw_records"] });
    await expect(datasets.snapshot(body("refused", wider), binding)).rejects.toThrow("dataset_policy_exceeds_source");
    const evaluation = await datasets.policy({ ...sourcedPolicy, version: 3, permittedUses: ["derived_artifact", "evaluation"] });
    await expect(datasets.snapshot(body("refused", evaluation), binding)).rejects.toThrow("dataset_policy_exceeds_source");
    expect(await counts()).toEqual(before);
    policyDigest = await datasets.policy({ ...sourcedPolicy, version: 4 });
  });

  it("records the binding beside an unchanged snapshot and reads it back", async () => {
    const before = await counts();
    const admitted = await datasets.snapshot(body("bound", policyDigest), binding);
    expect(await counts()).toEqual({ snapshots: before.snapshots + 1, sources: before.sources + 1 });
    expect(admitted.snapshotDigest).toBe(await digest("dataset-snapshot", admitted.body));
    expect(Object.keys(admitted)).toEqual(["snapshotDigest", "body"]);
    await expect(datasets.resolveSource(scope, "bound")).resolves.toEqual({ status: "recorded", ...binding });
    const described = await datasets.describe(scope, sourced.id, { snapshotId: "bound" });
    // Provider metadata omits the locator and the retrieving actor.
    expect("snapshot" in described && described.snapshot.source).toEqual({ status: "recorded", sourceId: binding.sourceId,
      termsVersion: binding.termsVersion, retrievedAt: binding.retrieval.retrievedAt, sha256: binding.retrieval.sha256 });
    await expect(sql`update domain_dataset_snapshot_sources set locator='elsewhere'`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`delete from domain_dataset_snapshot_sources`).rejects.toMatchObject({ code: "23514" });
  });

  it("binds a correction to its own retrieval and leaves the original snapshot and binding unchanged", async () => {
    const original = await datasets.resolve(scope, "bound");
    const originalSource = await datasets.resolveSource(scope, "bound");
    const correction = { ...body("bound-correction", policyDigest), asOf: "2026-01-20T00:00:00Z", contentDigest: "d".repeat(64),
      parentSnapshotId: "bound", correctionReason: "Provider restated the January balance" };
    await expect(datasets.snapshot(correction, undefined)).rejects.toThrow("dataset_source_unregistered");
    const correctedBinding = { ...binding, retrieval: { ...binding.retrieval, retrievedAt: "2026-01-21T00:00:00.000Z",
      locator: "fixture://sourced/vintage-2", sha256: "d".repeat(64) } };
    const corrected = await datasets.snapshot(correction, correctedBinding);
    expect(corrected.body.parentSnapshotId).toBe("bound");
    expect(corrected.snapshotDigest).not.toBe(original.snapshotDigest);
    await expect(datasets.resolve(scope, "bound")).resolves.toEqual(original);
    await expect(datasets.resolveSource(scope, "bound")).resolves.toEqual(originalSource);
    await expect(datasets.resolveSource(scope, "bound-correction")).resolves.toEqual({ status: "recorded", ...correctedBinding });
  });

  it("reads a snapshot admitted before the register as source not recorded", async () => {
    // Snapshots admitted by the suite above went through the test register; one written before #1252 has no row.
    await sql`insert into domain_dataset_snapshots(id,organization_id,project_id,created_at,dataset_id,policy_digest,parent_snapshot_id,snapshot_digest,body)
      values ('portfolio:legacy',${tenantId},'portfolio',now(),'portfolio:sourced',${policyDigest},null,
        ${await digest("dataset-snapshot", body("legacy", policyDigest))},${JSON.stringify(body("legacy", policyDigest))}::jsonb)`;
    await expect(datasets.resolveSource(scope, "legacy")).resolves.toEqual({ status: "source_not_recorded" });
    await expect(datasets.resolve(scope, "legacy")).resolves.toMatchObject({ body: { id: "legacy" } });
  });

  it("lists the datasets and current policies bound to a withdrawn fixture source, changing nothing", async () => {
    const before = await counts();
    const listing = await repository.transaction(tenantId, async state => sourceLapseListing(state, tenantId, "operator-cash-fixture"));
    expect(listing).toEqual([{ projectId: "portfolio", datasetId: "portfolio:sourced", snapshotIds: ["portfolio:bound", "portfolio:bound-correction"],
      currentPolicy: { version: 4, policyDigest, revoked: false, existingArtifactAction: "quarantine" } }]);
    console.log(JSON.stringify({ sourceId: "operator-cash-fixture", datasets: listing }));
    await expect(repository.transaction(tenantId, async state => sourceLapseListing(state, tenantId, "ecb-yield-curve-aaa-svensson"))).resolves.toEqual([]);
    // Revoking the listed policy is the operator step; #1050 records its existingArtifactAction on the next cash-run read.
    await datasets.policy({ ...sourcedPolicy, version: 5, revoked: true });
    const revoked = await repository.transaction(tenantId, async state => sourceLapseListing(state, tenantId, "operator-cash-fixture"));
    expect(revoked[0].currentPolicy).toMatchObject({ version: 5, revoked: true, existingArtifactAction: "quarantine" });
    await expect(datasets.admitUse(scope, "bound", "derived_artifact", "derived_artifact")).resolves.toMatchObject({
      status: "blocked", existingArtifactAction: "quarantine" });
    expect(await counts()).toEqual(before);
  });
});

