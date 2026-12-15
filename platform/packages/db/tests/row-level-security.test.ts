// #1274 PR 1: forced row-level security, restricted roles and the catalogue enumeration test.
//
//   TEST_RLS_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty disposable database> pnpm --filter @gefi/db exec vitest run tests/row-level-security.test.ts
//
// The URL must name a superuser (it creates the cluster roles gefi_app, gefi_migrator and gefi_operator) and an EMPTY
// disposable database; the suite migrates it, restores a pg_dump copy into "<name>_restored" and drops that copy.
// pg_dump and pg_restore are taken from PATH (override with PG_DUMP and PG_RESTORE). Synthetic rows only.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { DATABASE_ROLES, RLS_GLOBAL_TABLES, RLS_POLICY_NAME, RLS_TEMPORARY_EXCEPTIONS } from "../src/row-level-security";

const url = process.env.TEST_RLS_DATABASE_URL;
const A = "12740000-0000-4000-8000-00000000000a";
const B = "12740000-0000-4000-8000-00000000000b";
const MODEL_A = "12740000-0000-4000-8000-0000000000a1";
const MODEL_B = "12740000-0000-4000-8000-0000000000b1";
const rolesScript = readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8");

const withUser = (base: string, user: string, database?: string) => {
  const target = new URL(base);
  target.username = user; target.password = "";
  if (database) target.pathname = `/${database}`;
  return target.toString();
};
const databaseName = (base: string) => new URL(base).pathname.slice(1);

/** Tables that should carry forced RLS but do not, read from the catalogue. */
async function unprotectedTables(sql: postgres.Sql) {
  const rows = await sql<{ table: string; hasOrg: boolean; rls: boolean; forced: boolean; policies: string[] }[]>`
    select c.relname as table,
           exists(select 1 from information_schema.columns k where k.table_schema='public' and k.table_name=c.relname and k.column_name='organization_id') as "hasOrg",
           c.relrowsecurity as rls, c.relforcerowsecurity as forced,
           coalesce((select array_agg(p.policyname::text) from pg_policies p where p.schemaname='public' and p.tablename=c.relname), '{}') as policies
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p') order by c.relname`;
  const exempt = new Set<string>([...RLS_TEMPORARY_EXCEPTIONS, ...Object.keys(RLS_GLOBAL_TABLES)]);
  return rows.filter(row => !exempt.has(row.table) && !(row.rls && row.forced && row.policies.includes(RLS_POLICY_NAME)))
    .map(row => `${row.table}${row.hasOrg ? "" : " (no organization_id and not listed as global)"}`);
}

/** Read, insert, update and delete as gefi_app against one database; returns what the role could see and change. */
async function applicationRoleProbe(appUrl: string) {
  const app = postgres(appUrl, { max: 1, onnotice: () => {} });
  try {
    const asTenant = <T>(tenant: string | null, work: (sql: postgres.TransactionSql) => Promise<T>) => app.begin(async sql => {
      if (tenant) await sql`select set_config('gefi.organization_id', ${tenant}, true)`;
      return work(sql);
    });
    const visible = await asTenant(A, sql => sql`select id, organization_id from models order by id`);
    const crossUpdate = await asTenant(A, sql => sql`update models set name = 'x' where id = ${MODEL_B}`);
    const crossDelete = await asTenant(A, sql => sql`delete from models where id = ${MODEL_B}`);
    let crossInsert = "";
    try { await asTenant(A, sql => sql`insert into models(organization_id, name) values(${B}, 'cross-tenant write')`); }
    catch (error) { crossInsert = (error as { code?: string }).code ?? "error"; }
    const untenanted = await asTenant(null, sql => sql`select count(*)::int as n from models`);
    let untenantedInsert = "";
    try { await asTenant(null, sql => sql`insert into models(organization_id, name) values(${A}, 'no tenant')`); }
    catch (error) { untenantedInsert = (error as { code?: string }).code ?? "error"; }
    // The same pooled connection after a committed tenant transaction: the setting reads '' and nullif() keeps the cast safe.
    await asTenant(A, sql => sql`select 1`);
    const afterCommit = await app`select count(*)::int as n, current_setting('gefi.organization_id', true) as setting from models`;
    return {
      visible: visible.map(row => row.organization_id), crossUpdate: crossUpdate.count, crossDelete: crossDelete.count,
      crossInsert, untenanted: untenanted[0]!.n, untenantedInsert, afterCommit: afterCommit[0],
    };
  } finally { await app.end(); }
}

