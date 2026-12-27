// #1274: forced row-level security, restricted roles and the catalogue enumeration test.
// PR 1 (migration 0035) covers the tables with organization_id; PR 2 (migration 0036) the fifteen without it.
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
import {
  DATABASE_ROLES, RLS_DERIVED_TENANT_TABLES, RLS_GLOBAL_TABLES, RLS_PERSONAL_TABLES, RLS_POLICY_NAME, RLS_PROVISIONING_ONLY_TABLES, RLS_TEMPORARY_EXCEPTIONS,
} from "../src/row-level-security";
import { deployDatabase } from "../src/deploy-database";

const url = process.env.TEST_RLS_DATABASE_URL;
const A = "12740000-0000-4000-8000-00000000000a";
const B = "12740000-0000-4000-8000-00000000000b";
const MODEL_A = "12740000-0000-4000-8000-0000000000a1";
const MODEL_B = "12740000-0000-4000-8000-0000000000b1";
const USER_A = "12740000-0000-4000-8000-0000000001a1";
const USER_B = "12740000-0000-4000-8000-0000000001b1";
const USER_SHARED = "12740000-0000-4000-8000-0000000001c1";
const ROUND_A = "12740000-0000-4000-8000-0000000002a1";
const ROUND_B = "12740000-0000-4000-8000-0000000002b1";
const NEW_ORG = "12740000-0000-4000-8000-00000000000c";
const HASH = "0".repeat(64);
const rolesScript = readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8");

const withUser = (base: string, user: string, database?: string) => {
  const target = new URL(base);
  target.username = user; target.password = "";
  if (database) target.pathname = `/${database}`;
  return target.toString();
};
const databaseName = (base: string) => new URL(base).pathname.slice(1);

/** The organisation of the transaction, as PostgreSQL prints it in a policy. */
const TENANT = "(NULLIF(current_setting('gefi.organization_id'::text, true), ''::text))::uuid";
/** The person of a personal request (#1256), printed the same way. Unset in every organisation request. */
const PERSON = "NULLIF(current_setting('gefi.personal_subject'::text, true), ''::text)";
type Policy = { name: string; cmd: string; permissive: string; using: string | null; check: string | null };
/**
 * True when the tenant policy is the only one that lets rows through, and its expression ties each row to the
 * transaction's organisation. PostgreSQL joins permissive policies with OR, so a second one would widen access.
 */
function confined(table: string, hasOrg: boolean, policies: Policy[]) {
  const permissive = policies.filter(policy => policy.permissive === "PERMISSIVE"), [policy] = permissive;
  if (permissive.length !== 1 || policy!.name !== RLS_POLICY_NAME || policy!.cmd !== "ALL") return false;
  if ((RLS_PERSONAL_TABLES as readonly string[]).includes(table)) {
    // Stricter than a tenant table: the organisation and the person, word for word, and a written row is always checked.
    const plain = (expression: string | null) => (expression ?? "").replace(/\s+/g, " ");
    const own = `((organization_id = ${TENANT}) AND (identity_subject = ${PERSON}))`;
    const read = table === "personal_workspaces" ? `((organization_id = ${TENANT}) AND (${PERSON} IS NOT NULL))` : own;
    return hasOrg && plain(policy!.using) === read && plain(policy!.check) === own;
  }
  const holds = (expression: string | null) => {
    const text = (expression ?? "").replace(/\s+/g, " ");
    if (hasOrg) return text === `(organization_id = ${TENANT})`;
    if (table === "organizations") return text === `(id = ${TENANT})`;
    // Reached through a parent row: one EXISTS over this table's own key, with no OR that could let other rows in.
    return text.startsWith("(EXISTS ( SELECT 1 FROM ") && text.includes(`= ${table}.`) && text.endsWith(`(m.organization_id = ${TENANT}))))`) && !/ OR /i.test(text);
  };
  return holds(policy!.using) && (policy!.check === null || holds(policy!.check));
}

/** Tables that should carry forced RLS but do not, read from the catalogue. */
async function unprotectedTables(sql: postgres.Sql) {
  const rows = await sql<{ table: string; hasOrg: boolean; rls: boolean; forced: boolean; policies: Policy[] }[]>`
    select c.relname as table,
           exists(select 1 from information_schema.columns k where k.table_schema='public' and k.table_name=c.relname and k.column_name='organization_id') as "hasOrg",
           c.relrowsecurity as rls, c.relforcerowsecurity as forced,
           coalesce((select jsonb_agg(jsonb_build_object('name', p.policyname, 'cmd', p.cmd, 'permissive', p.permissive, 'using', p.qual, 'check', p.with_check))
             from pg_policies p where p.schemaname='public' and p.tablename=c.relname), '[]') as policies
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p') order by c.relname`;
  const exempt = new Set<string>([...RLS_TEMPORARY_EXCEPTIONS, ...Object.keys(RLS_GLOBAL_TABLES)]);
  return rows.filter(row => !exempt.has(row.table) && !(row.rls && row.forced && confined(row.table, row.hasOrg, row.policies)))
    .map(row => `${row.table}${row.hasOrg ? "" : " (no organization_id and not listed as global)"}`);
}

