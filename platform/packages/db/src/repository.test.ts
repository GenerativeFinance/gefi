import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { postgresRepository } from "./repository";

const url = process.env.TEST_DATABASE_URL;
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const apiDir = fileURLToPath(new URL("../../../apps/api", import.meta.url));
const tenant = randomUUID(), otherTenant = randomUUID();
const participants = [randomUUID(), randomUUID(), randomUUID()];
const processes = new Set<ChildProcess>();
let sql: ReturnType<typeof postgres>;
let modelId: string, roundId: string;

async function start(port: number, tenantId: string = tenant) {
  let logs = "";
  const child = spawn(`${apiDir}/node_modules/.bin/tsx`, ["src/serve.ts"], {
    cwd: apiDir, env: { ...process.env, NODE_ENV: "test", GEFI_MODE: "demo", ZK_VERIFIER_URL: undefined,
      DATABASE_URL: url, GEFI_ORGANIZATION_ID: tenantId, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  processes.add(child);
  child.stdout!.on("data", b => { logs += b; });
  child.stderr!.on("data", b => { logs += b; });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`API exited: ${logs}`);
    try { if ((await fetch(`http://127.0.0.1:${port}/live`)).ok) return child; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`API startup timed out: ${logs}`);
}
async function stop(child: ChildProcess) {
  if (child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once("exit", resolve));
  child.kill("SIGTERM");
  await exited;
  processes.delete(child);
}
async function request(port: number, path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}/v1${path}`, body === undefined ? {} : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

describe.skipIf(!url)("PostgreSQL durable runtime (dedicated *_test database)", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("TEST_DATABASE_URL must use a dedicated *_test database");
    sql = postgres(url!);
    await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
    // Exercise upgrade from the exact supported prior schema with populated models.
    const baseline = await mkdtemp(`${tmpdir()}/gefi-migration-`);
    try {
      await mkdir(`${baseline}/meta`);
      const journal = JSON.parse(await readFile(`${migrationsFolder}/meta/_journal.json`, "utf8"));
      journal.entries = journal.entries.slice(0, 1);
      await writeFile(`${baseline}/meta/_journal.json`, JSON.stringify(journal));
      await copyFile(`${migrationsFolder}/${journal.entries[0].tag}.sql`, `${baseline}/${journal.entries[0].tag}.sql`);
      await migrate(drizzle(sql), { migrationsFolder: baseline });
      await sql`insert into organizations(id,name,slug) values (${tenant},'Tenant A','tenant-a'),(${otherTenant},'Tenant B','tenant-b')`;
      modelId = randomUUID();
      await sql`insert into models(id,organization_id,name) values (${modelId},${tenant},'Prior-schema model')`;
      await sql`insert into privacy_budgets(model_id,epsilon_total,delta,accountant_version) values (${modelId},4,0.00001,'gefi-rdp-basic-v0')`;
      await migrate(drizzle(sql), { migrationsFolder });
      await migrate(drizzle(sql), { migrationsFolder });
      // The repository must not inherit a stale-snapshot database default.
      const [database] = await sql`select current_database() as name`;
      await sql`alter database ${sql(database.name)} set default_transaction_isolation = 'repeatable read'`;
      for (const id of participants) await sql`insert into participants(id,organization_id,display_name,public_key) values (${id},${tenant},'Test participant','test-key-not-for-production')`;
    } finally { await rm(baseline, { recursive: true, force: true }); }
  }, 30000);
  afterAll(async () => {
    await Promise.all([...processes].map(stop));
    await sql?.end();
  });

  it("refuses to listen when the configured organization has not been provisioned", async () => {
    await expect(start(18871, randomUUID())).rejects.toThrow("configured organization are required before startup");
    await expect(fetch("http://127.0.0.1:18871/live")).rejects.toThrow();
  });

  it("selects PostgreSQL, shares models, and atomically accepts one concurrent aggregation across processes", async () => {
    const first = await start(18871), second = await start(18872, tenant.toUpperCase());
    const readiness = await fetch("http://127.0.0.1:18871/ready");
    expect(await readiness.json()).toMatchObject({ storage: "postgres", dependencies: { postgres: "ready" } });
    expect((await request(18871, "/models")).body.items[0].id).toBe(modelId);
    const created = await request(18871, "/models", { organizationId: tenant, name: "Durable new model" });
    expect(created.status).toBe(201);
    expect((await request(18872, "/models")).body.items).toHaveLength(2);
    const round = await request(18871, "/federation/rounds", { modelId, modelVersionHash: "a".repeat(64), epsilonPerRound: 0.75 });
    expect(round.status).toBe(201);
    roundId = round.body.id;
    for (const participantId of participants) {
      const update = await request(18872, `/federation/rounds/${roundId}/updates`, {
        participantId, updateCommitment: `commit-${participantId}`, datasetSnapshotCommitment: `data-${participantId}`,
        maskedUpdateUri: `r2://test/${participantId}`, signature: "test-signature-not-production", dpApplied: true,
      });
      expect(update.status).toBe(201);
    }
    const duplicate = await request(18871, `/federation/rounds/${roundId}/updates`, {
      participantId: participants[0], updateCommitment: "duplicate", datasetSnapshotCommitment: "duplicate", signature: "duplicate", dpApplied: true,
    });
    expect(duplicate.status).toBe(409);
    const aggregate = () => `/federation/rounds/${roundId}/aggregate`;
    const results = await Promise.all([request(18871, aggregate(), {}), request(18872, aggregate(), {})]);
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
    expect((await request(18872, `/models/${modelId}/privacy-budget`)).body).toMatchObject({ epsilonSpent: 0.75, epsilonReserved: 0 });
    await stop(first); await stop(second);
    const restarted = await start(18871);
    const retained = await request(18871, `/federation/rounds/${roundId}`);
    expect(retained.body.round.status).toBe("completed");
    expect(retained.body.updates).toHaveLength(3);
    expect(retained.body.proofs).toHaveLength(1);
    expect(retained.body.proofs[0].proofUri).toContain("r2://");
    expect((await request(18871, `/models/${modelId}/privacy-budget`)).body.epsilonSpent).toBe(0.75);
    expect((await request(18871, "/audit")).body.items).toHaveLength(1);
    await stop(restarted);
  }, 30000);

  it("reserves against a shared budget and rejects invalid epsilon without changing durable state", async () => {
    const first = await start(18871), second = await start(18872, tenant.toUpperCase());
    const results = await Promise.all([18871,18872].map(port => request(port, "/federation/rounds", {
      modelId, modelVersionHash: "a".repeat(64), epsilonPerRound: 2,
    })));
    expect(results.map(r => r.status).sort()).toEqual([201,403]);
    expect((await request(18871, "/federation/rounds", { modelId, modelVersionHash:"a".repeat(64),epsilonPerRound:-1 })).status).toBe(400);
    expect((await request(18871, `/models/${modelId}/privacy-budget`)).body).toMatchObject({epsilonSpent:0.75,epsilonReserved:2});
    await stop(first); await stop(second);
  }, 30000);

  it("enforces tenant isolation, ownership, rollback and uniqueness in PostgreSQL", async () => {
    const repository = postgresRepository(url!);
    try {
      await repository.transaction(otherTenant, async state => { expect(state.models).toHaveLength(0); expect(state.proofArtifacts).toHaveLength(0); });
      await expect(repository.transaction(tenant, async state => {
        state.models.find(m => m.id === modelId)!.name = "Must roll back"; throw new Error("injected failure");
      })).rejects.toThrow("injected failure");
      await repository.transaction(tenant, async state => { expect(state.models.find(m => m.id === modelId)!.name).toBe("Prior-schema model"); });
      await expect(repository.transaction(otherTenant, async state => {
        state.models.push({id:randomUUID(),organizationId:tenant,name:"Cross tenant",version:1,status:"draft",contentHash:null,createdAt:new Date(),updatedAt:new Date()});
      })).rejects.toMatchObject({code:"23514"});
      await expect(sql`insert into client_updates(round_id,participant_id,update_commitment,dataset_snapshot_commitment,dp_applied,signature) values(${roundId},${participants[0]},'duplicate','duplicate',true,'signature')`).rejects.toMatchObject({code:"23505"});
      const foreignModel = randomUUID();
      await sql`insert into models(id,organization_id,name) values (${foreignModel},${otherTenant},'Other tenant model')`;
      await expect(repository.transaction(tenant, async state => {
        state.models.push({id:foreignModel,organizationId:tenant,name:"Attempted takeover",version:1,status:"draft",contentHash:null,createdAt:new Date(),updatedAt:new Date()});
      })).rejects.toMatchObject({code:"23505"});
      expect((await sql`select organization_id from models where id=${foreignModel}`)[0].organization_id).toBe(otherTenant);
      const foreignParticipant = randomUUID();
      await sql`insert into participants(id,organization_id,display_name,public_key) values (${foreignParticipant},${otherTenant},'Other','key')`;
      await expect(sql`insert into client_updates(round_id,participant_id,update_commitment,dataset_snapshot_commitment,dp_applied,signature) values(${roundId},${foreignParticipant},'cross','cross',true,'signature')`).rejects.toMatchObject({code:"23514"});
      await expect(sql`update privacy_budgets set epsilon_spent=1 where model_id=${modelId}`).rejects.toMatchObject({code:"23514"});
      const rolledBackModel = randomUUID();
      await expect(repository.transaction(tenant, async state => {
        state.models.push({id:rolledBackModel,organizationId:tenant,name:"Must roll back after SQL insert",version:1,status:"draft",contentHash:null,createdAt:new Date(),updatedAt:new Date()});
        state.scenarios.push({id:randomUUID(),modelId:randomUUID(),name:"Invalid parent",description:null,createdAt:new Date()});
      })).rejects.toMatchObject({code:"23514"});
      expect((await sql`select id from models where id=${rolledBackModel}`).length).toBe(0);
      await expect(sql`update round_manifests set manifest='{}'::jsonb where round_id=${roundId}`).rejects.toMatchObject({code:"23514"});
      await expect(sql`update training_rounds set status='completed',completed_at=now() where status='enrolling'`).rejects.toMatchObject({code:"23514"});
    } finally { await repository.close(); }
  });
});

