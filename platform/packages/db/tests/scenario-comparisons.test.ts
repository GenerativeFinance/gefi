// #2310: a saved scenario comparison, interrupted and resumed with real Python runs, as the restricted application role.
// The URL must name a superuser on a disposable *_test database. scripts/test-venture-round-pack.sh starts it.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime";
import { createApp } from "../../../apps/api/src/index";
import { valuationOptionsFromEnvironment, type ValuationProducer } from "../../../apps/api/src/valuation-producer";
import type { MemoryStore } from "../src/index";
import { postgresRepository, type Repository } from "../src/repository";
import { DATABASE_ROLES } from "../src/row-level-security";
import frozen from "./fixtures/venture-round-pack.json" with { type: "json" };

const url = process.env.TEST_SCENARIO_COMPARISONS_DATABASE_URL, root = fileURLToPath(new URL("../../../", import.meta.url));
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const ORG = randomUUID(), OTHER = randomUUID(), MODEL = randomUUID(), VERSION = "startup-1_0_0";
const people = { owner: randomUUID(), second: randomUUID(), reader: randomUUID(), outsider: randomUUID() };
const SUBJECTS = { owner: "github|23101", second: "github|23102", reader: "github|23103", outsider: "github|23104" };
type Person = keyof typeof people;
const input = JSON.parse(readFileSync(`${root}${frozen["GF-M31"].input}`, "utf8")).cases?.find((one: { id: string }) => one.id === frozen["GF-M31"].case)?.input
  ?? JSON.parse(readFileSync(`${root}${frozen["GF-M31"].input}`, "utf8")).input;