/** Functions in public that would look a name up in the caller's temporary schema, or anywhere else the caller chose. */
async function unpinnedFunctions(sql: postgres.Sql) {
  const rows = await sql<{ name: string }[]>`select p.proname::text as name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and not coalesce(p.proconfig @> array['search_path=pg_catalog, public, pg_temp'], false) order by 1`;
  return rows.map(row => row.name);
}

/**
 * Mark a round completed with no evidence of its own. The 0002 trigger refuses that. With `shadow`, the session first makes
 * temporary tables under the names the trigger reads, holding evidence nobody recorded.
 */
async function completeWithoutEvidence(appUrl: string, shadow: boolean) {
  const app = postgres(appUrl, { max: 1, onnotice: () => {} });
  try {
    return await errorCode(() => app.begin(async sql => {
      await sql`select set_config('gefi.organization_id', ${A}, true)`;
      if (shadow) await sql.unsafe(`
        create temp table round_manifests on commit drop as select '${ROUND_A}'::uuid as round_id;
        create temp table budget_reservations on commit drop as select '${ROUND_A}'::uuid as round_id, 'spent' as status;
        create temp table aggregation_commitments on commit drop as select '${ROUND_A}'::uuid as round_id, '${HASH}'::text as model_version_hash;
        create temp table proof_artifacts on commit drop as select '${ROUND_A}'::uuid as round_id, 'aggregation' as kind, true as verified;
        create temp table client_updates on commit drop as select '${ROUND_A}'::uuid as round_id from generate_series(1, 1000);`);
      await sql`update public.training_rounds set status = 'completed', completed_at = now() where id = ${ROUND_A}`;
      await sql`set constraints all immediate`;
      throw Object.assign(new Error("accepted; rolled back so later cases see the seeded round"), { code: "accepted" });
    }));
  } finally { await app.end(); }
}

const errorCode = async (work: () => Promise<unknown>) => {
  try { await work(); return ""; } catch (error) { return (error as { code?: string }).code ?? "error"; }
};

/**
 * The same probe for the tables migration 0036 protects, which have no organization_id: organizations (own row),
 * users (through a membership of the tenant), a model child (scenarios) and a round child (round_manifests).
 */
async function derivedTenantProbe(appUrl: string) {
  const app = postgres(appUrl, { max: 1, onnotice: () => {} });
  try {
    const asTenant = <T>(tenant: string | null, work: (sql: postgres.TransactionSql) => Promise<T>) => app.begin(async sql => {
      if (tenant) await sql`select set_config('gefi.organization_id', ${tenant}, true)`;
      return work(sql);
    });
    const ids = (rows: { id: string }[]) => rows.map(row => row.id);
    return {
      organizations: ids(await asTenant(A, sql => sql`select id from organizations order by id`)),
      users: ids(await asTenant(A, sql => sql`select id from users order by id`)),
      scenarios: (await asTenant(A, sql => sql`select model_id from scenarios order by model_id`)).map(row => row.model_id),
      trainingRounds: ids(await asTenant(A, sql => sql`select id from training_rounds order by id`)),
      roundManifests: (await asTenant(A, sql => sql`select round_id from round_manifests order by round_id`)).map(row => row.round_id),
      crossOrganizationUpdate: (await asTenant(A, sql => sql`update organizations set name = 'x' where id = ${B}`)).count,
      ownOrganizationUpdate: (await asTenant(A, sql => sql`update organizations set name = 'Synthetic A renamed' where id = ${A}`)).count,
      ownOrganizationDelete: (await asTenant(A, sql => sql`delete from organizations where id = ${A}`)).count,
      // The tenant setting names the new organization, so the 0002 write-scope trigger passes and only the policy refuses.
      organizationInsert: await errorCode(() => asTenant(NEW_ORG, sql => sql`insert into organizations(id, name, slug) values(${NEW_ORG}, 'New', 'rls-new')`)),
      crossUserUpdate: (await asTenant(A, sql => sql`update users set display_name = 'x' where id = ${USER_B}`)).count,
      memberUserDelete: (await asTenant(A, sql => sql`delete from users where id = ${USER_A}`)).count,
      userInsert: await errorCode(() => asTenant(A, sql => sql`insert into users(email, display_name) values('new@example.test', 'New')`)),
      crossScenarioUpdate: (await asTenant(A, sql => sql`update scenarios set name = 'x' where model_id = ${MODEL_B}`)).count,
      crossScenarioInsert: await errorCode(() => asTenant(A, sql => sql`insert into scenarios(model_id, name) values(${MODEL_B}, 'cross')`)),
      crossManifestInsert: await errorCode(() => asTenant(A, sql => sql`insert into round_manifests(round_id, manifest) values(${ROUND_B}, '{}')`)),
      untenanted: (await asTenant(null, sql => sql`select
        (select count(*) from organizations)::int + (select count(*) from users)::int + (select count(*) from scenarios)::int
        + (select count(*) from training_rounds)::int + (select count(*) from round_manifests)::int as n`))[0]!.n,
      untenantedScenarioInsert: await errorCode(() => asTenant(null, sql => sql`insert into scenarios(model_id, name) values(${MODEL_A}, 'none')`)),
    };
  } finally { await app.end(); }
}