const restoreUrl = process.env.RESTORE_DATABASE_URL;
describe.skipIf(!restoreUrl || !url)("restored accepted-state snapshot", () => {
  it("matches every persisted tenant row, ledger and artifact reference from the source fixture", async () => {
    const source = postgresRepository(url!), restored = postgresRepository(restoreUrl!);
    const admin = postgres(restoreUrl!);
    try {
      const [org] = await admin`select id from organizations where slug='tenant-a'`;
      const normalize = (state: import("./index").MemoryStore) => Object.fromEntries(
        Object.entries(state).map(([key, rows]) => [key, [...rows].sort((a,b) => String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)))]),
      );
      const expected = await source.transaction(org.id, async state => normalize(state));
      const actual = await restored.transaction(org.id, async state => {
        expect(state.models).toHaveLength(2);
        expect(state.clientUpdates).toHaveLength(3);
        expect(state.proofArtifacts).toHaveLength(1);
        expect(state.roundManifests).toHaveLength(2);
        expect(state.privacyBudgets.find(b => b.epsilonSpent > 0)?.epsilonSpent).toBe(0.75);
        expect(state.proofArtifacts[0].proofUri).toMatch(/^r2:\/\//);
        return normalize(state);
      });
      expect(actual).toEqual(expected);
      expect((await admin`select count(*)::int as count from drizzle.__drizzle_migrations`)[0].count).toBe(3);
    } finally { await source.close(); await restored.close(); await admin.end(); }
  });
});
