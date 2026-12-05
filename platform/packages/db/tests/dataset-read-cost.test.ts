import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { admitGeneratedSnapshot, generatorProviderId, resolveGeneratedSnapshotBinding } from "../../../apps/api/src/generated-snapshots.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { datasetSnapshotRecordsLoaded, loadDatasetSnapshotRecords, postgresRepository, type TransactionStats } from "../src/repository.js";
import { generator, handoff, policy } from "./generated-handoff-fixture.js";

/**
 * What an unrelated operation reads once a large generated snapshot is stored in the organization (#433 finding).
 * `GET /v1/projects` needs only memberships and grants. It is measured through the real app before and after the
 * snapshot is admitted, next to operations that do need the snapshot records.
 */
const url = process.env.TEST_DATASET_DATABASE_URL;
const restored = process.env.TEST_DATASET_RESTORED === "1";
const tenantId = "46464646-4646-4464-8464-464646464646";
const userId = "47474747-4747-4474-8474-474747474747";
const subject = "github|20872";
const principal = { organizationId: tenantId, subject };
const scope = { tenantId, projectId: "research" };
const headers = { authorization: "Bearer gho_readcost" };
const security: ApiSecurity = {
  mode: "authenticated", audience: "read-cost",
  verifyIdentity: async request => {
    if (request.headers.get("authorization") !== headers.authorization) return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "read-cost", iat, exp: iat + 60 } };
  },
};
const SNAPSHOTS = "domain_dataset_snapshots";

