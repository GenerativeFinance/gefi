import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

// #113 criterion 4 (retry lineage for project runs): what the current schema allows before any API change.
// A valuation run id derives from (scope, subject, idempotency key), so a retry under a new key is a new run.
// `domain_attempt_parent` only accepts a parent in the same organization, project, manifest and run.
// Maintainer decision (2026-12-10): a retry is a same-run child attempt (parentAttemptId), with no migration.
// Today only cash replays write such a child; the valuation and model-registry route (GF-M38 runway-1_0_0 included)
// still writes root attempts only. The cross-run candidates below are kept as a test-only comparison, not chosen.
const url = process.env.TEST_RUN_LINEAGE_DATABASE_URL;
const org = randomUUID(), other = randomUUID();
let sql: ReturnType<typeof postgres>;
const M1 = "a".repeat(64), M2 = "b".repeat(64), MBETA = "c".repeat(64), MOTHER = "d".repeat(64);
// Payloads satisfy domain_manifest_payload and domain_attempt_payload, so only the lineage keys are under test.
const manifest = (o: string, project: string, id: string) =>
  sql`insert into domain_run_manifests(organization_id,project_id,id,manifest)
      values(${o},${project},${id},${JSON.stringify({ manifestId: id, body: { scope: { tenantId: o, projectId: project } } })}::jsonb)`;
const attempt = (o: string, project: string, manifestId: string, runId: string, local: string, parent: string | null,
  extra: Record<string, unknown> = {}, at = new Date().toISOString()) =>
  sql`insert into domain_run_attempts(organization_id,project_id,manifest_id,run_id,id,parent_attempt_id,attempt,created_at)
      values(${o},${project},${manifestId},${runId},${`${project}:${local}`},${parent === null ? null : `${project}:${parent}`},
             ${JSON.stringify({ id: local, manifestId, runId, parentAttemptId: parent, ...extra })}::jsonb,${at})`;

