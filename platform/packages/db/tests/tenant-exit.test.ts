// #1518: the exit package against PostgreSQL: what leaves, what is held back, whose rows they are, and whether the reader in the
// package finds a change. Stored cash runs are covered by cash-runs.test.ts. Synthetic rows only.
//   TEST_TENANT_EXIT_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appendAuditEvent } from "@gefi/audit-events";
import { postgresRepository } from "../src/repository";
import { EXIT_TABLES, exportTenant } from "../src/tenant-exit";
import { changedPackage, readPackage as read, sha } from "./exit-package-fixture";

const url = process.env.TEST_TENANT_EXIT_DATABASE_URL;
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const id = (org: number, n: number) => `15180000-000${org}-4000-8000-${String(n).padStart(12, "0")}`;
/** The uploaded bytes of the leaving organisation, as PostgreSQL writes them in JSON. */
const HEX = Buffer.from("ORG1:domain_dataset_upload_objects.bytes").toString("hex");
const LEAVING = id(1, 1), STAYING = id(2, 1);

describe.skipIf(!url)("exit package from PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, scratch: string, count = 0;
  const fresh = () => join(scratch, `package-${++count}`);
  const leave = (folder = fresh()) => exportTenant({ url: url!, organizationId: LEAVING, folder });
  const everything = (folder: string) => ["exit.json", ...readdirSync(join(folder, "tables")).map(name => `tables/${name}`)].map(name => readFileSync(join(folder, name), "utf8")).join("");

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 1, onnotice: () => undefined });
    await sql.unsafe("drop schema public cascade; create schema public; drop schema if exists drizzle cascade");
    scratch = mkdtempSync(join(tmpdir(), "gefi-tenant-exit-"));
    // LEAVING had events before the audit chain existed, with numbers and a time that JavaScript would write differently.
    const before = join(scratch, "drizzle");
    cpSync(migrationsFolder, before, { recursive: true });
    const journal = JSON.parse(readFileSync(join(before, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const chain = journal.entries.findIndex(entry => entry.tag.endsWith("_audit_chain"));
    writeFileSync(join(before, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, chain) }));
    await migrate(drizzle(sql), { migrationsFolder: before });
    await sql`insert into organizations(id, name, slug) values (${LEAVING}, 'Leaving', 'leaving'), (${STAYING}, 'Staying', 'staying')`;
    await sql`insert into audit_events(id, organization_id, actor_id, kind, subject_type, subject_id, payload, created_at) values
      (${id(1, 101)}, ${LEAVING}, 'a', 'old', 'fixture', '1', '{"zz":1.50,"b":12345678901234567890.12,"s":"é \\" \\\\ \\u0001"}', '2026-12-01T00:00:00.123456Z'),
      (${id(1, 100)}, ${LEAVING}, null, 'old', 'fixture', '2', '{}', '2026-12-01T00:00:00.123457Z')`;
    await migrate(drizzle(sql), { migrationsFolder });
    const repo = postgresRepository(url!);
    try {
      for (const organizationId of [LEAVING, STAYING]) await repo.transaction(organizationId, async state => {
        for (const n of [0.1, 1e21, 1.5e-7, 123456789012345680000, -2.5e-9, 5e-324]) appendAuditEvent(state, { organizationId, actorId: "synthetic-actor",
          kind: "fixture.event", subjectType: "fixture", subjectId: String(n), payload: { n, "\u{1f600}": "é \u2028 \u007f", "\ufb01": [true, null], text: `event of ${organizationId}` } });
      });
    } finally { await repo.close(); }
    await sql`insert into users(id, email, display_name, identity_subject) values
      (${id(1, 2)}, 'leaving@example.test', 'Leaving Member', 'google|leaving'), (${id(2, 2)}, 'staying@example.test', 'Staying Member', 'google|staying')`;
    await sql`insert into memberships(id, organization_id, user_id, role) values (${id(1, 3)}, ${LEAVING}, ${id(1, 2)}, 'owner'), (${id(2, 3)}, ${STAYING}, ${id(2, 2)}, 'owner')`;
  }, 60_000);
  afterAll(async () => { await sql?.end(); if (scratch) rmSync(scratch, { recursive: true, force: true }); });

  it("writes a package that its own reader accepts, and says what it did not compare", async () => {
    const { folder, sha256, manifest } = await leave();
    expect(read(folder)).toMatchObject({ status: 0, report: { ok: true, comparedWithSeparateDigest: false, audit: { events: 7, eventsBeforeTheChain: 2 } } });
    expect(read(folder, "--sha256", sha256)).toMatchObject({ status: 0, report: { comparedWithSeparateDigest: true } });
    expect(read(folder, "--sha256", sha("other"))).toMatchObject({ status: 1, report: { ok: false, error: "exit_json_differs" } });
    expect(manifest.openAtCutoff).toEqual([{ item: "member", table: "memberships", ids: [id(1, 3)] }]);
    // Every stored digit leaves, also those a JavaScript number cannot hold.
    expect(readFileSync(join(folder, "tables/audit_events.jsonl"), "utf8")).toContain('"b": 12345678901234567890.12');
    const text = everything(folder);
    for (const absent of ["leaving@example.test", "google|leaving", STAYING, "Staying"]) expect(text).not.toContain(absent);
    expect(text).toContain("Leaving Member");
  });

  it("names the change when a row was edited, removed, added or belongs to someone else, even with new digests", async () => {
    const { folder } = await leave();
    const error = (table: string, edit: Parameters<typeof changedPackage>[3]) => read(changedPackage(folder, fresh(), table, edit)).report.error;
    const event = (sequence: number | null) => (row: Record<string, unknown>) => row.sequence === sequence;
    // The numbers of this event read the same in JavaScript, so writing the row again changes nothing else.
    expect(error("audit_events", row => event(2)(row) ? { ...row, kind: "edited" } : row)).toBe("audit_event_changed:2");
    expect(error("audit_events", row => event(4)(row) ? null : row)).toBe("audit_event_missing:4");
    expect(error("audit_events", row => event(7)(row) ? null : row)).toBe("audit_head_differs");
    expect(error("audit_events", row => row.id === id(1, 100) ? null : row)).toBe("audit_history_changed");
    expect(error("memberships", row => ({ ...row, organization_id: STAYING }))).toBe("row_of_another_organisation:memberships");
    expect(error("users", row => ({ ...row, email: "leaving@example.test" }))).toBe("withheld_column_present:users");
    writeFileSync(join(folder, "tables/memberships.jsonl"), "");
    expect(read(folder).report.error).toBe("file_changed:tables/memberships.jsonl");
    rmSync(join(folder, "tables/memberships.jsonl"));
    expect(read(folder).report.error).toBe("files_differ:tables/memberships.jsonl");
  });

  it("refuses an unknown organisation, an existing folder and a role that sees only some rows, and leaves no folder", async () => {
    await expect(exportTenant({ url: url!, organizationId: id(3, 1), folder: fresh() })).rejects.toThrow("exit_organization_unknown");
    await expect(exportTenant({ url: url!, organizationId: "' or true --", folder: fresh() })).rejects.toThrow("exit_organization_invalid");
    const { folder } = await leave();
    const before = readFileSync(join(folder, "exit.json"));
    await expect(leave(folder)).rejects.toThrow("exit_folder_exists");
    expect(readFileSync(join(folder, "exit.json"))).toEqual(before);
    const role = `gefi_exit_probe_${process.pid}`, bound = new URL(url!);
    await sql.unsafe(`create role ${role} login password 'fixture-only'; grant usage on schema public, drizzle to ${role}; grant select on all tables in schema public, drizzle to ${role}`);
    bound.username = role; bound.password = "fixture-only";
    try {
      await expect(exportTenant({ url: bound.href, organizationId: LEAVING, folder: fresh() })).rejects.toThrow("audit_chain_role_must_bypass_row_security");
    } finally { await sql.unsafe(`drop owned by ${role}; drop role ${role}`); }
    expect(readdirSync(scratch).filter(name => name.startsWith("."))).toEqual([]);
  });

  it("refuses to export after the audit history was changed", async () => {
    await sql`set session_replication_role = replica`;
    try {
      await sql`update audit_events set kind = 'edited' where organization_id = ${LEAVING} and sequence = 3`;
      await expect(leave()).rejects.toThrow("exit_audit_chain_broken:3:event_changed");
    } finally {
      await sql`update audit_events set kind = 'fixture.event' where organization_id = ${LEAVING} and sequence = 3`;
      await sql`set session_replication_role = origin`;
    }
  });

  it("stops at a table or a sensitive column that nobody has classified", async () => {
    const refused = async (add: string, remove: string, code: string) => {
      await sql.unsafe(add);
      const folder = fresh();
      try { await expect(leave(folder)).rejects.toThrow(code); } finally { await sql.unsafe(remove); }
      expect(existsSync(folder)).toBe(false);
    };
    await refused("create table new_feature(id uuid, organization_id uuid)", "drop table new_feature", "exit_table_unclassified:new_feature");
    await refused("alter table models add column access_token text", "alter table models drop column access_token", "exit_column_unclassified:models.access_token");
    await refused("alter table round_roster rename to other_roster; create view round_roster as table other_roster", "drop view round_roster; alter table other_roster rename to round_roster", "exit_table_unclassified:other_roster");
    expect(readdirSync(scratch).filter(name => name.startsWith("."))).toEqual([]);
  });

  // Last, because the rows it writes are not valid records.
  it("takes this organisation's row from every table and no other organisation's", async () => {
    await sql.unsafe(`do $$ declare c record; begin
      for c in select conrelid::regclass as t, conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace
      loop execute format('alter table %s drop constraint %I', c.t, c.conname); end loop; end $$`);
    const columns = await sql<{ table: string; column: string; type: string; identity: boolean }[]>`select c.table_name as table, c.column_name as column, c.udt_name as type, c.is_identity = 'YES' as identity
      from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE' order by 1, c.ordinal_position`;
    const seeded = ["organizations", "users", "memberships", "audit_events"];
    const tables = Object.keys(EXIT_TABLES).filter(name => !seeded.includes(name));
    // A separate client: drizzle's migrator changes how the first one writes JSON.
    const seed = postgres(url!, { max: 1, onnotice: () => undefined });
    await seed.begin(async tx => {
      await tx`set local session_replication_role = replica`;
      for (const org of [1, 2]) for (const [index, table] of tables.entries()) {
        const own = columns.filter(row => row.table === table && !row.identity);
        const value = ({ column, type }: { column: string; type: string }) => {
          if (column === "organization_id") return id(org, 1);
          if (column === "model_id") return id(org, 1000 + tables.indexOf("models"));
          if (column === "round_id") return id(org, 1000 + tables.indexOf("training_rounds"));
          if (column === "id") return id(org, 1000 + index);
          if (column === "revoked_at") return null;
          if (table === "tool_changes" && column === "state") return "proposed";
          if (table === "budget_reservations" && column === "status" || table === "privacy_releases" && column === "state") return "reserved";
          if (table === "domain_jobs" && column === "body") return tx.json({ mark: `ORG${org}:${table}.${column}`, stage: "training" });
          if (table === "domain_holdout_events" && column === "event") return "reserved";
          if (table === "domain_dataset_upload_records" && column === "kind") return "grant";
          if (type === "bytea") return Buffer.from(`ORG${org}:${table}.${column}`);
          if (type === "uuid") return id(org, 9);
          if (type === "jsonb") return tx.json({ mark: `ORG${org}:${table}.${column}` });
          if (type === "_text") return [`ORG${org}:${table}.${column}`];
          if (type === "_uuid") return [id(org, 9)];
          if (type === "date") return "2999-01-01";
          if (type === "timestamptz") return "2999-01-01T00:00:00Z";
          if (type === "bool") return true;
          return type === "text" ? `ORG${org}:${table}.${column}` : 1;
        };
        await tx`insert into ${tx(table)} ${tx(Object.fromEntries(own.map(column => [column.column, value(column)])) as Record<string, string>)}`;
      }
    }).finally(() => seed.end());
    const { folder, manifest } = await leave();
    expect(manifest.tables.filter(row => tables.includes(row.name)).map(row => [row.name, row.rows])).toEqual(tables.map(name => [name, 1]));
    // The seeded dataset terms cannot be read, so nothing is assumed about them.
    const heldBack = (table: string, column: string, name = id(1, 1000 + tables.indexOf(table))) => expect.objectContaining({ table, id: name, column });
    expect(manifest.withheldValues).toEqual([heldBack("domain_dataset_snapshots", "body"), 
      heldBack("domain_dataset_upload_objects", "bytes", `${id(1, 9)}/ORG1:domain_dataset_upload_objects.name`), heldBack("domain_dataset_upload_records", "record")]);
    const text = everything(folder);
    expect(text).not.toContain("ORG2");
    expect(text).not.toContain(HEX);
    expect(text).not.toContain(id(2, 1).slice(0, 14));
    const unmarked = ({ table, column }: { table: string; column: string }) => column === "id" || ["tool_changes.state", "domain_holdout_events.event", "domain_dataset_upload_records.kind", "budget_reservations.status", "privacy_releases.state"].includes(`${table}.${column}`);
    // Every marked value is in the package, except those the manifest says were held back.
    const missing = columns.filter(row => tables.includes(row.table) && ["text", "jsonb", "_text"].includes(row.type) && !unmarked(row) && !text.includes(`ORG1:${row.table}.${row.column}"`));
    const declared = columns.filter(row => {
      const entry = manifest.tables.find(table => table.name === row.table)!;
      return entry.withheld || entry.withheldColumns[row.column] || manifest.withheldValues.some(value => value.table === row.table && value.column === row.column);
    }).filter(row => tables.includes(row.table) && ["text", "jsonb", "_text"].includes(row.type) && !unmarked(row));
    expect(missing).toEqual(declared);
    expect(manifest.openAtCutoff.map(row => row.item)).toEqual(["unfinished job", "unfinished federation operation", "unfinished federation effect",
      "unfinished payment operation", "subscription not cancelled", "proposed or approved change", "unfinished upload", "cash review without a decision", "evidence review without a decision",
      "governance review without a decision", "model release not settled", "holdout evaluation not closed", "saved run without an outcome", "privacy budget still reserved", "privacy release still reserved or possible", "member",
      "project grant in force", "data provider grant in force", "transport grant in force", "verifier admission in force", "browser session in force"]);
    for (const { ids } of manifest.openAtCutoff) for (const found of ids) if (!/^\d+$/.test(found)) expect(found).toContain(id(1, 1).slice(0, 14));

    // One of two named reviewers approved: the evidence review is still open. A rejection settles it.
    const evidenceReviews = async (decision: string) => {
      await sql.begin(async tx => {
        await tx`set local session_replication_role = replica`;
        await tx`update domain_evidence_reviews set reviewer_ids = array[${id(1, 9)}, ${id(1, 10)}]::uuid[] where organization_id = ${LEAVING}`;
        await tx`update domain_evidence_review_decisions set decision = ${decision}, review_id = (select id from domain_evidence_reviews where organization_id = ${LEAVING}) where organization_id = ${LEAVING}`;
      });
      return (await leave()).manifest.openAtCutoff.filter(row => row.table === "domain_evidence_reviews").length;
    };
    expect(await evidenceReviews("approve")).toBe(1);
    expect(await evidenceReviews("reject")).toBe(0);

    // Once each of them is settled, only the member is left.
    await sql.begin(async tx => {
      await tx.unsafe(`set local session_replication_role = replica;
        update domain_jobs set body = '{"stage":"canceled"}'; update round_operations set stage = 'failed'; update round_effects set state = 'completed';
        update billing_operations set state = 'completed'; update billing_subscriptions set state = 'canceled'; update tool_changes set state = 'cancelled';
        update domain_cash_review_decisions set review_id = (select id from domain_cash_reviews r where r.organization_id = domain_cash_review_decisions.organization_id);
        update domain_evidence_reviews set reviewer_ids = (select array[actor_id] from domain_evidence_review_decisions d where d.organization_id = domain_evidence_reviews.organization_id);
        update domain_evidence_review_decisions set decision = 'approve';
        update governance_events set kind = 'decision.recorded', review_id = (select id from governance_reviews r where r.organization_id = governance_events.organization_id);
        update domain_model_use_release_outcomes set release_id = (select id from domain_model_use_releases r where r.organization_id = domain_model_use_release_outcomes.organization_id);
        update domain_holdout_events set event = 'retired';
        update domain_approved_run_outcomes set run_id = (select id from domain_approved_runs r where r.organization_id = domain_approved_run_outcomes.organization_id);
        update domain_dataset_upload_records set kind = 'withdrawn'; update budget_reservations set status = 'released'; update privacy_releases set state = 'cancelled';
        update domain_project_grants set revoked_at = now(); update domain_dataset_provider_grants set expires_at = now() - interval '1 second';
        update transport_dispatch_grants set expires_at = now() - interval '1 second'; update browser_sessions set revoked_at = now();
        update verifier_revocations set admission_id = (select id from verifier_admissions a where a.organization_id = verifier_revocations.organization_id)`);
    });
    expect((await leave()).manifest.openAtCutoff).toEqual([{ item: "member", table: "memberships", ids: [id(1, 3)] }]);
  });

  // Uses the rows of the test above, whose dataset terms cannot be read.
  it("holds back every record that can repeat a figure whose data may not leave", async () => {
    const quoting = [["domain_report_records", "record"], ["domain_funding_records", "record"], ["domain_funding_gaps", "result"]] as const;
    await sql.begin(async tx => {
      await tx`set local session_replication_role = replica`;
      await tx`update domain_run_manifests set project_id = 'held', manifest = '{"body":{"datasets":[{"datasetId":"private"}]}}'`;
      for (const [table] of quoting) await tx`update ${tx(table)} set project_id = 'held'`;
    });
    const { folder, manifest } = await leave(), text = everything(folder);
    for (const [table, column] of quoting) {
      expect(manifest.withheldValues).toContainEqual(expect.objectContaining({ table, column, reason: "The current terms of dataset private do not permit it, or its file was withdrawn." }));
      expect(text).not.toContain(`ORG1:${table}.${column}"`);
    }
  });

  it("hands over an uploaded file once its terms permit the raw records", async () => {
    const terms = { schemaVersion: "gefi.domain.v1", id: "open-1", datasetId: "open", scope: { tenantId: LEAVING, projectId: "open" }, providerId: "fixture", version: 1, validFrom: "2000-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z",
      retentionUntil: "2099-01-01T00:00:00Z", revoked: false, permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact", "raw_records"], existingArtifactAction: "quarantine" };
    await sql.begin(async tx => {
      await tx`set local session_replication_role = replica`;
      await tx`update domain_dataset_policies set project_id = 'open', policy = ${JSON.stringify(terms)}::text::jsonb where organization_id = ${LEAVING}`;
      await tx`update domain_dataset_upload_records set kind = 'grant', project_id = 'open', record = '{"datasetId":"open"}' where organization_id = ${LEAVING}`;
    });
    const { folder, manifest } = await leave();
    expect(manifest.withheldValues.filter(value => value.table.startsWith("domain_dataset_upload"))).toEqual([]);
    expect(everything(folder)).toContain(HEX);
  });
});
