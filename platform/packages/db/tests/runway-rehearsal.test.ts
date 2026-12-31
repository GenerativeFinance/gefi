// #2266: rehearsed explanations of one stored GF-M38 run on PostgreSQL, through the application role without BYPASSRLS. The pinned
// engine calculates the run from synthetic input. No language model runs: the answers come from the shared fixture.
//   scripts/test-runway-rehearsal.sh runs this on two new databases, and once more on a restored copy with TEST_RUNWAY_REHEARSAL_PHASE=restored.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createAssistedRecords } from "../../../apps/api/src/generative/assisted-records.js";
import { rehearsalSources, rehearseRunway, type Rehearsal, type RehearsalEvent } from "../../../apps/api/src/generative/runway-rehearsal.js";
import { ASSISTANT_OPERATIONS, PROMPT_DIGEST } from "../../../apps/api/src/generative/inference-gate.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client.js";
import { registerOf, USE } from "./cash-model-use-fixture.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";
import { buildAssumptionVersions, fixture as assumptions, selectionTime } from "./fixtures/runway-assumption-versions.js";
import { activationsAs, definitionOf, hash, INSURER, LENDER, personId, principal, PROJECT, provision, scopeOf, testClock, type Person } from "./model-use-fixture.js";

const url = process.env.TEST_RUNWAY_REHEARSAL_DATABASE_URL, restored = process.env.TEST_RUNWAY_REHEARSAL_PHASE === "restored";
const root = fileURLToPath(new URL("../../../", import.meta.url)), text = (path: string) => readFileSync(root + path, "utf8");
type Trace = { request: string; answer: { claims: { kind: string; text: string; cites: object[] }[] }; digests: Record<string, string>; modelId: string };
type Case = { name: string; trace?: Record<string, unknown>; request?: Record<string, unknown>; fields?: Record<string, Record<string, unknown> | null>; status: string; reason: string };
const shared = JSON.parse(text("ci/intelligence/specialists/fixtures/runway-rehearsal-v1.json")) as {
  now: string; max_age_days: number; trace: Trace; expected: { statements: string[]; outcome: object; result_digest: string }; amounts: string[]; cases: Case[] };
const study = JSON.parse(text("services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json")) as { cases: { id: string; input: Parameters<typeof buildAssumptionVersions>[1] }[] };
const input = study.cases.find(row => row.id === assumptions.forecastInputCase)!.input;
const versionId = "runway-1_0_0", modelId = "22660000-0000-4000-8000-000000000001", OTHER = "second-project", scope = scopeOf(LENDER);
const base = `/v1/projects/${PROJECT}/model-registry/${versionId}`;
const all = ["models:read", "runs:read", "evidence:read", "datasets:read"];
const copy = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T;

/** The shared trace with one part changed. */
function changed({ trace = {}, request = {}, fields = {} }: Partial<Case>) {
  const next = Object.assign(copy(shared.trace) as unknown as Record<string, unknown>, { ...trace, digests: { ...shared.trace.digests, ...trace.digests as object } });
  const asked = Object.assign(JSON.parse(shared.trace.request) as Record<string, unknown> & { arguments: { fields: { name: string }[] } }, request);
  asked.arguments.fields = asked.arguments.fields.flatMap(row => fields[row.name] === null ? [] : [{ ...row, ...fields[row.name] }]);
  return trace.request === undefined ? { ...next, request: JSON.stringify(asked) } : next;
}

let admin: postgres.Sql, repository: Repository, app: ReturnType<typeof createApp>, register: ReturnType<typeof registerOf>, client: TenantClient;
const events: RehearsalEvent[] = [], opened: { close(): Promise<void> }[] = [];
const options = { gate: { operations: ASSISTANT_OPERATIONS, promptDigest: PROMPT_DIGEST }, synthetic: new Set([`${LENDER}/${PROJECT}`, `${LENDER}/${OTHER}`, `${INSURER}/${PROJECT}`]), now: () => new Date(shared.now), maxAgeDays: shared.max_age_days,
  record: (event: RehearsalEvent) => { events.push(event); } };