describe.runIf(url)("read cost of a stored generated snapshot on PostgreSQL", () => {
  const sql = postgres(url!);
  let last: TransactionStats | undefined;
  const repository = postgresRepository(url!, { observe: stats => { last = stats; } });
  const datasets = createProvisionedDatasetRepository(repository, principal);
  const app = createApp(repository, tenantId, security);
  const input = handoff();

  /** Median elapsed time and the last transaction's reads over `n` runs of one operation. */
  async function measure(name: string, operation: () => Promise<unknown>, n = 9) {
    const times: number[] = [];
    for (let i = 0; i < n; i++) {
      const started = performance.now();
      await operation();
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const stats = last!;
    return { name, medianMs: Math.round(times[Math.floor(n / 2)] * 10) / 10, rows: stats.rows, bytes: stats.bytes,
      snapshotRows: stats.tables[SNAPSHOTS]?.rows ?? 0, snapshotBytes: stats.tables[SNAPSHOTS]?.bytes ?? 0,
      loadMs: Math.round(stats.loadMs * 10) / 10, persistMs: Math.round(stats.persistMs * 10) / 10 };
  }
  const projects = async () => {
    const response = await app.request("/v1/projects", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ organizationId: tenantId, projectIds: ["research"] });
  };

  beforeAll(async () => {
    if (restored) return;
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values (${tenantId},'Read cost fixture','read-cost-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${userId},'read-cost@example.test','Research operator',${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${tenantId},${userId},'developer')`;
    await sql`insert into domain_projects(organization_id,id) values (${tenantId},'research')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
      values (${tenantId},'research',${userId},ARRAY['datasets:read','datasets:write'])`;
    await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
      values (${tenantId},'research',${userId},${generatorProviderId(generator)})`;
  });
  afterAll(async () => { await Promise.all([sql.end(), repository.close()]); });

  it.runIf(!restored)("keeps an unrelated operation's reads independent of a stored generated snapshot", async () => {
    const { manifest, records } = input;
    const before = await measure("GET /v1/projects, no snapshot", projects);
    const admitted = await admitGeneratedSnapshot(datasets, scope, { manifest, records, policy });
    const stored = await sql`select pg_column_size(body) as bytes from domain_dataset_snapshots where organization_id=${tenantId}`;
    const after = await measure("GET /v1/projects, snapshot stored", projects);
    const metadata = await measure("dataset metadata (no records)", () => datasets.get(scope, manifest.datasetId));
    const use = await measure("admitUse (verifies the snapshot digest)", () => datasets.admitUse(scope, manifest.snapshotId, "evaluation", "aggregate_metrics"));
    const resolve = await measure("resolve (returns the body)", () => datasets.resolve(scope, manifest.snapshotId), 3);
    console.info(JSON.stringify({ readCost: { source: input.source, records: manifest.snapshot.records,
      storedBodyBytes: Number(stored[0].bytes), operations: [before, after, metadata, use, resolve] } }));

    // Records are read only by operations that need them; an unrelated operation reads what it read before.
    expect(after.snapshotBytes).toBeLessThan(8 * 1024);
    expect(after.bytes - before.bytes).toBeLessThan(16 * 1024);
    expect(metadata.snapshotBytes).toBeLessThan(8 * 1024);
    // Operations that need the records still verify the digest over the full body.
    expect(await datasets.admitUse(scope, manifest.snapshotId, "evaluation", "aggregate_metrics"))
      .toMatchObject({ status: "permitted", binding: { snapshotDigest: admitted.snapshot.snapshotDigest } });
    const body = await datasets.resolve(scope, manifest.snapshotId);
    expect(body.snapshotDigest).toBe(admitted.snapshot.snapshotDigest);
    expect(body.body.records).toHaveLength(manifest.snapshot.records);
    expect((await resolveGeneratedSnapshotBinding(datasets, scope, manifest)).platform.snapshotDigest).toBe(admitted.snapshot.snapshotDigest);

    // Transaction consistency: records load inside the same transaction, loading alone writes nothing, and a stored
    // snapshot row is never rewritten, whether or not its records were loaded.
    const id = `research:${manifest.snapshotId}`;
    expect(await repository.transaction(tenantId, async state => {
      const row = state.datasetSnapshots.find(candidate => candidate.id === id)!;
      const stripped = !datasetSnapshotRecordsLoaded(row) && !!row.snapshotDigest;
      await loadDatasetSnapshotRecords(state, [id, id]);
      const loaded = state.datasetSnapshots.find(candidate => candidate.id === id)!;
      return { stripped, records: (loaded.body as { records: unknown[] }).records.length, digest: loaded.snapshotDigest };
    })).toEqual({ stripped: true, records: manifest.snapshot.records, digest: admitted.snapshot.snapshotDigest });
    for (const load of [false, true]) {
      await expect(repository.transaction(tenantId, async state => {
        if (load) await loadDatasetSnapshotRecords(state, [id]);
        const index = state.datasetSnapshots.findIndex(candidate => candidate.id === id);
        state.datasetSnapshots[index] = { ...state.datasetSnapshots[index], body: { ...state.datasetSnapshots[index].body as object, asOf: "2030-01-01T00:00:00Z" } };
      })).rejects.toThrow("dataset_snapshot_immutable");
    }
    const [persisted] = await sql`select snapshot_digest, jsonb_array_length(body->'records') as records from domain_dataset_snapshots where organization_id=${tenantId} and id=${id}`;
    expect({ digest: persisted.snapshot_digest, records: persisted.records }).toEqual({ digest: admitted.snapshot.snapshotDigest, records: manifest.snapshot.records });
  }, 300_000);

  it.runIf(restored)("reads the restored snapshot only where needed, with the same digest", async () => {
    const { manifest } = input;
    const [row] = await sql`select snapshot_digest from domain_dataset_snapshots where organization_id=${tenantId}`;
    const after = await measure("GET /v1/projects, restored", projects);
    const use = await measure("admitUse, restored", () => datasets.admitUse(scope, manifest.snapshotId, "evaluation", "aggregate_metrics"), 3);
    console.info(JSON.stringify({ restoredReadCost: { operations: [after, use] } }));
    expect(after.snapshotBytes).toBeLessThan(8 * 1024);
    expect((await datasets.resolve(scope, manifest.snapshotId)).snapshotDigest).toBe(row.snapshot_digest);
    expect((await resolveGeneratedSnapshotBinding(datasets, scope, manifest)).platform.snapshotDigest).toBe(row.snapshot_digest);
  }, 120_000);
});