const derivedExpectation = {
  organizations: [A], users: [USER_A, USER_SHARED], scenarios: [MODEL_A], trainingRounds: [ROUND_A], roundManifests: [ROUND_A],
  crossOrganizationUpdate: 0, ownOrganizationUpdate: 1, ownOrganizationDelete: 0, organizationInsert: "42501",
  crossUserUpdate: 0, memberUserDelete: 0, userInsert: "42501", crossScenarioUpdate: 0, untenanted: 0, untenantedScenarioInsert: "42501",
};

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

  it("migration 0036 forces a policy on every derived-tenant table and refuses app inserts and deletes on provisioning tables", () => {
    const migration = readFileSync(fileURLToPath(new URL("../drizzle/0036_row_level_security_legacy_tables.sql", import.meta.url)), "utf8");
    expect(RLS_TEMPORARY_EXCEPTIONS).toEqual([]);
    const missing = Object.keys(RLS_DERIVED_TENANT_TABLES).filter(table => !new RegExp(`['"]${table}['"]`).test(migration));
    expect(missing).toEqual([]);
    for (const table of RLS_PROVISIONING_ONLY_TABLES) {
      expect(migration).toContain(`ON "${table}" AS RESTRICTIVE FOR INSERT WITH CHECK (false)`);
      expect(migration).toContain(`ON "${table}" AS RESTRICTIVE FOR DELETE USING (false)`);
    }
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
    // Legacy rows without organization_id: one user per tenant, one shared by both, and a scenario, round and manifest each.
    await admin`insert into users(id, email, display_name) values
      (${USER_A}, 'a@example.test', 'Synthetic A user'), (${USER_B}, 'b@example.test', 'Synthetic B user'),
      (${USER_SHARED}, 'shared@example.test', 'Synthetic shared user')`;
    await admin`insert into memberships(organization_id, user_id, role) values
      (${A}, ${USER_A}, 'admin'), (${B}, ${USER_B}, 'admin'), (${A}, ${USER_SHARED}, 'viewer'), (${B}, ${USER_SHARED}, 'viewer')`;
    for (const [org, model, round] of [[A, MODEL_A, ROUND_A], [B, MODEL_B, ROUND_B]] as const) {
      await admin.begin(async sql => {
        await sql`select set_config('gefi.organization_id', ${org}, true)`;
        await sql`insert into scenarios(model_id, name) values (${model}, 'Synthetic scenario')`;
        await sql`insert into model_versions(model_id, version, content_hash) values (${model}, 1, ${HASH})`;
        await sql`insert into training_rounds(id, model_id, model_version_hash, protocol_version, privacy)
          values (${round}, ${model}, ${HASH}, 'synthetic', '{}')`;
        await sql`insert into round_manifests(round_id, manifest) values (${round}, '{}')`;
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

  it("every public table has forced row-level security and the tenant policy", async () => {
    expect(await unprotectedTables(admin)).toEqual([]);
    const counted = await admin`select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relforcerowsecurity`;
    expect(counted[0]!.n).toBe(107);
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

  it.each([
    ["a tenant policy that lets every row through", `create policy ${RLS_POLICY_NAME} on rls_probe using (true)`],
    ["a tenant policy that checks no written row", `create policy ${RLS_POLICY_NAME} on rls_probe using (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid) with check (true)`],
    ["a second policy that widens the first", `create policy ${RLS_POLICY_NAME} on rls_probe using (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid); create policy wide on rls_probe using (true)`],
  ])("the catalogue test fails for %s", async (_name, policies) => {
    await admin`create table rls_probe (id uuid primary key, organization_id uuid not null)`;
    try {
      await admin.unsafe(`alter table rls_probe enable row level security; alter table rls_probe force row level security; ${policies}`);
      expect(await unprotectedTables(admin)).toEqual(["rls_probe"]);
    } finally { await admin`drop table rls_probe`; }
  });

  it.each([
    ["does not ask for the person", `alter policy ${RLS_POLICY_NAME} on personal_runs using (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)`],
    ["lets a row be written for anyone", `alter policy ${RLS_POLICY_NAME} on personal_runs with check (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)`],
    ["is joined by a second one", "create policy wide on personal_runs using (true)"],
  ])("the catalogue test fails for a personal table whose policy %s", async (_name, change) => {
    const undone = new Error("undone");
    await expect(admin.begin(async sql => {
      await sql.unsafe(change);
      expect(await unprotectedTables(sql as unknown as postgres.Sql)).toEqual(["personal_runs"]);
      throw undone;
    })).rejects.toBe(undone);
  });

  it("no table is a temporary exception; the fifteen without organization_id derive their tenant", async () => {
    expect(RLS_TEMPORARY_EXCEPTIONS).toEqual([]);
    const derived = Object.keys(RLS_DERIVED_TENANT_TABLES);
    expect(derived).toHaveLength(15);
    const withOrg = await admin`select table_name from information_schema.columns where table_schema='public' and column_name='organization_id' and table_name in ${admin(derived)}`;
    expect(withOrg).toEqual([]);
    const restrictive = await admin`select tablename, cmd from pg_policies where schemaname='public' and permissive='RESTRICTIVE' order by tablename, cmd`;
    expect(restrictive).toEqual([
      // #1547: holdout labels are readable only after a committed exposure record.
      { tablename: "domain_holdout_labels", cmd: "SELECT" },
      ...RLS_PROVISIONING_ONLY_TABLES.flatMap(tablename => [{ tablename, cmd: "DELETE" }, { tablename, cmd: "INSERT" }]),
    ]);
  });

  it("live: organizations, users and the legacy model and round tables are confined to the tenant", async () => {
    const probe = await derivedTenantProbe(withUser(url!, DATABASE_ROLES.application));
    expect(["23514", "42501"]).toContain(probe.crossScenarioInsert);
    expect(["23514", "42501"]).toContain(probe.crossManifestInsert);
    expect(probe).toEqual({ ...derivedExpectation, crossScenarioInsert: probe.crossScenarioInsert, crossManifestInsert: probe.crossManifestInsert });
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

  it("live: a session cannot put its own tables in front of the ones a trigger reads", async () => {
    const appUrl = withUser(url!, DATABASE_ROLES.application);
    expect(await completeWithoutEvidence(appUrl, false)).toBe("23514");
    // gefi_app may not create a temporary table at all.
    expect(await completeWithoutEvidence(appUrl, true)).toBe("42501");
    // If that right is ever given back, the triggers still read the real tables.
    const database = databaseName(url!);
    await admin.unsafe(`grant temporary on database "${database}" to gefi_app`);
    try { expect(await completeWithoutEvidence(appUrl, true)).toBe("23514"); }
    finally { await admin.unsafe(`revoke temporary on database "${database}" from gefi_app`); }
    expect(await unpinnedFunctions(admin)).toEqual([]);
  });

  it("the function check fails for a function added after the role script, and the script repairs it", async () => {
    await admin`create function rls_probe_unpinned() returns int language sql as 'select 1'`;
    try {
      expect(await unpinnedFunctions(admin)).toEqual(["rls_probe_unpinned"]);
      await admin.unsafe(rolesScript);
      expect(await unpinnedFunctions(admin)).toEqual([]);
    } finally { await admin`drop function rls_probe_unpinned()`; }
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
    try {
      expect(await unprotectedTables(restoredAdmin)).toEqual([]);
      expect(await unpinnedFunctions(restoredAdmin)).toEqual([]);
    }
    finally { await restoredAdmin.end(); }
    const probe = await applicationRoleProbe(withUser(url!, DATABASE_ROLES.application, restoredName));
    expect(["23514", "42501"]).toContain(probe.crossInsert);
    expect(probe).toMatchObject({ visible: [A], crossUpdate: 0, crossDelete: 0, untenanted: 0, untenantedInsert: "42501" });
    const derived = await derivedTenantProbe(withUser(url!, DATABASE_ROLES.application, restoredName));
    expect(["23514", "42501"]).toContain(derived.crossScenarioInsert);
    expect(["23514", "42501"]).toContain(derived.crossManifestInsert);
    expect(derived).toMatchObject(derivedExpectation);
  }, 120_000);

  // Managed PostgreSQL gives no superuser. The same script runs here with its three role names changed, because roles
  // belong to the whole cluster and the ones above were made by a superuser.
  describe("as the administrator of a managed database", () => {
    const suffix = "managed_test";
    const renamed = rolesScript.replace(/\bgefi_(app|migrator|operator)\b/g, `gefi_$1_${suffix}`);
    const own = `adm_${suffix}`, weak = `adm_weak_${suffix}`, member = `ops.${suffix}@example.test`;
    const roles = ["app", "migrator", "operator"].map(name => `gefi_${name}_${suffix}`);
    const names = [`own_${suffix}`, `weak_${suffix}`];
    const clean = async () => {
      for (const name of names) await admin.unsafe(`drop database if exists "${name}" with (force)`);
      for (const role of [roles[2], roles[0], roles[1], own, weak, member]) await admin.unsafe(`drop role if exists "${role}"`);
    };
    beforeAll(async () => {
      await clean();
      await admin.unsafe(`create role "${own}" login createrole createdb bypassrls`);
      await admin.unsafe(`create role "${weak}" login createrole createdb`);
      await admin.unsafe(`create role "${member}" login`);
      await admin.unsafe(`create database "${names[0]}" owner "${own}"`);
      await admin.unsafe(`create database "${names[1]}" owner "${weak}"`);
    });
    afterAll(clean);
    const attributes = () => admin`select rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls from pg_roles where rolname = any(${roles}) order by rolname`;

    it("an administrator without BYPASSRLS is refused and leaves no role behind", async () => {
      await expect(deployDatabase(withUser(url!, weak, names[1]), "setup", { rolesScript: renamed })).rejects.toThrow("database_deployment_role_needs_bypassrls");
      const direct = postgres(withUser(url!, weak, names[1]), { max: 1, onnotice: () => {} });
      try {
        expect(await direct`select 1 from pg_namespace where nspname = 'drizzle'`).toHaveLength(0);
        // The script refuses on its own too, for an operator who runs it by hand.
        await expect(direct.begin(sql => sql.unsafe(renamed))).rejects.toThrow("permission denied to alter role");
      } finally { await direct.end(); }
      expect(await attributes()).toHaveLength(0);
    }, 60_000);

    it("the setup gives the roles their exact attributes, takes back its own membership and lets the migration role migrate", async () => {
      const target = withUser(url!, own, names[0]);
      await deployDatabase(target, "setup", { rolesScript: renamed });
      const off = { rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false };
      expect([...await attributes()]).toEqual([
        { rolname: roles[0], ...off, rolbypassrls: false }, { rolname: roles[1], ...off, rolbypassrls: true }, { rolname: roles[2], ...off, rolbypassrls: true },
      ]);
      const usable = await admin`select r.rolname from pg_auth_members a join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member
        where m.rolname = ${own} and (a.inherit_option or a.set_option)`;
      expect(usable).toHaveLength(0);
      const inside = postgres(withUser(url!, new URL(url!).username, names[0]), { max: 1, onnotice: () => {} });
      try {
        expect([...await inside`select distinct tableowner from pg_tables where schemaname in ('public', 'drizzle')`]).toEqual([{ tableowner: roles[1] }]);
      } finally { await inside.end(); }
      await deployDatabase(withUser(url!, roles[1], names[0]), "migrate");
      await expect(deployDatabase(withUser(url!, roles[0], names[0]), "migrate")).rejects.toThrow();
      const app = postgres(withUser(url!, roles[0], names[0]), { max: 1, onnotice: () => {} });
      try { expect([...await app`select count(*)::int as n from models`]).toEqual([{ n: 0 }]); } finally { await app.end(); }
    }, 60_000);

    it("a later migration by an account that no longer owns the journal is refused, and one deployment runs at a time", async () => {
      const target = withUser(url!, own, names[0]);
      await expect(deployDatabase(target, "migrate")).rejects.toThrow();
      const other = postgres(target, { max: 1, onnotice: () => {} });
      try {
        await other`select pg_advisory_lock(12741283)`;
        await expect(deployDatabase(withUser(url!, roles[1], names[0]), "migrate")).rejects.toThrow("database_deployment_already_running");
      } finally { await other.end(); }
    }, 60_000);
  });
});
