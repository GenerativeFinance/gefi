// Reconciliation across a schema change (#93): an additive column must not read as a rewritten row, while a
// changed value, a backfilled new column or a changed audit row still must.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addedColumns, auditContinuity, backfilledColumns, postgresRecoveryDriver, reconcileDatabase, tableColumns, targetUrl } from "../src/recovery-driver.js";
import { appendAuditEvent } from "@gefi/audit-events";
import { chainHeads, verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";

const url = process.env.TEST_RECOVERY_DATABASE_URL;

describe.skipIf(!url)("recovery reconciliation across additive migrations", () => {
  let sql: ReturnType<typeof postgres>;
  const tables = ["audit_events", "ledger"];
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 1, onnotice: () => undefined });
    await sql.unsafe(`drop schema public cascade; create schema public; drop schema if exists drizzle cascade;
      create schema drizzle; create table drizzle.__drizzle_migrations(id serial primary key, hash text, created_at bigint);`);
  });
  afterAll(async () => { await sql?.end({ timeout: 1 }); });

  const reset = async () => {
    await sql.unsafe(`drop table if exists ledger, audit_events;
      create table ledger(id int primary key, amount numeric not null);
      create table audit_events(id int primary key, kind text not null, created_at timestamptz not null default now());
      insert into ledger values (1, 10.5), (2, -3);
      insert into audit_events(id, kind, created_at) values (1, 'seed', '2026-01-01Z'), (2, 'read', '2026-01-02Z');`);
    const columns = await tableColumns(url!, tables);
    return { columns, before: await reconcileDatabase(url!, tables) };
  };

  it("ignores only columns added after the earlier reconciliation", async () => {
    const { columns, before } = await reset();
    expect(columns).toEqual({ audit_events: ["created_at", "id", "kind"], ledger: ["amount", "id"] });
    // An unchanged schema with no ignored columns reproduces the earlier digests exactly.
    expect((await reconcileDatabase(url!, tables)).tableDigests).toEqual(before.tableDigests);
    await sql.unsafe(`alter table ledger add column project_id text; alter table audit_events add column actor text`);
    const added = addedColumns(columns, await tableColumns(url!, tables));
    expect(added).toEqual({ audit_events: ["actor"], ledger: ["project_id"] });
    expect(await backfilledColumns(url!, added)).toEqual([]);
    // Full rows now differ, which is why the drill compares only the columns the earlier state had.
    expect((await reconcileDatabase(url!, tables)).tableDigests.ledger).not.toBe(before.tableDigests.ledger);
    const after = await reconcileDatabase(url!, tables, added);
    expect(after.tableDigests).toEqual(before.tableDigests);
    expect(after.auditRowDigests).toEqual(before.auditRowDigests);
    expect(auditContinuity(before, after).continuous).toBe(true);
  });

  it("still detects a rewritten value in a pre-existing column", async () => {
    const { columns, before } = await reset();
    await sql.unsafe(`alter table ledger add column project_id text; update ledger set amount = 11 where id = 1`);
    const after = await reconcileDatabase(url!, tables, addedColumns(columns, await tableColumns(url!, tables)));
    expect(after.tableDigests.ledger).not.toBe(before.tableDigests.ledger);
    expect(after.tableDigests.audit_events).toBe(before.tableDigests.audit_events);
  });

  it("reports a new column that a migration backfilled or defaulted on pre-existing rows", async () => {
    const { columns } = await reset();
    await sql.unsafe(`alter table ledger add column project_id text; update ledger set project_id = 'p' where id = 2;
      alter table audit_events add column source text not null default 'migration'`);
    const added = addedColumns(columns, await tableColumns(url!, tables));
    expect(await backfilledColumns(url!, added)).toEqual([
      { table: "audit_events", column: "source", rows: 2 }, { table: "ledger", column: "project_id", rows: 1 }]);
  });

  it("does not take a row written after the earlier reconciliation for a backfill", async () => {
    const { columns, before } = await reset();
    await sql.unsafe(`alter table audit_events add column sequence integer`);
    await sql.unsafe(`insert into audit_events (id, kind, created_at, sequence) values (99, 'later', now() + interval '1 day', 1)`);
    const added = addedColumns(columns, await tableColumns(url!, tables)), earlier = { audit_events: before.auditEventIds };
    expect(await backfilledColumns(url!, added, earlier)).toEqual([]);
    await sql.unsafe(`update audit_events set sequence = 2 where id = 1`);
    expect(await backfilledColumns(url!, added, earlier)).toEqual([{ table: "audit_events", column: "sequence", rows: 1 }]);
  });

  it("breaks audit continuity when an earlier audit row changes, even with added columns ignored", async () => {
    const { columns, before } = await reset();
    await sql.unsafe(`alter table audit_events add column actor text; update audit_events set kind = 'edited' where id = 1`);
    const after = await reconcileDatabase(url!, tables, addedColumns(columns, await tableColumns(url!, tables)));
    expect(auditContinuity(before, after).continuous).toBe(false);
  });
});