const rehearse = (raw: unknown = shared.trace, { person = "admin", organizationId = LENDER, projectId = PROJECT, through = client }: { person?: Person; organizationId?: string; projectId?: string; through?: TenantClient } = {}) =>
  rehearseRunway(through, principal(organizationId, person), projectId, raw, options);
const refusal = (reason: string) => ({ status: "refused", reason, statements: [], outcome: null, mappingDigest: null, evidenceDigest: null, manualPath: "available" });
/** Does `between` after the first reading of the evidence and before the second, as if the model were answering. */
const during = async (between: () => Promise<unknown>) => {
  let readings = 0;
  return rehearse(shared.trace, { through: { close: async () => {}, transaction: async (tenantId, work) => { if (++readings === 2) await between(); return client.transaction(tenantId, work); } } });
};

const records = (person: Person) => createAssistedRecords(client, principal(LENDER, person));
const sources = rehearsalSources(shared.trace, options), RECORD = "runway-note";
const paragraph = () => { const { text, cites } = shared.trace.answer.claims.find(claim => claim.kind === "prose")!; return { text, cites }; };
const reasonOf = async (work: Promise<unknown>) => { try { await work; return "ok"; } catch (error) { return (error as { reason?: string }).reason ?? String(error); } };
const shown = (purpose: "draft" | "release" = "release") => records("admin").export(PROJECT, RECORD, 1, purpose, sources);

const grant = (person: Person, permissions: string[]) => admin`update domain_project_grants set permissions = ${permissions} where organization_id = ${LENDER} and project_id = ${PROJECT} and user_id = ${personId(LENDER, person)}`;
const datasets = () => createProvisionedDatasetRepository(repository, principal(LENDER, "admin"), () => selectionTime, TEST_SOURCES);
const policy = async (version: number, revoked: boolean) => datasets().policy({ ...(await buildAssumptionVersions(scope, input)).policy, id: `runway-assumption-policy-${version}`, version, revoked });
const headers = { authorization: `Bearer gho_${principal(LENDER, "admin").subject.replace("github|", "")}`, "content-type": "application/json" };
const run = async (key: string, body: object = {}) => {
  const response = await app.request(`${base}/runs`, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify({ modelId, modelVersion: 1, input, proofRequired: false, ...body }) });
  return { status: response.status, body: await response.json() as { attempt: { runId: string } } };
};
const asking = (runId: string) => { const request = JSON.parse(shared.trace.request); request.arguments.run = runId; return changed({ trace: { request: JSON.stringify(request) } }); };

