import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

// #113 criterion 4 (retry lineage for project runs): what the current schema allows before any API change.
// A valuation run id derives from (scope, subject, idempotency key), so a retry under a new key is a new run.
// `domain_attempt_parent` only accepts a parent in the same organization, project, manifest and run.
const url = process.env.TEST_RUN_LINEAGE_DATABASE_URL;
const org = randomUUID(), other = randomUUID();
let sql: ReturnType<typeof postgres>;
const M1 = "a".repeat(64), M2 = "b".repeat(64), MBETA = "c".repeat(64), MOTHER = "d".repeat(64);
// Payloads satisfy domain_manifest_payload and domain_attempt_payload, so only the lineage keys are under test.
const manifest = (o: string, project: string, id: string) =>
  sql`insert into domain_run_manifests(organization_id,project_id,id,manifest)
      values(${o},${project},${id},${JSON.stringify({ manifestId: id, body: { scope: { tenantId: o, projectId: project } } })}::jsonb)`;
const attempt = (o: string, project: string, manifestId: string, runId: string, local: string, parent: string | null) =>
  sql`insert into domain_run_attempts(organization_id,project_id,manifest_id,run_id,id,parent_attempt_id,attempt,created_at)
      values(${o},${project},${manifestId},${runId},${`${project}:${local}`},${parent === null ? null : `${project}:${parent}`},
             ${JSON.stringify({ id: local, manifestId, runId, parentAttemptId: parent })}::jsonb,now())`;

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
});
