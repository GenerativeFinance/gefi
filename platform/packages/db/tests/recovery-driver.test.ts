// Reconciliation across a schema change (#93): an additive column must not read as a rewritten row, while a
// changed value, a backfilled new column or a changed audit row still must.
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addedColumns, auditContinuity, backfilledColumns, reconcileDatabase, tableColumns } from "../src/recovery-driver.js";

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