// #1274: the documented operator role makes the dump and the restore. TEST_RECOVERY_PG_BIN names the client binaries
// (default: PATH); they must be at least as new as the server. Two invented organisations, no real data.
describe.skipIf(!url)("recovery driver as the operator role", () => {
  const target = "release-validation-operator-role", password = "fixture-only";
  const A = "12740000-0000-4000-8000-00000000000a", B = "12740000-0000-4000-8000-00000000000b", EVENTS = { [A]: 3, [B]: 2 };
  const as = (role: string) => { const next = new URL(url!); next.username = role; next.password = password; return next.toString(); };
  const quiet = { max: 1, onnotice: () => undefined };
  let admin: ReturnType<typeof postgres>, dir: string;
  const driver = (role: string) => postgresRecoveryDriver({ adminUrl: url!, snapshotDir: dir, pgBin: process.env.TEST_RECOVERY_PG_BIN,
    operator: { url: as(role), owner: DATABASE_ROLES.migration } });
  const onTarget = async <T>(base: string, work: (sql: ReturnType<typeof postgres>) => Promise<T>) => {
    const sql = postgres(targetUrl(base, target), quiet);
    try { return await work(sql); } finally { await sql.end({ timeout: 1 }); }
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "gefi-operator-recovery-"));
    admin = postgres(url!, quiet);
    await admin.unsafe(`drop database if exists "${target}" with (force)`);
    await admin.unsafe(`create database "${target}"`);
    await onTarget(url!, async sql => {
      await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
      await sql.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
      for (const role of Object.values(DATABASE_ROLES)) await sql.unsafe(`alter role ${role} password '${password}'`);
      for (const [id, slug] of [[A, "operator-a"], [B, "operator-b"]] as const) {
        await sql.begin(async tx => {
          await tx`select set_config('gefi.organization_id', ${id}, true)`;
          await tx`insert into organizations(id, name, slug) values(${id}, ${slug}, ${slug})`;
          await tx`insert into models(organization_id, name) values(${id}, ${slug})`;
        });
      }
      const repository = postgresRepository(targetUrl(url!, target));
      try {
        for (const [organizationId, events] of Object.entries(EVENTS)) for (let n = 1; n <= events; n++) {
          await repository.transaction(organizationId, async state => { appendAuditEvent(state, { organizationId, actorId: "synthetic-actor",
            kind: "fixture.event", subjectType: "fixture", subjectId: String(n), payload: { n } }); });
        }
      } finally { await repository.close(); }
    });
  }, 120_000);
  afterAll(async () => {
    await admin?.unsafe(`drop database if exists "${target}" with (force)`);
    await admin?.end({ timeout: 1 });
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("dumps and restores every organisation without superuser rights and leaves the application role confined", async () => {
    const [role] = await admin`select rolsuper, rolcreatedb from pg_roles where rolname = ${DATABASE_ROLES.operator}`;
    expect(role).toEqual({ rolsuper: false, rolcreatedb: false });
    const operator = driver(DATABASE_ROLES.operator);
    const saved = await operator.backup(target);
    expect(saved.reconciliation.rowCounts).toMatchObject({ organizations: 2, models: 2 });
    // #1275: the restore must bring back both audit chains, even after one event was changed with the triggers off.
    const chains = await verifyAuditChains(targetUrl(url!, target));
    expect([chains.ok, Object.fromEntries(chains.organizations.map(row => [row.organizationId, row.intactThrough]))]).toEqual([true, EVENTS]);
    await onTarget(url!, sql => sql.unsafe(`set session_replication_role = replica; update audit_events set payload = '{"n":9}' where organization_id = '${A}' and sequence = 2`));
    expect((await verifyAuditChains(targetUrl(url!, target))).ok).toBe(false);
    await onTarget(url!, sql => sql.begin(async tx => {
      await tx`select set_config('gefi.organization_id', ${B}, true)`;
      await tx`update models set name = 'changed after the backup' where organization_id = ${B}`;
    }));
    expect((await operator.reconcile(target)).stateDigest).not.toBe(saved.stateDigest);
    await operator.restore(saved.snapshotId, target);
    expect(await operator.reconcile(target)).toEqual(saved.reconciliation);
    expect(await verifyAuditChains(targetUrl(url!, target), chainHeads(chains))).toEqual(chains);
    const owners = await onTarget(url!, sql => sql`select distinct tableowner as owner from pg_tables where schemaname in ('public', 'drizzle')`);
    expect(owners.map(row => row.owner)).toEqual([DATABASE_ROLES.migration]);
    const seen = (tenant: string) => onTarget(as(DATABASE_ROLES.application), sql => sql.begin(async tx => {
      if (tenant) await tx`select set_config('gefi.organization_id', ${tenant}, true)`;
      return (await tx`select name from models`).map(row => row.name);
    }));
    expect([await seen(A), await seen(B), await seen("")]).toEqual([["operator-a"], ["operator-b"], []]);
  }, 120_000);

  it("refuses to back up as the application role, which cannot read every row, without printing the password", async () => {
    // Its missing grant on the migration history's sequence would already stop it; granted here, row security must.
    await onTarget(url!, sql => sql`grant select on all sequences in schema drizzle to gefi_app`);
    const error: Error = await driver(DATABASE_ROLES.application).backup(target).then(() => new Error("backed up"), reason => reason);
    expect(error.message).toMatch(/row-level security policy for table/);
    expect(JSON.stringify([error.message, (error as { cmd?: string }).cmd])).not.toContain(password);
  }, 120_000);
});
