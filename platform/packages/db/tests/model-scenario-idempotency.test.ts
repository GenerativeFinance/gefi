import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { postgresRepository } from "../src/repository.js";

// #82 criterion 2: model and scenario creation commit once per Idempotency-Key,
// across concurrent API instances and a PostgreSQL restart. Writer and reader
// phases run in separate processes (scripts/test-model-scenario-idempotency.sh).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e0820000-0000-4000-8000-000000000001";
const owner = "e0820000-0000-4000-8000-000000000002";
const other = "e0820000-0000-4000-8000-000000000003";
const projectId = "idempotent-creation-fixture";
const ownerToken = "Bearer gho_idempotentOwner", otherToken = "Bearer gho_idempotentOther";
const subjects: Record<string, string> = { [ownerToken]: "github|8201", [otherToken]: "github|8202" };
const permissions = ["models:read", "models:write", "runs:read", "evidence:read"];
const database = process.env.TEST_IDEMPOTENCY_DATABASE_URL;
// Rows written before migration 0029, with no creation key: they must survive it unchanged.
const legacy = { model: "e0820000-0000-4000-8000-0000000000a1", scenario: "e0820000-0000-4000-8000-0000000000a2",
  budget: "e0820000-0000-4000-8000-0000000000a3" };
const addedColumns = ["idempotency_key", "input_hash", "created_by"];
const reader = process.env.TEST_IDEMPOTENCY_PHASE === "read";
const pinName = "pins the migration that makes creation keys unique";

function pinMigration() {
  const migration = readFileSync(join(root, "packages/db/drizzle/0029_model_scenario_idempotency.sql"), "utf8");
  expect(migration).toContain(`"model_creation_idempotency" ON "models" ("organization_id", "created_by", "idempotency_key") NULLS NOT DISTINCT`);
  expect(migration).toContain(`"scenario_creation_idempotency" ON "scenarios" ("model_id", "created_by", "idempotency_key") NULLS NOT DISTINCT`);
}