describe.skipIf(!url)("run attempt lineage constraints against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { onnotice: () => {} });
    await sql.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
    await sql`insert into domain_projects(organization_id,id) values(${org},'alpha'),(${org},'beta'),(${other},'alpha')`;
    await manifest(org, "alpha", M1); await manifest(org, "alpha", M2); await manifest(org, "beta", MBETA); await manifest(other, "alpha", MOTHER);
    await attempt(org, "alpha", M1, "run-key-a", "attempt-a1", null);
  });
  afterAll(async () => { await sql?.end(); });

  it("links a retry attempt to its parent within the same run", async () => {
    await attempt(org, "alpha", M1, "run-key-a", "attempt-a2", "attempt-a1");
    const [row] = await sql`select parent_attempt_id as parent from domain_run_attempts where organization_id=${org} and id='alpha:attempt-a2'`;
    expect(row!.parent).toBe("alpha:attempt-a1");
  });

  it("accepts a same-run child after a failed root attempt", async () => {
    await attempt(org, "alpha", M1, "run-key-f", "attempt-f1", null, { status: "failed" });
    await attempt(org, "alpha", M1, "run-key-f", "attempt-f2", "attempt-f1", { status: "succeeded" });
    const rows = await sql`select id, parent_attempt_id as parent from domain_run_attempts
      where organization_id=${org} and run_id='run-key-f' order by id`;
    expect(rows.map(r => [r.id, r.parent])).toEqual([["alpha:attempt-f1", null], ["alpha:attempt-f2", "alpha:attempt-f1"]]);
  });

  it("allows only one root attempt per run", async () => {
    await expect(attempt(org, "alpha", M1, "run-key-a", "attempt-a3", null)).rejects.toMatchObject({ code: "23505" });
  });

  it.each([
    ["a new idempotency key (another run)", org, "alpha", M1, "run-key-b"],
    ["another manifest in the same project", org, "alpha", M2, "run-key-a"],
    ["another project", org, "beta", MBETA, "run-key-a"],
    ["another organization", other, "alpha", MOTHER, "run-key-a"],
  ])("refuses a parent from %s", async (_label, o, project, manifest, run) => {
    await expect(attempt(o, project, manifest, run, `attempt-${randomUUID()}`, "attempt-a1")).rejects.toMatchObject({ code: "23503" });
  });

  // Cross-key (cross-run) candidates, tested side by side for comparison only. Neither is a migration or an API change.
  describe("cross-run candidate (not chosen): retryOf kept only inside the attempt JSON (no migration)", () => {
    it("is accepted, but the database enforces nothing about the reference", async () => {
      await attempt(org, "alpha", M1, "run-key-b1", "b1", null, { retryOf: "alpha:attempt-a1" });
      // A dangling reference, and one naming another project's attempt, are stored just the same.
      await attempt(org, "alpha", M1, "run-key-b2", "b2", null, { retryOf: "alpha:no-such-attempt" });
      await attempt(org, "beta", MBETA, "run-key-b3", "b3", null, { retryOf: "alpha:attempt-a1" });
      const stored = await sql`select id, attempt->>'retryOf' as retry_of from domain_run_attempts where id in ('alpha:b2','beta:b3') order by id`;
      expect(stored.map(row => [row.id, row.retry_of])).toEqual([["alpha:b2", "alpha:no-such-attempt"], ["beta:b3", "alpha:attempt-a1"]]);
    });
  });

  describe("cross-run candidate (not chosen): a separate append-only lineage table (candidate DDL, applied to this disposable database only)", () => {
    const t0 = Date.UTC(2026, 11, 10, 0, 0, 0);
    const at = (s: number) => new Date(t0 + s * 1000).toISOString();
    const link = (o: string, project: string, child: string, parent: string) =>
      sql`insert into domain_run_retries(organization_id,project_id,attempt_id,retry_of_attempt_id) values(${o},${project},${child},${parent})`;
    beforeAll(async () => {
      const ddl = readFileSync(fileURLToPath(new URL("./fixtures/run-retry-lineage-candidate.sql", import.meta.url)), "utf8");
      for (const statement of ddl.split("--> statement-breakpoint")) await sql.unsafe(statement);
      await attempt(org, "alpha", M1, "run-a-1", "r1", null, {}, at(1));
      await attempt(org, "alpha", M1, "run-a-2", "r2", null, {}, at(2));
      await attempt(org, "alpha", M2, "run-a-3", "r3", null, {}, at(3));
      await attempt(org, "beta", MBETA, "run-b-1", "rb", null, {}, at(4));
      await attempt(org, "alpha", M1, "run-a-1", "r1-same-run", "r1", {}, at(5));
    });

    it("links a retry under a new key to the attempt it follows, including across manifests", async () => {
      await link(org, "alpha", "alpha:r2", "alpha:r1");
      await link(org, "alpha", "alpha:r3", "alpha:r2");
      const chain = await sql`with recursive up as (
          select attempt_id, retry_of_attempt_id, 1 as depth from domain_run_retries where organization_id=${org} and attempt_id='alpha:r3'
          union all select r.attempt_id, r.retry_of_attempt_id, up.depth+1 from domain_run_retries r join up on r.attempt_id = up.retry_of_attempt_id
            where r.organization_id=${org})
        select retry_of_attempt_id as parent from up order by depth`;
      expect(chain.map(row => row.parent)).toEqual(["alpha:r2", "alpha:r1"]);
    });

    it.each([
      ["a second predecessor for the same attempt", () => link(org, "alpha", "alpha:r3", "alpha:r1"), "23505"],
      ["a link to itself", () => link(org, "alpha", "alpha:r1", "alpha:r1"), "23514"],
      ["a dangling predecessor", () => link(org, "alpha", "alpha:r1", "alpha:nope"), "23503"],
      ["another project's attempt", () => link(org, "alpha", "beta:rb", "alpha:r1"), "23514"],
      ["another organization's attempt", () => link(other, "alpha", "alpha:r2", "alpha:r1"), "23503"],
      ["a retry inside the same run (that is parent_attempt_id's job)", () => link(org, "alpha", "alpha:r1-same-run", "alpha:r1"), "23514"],
      ["a predecessor that is not older", () => link(org, "alpha", "alpha:r1", "alpha:r3"), "23514"],
    ])("refuses %s", async (_label, insert, code) => {
      await expect(insert()).rejects.toMatchObject({ code });
    });

    it("is append-only", async () => {
      await expect(sql`update domain_run_retries set retry_of_attempt_id='alpha:r1' where attempt_id='alpha:r3'`).rejects.toMatchObject({ code: "55000" });
      await expect(sql`delete from domain_run_retries where attempt_id='alpha:r3'`).rejects.toMatchObject({ code: "55000" });
      expect((await sql`select count(*)::int as n from domain_run_retries`)[0]!.n).toBe(2);
    });
  });
});
