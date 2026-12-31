// #2307: a page of the valuation history, read without the organisation's whole state. Every page is compared with the reader
// that loads everything. Both run through the API as the restricted application role. The URL must name a superuser on a
// disposable *_test database. TEST_VALUATION_HISTORY_ROWS=100000 measures a larger history.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../../apps/api/src/index";
import { CONTRACT_VERSION } from "../../schemas/src/index";
import { ExperimentResult } from "../../schemas/src/domain/evidence";
import { buildManifestV2, MANIFEST_V2 } from "../../schemas/src/domain/manifests";
import { postgresRepository, type Repository } from "../src/repository";
import { DATABASE_ROLES } from "../src/row-level-security";

const url = process.env.TEST_VALUATION_HISTORY_DATABASE_URL, bulk = Number(process.env.TEST_VALUATION_HISTORY_ROWS ?? 1_000);
const ORG = randomUUID(), OTHER = randomUUID(), MODEL = randomUUID(), PLAIN = randomUUID(), SECOND_MODEL = randomUUID(), FOREIGN_MODEL = randomUUID(), BULK = randomUUID();
const SCENARIO = randomUUID(), FOREIGN_SCENARIO = randomUUID();
const people = { analyst: randomUUID(), reader: randomUUID(), outsider: randomUUID() }, VERSION = "real-options-1_0_0", SNAPSHOT = "d".repeat(64);
const SUBJECTS = { analyst: "github|7101", reader: "github|7102", outsider: "github|7103", nobody: "github|7104" }, EVERYTHING = ["models:read", "runs:read", "evidence:read"], hex = (text: string) => Buffer.from(text).toString("hex").padEnd(64, "0").slice(0, 64);

