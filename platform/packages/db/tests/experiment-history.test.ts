// #2313: the stored results of one experiment, over HTTP and as the restricted database role.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { scopedDomainId } from "../../../apps/api/src/domain-access.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRunManifestRepository, type RunManifestServices } from "../../../apps/api/src/run-manifests.js";
import { DOMAIN_VERSION, digest } from "../../schemas/src/domain/common.js";
import type { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";

const database = process.env.TEST_EXPERIMENT_HISTORY_URL;
const EXPERIMENT = "shared-experiment", HEX = "a".repeat(64);

describe.skipIf(!database)("experiment history against PostgreSQL", () => {
it("pages one experiment's results in a stable order, keeps projects apart and stops when access ends", async () => {
  const url = new URL(database!);
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_experiment_history_test") throw new Error("Use the dedicated loopback experiment history database");
  const org = randomUUID(), user = randomUUID(), subject = `github|${Number.parseInt(user.slice(0, 8), 16) + 1}`;
  const headers = { authorization: "Bearer gho_historyfixture" }, principal = { organizationId: org, subject };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "history-fixture",
    async verifyIdentity(request) {
      if (request.headers.get("authorization") !== headers.authorization) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "history-fixture", iat: now, exp: now + 60 } };
    } };
  const sql = postgres(url.href, { onnotice: () => {} });
  await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await sql.unsafe(readFileSync(new URL("../scripts/setup-database-roles.sql", import.meta.url), "utf8"));
  const password = randomUUID();
  await sql.unsafe(`alter role ${DATABASE_ROLES.application} password '${password}'`);
  const restricted = new URL(url.href);
  restricted.username = DATABASE_ROLES.application;
  restricted.password = password;
  const repository = postgresRepository(restricted.href);
  try {
    await sql`insert into organizations (id, name, slug) values (${org}, 'Synthetic history', ${org})`;
    await sql`insert into users (id, email, display_name, identity_subject) values (${user}, ${user + "@example.test"}, 'Fixture', ${subject})`;
    await sql`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
    const permissions = ["runs:read", "runs:write", "evidence:read", "evidence:write"];
    for (const project of ["first", "second"]) {
      await sql`insert into domain_projects (organization_id, id) values (${org}, ${project})`;
      await sql`insert into domain_project_grants (organization_id, project_id, user_id, permissions) values (${org}, ${project}, ${user}, ${permissions})`;
    }
    const services: RunManifestServices = { resolveGrants: resolveProjectGrants, checkBindings: () => true,
      readPermittedArtifact: () => { throw new Error("no_artifact_in_this_fixture"); } };
    const runs = createRunManifestRepository(repository, principal, services);
    const evidence = createExperimentEvidenceRepository(repository, principal, services);

    /** One version of the experiment in one project, and a way to build its results. */
    const plan = async (projectId: string, version: string, currency: string) => {
      const scope = { tenantId: org, projectId }, parameters = { currency, version }, id = `${projectId}-${version}`;
      const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: "model-fixture", modelVersionId: "fixture-1_0_0",
        sourceRevision: "b".repeat(40), sourceDigest: HEX, environmentDigest: HEX,
        engine: { id: "fixture", sha256: HEX, bytes: 1, mediaType: "text/plain" }, datasets: [], transforms: [], numericalSemanticsId: "fixture",
        parameters, policies: [HEX], ceilings: { cpuSeconds: 1, wallSeconds: 1, memoryBytes: 1, gpuCount: 0, artifactBytes: 1, spendingMicros: "0" },
        requestedAssurance: "none" });
      await runs.admit(manifest);
      const criteriaDigest = await evidence.registerPlan({ schemaVersion: DOMAIN_VERSION, id: EXPERIMENT, version, scope, manifestId: manifest.manifestId,
        criteria: [{ id: "error", metricId: "error", unit: currency, operator: "lte", threshold: 1, description: "Error at most 1." }],
        requiredArtifactRoles: ["report"], requiredSuite: false });
      const configurationDigest = await digest("configuration", parameters), at = "2026-12-29T01:00:00.000Z";
      return (name: string, status: "failed" | "inconclusive" | "blocked") => {
        const attempt = { id: `attempt-${id}-${name}`, runId: `run-${id}-${name}`, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: at };
        const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `result-${id}-${name}`, experimentId: EXPERIMENT, experimentVersion: version, scope,
          wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status, sourceRevision: "b".repeat(40), reason: `fixture_${status}` },
          attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: HEX, dataVersions: [], configurationDigest, criteriaDigest,
          metrics: status === "blocked" ? [] : [{ id: "error", value: status === "failed" ? 2 : null, unit: currency, denominator: 10, interval: null }],
          artifacts: [], suite: null, processExitCode: 0, startedAt: at, completedAt: at,
          states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic fixture."] };
        return { attempt, result };
      };
    };
    const store = async (row: ReturnType<Awaited<ReturnType<typeof plan>>>) => { await runs.attempt(row.attempt); await evidence.ingest(row.result); return row.result.id; };
    /** Rows with one shared storage time, which the clock cannot promise. */
    const storeTogether = (rows: ReturnType<Awaited<ReturnType<typeof plan>>>[], createdAt: Date) => repository.transaction(org, async state => {
      for (const { attempt, result } of rows) {
        const { projectId } = result.scope, attemptId = scopedDomainId(projectId, attempt.id);
        const common = { organizationId: org, projectId, manifestId: attempt.manifestId, runId: attempt.runId, createdAt };
        state.runAttempts.push({ ...common, id: attemptId, parentAttemptId: null, attempt });
        state.experimentResults.push({ ...common, id: scopedDomainId(projectId, result.id), planId: scopedDomainId(projectId, `${EXPERIMENT}:${result.experimentVersion}`), attemptId, result });
      }
    });

    const v1 = await plan("first", "v1", "EUR"), v2 = await plan("first", "v2", "USD"), foreign = await plan("second", "v1", "EUR");
    const old = await store(v1("a", "failed"));
    const together = ["e", "b", "d", "c"].map(name => v1(name, "inconclusive"));
    await storeTogether(together, new Date(Date.now() + 1_000));
    await storeTogether([v2("a", "blocked")], new Date(Date.now() + 2_000));
    const other = await store(foreign("a", "failed"));

    const app = createApp(repository, org, security);
    const get = async (project: string, query = "", id = EXPERIMENT) => {
      const response = await app.request(`/v1/projects/${project}/experiments/${id}${query}`, { headers });
      return { status: response.status, body: await response.json() as { error?: string; next?: string | null; results: ExperimentResult[] } };
    };
    const names = (answer: Awaited<ReturnType<typeof get>>) => answer.body.results.map(row => row.id);

    // Oldest first without a query, as before, and the same order on every read.
    const whole = await get("first");
    expect(whole.body).not.toHaveProperty("next");
    expect(names(whole)).toHaveLength(6);
    expect([names(whole)[0], names(whole)[5]]).toEqual([old, "result-first-v2-a"]);
    expect(names(await get("first"))).toEqual(names(whole));
    // Pages hold the same rows once each, newest first, also where four rows share one time.
    const paged: string[] = [];
    let next: string | null | undefined = null, pages = 0;
    do {
      const page = await get("first", `?limit=2${next ? `&after=${next}` : ""}`);
      expect(page.status).toBe(200);
      paged.push(...names(page));
      next = page.body.next;
      pages++;
    } while (next);
    expect(pages).toBe(3);
    expect(paged).toEqual([...names(whole)].reverse());
    // A result stored while somebody pages is on neither of the later pages.
    const start = await get("first", "?limit=2");
    await storeTogether([v2("late", "blocked")], new Date(Date.now() + 3_000));
    expect(names(await get("first", `?limit=100&after=${start.body.next}`))).toEqual(paged.slice(2));

    // Another project has the same experiment ID. Its rows and its cursor stay there.
    expect(names(await get("second"))).toEqual([other]);
    expect((await get("first", `?after=${other}`))).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect((await get("second", `?after=${old}`)).status).toBe(404);
    expect(await get("first", "?limit=20", "unknown-experiment")).toEqual({ status: 200, body: { results: [], next: null } });
    for (const query of ["?limit=0", "?limit=101", "?limit=x", "?after=", "?after=a%20b", "?project=second", "?limit="])
      expect(await get("first", query), query).toMatchObject({ status: 400, body: { error: "invalid_experiment_query" } });

    // evidence:read alone decides; publishing rights are not needed and nothing is left once it ends.
    await sql`update domain_project_grants set permissions = array['evidence:read'] where organization_id = ${org} and project_id = 'first'`;
    expect((await get("first", "?limit=2")).status).toBe(200);
    await sql`update domain_project_grants set permissions = array['runs:read'] where organization_id = ${org} and project_id = 'first'`;
    expect(await get("first", "?limit=2")).toEqual({ status: 404, body: { error: "not_found" } });
    await sql`update domain_project_grants set permissions = array['evidence:read'], revoked_at = now() where organization_id = ${org} and project_id = 'first'`;
    expect((await get("first", `?after=${old}`)).status).toBe(404);
    expect((await get("second")).status).toBe(200);
  } finally { await Promise.all([repository.close(), sql.end()]); }
}, 60_000);
});