const start = async () => {
  admin = postgres(url!, { max: 2, onnotice: () => {} });
  if (!restored) {
    await migrate(drizzle(admin), { migrationsFolder: root + "packages/db/drizzle" });
    await admin.unsafe(text("packages/db/scripts/setup-database-roles.sql"));
    await provision(admin);
  }
  const appUrl = new URL(url!); appUrl.username = DATABASE_ROLES.application;
  repository = postgresRepository(appUrl.toString()); client = postgresTenantClient(appUrl.toString()); opened.push(repository, client);
  register = registerOf(repository, testClock());
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "runway-rehearsal", verifyIdentity: async request => {
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${request.headers.get("authorization")!.replace("Bearer gho_", "")}`, aud: "runway-rehearsal", iat, exp: iat + 60 } };
  } };
  const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RUNWAY_REHEARSAL_PYTHON });
  app = createApp(repository, LENDER, security, undefined, undefined, undefined, undefined, undefined, await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }), undefined, producers);
  if (restored) return;

  await grant("admin", [...all, "models:write", "models:activate", "runs:write", "evidence:write", "evidence:publish", "datasets:write"]);
  await grant("validator", [...all, "results:review"]);
  const id = personId(LENDER, "admin");
  await admin`insert into domain_projects(organization_id, id) values (${LENDER}, ${OTHER})`;
  await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${LENDER}, ${OTHER}, ${id}, ${all})`;
  await admin`update domain_project_grants set permissions = ${all} where organization_id = ${INSURER} and user_id = ${personId(INSURER, "admin")}`;
  await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${LENDER}, ${PROJECT}, ${id}, ${assumptions.providerId})`;
  const { dataset, policy: first, versions: [original] } = await buildAssumptionVersions(scope, input);
  await datasets().register(dataset); await datasets().policy(first); await datasets().snapshot(original.body, testSource());
  await repository.transaction(LENDER, async state => {
    const content = '{"fixture":"runway-rehearsal"}', sha256 = hash(content), artifactId = randomUUID(), createdAt = new Date();
    state.models.push({ id: modelId, organizationId: LENDER, projectId: PROJECT, name: "Synthetic runway", version: 1, status: "draft", contentHash: sha256, createdAt, updatedAt: createdAt });
    state.artifacts.push({ id: artifactId, organizationId: LENDER, modelId, modelVersion: 1, kind: "version_snapshot", content, sha256, mediaType: "application/json", createdBy: id, createdAt });
    state.modelVersions.push({ id: randomUUID(), modelId, version: 1, contentHash: sha256, artifactUri: `/v1/artifacts/${artifactId}`, createdAt });
  });
  const bundle = text("ci/fixtures/gfm-admission-GF-M38.json"), producer = producers!.get(versionId)!;
  const adoption = await app.request(`/v1/projects/${PROJECT}/model-evidence/admission-bundles`, { method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: bundle });
  expect(adoption.status, await adoption.clone().text()).toBe(201);
  const admitted = await adoption.json() as { resultId: string; version: { environmentDigest: string } };
  await createRegistryModelVersions(repository, principal(LENDER, "admin"), { resolveGrants: resolveProjectGrants, resolveDefinition: definitionOf, approveImplementation: () => false })
    .append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId, version: producer.tag, engine: producer.engine, configuration: producer.configuration,
      environment: { id: "runway-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" }, acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
  await activationsAs(repository, LENDER).activate(scope, versionId, "rehearsal-activation", { capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: [USE], limitations: [], reason: "Synthetic activation" });
  const stored = await run("rehearsed-run");
  expect(stored, JSON.stringify(stored.body)).toMatchObject({ status: 201, body: { attempt: { runId: JSON.parse(shared.trace.request).arguments.run } } });
};
const stop = async () => { await Promise.all(opened.map(one => one.close())); await admin?.end(); };

/** The answer, its figures and its digest are the committed ones, whatever database holds the run. */
const matches = (result: Rehearsal) => expect(result).toMatchObject({ status: "supported", reason: null, statements: shared.expected.statements, outcome: shared.expected.outcome,
  resultDigest: shared.expected.result_digest, rehearsal: true, review: "required", watermark: "DRAFT", manualPath: "available" });

describe.skipIf(!url || restored)("rehearsed runway explanations on PostgreSQL", () => {
  beforeAll(start, 120_000); afterAll(stop);

  it("runs as an application role that cannot bypass row-level security", async () => {
    const [row] = await client.transaction(LENDER, async sql => [...await sql<{ user: string; bypass: boolean; superuser: boolean }[]>`select current_user as user, rolbypassrls as bypass, rolsuper as superuser from pg_roles where rolname = current_user`]);
    expect(row).toEqual({ user: DATABASE_ROLES.application, bypass: false, superuser: false });
  });

  it("gives the committed answer and digest twice, also when the fields come in another order", async () => {
    const first = await rehearse(), again = await rehearse(), request = JSON.parse(shared.trace.request);
    request.arguments.fields.reverse();
    const reordered = await rehearse({ ...shared.trace, request: JSON.stringify(request) });
    for (const result of [first, again, reordered]) matches(result);
    expect(Object.values(first.timingsMs).every(value => value > 0)).toBe(true);
    console.log(JSON.stringify({ rehearsalTimingsMs: Object.fromEntries(Object.entries(again.timingsMs).map(([stage, value]) => [stage, Math.round(value * 10) / 10])) }));
  });

  it("refuses every changed trace with the reason of the shared case, and keeps the manual path", async () => {
    for (const one of shared.cases) {
      const result = await rehearse(changed(one));
      expect({ status: result.status, reason: result.reason, statements: result.statements, manualPath: result.manualPath }, one.name).toEqual({ status: one.status, reason: one.reason, statements: [], manualPath: "available" });
    }
    for (const raw of [null, "text", { ...shared.trace, authority: "admin" }]) expect(await rehearse(raw)).toMatchObject(refusal("trace_not_permitted"));
  }, 120_000);

  it("explains no withheld result, no run of another project or tenant, and no project outside the synthetic list", async () => {
    const failed = await run("stale-input", { input: { ...input, sourceObservedOn: "2025-01-01" } });
    expect(await rehearse(asking(failed.body.attempt.runId))).toMatchObject(refusal("result_withheld"));
    const unsourced = await run("unsourced-input", { input: { ...input, maxAgeDays: 29 } });
    expect(await rehearse(asking(unsourced.body.attempt.runId))).toMatchObject(refusal("source_not_recorded"));
    const request = JSON.parse(shared.trace.request);
    expect(await rehearse(shared.trace, { projectId: OTHER })).toMatchObject(refusal("record_not_available"));
    expect(await rehearse(changed({ trace: { request: JSON.stringify({ ...request, project: OTHER }) } }), { projectId: OTHER })).toMatchObject(refusal("record_not_available"));
    expect(await rehearse(shared.trace, { organizationId: INSURER })).toMatchObject(refusal("record_not_available"));
    for (const person of ["viewer", "developer"] as const) expect(await rehearse(shared.trace, { person })).toMatchObject(refusal("not_found"));
    expect(await rehearseRunway(client, principal(LENDER, "admin"), PROJECT, shared.trace, { ...options, synthetic: new Set() })).toMatchObject(refusal("project_not_synthetic"));
    expect(await rehearseRunway(client, principal(LENDER, "admin"), PROJECT, shared.trace, { ...options, now: () => new Date("2026-06-01T00:00:00Z") })).toMatchObject(refusal("evidence_stale"));
  }, 60_000);

  it("withholds the answer when access, the source or the version ends while the model is answering", async () => {
    const [{ permissions }] = await admin<{ permissions: string[] }[]>`select permissions from domain_project_grants where organization_id = ${LENDER} and project_id = ${PROJECT} and user_id = ${personId(LENDER, "admin")}`;
    for (const missing of all) {
      expect(await during(() => grant("admin", permissions!.filter(name => name !== missing))), missing).toMatchObject(refusal("not_found"));
      await grant("admin", permissions!);
    }
    expect(await during(() => policy(2, true))).toMatchObject(refusal("source_withdrawn"));
    await policy(3, false);
    const useId = await register.registerUse(versionId);
    await register.validate(useId);
    matches(await rehearse());
    expect(await during(() => register.suspend(useId))).toMatchObject(refusal("model_version_suspended"));
    await register.reinstate(useId);
    matches(await rehearse());
  }, 60_000);

  it("shows a stored explanation only while its evidence stands, and stores no figure", async () => {
    const origin = { kind: "model", modelId: shared.trace.modelId, promptDigest: shared.trace.digests.prompt };
    await records("admin").save(PROJECT, RECORD, 0, paragraph(), origin, sources);
    const { contentSha256 } = await records("validator").export(PROJECT, RECORD, 1, "draft", sources);
    expect(await reasonOf(records("admin").approve(PROJECT, RECORD, { revision: 1, contentSha256 }, sources))).toBe("not_found");
    await records("validator").approve(PROJECT, RECORD, { revision: 1, contentSha256 }, sources);
    const before = await shown();
    expect(before).toMatchObject({ text: shared.expected.statements.at(-1), watermark: null });

    const [{ permissions }] = await admin<{ permissions: string[] }[]>`select permissions from domain_project_grants where organization_id = ${LENDER} and project_id = ${PROJECT} and user_id = ${personId(LENDER, "admin")}`;
    const [{ id: useId }] = await admin<{ id: string }[]>`select id from domain_model_uses where organization_id = ${LENDER} order by created_at desc limit 1`;
    const losses: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ["not_found", () => grant("admin", permissions!.filter(name => name !== "runs:read")), () => grant("admin", permissions!)],
      ["source_withdrawn", () => policy(4, true), () => policy(5, false)],
      ["model_version_suspended", () => register.suspend(useId!), () => register.reinstate(useId!)],
    ];
    for (const [reason, lose, restore] of losses) {
      await lose();
      for (const purpose of ["draft", "release"] as const) expect(await reasonOf(shown(purpose)), `${reason} ${purpose}`).toBe(reason);
      expect(await reasonOf(records("admin").save(PROJECT, RECORD, 1, paragraph(), origin, sources)), reason).toBe(reason);
      await restore();
      expect((await shown()).text).toBe(before.text);
    }
    // History, the stored rows and the log hold identifiers and digests. No amount of the run is in any of them.
    const rows = await admin`select content::text as body from domain_assisted_revisions where record_id = ${RECORD} union all select row_to_json(e)::text from domain_assisted_events e where record_id = ${RECORD}`;
    const kept = JSON.stringify([await records("validator").history(PROJECT, RECORD), rows, events]);
    expect(events.length).toBeGreaterThan(20);
    for (const amount of shared.amounts) { expect(before.text + shared.expected.statements.join(), amount).toContain(amount); expect(kept, amount).not.toContain(amount); }
  }, 60_000);
});

describe.skipIf(!url || !restored)("rehearsed runway explanations on PostgreSQL in a restored copy", () => {
  beforeAll(start, 120_000); afterAll(stop);

  it("gives the same digest and the same stored text from a restored copy with its rows in another order", async () => {
    // The restore wrote the rows again; a rewrite in reverse order also changes how an unordered read returns them.
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`create temp table held on commit drop as select * from domain_dataset_snapshots`;
      await sql`delete from domain_dataset_snapshots`; await sql`insert into domain_dataset_snapshots select * from held order by id desc`;
      await sql`create temp table moves on commit drop as select * from domain_model_use_events`; await sql`delete from domain_model_use_events`; await sql`insert into domain_model_use_events select * from moves order by sequence desc`; });
    matches(await rehearse());
    expect(await shown()).toMatchObject({ text: shared.expected.statements.at(-1), watermark: null });
  });

  it("shows nothing once the source is corrected, the activation is revoked, or the result is withheld or damaged", async () => {
    const expected = async (reason: string) => { expect(await rehearse()).toMatchObject(refusal(reason)); expect(await reasonOf(shown())).toBe(reason); };
    const [terms] = await admin<{ policyDigest: string }[]>`select policy_digest as "policyDigest" from domain_dataset_policies where organization_id = ${LENDER} order by version desc limit 1`;
    await datasets().snapshot({ ...(await buildAssumptionVersions(scope, input)).versions[1].body, policyDigest: terms!.policyDigest }, testSource());
    await expected("source_corrected");
    const [active] = await admin<{ id: string }[]>`select id from domain_model_activations where organization_id = ${LENDER}`;
    await activationsAs(repository, LENDER).revoke(scope, versionId, active!.id, { reason: "Synthetic revocation" });
    await expected("model_activation_revoked");
    // The database refuses both changes itself. Here its guards are off, to see that the reader does not rely on them.
    const tamper = (change: (sql: postgres.TransactionSql) => Promise<unknown>) => admin.begin(async sql => { await sql`set local session_replication_role = replica`; await change(sql); });
    await tamper(sql => sql`update domain_experiment_results set result = jsonb_set(result, '{wire,status}', '"inconclusive"') where run_id = ${JSON.parse(shared.trace.request).arguments.run}`);
    await expected("result_withheld");
    await tamper(sql => sql`update domain_experiment_results set result = jsonb_set(result, '{wire,status}', '"passed"') where run_id = ${JSON.parse(shared.trace.request).arguments.run}`);
    await expected("model_activation_revoked");
    await admin`alter table artifacts drop constraint artifact_bytes_digest`;
    await tamper(sql => sql`update artifacts set content = replace(content, '"100000"', '"900000"') where kind <> 'version_snapshot' and model_id = ${modelId}`);
    await expected("record_damaged");
  });
});

// Collected with or without a database, so a run without one is not an empty file.
describe("rehearsed runway explanations", () => { 
  it("pins a synthetic trace", () => { expect(shared.trace.modelId).toMatch(/^synthetic\//); });
  it("is not connected to a route", () => {
    const users = readdirSync(root + "apps/api/src", { recursive: true, encoding: "utf8" }).filter(path => path.endsWith(".ts") && !path.endsWith(".test.ts") && /generative\/runway-rehearsal\.js|\.\/runway-rehearsal\.js/.test(text(`apps/api/src/${path}`)));
    expect(users).toEqual([]);
  });
});