describe.skipIf(!url)("one page of the valuation history, as the restricted application role", () => {
  let admin: postgres.Sql, repository: Repository, whole: Repository, proxy: Server;
  // What the application sends to and gets from PostgreSQL, counted on the wire.
  const wire = { queries: 0, rows: 0, bytes: 0 };
  const count = (types: string, counter: "queries" | "rows", startup: boolean) => { let rest = Buffer.alloc(0), first = startup; return (chunk: Buffer) => {
    rest = Buffer.concat([rest, chunk]);
    while (rest.length >= 5) { const head = first ? 0 : 1, length = rest.readInt32BE(head) + head; if (rest.length < length) return;
      if (!first && types.includes(String.fromCharCode(rest[0]!))) wire[counter]++; first = false; rest = rest.subarray(length); }
  }; };
  const spent = async <T,>(work: () => Promise<T>) => { const before = { ...wire }, value = await work(); return { value, queries: wire.queries - before.queries, rows: wire.rows - before.rows, bytes: wire.bytes - before.bytes }; };

  const app = (repo: Repository) => createApp(repo, ORG, { mode: "authenticated", identityEnvironment: "dev", audience: "history",
    verifyIdentity: async request => ({ active: true, credential_type: "user", claims: { iss: "https://github.com", sub: SUBJECTS[request.headers.get("authorization")!.slice("Bearer gho_".length) as keyof typeof SUBJECTS],
      aud: "history", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) });
  let narrow: ReturnType<typeof app>, old: ReturnType<typeof app>;
  const path = (model: string, more = "", project = "main", version = VERSION) => `/v1/projects/${project}/model-registry/${version}/runs?modelId=${model}${more}`;
  const get = async (from: typeof narrow, at: string, person = "analyst") => { const response = await from.request(at, { headers: { Authorization: `Bearer gho_${person}` } }); return { status: response.status, body: await response.json() }; };
  /** Both readers must give the same answer. */
  const same = async (at: string, person?: string) => { const answer = await get(narrow, at, person); expect(answer).toEqual(await get(old, at, person)); return answer; };
  const pages = async (at: string, limit: number, person?: string) => { const ids: string[] = []; let after = "", sizes: number[] = [];
    do { const { status, body } = await same(`${at}&limit=${limit}${after}`, person); expect(status).toBe(200); sizes.push(body.runs.length); ids.push(...body.runs.map((run: { runId: string }) => run.runId)); after = body.next ? `&after=${body.next}` : ""; } while (after);
    return { ids, sizes }; };

  const manifest = (change: { project?: string; org?: string; version?: string; model?: string; revision?: number; scenario?: string; execution?: string; nonce?: string | number }) => buildManifestV2({
    manifestVersion: MANIFEST_V2, schemaVersion: "gefi.domain.v1", scope: { tenantId: change.org ?? ORG, projectId: change.project ?? "main" }, modelDefinitionId: "model-real-options", modelVersionId: change.version ?? VERSION,
    sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64), engine: { id: "engine", sha256: "e".repeat(64), bytes: 1, mediaType: "application/json" }, datasets: [], transforms: [], numericalSemanticsId: VERSION,
    parameters: { execution: change.execution ?? "catalogue_valuation_v1", modelId: change.model ?? MODEL, modelVersion: change.revision ?? 2, modelSnapshotDigest: SNAPSHOT, nonce: change.nonce ?? 0,
      ...(change.scenario && { scenario: { scenarioId: change.scenario } }) },
    policies: ["f".repeat(64)], ceilings: { cpuSeconds: 1, memoryBytes: 1, wallSeconds: 1, artifactBytes: 1, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none",
    protocol: null, cutoff: null, split: null, randomness: { kind: "deterministic" }, dependencies: { kind: "stdlib_only", modules: [] },
    runtimeProfile: { interpreter: "python", executableSha256: "a".repeat(64), arch: "x64", platform: "linux", imageDigest: null }, inputs: [] }, { datedInputs: [] });
  type Stored = Awaited<ReturnType<typeof manifest>>;
  const as = <T,>(org: string, work: (sql: postgres.TransactionSql) => Promise<T>) => admin.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });
  const store = (sql: postgres.TransactionSql, one: Stored) => sql`insert into domain_run_manifests(id,organization_id,project_id,manifest) values (${one.manifestId},${one.body.scope.tenantId},${one.body.scope.projectId},${sql.json(one as never)}) on conflict do nothing`;
  const attempt = async (sql: postgres.TransactionSql, one: Stored, runId: string, at: string, parent: string | null = null) => {
    const id = randomUUID(), { tenantId, projectId } = one.body.scope, body = { id, runId, manifestId: one.manifestId, parentAttemptId: parent, createdAt: new Date(at).toISOString() };
    await sql`insert into domain_run_attempts(id,organization_id,project_id,manifest_id,run_id,parent_attempt_id,attempt,created_at)
      values (${`${projectId}:${id}`},${tenantId},${projectId},${one.manifestId},${runId},${parent && `${projectId}:${parent}`},${sql.json(body)},${at}::text::timestamptz)`;
    return id;
  };

  /** A stored result. The plan it names is left out, so its foreign key is not checked. */
  const result = async (one: Stored, runId: string, id: string, status: "blocked" | "failed") => { const { tenantId, projectId } = one.body.scope, at = "2026-12-01T10:00:00.000Z";
    const body = ExperimentResult.parse({ schemaVersion: "gefi.domain.v1", id: runId, experimentId: "history", experimentVersion: "1", scope: one.body.scope, wire: { schemaVersion: CONTRACT_VERSION, runId, status, reason: "synthetic", sourceRevision: one.body.sourceRevision },
      attemptId: id, parentAttemptId: null, manifestId: one.manifestId, environmentDigest: one.body.environmentDigest, dataVersions: [], configurationDigest: "a".repeat(64), criteriaDigest: "a".repeat(64), metrics: [], artifacts: [], suite: null, processExitCode: null,
      startedAt: at, completedAt: at, states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic."] });
    await as(tenantId, async sql => { await sql`set local session_replication_role = replica`;
      await sql`insert into domain_experiment_results(id,organization_id,project_id,manifest_id,plan_id,run_id,attempt_id,result) values (${`${projectId}:${runId}`},${tenantId},${projectId},${one.manifestId},${`${projectId}:history:1`},${runId},${`${projectId}:${id}`},${sql.json(body as never)})`; }); };

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("TEST_VALUATION_HISTORY_DATABASE_URL must use a dedicated *_test database");
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await admin.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(postgres(url!, { max: 1, onnotice: () => {}, idle_timeout: 1 })), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin`insert into organizations(id,name,slug) values (${ORG},'History','history'),(${OTHER},'Other','other')`;
    for (const [name, id] of Object.entries(people)) {
      await admin`insert into users(id,email,display_name,identity_subject) values (${id},${`${name}@example.test`},${name},${SUBJECTS[name as keyof typeof SUBJECTS]})`;
      await admin`insert into memberships(organization_id,user_id,role) values (${ORG},${id},'analyst')`;
    }
    for (const org of [ORG, OTHER]) await as(org, async sql => {
      for (const project of org === ORG ? ["main", "second"] : ["main"]) {
        await sql`insert into domain_projects(id,organization_id) values (${project},${org})`;
        for (const version of [VERSION, "liquidation-1_0_0"]) {
          const definition = "model-real-options", tag = version.replaceAll("_", "."), body = { id: version, definitionId: definition, version: tag };
          await sql`insert into domain_model_versions(id,organization_id,project_id,definition_id,version_tag,body) values (${`${project}:${version}`},${org},${project},${definition},${tag},${sql.json(body)})`;
        }
      }
    });
    await as(ORG, async sql => {
      for (const [id, project] of [[MODEL, "main"], [PLAIN, "main"], [SECOND_MODEL, "main"], [BULK, "main"], [FOREIGN_MODEL, "second"]] as const)
        await sql`insert into models(id,organization_id,project_id,name,version,content_hash) values (${id},${ORG},${project},${id},${id === PLAIN ? 1 : 2},${id === PLAIN ? null : SNAPSHOT})`;
      await sql`insert into scenarios(id,model_id,name) values (${SCENARIO},${MODEL},'Base'),(${FOREIGN_SCENARIO},${SECOND_MODEL},'Other')`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${ORG},'main',${people.analyst},${EVERYTHING}),(${ORG},'second',${people.analyst},${EVERYTHING}),(${ORG},'main',${people.reader},${["models:read", "runs:read"]})`;
    });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    const target = new URL(url!);
    proxy = createServer({ noDelay: true }, client => { const server = connect({ port: Number(target.port), host: target.hostname, noDelay: true });
      const sent = count("BQ", "queries", true), received = count("D", "rows", false);
      client.on("data", (chunk: Buffer) => { sent(chunk); server.write(chunk); }); server.on("data", (chunk: Buffer) => { wire.bytes += chunk.length; received(chunk); client.write(chunk); });
      for (const [from, to] of [[client, server], [server, client]] as const) { from.on("close", () => to.destroy()); from.on("error", () => to.destroy()); } });
    await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
    const role = new URL(url!); role.username = DATABASE_ROLES.application; role.password = ""; role.port = String((proxy.address() as AddressInfo).port); role.searchParams.set("sslmode", "disable");
    repository = postgresRepository(role.toString()); whole = { ...repository, readAs: undefined };
    narrow = app(repository); old = app(whole);
  }, 60_000);
  afterAll(async () => { await repository?.close(); proxy?.close(); await admin?.end(); });

  it("gives the same pages for 0, 1, 25 and 26 runs, with equal times and replays", async () => {
    expect((await same(path(MODEL))).body).toEqual({ modelId: MODEL, modelVersionId: VERSION, runs: [], next: null });
    const plain = await manifest({}), scenario = await manifest({ scenario: SCENARIO }), stale = await manifest({ revision: 1 });
    await as(ORG, async sql => { for (const one of [plain, scenario, stale]) await store(sql, one); });
    const stored: Parameters<typeof result>[] = [];
    const add = (n: number) => as(ORG, async sql => {
      // Four share each second, two of them in the same millisecond with different microseconds.
      const time = `2026-12-0${1 + n % 2} 10:00:${String(Math.floor(n / 4)).padStart(2, "0")}.${n % 4 === 3 ? "000900" : n % 4 === 2 ? "000100" : "000000"}+00`;
      const one = [plain, scenario, stale][n % 3]!, runId = hex(`run-${(n * 7) % 26}-`), id = await attempt(sql, one, runId, time);
      if (n % 3 === 0) stored.push([one, runId, id, n % 2 ? "failed" : "blocked"]);
      // A replay is newer than its run and must not appear.
      if (n % 5 === 0) await attempt(sql, one, runId, "2026-12-20 00:00:00+00", id);
    });
    await add(0); expect(await pages(path(MODEL), 25)).toMatchObject({ sizes: [1] });
    for (let n = 1; n < 25; n++) await add(n);
    expect(await pages(path(MODEL), 25)).toMatchObject({ sizes: [25] });
    await add(25); const all = await pages(path(MODEL), 25);
    expect(all.sizes).toEqual([25, 1]); expect(new Set(all.ids).size).toBe(26);
    for (const limit of [1, 2, 7, 26]) expect((await pages(path(MODEL), limit)).ids).toEqual(all.ids);
    expect((await pages(path(MODEL, `&scenarioId=${SCENARIO}`), 4)).ids).toHaveLength(9);
    expect((await pages(path(MODEL), 10, "reader")).ids).toEqual(all.ids);
    for (const one of stored) await result(...one);
    const statuses = async (person?: string) => new Set((await same(path(MODEL), person)).body.runs.map((run: { status: string | null }) => run.status));
    expect(await statuses()).toEqual(new Set(["blocked", "failed", null])); expect(await statuses("reader")).toEqual(new Set([null]));
    const { body } = await same(path(MODEL)); expect(new Set(body.runs.map((run: { revision: { status: string } }) => run.revision.status))).toEqual(new Set(["current", "stale"]));
  }, 60_000);

  it("lists no run of another model, version, execution, project or organisation, and accepts none as a cursor", async () => {
    const mine = (await pages(path(MODEL), 50)).ids, strangers = await Promise.all([manifest({ model: SECOND_MODEL }), manifest({ version: "liquidation-1_0_0" }), manifest({ execution: "cash" }),
      manifest({ project: "second" }), manifest({ org: OTHER })]);
    for (const [n, one] of strangers.entries()) await as(one.body.scope.tenantId, async sql => { await store(sql, one); await attempt(sql, one, hex(`stranger-${n}`), "2026-12-25 00:00:00+00"); });
    expect((await pages(path(MODEL), 50)).ids).toEqual(mine);
    for (let n = 0; n < strangers.length; n++) expect((await same(path(MODEL, `&after=${hex(`stranger-${n}`)}`))).status).toBe(404);
    expect((await same(path(MODEL, `&after=${"0".repeat(64)}`))).status).toBe(404);
    // A run of the model that the asked scenario does not have.
    const scenario = (await pages(path(MODEL, `&scenarioId=${SCENARIO}`), 50)).ids;
    expect((await same(path(MODEL, `&scenarioId=${SCENARIO}&after=${mine.find(id => !scenario.includes(id))!}`))).status).toBe(404);
  });

  it("refuses the same requests as before", async () => {
    for (const at of [path(randomUUID()), path(FOREIGN_MODEL), path(MODEL, "", "second"), path(MODEL, "", "absent"), path(MODEL, "", "main", "unknown-1_0_0"),
      path(MODEL, `&scenarioId=${FOREIGN_SCENARIO}`), path(MODEL, `&scenarioId=${randomUUID()}`)]) expect((await same(at)).status).toBe(404);
    expect((await same(path(FOREIGN_MODEL, "", "second"))).status).toBe(200);
    expect((await same(path(MODEL), "outsider")).status).toBe(404);
    expect((await same(path(MODEL), "nobody")).status).toBe(403);
    expect((await same(path(MODEL, "&limit=51"))).status).toBe(400);
    expect((await same(path(PLAIN))).body.runs).toEqual([]);
  });

  it("follows a change of rights and of the model between two pages", async () => {
    const first = await same(path(MODEL, "&limit=2")), next = path(MODEL, `&limit=2&after=${first.body.next}`);
    const change = (work: (sql: postgres.TransactionSql) => Promise<unknown>) => as(ORG, work);
    await change(sql => sql`update domain_project_grants set permissions = ${["models:read"]} where user_id = ${people.reader}`);
    expect((await same(next, "reader")).status).toBe(404);
    await change(sql => sql`update domain_project_grants set permissions = ${["models:read", "runs:read"]}, revoked_at = now() where user_id = ${people.reader}`);
    expect((await same(next, "reader")).status).toBe(404);
    await change(sql => sql`update memberships set removed_at = now(), role = 'removed' where user_id = ${people.reader}`);
    expect((await same(next, "reader")).status).toBe(403);
    await change(sql => sql`update models set version = 3, content_hash = ${"1".repeat(64)} where id = ${MODEL}`);
    expect((await same(next)).body.runs.map((run: { revision: { status: string } }) => run.revision.status)).toEqual(["stale", "stale"]);
    await change(sql => sql`update domain_projects set archived_at = now() where id = 'second'`);
    expect((await same(path(FOREIGN_MODEL, "", "second"))).status).toBe(404);
  });

  it("never lets a table that was not loaded look empty, and writes nothing", async () => {
    await expect(repository.readAs!(ORG, SUBJECTS.analyst, async state => state.runAttempts.length)).rejects.toThrow("state_not_loaded:runAttempts");
    expect(await repository.readAs!(ORG, SUBJECTS.analyst, async state => [state.users, state.memberships, state.projectGrants, state.organizations].map(rows => rows.length))).toEqual([1, 1, 2, 1]);
    expect(await repository.readAs!(ORG, SUBJECTS.nobody, async state => [state.users, state.memberships, state.projectGrants].map(rows => rows.length))).toEqual([0, 0, 0]);
    await expect(repository.readAs!(OTHER, SUBJECTS.analyst, async state => state.users.length)).resolves.toBe(0);
    await expect(repository.readAs!(null, SUBJECTS.analyst, async () => 1)).rejects.toThrow("tenant_required");
    await expect(repository.readAs!(randomUUID(), SUBJECTS.analyst, async () => 1)).rejects.toThrow("tenant_not_provisioned");
  });

  it("waits its turn like every other request, and a caller who leaves loses the place without a query", async () => {
    let started!: () => void, finish!: () => void;
    const busy = new Promise<void>(done => { started = done; }), held = new Promise<void>(done => { finish = done; });
    const work = repository.transaction(ORG, async () => { started(); await held; });
    await busy;
    const before = repository.queueCounts!(), sent = wire.queries, left = new AbortController();
    const asked = narrow.request(path(MODEL), { headers: { Authorization: "Bearer gho_analyst" }, signal: left.signal });
    await expect.poll(() => repository.queueCounts!().waiting).toBe(before.waiting + 1);
    left.abort();
    expect((await asked).status).not.toBe(200);
    expect(repository.queueCounts!()).toMatchObject({ waiting: before.waiting, left: before.left + 1, admitted: before.admitted });
    expect(wire.queries).toBe(sent);
    finish(); await work;
    expect((await get(narrow, path(MODEL))).status).toBe(200);
  });

  it("reads a fixed number of rows and queries, whatever the size of the history", async () => {
    const runs = 26 + 1, small = await spent(() => get(narrow, path(MODEL)));
    expect(small.rows).toBeLessThanOrEqual(2 * 6 + 1 + runs + 10);
    // Each run has its own manifest. Every fourth belongs to another model, and as many again to another organisation.
    const batch = 2_000, began = performance.now();
    for (let from = 0; from < bulk; from += batch) for (const org of [ORG, OTHER]) await as(org, async sql => {
      const rows = await Promise.all(Array.from({ length: Math.min(batch, bulk - from) }, async (_, n) => ({ n: from + n, one: await manifest({ org, model: (from + n) % 4 === 3 ? SECOND_MODEL : BULK, nonce: from + n + 1 }) })));
      await sql`insert into domain_run_manifests ${sql(rows.map(({ one }) => ({ id: one.manifestId, organization_id: org, project_id: "main", manifest: sql.json(one as never) })) as never)}`;
      await sql`insert into domain_run_attempts ${sql(rows.map(({ n, one }) => { const id = randomUUID(), at = new Date(Date.UTC(2026, 0, 1) + Math.floor(n / 3) * 1000).toISOString();
        return { id: `main:${id}`, organization_id: org, project_id: "main", manifest_id: one.manifestId, run_id: hex(`bulk-${n}-`), parent_attempt_id: null, attempt: sql.json({ id, runId: hex(`bulk-${n}-`), manifestId: one.manifestId, parentAttemptId: null, createdAt: at }), created_at: at }; }) as never)}`;
    });
    await admin.unsafe("analyze domain_run_attempts; analyze domain_run_manifests");
    const seeded = performance.now() - began, deep = Math.floor(bulk / 20) * 4, repeat = bulk > 1_000 ? 20 : 3, figures: object[] = [];
    for (const [name, at] of [["first", path(BULK)], ["deep", path(BULK, `&after=${hex(`bulk-${deep}-`)}`)]] as const) {
      const times: number[] = []; let last = await spent(() => get(narrow, at));
      for (let n = 0; n < repeat; n++) { const start = performance.now(); last = await spent(() => get(narrow, at)); times.push(performance.now() - start); }
      times.sort((a, b) => a - b);
      expect([last.value.status, last.value.body.runs.length]).toEqual([200, 25]);
      expect(last.queries).toBeLessThanOrEqual(small.queries + 1); expect(last.rows).toBeLessThanOrEqual(small.rows + 1);
      const { value: _, ...cost } = last; figures.push({ page: name, ...cost, p50Ms: Math.round(times[Math.floor(repeat / 2)]!), p95Ms: Math.round(times[Math.min(repeat - 1, Math.floor(repeat * 0.95))]!), peakHeapMb: Math.round(process.memoryUsage().heapUsed / 1e6) });
      if (bulk <= 1_000) await same(at);
    }
    if (bulk <= 1_000) expect((await pages(path(BULK), 50)).ids).toHaveLength(Math.ceil(bulk * 3 / 4));
    else { const start = performance.now(), before = await spent(() => get(old, path(BULK))); const { value, ...cost } = before; figures.push({ page: "old reader", status: value.status, ...cost, ms: Math.round(performance.now() - start), heapMb: Math.round(process.memoryUsage().heapUsed / 1e6) }); }
    console.log(JSON.stringify({ attemptsPerOrganisation: bulk, seededMs: Math.round(seeded), figures }));
  }, 900_000);

  // #2402: the first step of these routes only finds out who is asking. Their own transaction still reads what it needs.
  it("identifies the caller of a route with its own transactions without the organisation's whole state", async () => {
    for (const at of ["/v1/projects/main/model-registry", `/v1/projects/main/model-registry/${VERSION}`, "/v1/projects/main/jobs", "/v1/projects/second/model-registry", "/v1/projects/none/model-registry", "/v1/questions", "/v1/audit-exports"])
      for (const person of ["analyst", "reader", "outsider", "nobody"]) await same(at, person);
    const at = "/v1/questions", now = await spent(() => get(narrow, at)), before = await spent(() => get(old, at));
    expect([now.value.status, before.value.status]).toEqual([200, 200]);
    expect(now.rows).toBeLessThan(before.rows * 0.51); expect(now.bytes).toBeLessThan(before.bytes * 0.51);
    // Someone who is not a member is turned away after their own access rows. No other row is read for them.
    const stranger = await spent(() => get(narrow, at, "nobody"));
    expect(stranger.value).toEqual({ status: 403, body: { error: "membership_required" } });
    expect(stranger.rows).toBeLessThan(5);
    const { value: _now, ...after } = now, { value: _before, ...earlier } = before; console.log(JSON.stringify({ identify: { after, before: earlier } }));
  }, 120_000);

  it("refuses a page whose stored binding was changed, and only that page", async () => {
    const ids = (await pages(path(MODEL), 50)).ids, tamper = (runId: string, set: (sql: postgres.TransactionSql) => Promise<unknown>) => as(ORG, async sql => { await sql`set local session_replication_role = replica`; await set(sql); });
    const [last] = await admin`select manifest_id, id from domain_run_attempts where run_id = ${ids.at(-1)!} and parent_attempt_id is null`;
    // The digest no longer fits the manifest.
    await tamper(ids.at(-1)!, sql => sql`update domain_run_manifests set manifest = jsonb_set(manifest, '{body,parameters,nonce}', '99') where id = ${last!.manifest_id}`);
    const shared = await admin`select run_id from domain_run_attempts where manifest_id = ${last!.manifest_id} and parent_attempt_id is null`;
    expect(shared.length).toBeGreaterThan(1);
    expect(await same(path(MODEL))).toEqual({ status: 503, body: { error: "valuation_integrity_unavailable" } });
    // A manifest that is no longer one is left out by both readers, and the page is still full.
    await tamper(ids.at(-1)!, sql => sql`update domain_run_manifests set manifest = manifest #- '{body,engine}' where id = ${last!.manifest_id}`);
    const rest = await pages(path(MODEL), 3);
    expect(rest.ids).toEqual(ids.filter(id => !shared.some(row => row.run_id === id)));
    expect(rest.sizes.slice(0, -1).every(size => size === 3)).toBe(true);
  }, 120_000);
});