if (!database) {
  it(pinName, pinMigration);
} else {
  const fixture = async () => {
    const evidencePath = process.env.TEST_IDEMPOTENCY_EVIDENCE;
    if (!evidencePath) throw new Error("TEST_IDEMPOTENCY_EVIDENCE is required");
    const sql = postgres(database);
    // Two repositories are two API instances with their own connection pools.
    const repos = [postgresRepository(database), postgresRepository(database)];
    try {
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "idempotency-test",
        verifyIdentity: async req => {
          const subject = subjects[req.headers.get("authorization") ?? ""];
          return subject ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "idempotency-test",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } : { active: false };
        },
      };
      const apps = repos.map(repo => createApp(repo, org, security));
      const post = (app: number, path: string, body: unknown, key?: string, token = ownerToken) => apps[app]!.request(path, {
        method: "POST", body: JSON.stringify(body),
        headers: { Authorization: token, "Content-Type": "application/json", ...(key === undefined ? {} : { "Idempotency-Key": key }) } });
      const counts = async () => (await sql`select
        (select count(*)::int from models where organization_id=${org}) as models,
        (select count(*)::int from scenarios s join models m on m.id=s.model_id where m.organization_id=${org}) as scenarios,
        (select count(*)::int from privacy_budgets b join models m on m.id=b.model_id where m.organization_id=${org}) as budgets`)[0];
      // Each legacy row as stored, without the columns 0029 adds (those must be null).
      const legacyRows = async () => {
        const [row] = await sql`select
          (select to_jsonb(m) from models m where m.id=${legacy.model}) as model,
          (select to_jsonb(s) from scenarios s where s.id=${legacy.scenario}) as scenario,
          (select to_jsonb(b) from privacy_budgets b where b.id=${legacy.budget}) as budget`;
        for (const table of ["model", "scenario"] as const) {
          for (const column of addedColumns) {
            expect(row![table]).toHaveProperty(column, null);
            delete row![table][column];
          }
        }
        return row;
      };
      const modelBody = { organizationId: org, projectId, name: "Idempotent plan" };
      const scenarioBody = { name: "Base", description: "Synthetic base case" };

      if (!reader) {
        // Bring the database to 0028 and populate it before applying 0029.
        const migrations = join(root, "packages/db/drizzle");
        const journal = JSON.parse(readFileSync(join(migrations, "meta/_journal.json"), "utf8"));
        const at = journal.entries.findIndex((entry: { tag: string }) => entry.tag === "0029_model_scenario_idempotency");
        expect(at).toBeGreaterThan(0);
        const before0029 = mkdtempSync(join(tmpdir(), "gefi-pre-0029-"));
        try {
          mkdirSync(join(before0029, "meta"));
          for (const entry of journal.entries.slice(0, at)) copyFileSync(join(migrations, `${entry.tag}.sql`), join(before0029, `${entry.tag}.sql`));
          writeFileSync(join(before0029, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, at) }));
          await migrate(drizzle(sql), { migrationsFolder: before0029 });
        } finally {
          rmSync(before0029, { recursive: true, force: true });
        }
        expect(await sql`select 1 from information_schema.columns where table_name='models' and column_name='idempotency_key'`).toHaveLength(0);
        await sql`insert into organizations(id,name,slug) values (${org},'Idempotent creation','idempotent-creation')`;
        await sql`insert into users(id,email,display_name,identity_subject) values
          (${owner},'idem-owner@example.test','Owner',${subjects[ownerToken]}), (${other},'idem-other@example.test','Other',${subjects[otherToken]})`;
        await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${other},'analyst')`;
        await sql`insert into domain_projects(organization_id,id) values (${org},${projectId})`;
        await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
          (${org},${projectId},${owner},${permissions}), (${org},${projectId},${other},${permissions})`;
        await sql`insert into models(id,organization_id,project_id,name,version,status,content_hash)
          values (${legacy.model},${org},${projectId},'Legacy plan',3,'draft','sha256:legacy')`;
        await sql`insert into scenarios(id,model_id,name,description) values (${legacy.scenario},${legacy.model},'Legacy base','Before keys')`;
        await sql`insert into privacy_budgets(id,model_id,epsilon_total,epsilon_spent,delta,accountant_version)
          values (${legacy.budget},${legacy.model},4,0,0.00001,'legacy-accountant')`;
        const [preMigration] = await sql`select
          (select to_jsonb(m) from models m where m.id=${legacy.model}) as model,
          (select to_jsonb(s) from scenarios s where s.id=${legacy.scenario}) as scenario,
          (select to_jsonb(b) from privacy_budgets b where b.id=${legacy.budget}) as budget`;
        await migrate(drizzle(sql), { migrationsFolder: migrations });
        expect(await legacyRows()).toEqual(preMigration);
        expect((await (await apps[0]!.request(`/v1/models/${legacy.model}/privacy-budget`, { headers: { Authorization: ownerToken } })).json()))
          .toMatchObject({ modelId: legacy.model, epsilonTotal: 4, epsilonSpent: 0, accountantVersion: "legacy-accountant" });

        // The same keyed request on two instances at once commits one model and one privacy budget.
        const [a, b] = await Promise.all([post(0, "/v1/models", modelBody, "create-plan"), post(1, "/v1/models", modelBody, "create-plan")]);
        expect([a.status, b.status].sort()).toEqual([200, 201]);
        const [modelA, modelB] = [await a.json(), await b.json()];
        expect(modelB.id).toBe(modelA.id);
        expect(await counts()).toEqual({ models: 2, scenarios: 1, budgets: 2 });
        expect(await (await post(1, "/v1/models", { ...modelBody, name: "Changed" }, "create-plan")).json()).toEqual({ error: "idempotency_conflict" });
        // Keys belong to their creator: another member's identical key creates that member's own model.
        const theirs = await post(0, "/v1/models", modelBody, "create-plan", otherToken);
        expect(theirs.status).toBe(201);
        const theirModel = await theirs.json();
        expect(theirModel.id).not.toBe(modelA.id);

        const path = `/v1/models/${modelA.id}/scenarios`;
        const [s1, s2] = await Promise.all([post(0, path, scenarioBody, "create-base"), post(1, path, scenarioBody, "create-base")]);
        expect([s1.status, s2.status].sort()).toEqual([200, 201]);
        const [scenarioA, scenarioB] = [await s1.json(), await s2.json()];
        expect(scenarioB.id).toBe(scenarioA.id);
        expect((await post(0, path, { ...scenarioBody, description: "Changed" }, "create-base")).status).toBe(409);
        // Unkeyed creation is unchanged: each request is a new row.
        expect((await post(0, path, scenarioBody)).status).toBe(201);
        expect((await post(1, path, scenarioBody)).status).toBe(201);
        expect(await counts()).toEqual({ models: 3, scenarios: 4, budgets: 3 });
        // #82: a model commits, its scenario request fails, and the client retries both with the same keys. The retry
        // returns the committed model and creates the scenario once; the failed request reserved nothing.
        const stepModel = await post(0, "/v1/models", { ...modelBody, name: "Two-step plan" }, "two-step-plan");
        expect(stepModel.status).toBe(201);
        const stepModelId = (await stepModel.json()).id;
        const stepPath = `/v1/models/${stepModelId}/scenarios`;
        expect((await post(1, stepPath, { description: "No name" }, "two-step-base")).status).toBe(400);
        expect(await counts()).toEqual({ models: 4, scenarios: 4, budgets: 4 });
        const retriedModel = await post(1, "/v1/models", { ...modelBody, name: "Two-step plan" }, "two-step-plan");
        expect(retriedModel.status).toBe(200);
        expect((await retriedModel.json()).id).toBe(stepModelId);
        const stepScenario = await post(0, stepPath, scenarioBody, "two-step-base");
        expect(stepScenario.status).toBe(201);
        const retriedScenario = await post(1, stepPath, scenarioBody, "two-step-base");
        expect(retriedScenario.status).toBe(200);
        expect((await retriedScenario.json()).id).toBe((await stepScenario.json()).id);
        expect(await counts()).toEqual({ models: 4, scenarios: 5, budgets: 4 });
        // A legacy model takes keyed scenarios like any other.
        const legacyScenario = await post(1, `/v1/models/${legacy.model}/scenarios`, scenarioBody, "legacy-base");
        expect(legacyScenario.status).toBe(201);
        const legacyKeyed = await legacyScenario.json();

        // The database refuses a duplicate key even if a writer skipped the route's lookup.
        await expect(sql`insert into models(id,organization_id,project_id,name,idempotency_key,input_hash,created_by)
          values (gen_random_uuid(),${org},${projectId},'Duplicate','create-plan','x',${modelA.createdBy})`).rejects.toThrow("model_creation_idempotency");
        await expect(sql`insert into scenarios(id,model_id,name,idempotency_key,input_hash,created_by)
          values (gen_random_uuid(),${modelA.id},'Duplicate','create-base','x',${scenarioA.createdBy})`).rejects.toThrow("scenario_creation_idempotency");
        await expect(sql`insert into scenarios(id,model_id,name,idempotency_key) values (gen_random_uuid(),${modelA.id},'Half','half-key')`)
          .rejects.toThrow("scenario_idempotency_complete");
        const [{ started }] = await sql`select pg_postmaster_start_time()::text as started`;
        writeFileSync(evidencePath, JSON.stringify({ postmasterStartedAt: started, model: modelA, theirModel, scenario: scenarioA,
          legacyKeyed, legacyRows: await legacyRows() }));
        return;
      }

      // After the restart, a retried create returns the original rows and adds nothing.
      const prior = JSON.parse(readFileSync(evidencePath, "utf8"));
      const [{ started }] = await sql`select pg_postmaster_start_time()::text as started`;
      expect(started).not.toBe(prior.postmasterStartedAt);
      const before = await counts();
      const model = await post(1, "/v1/models", modelBody, "create-plan");
      expect(model.status).toBe(200);
      expect(await model.json()).toMatchObject({ id: prior.model.id, name: prior.model.name, projectId });
      expect((await (await post(0, "/v1/models", modelBody, "create-plan", otherToken)).json()).id).toBe(prior.theirModel.id);
      const scenario = await post(0, `/v1/models/${prior.model.id}/scenarios`, scenarioBody, "create-base");
      expect(scenario.status).toBe(200);
      expect(await scenario.json()).toMatchObject({ id: prior.scenario.id, name: "Base" });
      expect((await post(0, "/v1/models", { ...modelBody, name: "Changed" }, "create-plan")).status).toBe(409);
      const legacyRetry = await post(0, `/v1/models/${legacy.model}/scenarios`, scenarioBody, "legacy-base");
      expect(legacyRetry.status).toBe(200);
      expect((await legacyRetry.json()).id).toBe(prior.legacyKeyed.id);
      expect(await counts()).toEqual(before);
      // Unkeyed legacy rows are untouched by the restart and by keyed retries, and still served.
      expect(await legacyRows()).toEqual(prior.legacyRows);
      const listed = await (await apps[1]!.request("/v1/models", { headers: { Authorization: ownerToken } })).json();
      expect(listed.items.find((row: { id: string }) => row.id === legacy.model)).toMatchObject({ name: "Legacy plan", version: 3 });
      expect((await (await apps[1]!.request(`/v1/models/${legacy.model}/privacy-budget`, { headers: { Authorization: ownerToken } })).json()))
        .toMatchObject({ epsilonTotal: 4, epsilonSpent: 0 });
    } finally {
      await Promise.all([...repos.map(repo => repo.close()), sql.end()]);
    }
  };
  // #1216: both phases register the same three names and each passes in exactly one of them, as the registry's
  // restore-pair rule requires. The migration pin runs in the writer phase so registering the file keeps it.
  it.skipIf(reader)(pinName, pinMigration);
  it.skipIf(reader)("commits keyed model and scenario creation once across concurrent instances", fixture, 60_000);
  it.skipIf(!reader)("returns the original model and scenario for a retried key after a database restart", fixture, 60_000);
}
