import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

// #113 criterion 4 (retry lineage for project runs): what the current schema allows before any API change.
// A valuation run id derives from (scope, subject, idempotency key), so a retry under a new key is a new run.
// `domain_attempt_parent` only accepts a parent in the same organization, project, manifest and run.
// Maintainer decision (2026-12-10): a retry is a same-run child attempt (parentAttemptId), with no migration.
// Today only cash replays write such a child; the valuation and model-registry route (GF-M38 runway-1_0_0 included)
// still writes root attempts only. The cross-run candidates below are kept as a test-only comparison, not chosen.
const url = process.env.TEST_RUN_LINEAGE_DATABASE_URL;
// Restore phase (scripts/test-persistence.sh): a pg_restore copy of the database the write phase left behind.
// Each test passes in exactly one phase, so ci/run.py pairs postgres-run-lineage with postgres-run-lineage-restore.
const restoreUrl = process.env.RESTORE_RUN_LINEAGE_DATABASE_URL;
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

describe.skipIf(!url || !!restoreUrl)("run attempt lineage constraints against PostgreSQL", () => {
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

  it("leaves no partial attempts after interrupted setup and the same identifiers then insert in order", async () => {
    // Setup interrupted after the root and its child were written: the transaction rolls back as a whole.
    await expect(sql.begin(async tx => {
      for (const [local, parent] of [["attempt-i1", null], ["attempt-i2", "attempt-i1"]] as const)
        await tx`insert into domain_run_attempts(organization_id,project_id,manifest_id,run_id,id,parent_attempt_id,attempt,created_at)
          values(${org},'alpha',${M1},'run-key-i',${`alpha:${local}`},${parent && `alpha:${parent}`},
                 ${JSON.stringify({ id: local, manifestId: M1, runId: "run-key-i", parentAttemptId: parent })}::jsonb,now())`;
      throw new Error("interrupted setup");
    })).rejects.toThrow("interrupted setup");
    expect(await sql`select id from domain_run_attempts where organization_id=${org} and run_id='run-key-i'`).toHaveLength(0);
    // Re-running the setup reuses the same identifiers: nothing half-written blocks the root or its retry.
    await attempt(org, "alpha", M1, "run-key-i", "attempt-i1", null);
    await attempt(org, "alpha", M1, "run-key-i", "attempt-i2", "attempt-i1");
    const rows = await sql`select id, parent_attempt_id as parent from domain_run_attempts
      where organization_id=${org} and run_id='run-key-i' order by created_at, id`;
    expect(rows.map(r => [r.id, r.parent])).toEqual([["alpha:attempt-i1", null], ["alpha:attempt-i2", "alpha:attempt-i1"]]);
  });

  it("stores no attempt without its retry field, so a pre-retry root reopens with an explicit null parent", async () => {
    // domain_attempt_payload (migration 0011, the table's own migration) requires the parentAttemptId key, so a row
    // lacking retry metadata cannot exist; a root written before any retry reads back as parentAttemptId: null.
    await expect(sql`insert into domain_run_attempts(organization_id,project_id,manifest_id,run_id,id,parent_attempt_id,attempt,created_at)
      values(${org},'alpha',${M1},'run-key-legacy','alpha:legacy',null,
             ${JSON.stringify({ id: "legacy", manifestId: M1, runId: "run-key-legacy" })}::jsonb,now())`).rejects.toMatchObject({ code: "23514" });
    const [root] = await sql`select attempt from domain_run_attempts where organization_id=${org} and id='alpha:attempt-a1'`;
    expect(root!.attempt).toMatchObject({ id: "attempt-a1", parentAttemptId: null });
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

// #113 on the product path: GF-M38 runway-1_0_0 through POST /runs, with the 2026-12-10 same-run decision unimplemented.
// An interruption before the single write transaction commits leaves nothing, so the same key recovers. Once an attempt
// is committed (even failed), the same key replays that attempt; a new key starts a new run whose root carries no parent.
const runwayPython = process.env.TEST_RUNWAY_PYTHON;
describe.skipIf(!url || !!restoreUrl || !runwayPython)("runway retry lifecycle through the valuation route against PostgreSQL", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
  const rorg = "e4381130-0000-4000-8000-000000000001", ruser = "e4381130-0000-4000-8000-000000000002";
  const rmodel = "e4381130-0000-4000-8000-000000000003", project = "runway-retry-fixture", versionId = "runway-1_0_0";
  const subject = "github|113113", token = "Bearer gho_runwayRetryFixture";
  const headers = { Authorization: token, "Content-Type": "application/json" };
  const base = `/v1/projects/${project}/model-registry/${versionId}`;
  const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
  const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json"), "utf8"));
  const worked = study.cases.find((entry: { id: string }) => entry.id === "collection-delay-15-days");
  const request = { modelId: rmodel, modelVersion: 1, input: worked.input, proofRequired: false };
  let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, app: ReturnType<typeof createApp>;
  let failing: ReturnType<typeof createApp>;
  const run = (target: ReturnType<typeof createApp>, key: string) => target.request(`${base}/runs`, {
    method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(request) });
  const rows = () => db`select a.run_id, a.id, a.parent_attempt_id as parent, r.result->'wire'->>'status' as status,
      (select count(*)::int from domain_run_outputs o where o.organization_id=a.organization_id and o.attempt_id=a.id) as receipts
    from domain_run_attempts a join domain_experiment_results r on r.organization_id=a.organization_id and r.attempt_id=a.id
    join domain_run_manifests m on m.organization_id=a.organization_id and m.id=a.manifest_id
    where a.organization_id=${rorg} and m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1'
    order by a.created_at, a.id`;

  beforeAll(async () => {
    db = postgres(url!, { onnotice: () => {} });
    repo = postgresRepository(url!);
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: runwayPython });
    const producer = producers!.get(versionId)!;
    // A producer that dies mid-run: executeValuation retains a failed attempt with no artifact.
    const interrupted = new Map(producers!);
    interrupted.set(versionId, { ...producer, async produce() { throw new Error("worker interrupted"); } });
    const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    const security: ApiSecurity = {
      mode: "authenticated", identityEnvironment: "dev", audience: "runway-retry-test",
      verifyIdentity: async req => req.headers.get("authorization") === token
        ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "runway-retry-test",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }
        : { active: false },
    };
    app = createApp(repo, rorg, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    failing = createApp(repo, rorg, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, interrupted);
    await db`insert into organizations(id,name,slug) values (${rorg},'Runway retry','runway-retry')`;
    await db`insert into users(id,email,display_name,identity_subject) values (${ruser},'runway-retry@example.test','Owner',${subject})`;
    await db`insert into memberships(organization_id,user_id,role) values (${rorg},${ruser},'owner')`;
    await db`insert into domain_projects(organization_id,id) values (${rorg},${project})`;
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${rorg},${project},${ruser},${permissions})`;
    await repo.transaction(rorg, async state => {
      const content = '{"fixture":"runway-retry"}', sha = hash(content), artifact = randomUUID(), stamp = new Date();
      state.models.push({ id: rmodel, organizationId: rorg, projectId: project, name: "Runway retry fixture", version: 1, status: "draft",
        contentHash: sha, createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: rorg, modelId: rmodel, modelVersion: 1, kind: "version_snapshot", content,
        sha256: sha, mediaType: "application/json", createdBy: ruser, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: rmodel, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });
    const bundle = readFileSync(join(root, "ci/fixtures/gfm-admission-GF-M38.json"));
    const adoption = await app.request(`/v1/projects/${project}/model-evidence/admission-bundles`, {
      method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle) });
    expect(adoption.status).toBe(201);
    const admitted = await adoption.json();
    const definitions = validateRegistry(catalogue);
    await createRegistryModelVersions(repo, { organizationId: rorg, subject }, {
      resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
    }).append({ tenantId: rorg, projectId: project }, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId,
      version: producer.tag, engine: producer.engine, configuration: producer.configuration,
      environment: { id: "runway-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
    const activation = await app.request(`${base}/activations`, {
      method: "POST", headers: { ...headers, "Idempotency-Key": "runway-retry-activation" },
      body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: ["Public reference fixture"],
        limitations: ["No forecast calibration"], reason: "Registered reference comparison" }) });
    expect(activation.status).toBe(201);
  }, 60_000);
  afterAll(async () => { await Promise.all([repo?.close(), db?.end()]); });

  it("keeps a committed failed attempt under its key, and a new key is a new run with no invented parent", async () => {
    const before = await rows();
    const failed = await run(failing, "interrupted-worker");
    expect(failed.status).toBe(201);
    const lost = await failed.json();
    expect(lost).toMatchObject({ replayed: false, receipt: null, attempt: { parentAttemptId: null },
      result: { wire: { status: "failed", reason: "valuation_producer_or_artifact_validation_failed" }, parentAttemptId: null } });
    // Retrying the same request with a healthy worker returns the retained failure: same run, same attempt id.
    const replay = await run(app, "interrupted-worker");
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ replayed: true, runId: lost.runId, attempt: lost.attempt, result: lost.result, receipt: null });
    // A new key is a new action: a new run id and a new root attempt. Nothing links it to the failed attempt.
    const next = await run(app, "after-interrupted-worker");
    expect(next.status).toBe(201);
    const fresh = await next.json();
    expect(fresh).toMatchObject({ replayed: false, attempt: { parentAttemptId: null }, result: { wire: { status: "passed" }, parentAttemptId: null } });
    expect(fresh.runId).not.toBe(lost.runId);
    expect(fresh.attempt.id).not.toBe(lost.attempt.id);
    expect(await rows()).toEqual([...before,
      { run_id: lost.runId, id: `${project}:${lost.attempt.id}`, parent: null, status: "failed", receipts: 0 },
      { run_id: fresh.runId, id: `${project}:${fresh.attempt.id}`, parent: null, status: "passed", receipts: 1 }]);

  }, 60_000);
});

describe.skipIf(!restoreUrl)("restored run attempt lineage against PostgreSQL", () => {
  let restored: ReturnType<typeof postgres>;
  beforeAll(async () => {
    if (!new URL(restoreUrl!).pathname.endsWith("_restored_test")) throw new Error("dedicated *_restored_test database required");
    restored = postgres(restoreUrl!, { onnotice: () => {} });
  });
  afterAll(async () => { await restored?.end(); });

  // Text first: on a fresh connection postgres.js would otherwise send the JSON string as a jsonb string, not an object.
  it("keeps the written lineage and still enforces it after pg_dump/pg_restore", async () => {
    const [{ id: o }] = await restored`select id from organizations where slug='fixture'`;
    const chains = await restored`select run_id, id, parent_attempt_id as parent from domain_run_attempts
      where organization_id=${o} and run_id in ('run-key-a','run-key-f','run-key-i') order by run_id, created_at, id`;
    expect(chains.map(r => [r.run_id, r.id, r.parent])).toEqual([
      ["run-key-a", "alpha:attempt-a1", null], ["run-key-a", "alpha:attempt-a2", "alpha:attempt-a1"],
      ["run-key-f", "alpha:attempt-f1", null], ["run-key-f", "alpha:attempt-f2", "alpha:attempt-f1"],
      ["run-key-i", "alpha:attempt-i1", null], ["run-key-i", "alpha:attempt-i2", "alpha:attempt-i1"]]);
    const insert = (run: string, local: string, parent: string | null, extra: Record<string, unknown> = {}) =>
      restored`insert into domain_run_attempts(organization_id,project_id,manifest_id,run_id,id,parent_attempt_id,attempt,created_at)
        values(${o},'alpha',${M1},${run},${`alpha:${local}`},${parent && `alpha:${parent}`},
               ${JSON.stringify({ id: local, manifestId: M1, runId: run, parentAttemptId: parent, ...extra })}::text::jsonb,now())`;
    // The restored constraints are the same: one root per run, same-run parents only, retry field required.
    await expect(insert("run-key-a", "restored-root", null)).rejects.toMatchObject({ code: "23505" });
    await expect(insert("run-key-new", "restored-cross", "attempt-a1")).rejects.toMatchObject({ code: "23503" });
    await expect(restored`insert into domain_run_attempts(organization_id,project_id,manifest_id,run_id,id,parent_attempt_id,attempt,created_at)
      values(${o},'alpha',${M1},'run-key-r','alpha:no-field',null,${JSON.stringify({ id: "no-field", manifestId: M1, runId: "run-key-r" })}::text::jsonb,now())`)
      .rejects.toMatchObject({ code: "23514" });
    // A same-run retry continues the restored chain.
    await insert("run-key-a", "attempt-a3", "attempt-a2");
    expect((await restored`select parent_attempt_id as parent from domain_run_attempts where organization_id=${o} and id='alpha:attempt-a3'`)[0]!.parent)
      .toBe("alpha:attempt-a2");
  });
});