describe.skipIf(!url)("saved scenario comparisons", () => {
  const admin = postgres(url!, { max: 2, onnotice: () => {} });
  let repository: Repository, app: ReturnType<typeof createApp>, producers: Map<string, ValuationProducer>, projectId: string, calls = 0;
  /** The next settlement is lost: the run is stored and the comparison never hears of it. */
  let loseSettlement = false;
  /** Runs once, after the model answered and before its run is stored. */
  let duringRun: (() => Promise<unknown>) | null = null;
  const restart = async () => {
    await repository?.close();
    // The server listens on a socket only, so its address and the person come from the environment.
    vi.stubEnv("PGUSER", DATABASE_ROLES.application);
    const real = postgresRepository(url!); vi.unstubAllEnvs();
    repository = { ...real, transaction: ((org: string, work: (state: MemoryStore) => Promise<unknown>, ...rest: []) => real.transaction(org, async state => {
      const before = state.scenarioComparisonRecords.length, result = await work(state);
      if (loseSettlement && state.scenarioComparisonRecords.slice(before).some(row => row.kind === "settled")) { loseSettlement = false; throw new Error("connection lost"); }
      return result;
    }, ...rest)) as Repository["transaction"] };
    const admission = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    app = createApp(repository, ORG, { mode: "authenticated", identityEnvironment: "dev", audience: "comparisons",
      verifyIdentity: async request => ({ active: true, credential_type: "user", claims: { iss: "https://github.com", sub: SUBJECTS[request.headers.get("authorization")!.slice("Bearer gho_".length) as Person],
        aud: "comparisons", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) },
    undefined, undefined, undefined, undefined, undefined, admission, undefined, producers);
  };
  const call = async (method: string, path: string, body?: unknown, person: Person = "owner", key: string = randomUUID()) => {
    const response = await app.request(path, { method, headers: { Authorization: `Bearer gho_${person}`, "Content-Type": "application/json", "Idempotency-Key": key }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  const at = (id = "", action = "") => `/v1/projects/${projectId}/scenario-comparisons${id && `/${id}`}${action && `/${action}`}`;
  const plan = (more: object = {}) => ({ name: "Plan for the board", versionId: VERSION, modelId: MODEL, modelVersion: 1, input, variants: [
    { name: "Higher price", changes: [{ path: "monthlyPriceMinor", value: "120" }] }, { name: "More churn", changes: [{ path: "churnPpm", value: 200000 }, { path: "periods.0.leads", value: 2 }] }], ...more });
  const resume = (id: string, revision = 1, more: object = {}, person: Person = "owner") => call("POST", at(id, "resumptions"), { revision, ...more }, person);
  const create = async (more: object = {}) => { const answer = await call("POST", at(), plan(more)); expect(answer.status, JSON.stringify(answer.body)).toBe(201); return answer.body; };
  const states = (body: { slots: { state: string }[] }) => body.slots.map(slot => slot.state);
  const runs = async () => Number((await admin`select count(*) from domain_experiment_results where project_id=${projectId}`)[0]!.count);
  const inOrganization = <T,>(org: string, work: (sql: postgres.TransactionSql) => Promise<T>) => admin.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("TEST_SCENARIO_COMPARISONS_DATABASE_URL must use a dedicated *_test database");
    const real = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_VENTURE_ROUND_PACK_PYTHON }))!;
    producers = new Map([...real].map(([id, one]) => [id, { ...one, produce: async (...args: Parameters<ValuationProducer["produce"]>) => { calls++; const answer = await one.produce(...args), once = duringRun; duringRun = null; await once?.(); return answer; } }]));
    await migrate(drizzle(admin), { migrationsFolder: `${root}packages/db/drizzle` });
    await admin`insert into organizations(id,name,slug) values (${ORG},'Comparisons','comparisons'),(${OTHER},'Other','other')`;
    for (const [name, id] of Object.entries(people)) {
      await admin`insert into users(id,email,display_name,identity_subject) values (${id},${`${name}@example.test`},${name},${SUBJECTS[name as Person]})`;
      await admin`insert into memberships(organization_id,user_id,role) values (${ORG},${id},${name === "owner" ? "owner" : "analyst"})`;
    }
    await admin.unsafe(readFileSync(`${root}packages/db/scripts/setup-database-roles.sql`, "utf8"));
    await restart();
    ({ projectId } = (await call("POST", "/v1/projects", { name: "Comparisons" })).body);
    await repository.transaction(ORG, async state => {
      const content = '{"fixture":"scenario-comparisons"}', sha = hash(content), artifact = randomUUID(), stamp = new Date();
      state.models.push({ id: MODEL, organizationId: ORG, projectId, name: "Comparison fixture", version: 1, status: "draft", contentHash: sha, createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: ORG, modelId: MODEL, modelVersion: 1, kind: "version_snapshot", content, sha256: sha, mediaType: "application/json", createdBy: people.owner, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: MODEL, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });
    const bundle = readFileSync(`${root}ci/fixtures/gfm-admission-GF-M31.json`);
    const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, { method: "POST", headers: { Authorization: "Bearer gho_owner", "X-Content-SHA256": hash(bundle), "Content-Type": "application/json" }, body: new Uint8Array(bundle) });
    const { resultId } = await adoption.json(), registry = `/v1/projects/${projectId}/model-registry/${VERSION}`;
    expect(adoption.status).toBe(201);
    expect((await call("POST", registry, { experimentResultId: resultId })).status).toBe(201);
    expect((await call("POST", `${registry}/activations`, { capability: "deterministic", experimentResultId: resultId, permittedUse: ["Compare fixtures"], limitations: ["Synthetic inputs"], reason: "Reference evidence" })).status).toBe(201);
    await inOrganization(ORG, async sql => { for (const [person, permissions] of [["second", ["models:read", "runs:read", "runs:write", "evidence:read"]], ["reader", ["models:read", "runs:read", "evidence:read"]]] as const)
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${ORG},${projectId},${people[person]},${[...permissions]})`; });
  }, 120_000);
  afterAll(async () => { vi.useRealTimers(); await repository?.close(); await admin.end(); });

  it("uses the restricted role", async () => {
    await expect(admin`select 1 from pg_stat_activity where usename=${DATABASE_ROLES.application}`).resolves.not.toHaveLength(0);
  });

  it("resumes after a restart from two pages with one stored run for each slot, and reopens without a calculation", async () => {
    const before = await runs(); calls = 0;
    const made = await create();
    expect(made).toMatchObject({ revision: 1, complete: false, mayResume: true, stale: null, datasets: [], slots: [{ id: "base", name: "Base", state: "pending", changes: [] }, { id: "s1" }, { id: "s2" }] });
    expect(calls).toBe(0);
    expect(states((await resume(made.id)).body)).toEqual(["completed", "pending", "pending"]);
    const two = (await resume(made.id)).body;
    expect(states(two)).toEqual(["completed", "completed", "pending"]);

    await restart();
    expect((await call("GET", at(made.id))).body).toEqual(two);
    const answers = await Promise.all([resume(made.id), resume(made.id)]);
    expect(answers.map(one => one.status).sort()).toEqual([200, 409]);
    expect(answers.find(one => one.status === 409)!.body).toEqual({ error: "comparison_running" });
    expect([calls, await runs() - before]).toEqual([3, 3]);

    const done = (await call("GET", at(made.id))).body;
    expect(done).toMatchObject({ complete: true, slots: [{ state: "completed", attempt: 1 }, { state: "completed", attempt: 1 }, { state: "completed", attempt: 1 }] });
    expect(new Set(done.slots.map((slot: { run: { runId: string } }) => slot.run.runId)).size).toBe(3);
    // Each pointer is a run of the ordinary history, which keeps its own address. The comparison holds no figure.
    const listed = (await call("GET", `/v1/projects/${projectId}/model-registry/${VERSION}/runs?modelId=${MODEL}`)).body.runs.map((one: { runId: string }) => one.runId);
    for (const slot of done.slots) expect(listed).toContain(slot.run.runId);
    expect(JSON.stringify(done)).not.toMatch(/runwayMonths|closingCash|"output"/);
    // Resuming a finished comparison and reading it again start nothing.
    expect((await resume(made.id)).body).toEqual(done);
    expect((await call("GET", at())).body.comparisons).toContainEqual(expect.objectContaining({ id: made.id, scenarios: 2, revision: 1 }));
    expect([calls, await runs() - before]).toEqual([3, 3]);
  }, 60_000);

  it("finds a run that was stored before the connection was lost, instead of calculating it again", async () => {
    const before = await runs(); calls = 0;
    const made = await create({ name: "Lost answer" });
    loseSettlement = true;
    expect((await resume(made.id)).status).toBe(503);
    expect([calls, await runs() - before]).toEqual([1, 1]);
    await restart();
    expect(states((await call("GET", at(made.id))).body)).toEqual(["running", "pending", "pending"]);
    expect(await resume(made.id)).toMatchObject({ status: 409, body: { error: "comparison_running" } });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
    try {
      expect((await call("GET", at(made.id))).body.slots[0]).toMatchObject({ state: "pending", reason: "comparison_interrupted" });
      expect(states((await resume(made.id)).body)).toEqual(["completed", "pending", "pending"]);
    } finally { vi.useRealTimers(); }
    expect([calls, await runs() - before]).toEqual([1, 1]);
  }, 60_000);

  it("keeps the runs of unchanged slots in a new revision and runs only the changed one", async () => {
    const made = await create({ name: "Revised" });
    for (let i = 0; i < 3; i++) await resume(made.id);
    const first = (await call("GET", at(made.id))).body, [higher, churn] = plan().variants; calls = 0;
    const next = plan({ name: "Revised", variants: [{ slotId: "s2", ...churn }, { slotId: "s1", name: higher!.name, changes: [{ path: "monthlyPriceMinor", value: "130" }] }, { name: "Late payers", changes: [{ path: "collectionDelayDays", value: 20 }] }] });
    const key = randomUUID(), revised = await call("POST", at(made.id, "revisions"), { expectedRevision: 1, plan: next }, "owner", key);
    expect(revised).toMatchObject({ status: 201, body: { revision: 2, slots: [{ id: "base", state: "completed" }, { id: "s2", state: "completed" }, { id: "s1", state: "pending" }, { id: "s3", state: "pending" }] } });
    expect(revised.body.slots[1].run).toEqual(first.slots[2].run);
    // The same request again gives the same revision. Another request with that key, or on the old revision, is refused.
    expect((await call("POST", at(made.id, "revisions"), { expectedRevision: 1, plan: next }, "owner", key)).body).toEqual(revised.body);
    expect(await call("POST", at(made.id, "revisions"), { expectedRevision: 1, plan: { ...next, name: "Other" } }, "owner", key)).toMatchObject({ status: 409, body: { error: "idempotency_conflict" } });
    expect(await call("POST", at(made.id, "revisions"), { expectedRevision: 1, plan: next })).toMatchObject({ status: 409, body: { error: "comparison_revision_changed" } });
    expect(await resume(made.id, 1)).toMatchObject({ status: 409, body: { error: "comparison_revision_changed" } });
    await resume(made.id, 2);
    expect((await resume(made.id, 2)).body).toMatchObject({ complete: true });
    expect(calls).toBe(2);
  }, 60_000);

  it("refuses a plan before anything runs", async () => {
    calls = 0;
    const count = async () => (await call("GET", at())).body.comparisons.length, before = await count(), one = (path: string, value: unknown) => ({ variants: [{ name: "One", changes: [{ path, value }] }] });
    for (const [more, status, error] of [
      [{ variants: [plan().variants[0], { ...plan().variants[1], name: "HIGHER price" }] }, 409, "comparison_names_repeated"],
      [{ variants: [{ ...plan().variants[0], name: "base" }] }, 409, "comparison_names_repeated"],
      [one("noSuchField", "1"), 409, "comparison_change_unknown"], [one("periods", "1"), 409, "comparison_change_unknown"], [one("__proto__.polluted", "1"), 409, "comparison_change_unknown"],
      [one("churnPpm", "100000"), 409, "comparison_change_unknown"], [one("churnPpm", input.churnPpm), 409, "comparison_changes_nothing"],
      [one("monthlyPriceMinor", "a lot"), 409, "comparison_input_refused"], [{ variants: [] }, 400, "invalid_comparison"],
      [{ variants: Array.from({ length: 5 }, (_, i) => ({ name: `S${i}`, changes: [{ path: "churnPpm", value: i }] })) }, 400, "invalid_comparison"],
      [{ variants: [{ slotId: "s9", ...plan().variants[0] }] }, 409, "comparison_slot_unknown"], [{ modelVersion: 2 }, 409, "comparison_model_revision_changed"],
      [{ modelId: randomUUID() }, 404, "not_found"], [{ versionId: "runway-1_0_0" }, 404, "not_found"], [{ result: { runwayMonths: 9 } }, 400, "invalid_comparison"],
    ] as const) expect(await call("POST", at(), plan(more)), JSON.stringify(more)).toMatchObject({ status, body: { error } });
    const key = randomUUID(), again = await call("POST", at(), plan({ name: "Once" }), "owner", key);
    expect((await call("POST", at(), plan({ name: "Once" }), "owner", key)).body).toEqual(again.body);
    expect((await call("POST", at(), plan({ name: "Twice" }), "owner", key)).body).toEqual({ error: "idempotency_conflict" });
    expect([await count(), calls]).toEqual([before + 1, 0]);
  }, 60_000);

  it("lets others with access read, only its maker resume, and nobody after the access ends", async () => {
    const made = await create({ name: "Shared" });
    await resume(made.id);
    expect((await call("GET", at(made.id), undefined, "reader")).body).toMatchObject({ id: made.id, mayResume: false });
    expect(await resume(made.id, 1, {}, "second")).toMatchObject({ status: 403, body: { error: "comparison_not_yours" } });
    expect((await resume(made.id, 1, {}, "reader")).status).toBeGreaterThanOrEqual(400);
    for (const path of [at(), at(made.id)]) expect([403, 404]).toContain((await call("GET", path, undefined, "outsider")).status);
    expect([403, 404]).toContain((await call("GET", `/v1/projects/other/scenario-comparisons/${made.id}`)).status);
    expect((await call("GET", at(randomUUID()))).status).toBe(404);
    // Access that ended between the table and a later read, or a later resume.
    await inOrganization(ORG, sql => sql`update domain_project_grants set revoked_at=now() where project_id=${projectId} and user_id=${people.reader}`);
    expect([403, 404]).toContain((await call("GET", at(made.id), undefined, "reader")).status);
  }, 60_000);

  it("attaches no result when the project is archived or the permission ends while a slot runs", async () => {
    const made = await create({ name: "Cut off" });
    await resume(made.id);
    const steps = async () => (await inOrganization(ORG, sql => sql`select kind from domain_scenario_comparison_records where comparison_id=${made.id} order by sequence`)).map(row => row.kind);
    for (const [end, restore] of [
      [(sql: postgres.TransactionSql) => sql`update domain_projects set archived_at=now() where id=${projectId}`, (sql: postgres.TransactionSql) => sql`update domain_projects set archived_at=null where id=${projectId}`],
      [(sql: postgres.TransactionSql) => sql`update domain_project_grants set revoked_at=now() where project_id=${projectId} and user_id=${people.owner}`, (sql: postgres.TransactionSql) => sql`update domain_project_grants set revoked_at=null where project_id=${projectId} and user_id=${people.owner}`],
    ] as const) {
      const before = await runs(), known = await steps();
      duringRun = () => inOrganization(ORG, end);
      expect([403, 404]).toContain((await resume(made.id)).status);
      for (const answer of [await call("GET", at(made.id)), await call("GET", at()), await resume(made.id)]) expect([403, 404]).toContain(answer.status);
      expect([await runs() - before, await steps()]).toEqual([0, [...known, "started"]]);
      await inOrganization(ORG, async sql => { await sql`set local session_replication_role = replica`; await restore(sql); });
      // The slot is open again, with nothing attached. The finished one keeps its run.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
      try { expect((await call("GET", at(made.id))).body.slots).toMatchObject([{ state: "completed" }, { state: "pending", run: null, reason: "comparison_interrupted" }, { state: "pending", run: null }]); } finally { vi.useRealTimers(); }
      // Let the claim of this attempt pass before the next one.
      await inOrganization(ORG, async sql => { await sql`set local session_replication_role = replica`; await sql`delete from domain_scenario_comparison_records where comparison_id=${made.id} and sequence>${known.length}`; });
    }
  }, 60_000);

  it("refuses another run's identity, a changed row and a step out of order in the database", async () => {
    const made = await create({ name: "Rules" });
    await resume(made.id); await resume(made.id);
    const rows = await inOrganization(ORG, sql => sql`select * from domain_scenario_comparison_records where comparison_id=${made.id} order by sequence`), last = rows.at(-1)!, second = rows.at(-1)!.record;
    expect(rows.map(row => row.kind)).toEqual(["definition", "started", "settled", "started", "settled"]);
    const add = (change: Record<string, unknown>) => inOrganization(ORG, sql => { const row = { ...last, id: randomUUID(), sequence: last.sequence + 1, previous_digest: last.record_digest, record_digest: "a".repeat(64), kind: "started", record: { operation: "b".repeat(64) }, ...change };
      return sql`insert into domain_scenario_comparison_records select * from jsonb_populate_record(null::domain_scenario_comparison_records, ${JSON.stringify(row)}::text::jsonb)`; });
    await expect(add({ kind: "settled", record: second })).rejects.toThrow("ends once");
    await expect(add({ kind: "stopped" })).rejects.toThrow("started before it ends");
    await expect(add({ sequence: last.sequence })).rejects.toThrow("follows the last one");
    await expect(add({ previous_digest: "c".repeat(64) })).rejects.toThrow("follows the last one");
    await expect(add({ actor_id: people.second })).rejects.toThrow("only the person who made");
    await expect(add({ actor_id: people.outsider })).rejects.toThrow("may not run models");
    await add({});
    await expect(add({ kind: "settled", sequence: last.sequence + 2, previous_digest: "a".repeat(64), record: { ...second, operation: "b".repeat(64), runId: "d".repeat(64) } })).rejects.toThrow("stored run of its project");
    // The added row has a false digest, so the comparison is no longer shown as one. The list says why and shows the others.
    expect(await call("GET", at(made.id))).toMatchObject({ status: 503, body: { error: "comparison_history_changed" } });
    expect((await call("GET", at())).body.comparisons).toContainEqual({ id: made.id, unavailable: "comparison_history_changed" });
    for (const work of [(sql: postgres.TransactionSql) => sql`update domain_scenario_comparison_records set record='{}'`, (sql: postgres.TransactionSql) => sql`delete from domain_scenario_comparison_records`])
      await expect(inOrganization(ORG, work)).rejects.toThrow("append-only");
  }, 60_000);

  it("keeps finished runs and refuses the rest after the model or the engine changed", async () => {
    const made = await create({ name: "Older model" });
    await resume(made.id); calls = 0;
    const producer = producers.get(VERSION)!;
    producers.set(VERSION, { ...producer, sourceDigest: "e".repeat(64) });
    expect((await call("GET", at(made.id))).body).toMatchObject({ stale: "comparison_engine_changed", mayResume: false, slots: [{ state: "completed" }, { state: "pending" }, { state: "pending" }] });
    expect(await resume(made.id)).toMatchObject({ status: 409, body: { error: "comparison_engine_changed" } });
    producers.set(VERSION, producer);
    await inOrganization(ORG, sql => sql`update models set version=2, content_hash=${"f".repeat(64)} where id=${MODEL}`);
    expect((await call("GET", at(made.id))).body).toMatchObject({ stale: "comparison_model_revision_changed", mayResume: false, slots: [{ state: "completed" }, { state: "pending" }, { state: "pending" }] });
    expect(await resume(made.id)).toMatchObject({ status: 409, body: { error: "comparison_model_revision_changed" } });
    expect(calls).toBe(0);
  }, 60_000);
});