// Collected in every run, with or without a database: the migration and the role script say what the live cases check.
describe("row-level security declarations", () => {
  it("migration 0035 forces the tenant policy on 58 distinct tables, none of them a temporary exception", () => {
    const migration = readFileSync(fileURLToPath(new URL("../drizzle/0035_row_level_security.sql", import.meta.url)), "utf8");
    const tables = migration.slice(migration.indexOf("ARRAY["), migration.indexOf("]", migration.indexOf("ARRAY[")))
      .split(",").map(entry => entry.trim().replace(/^ARRAY\[|'/g, "")).filter(Boolean);
    expect(new Set(tables).size).toBe(58);
    expect(tables.filter(table => (RLS_TEMPORARY_EXCEPTIONS as readonly string[]).includes(table))).toEqual([]);
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");
    expect(migration).toContain(`CREATE POLICY ${RLS_POLICY_NAME}`);
  });

  it("the role script keeps the application role without BYPASSRLS and gives no role a password", () => {
    expect(rolesScript).toMatch(new RegExp(`ALTER ROLE ${DATABASE_ROLES.application}[^;]*NOBYPASSRLS`));
    expect(rolesScript).not.toMatch(/PASSWORD\s+'/i);
  });
});

// The live cases are collected only when a database is given, so a run without one reports no skipped test.
if (url) describe("forced row-level security through the restricted application role", () => {
  let admin: postgres.Sql;
  let restoredName: string;
  beforeAll(async () => {
    admin = postgres(url!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(rolesScript);
    await admin`insert into organizations(id, name, slug) values (${A}, 'Synthetic A', 'rls-a'), (${B}, 'Synthetic B', 'rls-b')`;
    // Seed as the superuser, with each tenant's write scope set as the triggers require.
    for (const [org, model] of [[A, MODEL_A], [B, MODEL_B]] as const) {
      await admin.begin(async sql => {
        await sql`select set_config('gefi.organization_id', ${org}, true)`;
        await sql`insert into models(id, organization_id, name) values (${model}, ${org}, 'Synthetic model')`;
      });
    }
    restoredName = `${databaseName(url!)}_restored`;
  }, 120_000);
  afterAll(async () => {
    await admin?.unsafe(`drop database if exists "${restoredName}" with (force)`);
    await admin?.end();
  });

  it("the application role has no superuser, BYPASSRLS or ownership; the migration and operator roles bypass", async () => {
    const roles = await admin`select rolname, rolsuper, rolbypassrls from pg_roles where rolname in ${admin(Object.values(DATABASE_ROLES))} order by rolname`;
    expect(roles).toEqual([
      { rolname: "gefi_app", rolsuper: false, rolbypassrls: false },
      { rolname: "gefi_migrator", rolsuper: false, rolbypassrls: true },
      { rolname: "gefi_operator", rolsuper: false, rolbypassrls: true },
    ]);
    const owned = await admin`select count(*)::int as n from pg_class c join pg_roles r on r.oid=c.relowner where r.rolname='gefi_app'`;
    expect(owned[0]!.n).toBe(0);
    const unowned = await admin`select tablename from pg_tables where schemaname='public' and tableowner <> 'gefi_migrator'`;
    expect(unowned).toEqual([]);
  });

  it("every table with organization_id has forced row-level security and the tenant policy", async () => {
    expect(await unprotectedTables(admin)).toEqual([]);
    const counted = await admin`select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relforcerowsecurity`;
    expect(counted[0]!.n).toBe(58);
  });

  it("the catalogue test fails for a table added without a policy", async () => {
    await admin`create table rls_probe_unprotected (id uuid primary key, organization_id uuid not null)`;
    await admin`create table rls_probe_unlisted (id uuid primary key)`;
    try {
      expect(await unprotectedTables(admin)).toEqual([
        "rls_probe_unlisted (no organization_id and not listed as global)", "rls_probe_unprotected",
      ]);
    } finally { await admin`drop table rls_probe_unprotected, rls_probe_unlisted`; }
  });

  it("the temporary exception list holds only the fifteen tables without organization_id", async () => {
    expect(RLS_TEMPORARY_EXCEPTIONS).toHaveLength(15);
    const withOrg = await admin`select table_name from information_schema.columns where table_schema='public' and column_name='organization_id' and table_name in ${admin([...RLS_TEMPORARY_EXCEPTIONS])}`;
    expect(withOrg).toEqual([]);
  });

  it("live: cross-tenant reads are empty, cross-tenant writes are refused, and no tenant setting sees and writes nothing", async () => {
    const probe = await applicationRoleProbe(withUser(url!, DATABASE_ROLES.application));
    // A cross-tenant insert is refused by the 0002 write-scope trigger (23514) before the policy (42501) is checked;
    // with no tenant set the trigger returns early and the policy alone refuses the write.
    expect(["23514", "42501"]).toContain(probe.crossInsert);
    expect(probe).toEqual({
      visible: [A], crossUpdate: 0, crossDelete: 0, crossInsert: probe.crossInsert, untenanted: 0, untenantedInsert: "42501",
      afterCommit: { n: 0, setting: "" },
    });
  });

  it("a later data migration run as the migration owner still reads every organisation's rows", async () => {
    const migrator = postgres(withUser(url!, DATABASE_ROLES.migration), { max: 1, onnotice: () => {} });
    try {
      const rows = await migrator`select organization_id from models order by organization_id`;
      expect(rows.map(row => row.organization_id)).toEqual([A, B]);
    } finally { await migrator.end(); }
  });

  it("after a pg_dump/pg_restore copy made by the operator role, the application role is still confined", async () => {
    const dump = execFileSync(process.env.PG_DUMP ?? "pg_dump", ["-Fc", "-d", withUser(url!, DATABASE_ROLES.operator)], { maxBuffer: 256 * 1024 * 1024 });
    await admin.unsafe(`drop database if exists "${restoredName}" with (force)`);
    await admin.unsafe(`create database "${restoredName}" owner gefi_migrator`);
    execFileSync(process.env.PG_RESTORE ?? "pg_restore", ["--exit-on-error", "--role=gefi_migrator", "-d", withUser(url!, DATABASE_ROLES.operator, restoredName)], { input: dump });
    const restoredAdmin = postgres(withUser(url!, new URL(url!).username, restoredName), { max: 1, onnotice: () => {} });
    try { expect(await unprotectedTables(restoredAdmin)).toEqual([]); }
    finally { await restoredAdmin.end(); }
    const probe = await applicationRoleProbe(withUser(url!, DATABASE_ROLES.application, restoredName));
    expect(["23514", "42501"]).toContain(probe.crossInsert);
    expect(probe).toMatchObject({ visible: [A], crossUpdate: 0, crossDelete: 0, untenanted: 0, untenantedInsert: "42501" });
  }, 120_000);
});
