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
import { assertPostgresMigrations } from "./migration-state";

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
  const child = spawn(`${apiDir}/node_modules/.bin/tsx`, [fileURLToPath(new URL("../../../apps/api/src/fixtures/persistence-server.ts", import.meta.url))], {
    cwd: apiDir, env: { ...process.env, NODE_ENV: "test", GEFI_PERSISTENCE_FIXTURE: "1", DATABASE_URL: url, GEFI_ORGANIZATION_ID: tenantId, PORT: String(port) },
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

  it("selects PostgreSQL, shares models, and atomically accepts one concurrent aggregation across processes", async () => {
    const first = await start(18871), second = await start(18872, tenant.toUpperCase());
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
    expect(results.some(result => result.status === 200)).toBe(true);
    expect(results.every(result => [200, 202].includes(result.status))).toBe(true);
    expect(results[0].body.operationId).toBeTypeOf("string");
    expect(results[1].body.operationId).toBe(results[0].body.operationId);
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

  it("lets another organisation in while one organisation's requests queue", async () => {
    const repository = postgresRepository(url!), order: number[] = [];
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    try {
      // More than the ten connections of the pool, through every kind of work, with the id written both ways.
      const first = repository.transaction(tenant, () => held);
      const waiting = Array.from({ length: 24 }, (_, n) => {
        const id = n % 2 ? tenant.toUpperCase() : tenant, work = async () => { order.push(n); if (n === 5) throw new Error("work_failed"); };
        const run = n % 4 === 0 ? repository.personal!(id, { subject: "github|1", sessionId: null } as never, work as never) : n % 4 === 1 ? repository.administer!(id, work) : n % 4 === 2 ? repository.administerMembers!(id, work) : repository.transaction(id, work);
        return run.then(() => "done", (error: Error) => error.message);
      });
      const other = await Promise.race([repository.transaction(otherTenant, async state => state.organizations[0]!.id), new Promise(resolve => setTimeout(resolve, 3_000, "starved"))]);
      expect(other).toBe(otherTenant);
      expect(order).toEqual([]);
      release();
      await first;
      // One failure does not hold up the rest, and they run in the order in which they came.
      expect(await Promise.all(waiting)).toEqual(Array.from({ length: 24 }, (_, n) => n === 5 ? "work_failed" : "done"));
      expect(order).toEqual(Array.from({ length: 24 }, (_, n) => n));
    } finally { release(); await repository.close(); }
  }, 20_000);

  it("refuses incomplete or substituted migration history even when all tenant tables are readable", async () => {
    const repository = postgresRepository(url!);
    const history = await sql`select id, hash, created_at from drizzle.__drizzle_migrations order by id`;
    const first = history[0];
    try {
      await assertPostgresMigrations(url!);
      await sql`update drizzle.__drizzle_migrations set hash=${"0".repeat(64)} where id=${first.id}`;
      // This was the only previous startup prerequisite, and still succeeds.
      await repository.transaction(tenant, async state => { expect(state.organizations).toHaveLength(1); });
      await expect(assertPostgresMigrations(url!)).rejects.toThrow("database_migration_history_mismatch");
      await sql`update drizzle.__drizzle_migrations set hash=${first.hash} where id=${first.id}`;
      await sql`delete from drizzle.__drizzle_migrations where id=${first.id}`;
      await expect(assertPostgresMigrations(url!)).rejects.toThrow("database_migration_history_mismatch");
    } finally {
      // Return the disposable fixture to its exact prior migration identity.
      await sql`delete from drizzle.__drizzle_migrations where id=${first.id}`;
      await sql`insert into drizzle.__drizzle_migrations(id,hash,created_at) values(${first.id},${first.hash},${first.created_at})`;
      await repository.close();
    }
    await assertPostgresMigrations(url!);
    expect(await sql`select id, hash, created_at from drizzle.__drizzle_migrations order by id`).toEqual(history);
  });

  it("requires only read-only journal grants for a restricted application role", async () => {
    const role = `gefi_api_${randomUUID().replaceAll("-", "")}`;
    const password = randomUUID(); // Generated disposable fixture credential, not a deployment secret.
    const connection = new URL(url!);
    connection.username = role; connection.password = password;
    // CREATE ROLE's PASSWORD clause requires a SQL literal, not a prepared parameter.
    // Both interpolated values are generated UUIDs, with no caller-controlled SQL.
    await sql.unsafe(`create role "${role}" login password '${password}'`);
    const restricted = postgres(connection.toString());
    const repository = postgresRepository(connection.toString());
    try {
      await sql`grant usage on schema public to ${sql(role)}`;
      await sql`grant select on all tables in schema public to ${sql(role)}`;
      await repository.transaction(tenant, async state => { expect(state.organizations).toHaveLength(1); });
      await expect(assertPostgresMigrations(connection.toString())).rejects.toMatchObject({ code: "42501" });
      await sql`grant usage on schema drizzle to ${sql(role)}`;
      await expect(assertPostgresMigrations(connection.toString())).rejects.toMatchObject({ code: "42501" });
      await sql`grant select on table drizzle.__drizzle_migrations to ${sql(role)}`;
      await assertPostgresMigrations(connection.toString());
      await expect(restricted`update drizzle.__drizzle_migrations set hash=hash`).rejects.toMatchObject({ code: "42501" });
      await expect(restricted`create table drizzle.api_must_not_create(id int)`).rejects.toMatchObject({ code: "42501" });
    } finally {
      await repository.close(); await restricted.end();
      await sql`drop owned by ${sql(role)}`;
      await sql`drop role ${sql(role)}`;
    }
  });
});
