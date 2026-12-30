// #1542: saved runs on approved model definitions, on PostgreSQL through the restricted application role. Synthetic data.
//   scripts/test-approved-runs.sh sets TEST_APPROVED_RUNS_DATABASE_URL and TEST_APPROVED_RUNS_RESTART.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { type ApprovedProducer, createApprovedRuns } from "../../../apps/api/src/approved-runs";
import { approvedSensitivityProducer } from "../../../apps/api/src/approved-sensitivity-producer";
import { type ApprovedRequest, createModelDefinitions } from "../../../apps/api/src/model-definition-versions";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client";

const url = process.env.TEST_APPROVED_RUNS_DATABASE_URL;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const A = "15430000-0000-4000-8000-00000000000a", B = "15430000-0000-4000-8000-00000000000b";
const user = (n: number) => `15430000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const AUTHOR = 1, REVIEWER = 2, ANALYST = 3, READER = 4, OTHER_TENANT = 5;
const venture = JSON.parse(readFileSync(at("../../../services/quant-engine/tests/approved-venture-request.json"), "utf8"));
const input = venture.request.input as Record<string, unknown>;
const changes = { exitMultiplePpm: [2_000_000], dilutionPpm: (input.dilutionRounds as unknown[]).length ? [(input.dilutionRounds as { dilutionPpm: number }[]).map(() => 100_000)] : [],
  exitDate: [input.exitDate], targetPpm: [(input.target as { valuePpm: number }).valuePpm] };

if (url) describe("saved runs on approved definitions", () => {
  let admin: postgres.Sql, clients: TenantClient[] = [], real: ApprovedProducer;
  const appUrl = () => { const target = new URL(url); target.username = "gefi_app"; return target.toString(); };
  const client = () => { const made = postgresTenantClient(appUrl()); clients.push(made); return made; };
  const who = (n: number) => ({ organizationId: n === OTHER_TENANT ? B : A, subject: `runs|${n}` });
  const definitions = (n: number) => createModelDefinitions(client(), who(n));
  const runs = (n = ANALYST, producer: ApprovedProducer = real) => createApprovedRuns(client(), who(n), producer);
  const open = () => { admin = postgres(url, { max: 2, onnotice: () => {} }); };
  const failure = async (work: Promise<unknown>) => { try { await work; return { code: "ok" }; } catch (error) { const { code, detail } = error as any; return { code: code ?? String(error), detail }; } };
  const code = async (work: Promise<unknown>) => (await failure(work)).code;
  const ask = (requestKey: string, definitionId: string, extra = {}) => ({ requestKey, definitionId, version: 1, input, changes, ...extra });
  const review = (definitionId: string, decision: "approved" | "withdrawn" | "rejected", version = 1) => definitions(REVIEWER).review("p1", definitionId, version, { decision, reason: "Synthetic decision" });
  const approved = async (definitionId: string) => {
    await definitions(AUTHOR).save("p1", definitionId, { body: venture.body, changeReason: "First", headVersion: null, derivedFrom: null });
    await review(definitionId, "approved");
  };
  const echo = (request: ApprovedRequest) => { const { schemaVersion: _, dependencyId: __, modelVersion, inputSha256, input: ___, ...definition } = request; return { modelVersion, inputSha256, definition }; };
  /** A producer that counts its starts and can be held open. */
  const counted = (work: (request: ApprovedRequest) => Promise<{ output: unknown } | { reason: string }> = async request => ({ output: echo(request) })) => {
    const seen: ApprovedRequest[] = [];
    return { seen, producer: { ...real, produce: async (request: ApprovedRequest) => { seen.push(request); return work(request); } } as ApprovedProducer };
  };
  const raw = postgresRaw(() => appUrl());
  const attempts = async (key: string) => Number((await admin`select count(*) as n from domain_approved_runs where request_key = ${key}`)[0]!.n);
  /** Until some session waits on an advisory lock, or the test times out. */
  const blocked = async () => { while (!(await admin`select 1 from pg_locks where locktype = 'advisory' and not granted`).length) await new Promise(done => setTimeout(done, 20)); };

  beforeAll(async () => {
    open();
    real = await approvedSensitivityProducer(execFileSync("python3", ["-c", "import os,sys;print(os.path.realpath(sys.executable))"], { encoding: "utf8" }).trim());
    await migrate(drizzle(admin), { migrationsFolder: at("../drizzle") });
    await admin.unsafe(readFileSync(at("../scripts/setup-database-roles.sql"), "utf8"));
    await admin`insert into organizations(id, name, slug) values (${A}, 'Synthetic A', 'runs-a'), (${B}, 'Synthetic B', 'runs-b')`;
    const all = ["models:read", "models:write", "runs:read", "runs:write"];
    await admin`insert into domain_projects(id, organization_id) values ('p1', ${A}), ('p2', ${A}), ('p1', ${B})`;
    for (const [n, org, permissions] of [[AUTHOR, A, all], [REVIEWER, A, ["models:read", "results:review"]], [ANALYST, A, ["runs:read", "runs:write"]], [READER, A, ["models:read", "runs:read"]], [OTHER_TENANT, B, all]] as const) {
      await admin`insert into users(id, email, display_name, identity_subject) values (${user(n)}, ${`r${n}@example.test`}, ${`Synthetic ${n}`}, ${`runs|${n}`})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${user(n)}, 'analyst')`;
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, 'p1', ${user(n)}, ${permissions as unknown as string[]})`;
    }
  }, 120_000);
  afterAll(async () => { await Promise.all(clients.map(made => made.close())); await admin?.end(); });

  it("runs the real calculation once per request and saves what it was approved on", async () => {
    await approved("real");
    const first = await runs().run("p1", ask("real-1", "real"));
    expect(first).toMatchObject({ status: "succeeded", attempt: 1, delivery: "first", approvalNow: "approved", actorId: user(ANALYST),
      result: { version: "venture-sensitivity-1.0.0", inputSha256: venture.request.inputSha256, definition: { projectId: "p1", definitionId: "real", version: 1, reviewerId: user(REVIEWER) } } });
    const { delivery: _, ...saved } = first;
    expect(await runs().run("p1", ask("real-1", "real"))).toEqual({ ...saved, delivery: "repeated" });
    expect(await runs(READER).read("p1", "real-1")).toEqual([saved]);
    expect(await attempts("real-1")).toBe(1);
    // A refusal by the model is an outcome too, with the model's own code.
    expect(await runs().run("p1", ask("real-2", "real", { changes: { ...changes, extra: [] } }))).toMatchObject({ status: "failed", reason: "INPUT_FIELDS", result: null });
  }, 60_000);

  it("a caller cannot supply the approved request, another input or another version", async () => {
    await approved("server");
    const { seen, producer } = counted();
    const forged = { ...venture.request, definitionId: "server" };
    for (const extra of [{ request: forged }, { approvedOnVersion: 1 }, { reviewerId: user(REVIEWER) }, { modelVersion: "vc-valuation-1.0.0" }])
      expect(await code(runs(ANALYST, producer).run("p1", ask("forged", "server", extra))), JSON.stringify(Object.keys(extra))).toBe("request_invalid");
    expect(await code(runs(ANALYST, producer).run("p1", ask("forged", "server", { input: { ...input, exitNetDebtMinor: "1" } })))).toBe("input_not_approved");
    expect(await code(runs(ANALYST, producer).run("p1", ask("forged", "server", { version: 2 })))).toBe("not_found");
    expect(await code(runs(ANALYST, { ...producer, modelVersion: "vc-valuation-2.0.0" }).run("p1", ask("forged", "server")))).toBe("model_version_not_approved");
    expect([seen.length, await attempts("forged")]).toEqual([0, 0]);
  }, 60_000);

  it("a draft, rejected or withdrawn definition starts nothing, and a saved result says its approval is gone", async () => {
    const { seen, producer } = counted(), run = (key: string) => failure(runs(ANALYST, producer).run("p1", ask(key, "gone")));
    await definitions(AUTHOR).save("p1", "gone", { body: venture.body, changeReason: "First", headVersion: null, derivedFrom: null });
    expect(await run("gone-1")).toEqual({ code: "definition_not_approved", detail: { status: "draft" } });
    await review("gone", "approved");
    expect((await run("gone-2")).code).toBe("ok");
    await review("gone", "withdrawn");
    expect(await run("gone-3")).toEqual({ code: "definition_not_approved", detail: { status: "withdrawn" } });
    // The earlier result is history: still readable, no longer shown as approved, and not a new execution.
    expect(await runs(ANALYST, producer).run("p1", ask("gone-2", "gone"))).toMatchObject({ delivery: "repeated", status: "succeeded", approvalNow: "withdrawn" });
    await review("gone", "rejected");
    expect((await run("gone-4")).detail).toEqual({ status: "rejected" });
    expect(seen).toHaveLength(1);
    await review("gone", "approved");
    expect((await run("gone-3")).code).toBe("ok");
    expect(seen).toHaveLength(2);
  }, 60_000);

  it("a withdrawal under way when the run starts wins, even when it is made outside the application's lock", async () => {
    await approved("race");
    const { seen, producer } = counted();
    let commit!: () => void; const held = new Promise<void>(done => { commit = done; });
    let written!: () => void; const wrote = new Promise<void>(done => { written = done; });
    const withdrawal = raw(async sql => {
      await sql`insert into domain_model_definition_reviews(organization_id, project_id, definition_id, version, decision, reason, reviewer_id) values (${A}, 'p1', 'race', 1, 'withdrawn', 'x', ${user(REVIEWER)})`;
      written(); await held;
    });
    await wrote;
    const started = failure(runs(ANALYST, producer).run("p1", ask("race", "race")));
    await blocked();
    commit(); await withdrawal;
    expect((await started).code).toBe("definition_not_approved");
    expect([seen.length, await attempts("race")]).toEqual([0, 0]);
  }, 60_000);

  it("a withdrawal during the calculation stops the next one and marks the one that finishes", async () => {
    await approved("during");
    let finish!: () => void; const held = new Promise<void>(done => { finish = done; });
    let entered!: () => void; const inside = new Promise<void>(done => { entered = done; });
    const { producer } = counted(async request => { entered(); await held; return { output: echo(request) }; });
    const running = runs(ANALYST, producer).run("p1", ask("during-1", "during"));
    await inside;
    expect(await code(runs(ANALYST, producer).run("p1", ask("during-1", "during")))).toBe("run_in_progress");
    await review("during", "withdrawn");
    expect(await code(runs(ANALYST, producer).run("p1", ask("during-2", "during")))).toBe("definition_not_approved");
    finish();
    expect(await running).toMatchObject({ status: "succeeded", approvalNow: "withdrawn" });
  }, 60_000);

  it("two deliveries of one request start one calculation, and a key cannot be reused for another", async () => {
    await approved("twice");
    const { seen, producer } = counted();
    const both = await Promise.all([1, 2].map(() => failure(runs(ANALYST, producer).run("p1", ask("twice", "twice")))));
    expect(both.some(result => result.code === "ok") && both.every(result => ["ok", "run_in_progress"].includes(result.code))).toBe(true);
    expect([seen.length, await attempts("twice")]).toEqual([1, 1]);
    expect(await code(runs(ANALYST, producer).run("p1", ask("twice", "twice", { changes: {} })))).toBe("request_key_reused");
  }, 60_000);

  it("a result for another definition or input, or one that cannot be stored, is saved as a failure", async () => {
    await approved("echo");
    const cases = [["other-input", (r: ApprovedRequest) => ({ ...echo(r), inputSha256: "0".repeat(64) })], ["other-version", (r: ApprovedRequest) => ({ ...echo(r), definition: { ...echo(r).definition, version: 2 } })],
      ["other-model", (r: ApprovedRequest) => ({ ...echo(r), modelVersion: "x" })], ["unsafe", (r: ApprovedRequest) => ({ ...echo(r), total: 2 ** 60 })]] as const;
    for (const [key, output] of cases) expect(await runs(ANALYST, counted(async r => ({ output: output(r) })).producer).run("p1", ask(key, "echo")), key).toMatchObject({ status: "failed", reason: "producer_response_invalid", result: null });
    expect(await runs(ANALYST, counted(async r => ({ output: { ...echo(r), text: "x".repeat(1024 * 1024) } })).producer).run("p1", ask("large", "echo"))).toMatchObject({ status: "failed", reason: "result_too_large" });
    expect(await runs(ANALYST, counted(async () => { throw new Error("private detail"); }).producer).run("p1", ask("thrown", "echo"))).toMatchObject({ status: "failed", reason: "producer_failed" });
  }, 60_000);

  it("a missing permission, another project and another tenant are refused alike", async () => {
    await approved("scoped");
    const { seen, producer } = counted();
    for (const n of [READER, REVIEWER, OTHER_TENANT]) expect(await code(runs(n, producer).run("p1", ask("scoped", "scoped"))), String(n)).toBe("not_found");
    expect(await code(runs(ANALYST, producer).run("p2", ask("scoped", "scoped")))).toBe("not_found");
    expect(seen).toHaveLength(0);
    await runs(ANALYST, producer).run("p1", ask("scoped", "scoped"));
    for (const [n, project] of [[REVIEWER, "p1"], [OTHER_TENANT, "p1"], [ANALYST, "p2"]] as const) expect(await code(runs(n).read(project, "scoped")), `${n} ${project}`).toBe("not_found");
  }, 60_000);

  it("the database refuses an unapproved or unpinned run, a chosen approval and any rewrite", async () => {
    await approved("direct");
    const row = { organization_id: A, project_id: "p1", request_key: "direct", attempt: 1, request_sha256: "a".repeat(64), definition_id: "direct", version: 1, dependency_id: "vc-valuation-input",
      model_version: "vc-valuation-1.0.0", input_sha256: venture.request.inputSha256, request: "{}", producer_sha256: "a".repeat(64), environment_sha256: "a".repeat(64), actor_id: user(ANALYST) };
    const insert = (n: number, change = {}) => code(raw(sql => sql`insert into domain_approved_runs ${sql({ id: user(n), ...row, ...change })}`));
    for (const change of [{ input_sha256: "b".repeat(64) }, { model_version: "vc-valuation-2.0.0" }, { dependency_id: "engine" }, { definition_id: "absent" }]) expect(await insert(60, change), JSON.stringify(change)).toBe("23514");
    // A caller's own choice of approval and start time is overwritten.
    expect(await insert(61, { approval_seq: 1, started_at: new Date(0) })).toBe("ok");
    const [stored] = await admin`select r.approval_seq, r.started_at > now() - interval '1 minute' as recent, (select max(seq) from domain_model_definition_reviews where definition_id = 'direct') as latest from domain_approved_runs r where id = ${user(61)}`;
    expect(stored).toMatchObject({ approval_seq: stored!.latest, recent: true });
    await raw(sql => sql`insert into domain_approved_run_outcomes(organization_id, run_id, status, reason) values (${A}, ${user(61)}, 'failed', 'x')`);
    expect(await code(raw(sql => sql`insert into domain_approved_run_outcomes(organization_id, run_id, status, reason) values (${A}, ${user(61)}, 'failed', 'y')`))).toBe("23505");
    for (const statement of ["update domain_approved_runs set version = 2", "delete from domain_approved_runs", "update domain_approved_run_outcomes set reason = 'y'", "delete from domain_approved_run_outcomes"]) {
      expect(await code(raw(sql => sql.unsafe(statement))), statement).toMatch(/^(23514|42501)$/);
      expect(await code(admin.unsafe(statement)), statement).toBe("23514");
    }
    await review("direct", "withdrawn");
    expect(await insert(62, { attempt: 2 })).toBe("23514");
  }, 60_000);

  it("a leaving organisation starts no new run after its cutoff, and one that began before it is still recorded (#1518)", async () => {
    await approved("leaving");
    let release = () => {}, started = () => {};
    const held = new Promise<void>(done => { release = done; }), began = new Promise<void>(done => { started = done; });
    const { producer } = counted(async request => { started(); await held; return { output: echo(request) }; });
    const running = runs(ANALYST, producer).run("p1", ask("before-cutoff", "leaving"));
    await began;
    const freeze = (at: string | null) => admin`update organizations set frozen_at = ${at} where id = ${A}`;
    await freeze("2026-12-28T00:00:00Z");
    try {
      expect(await code(runs(ANALYST, producer).run("p1", ask("after-cutoff", "leaving")))).toBe("GF001");
      expect(await attempts("after-cutoff")).toBe(0);
      release();
      expect(await running).toMatchObject({ status: "succeeded" });
    } finally { release(); await freeze(null); }
  });

  it("after a crash the lost attempt stays, and its retry needs an approval that still stands", async () => {
    await approved("crash");
    const { seen, producer } = counted();
    await runs(ANALYST, producer).run("p1", ask("kept", "crash"));
    // An attempt whose process died: the first delivery never came back. Its start is moved past the limit below.
    let lost!: () => void; const entered = new Promise<void>(done => { lost = done; });
    void runs(ANALYST, counted(() => { lost(); return new Promise(() => {}); }).producer).run("p1", ask("lost", "crash")).catch(() => {});
    await entered;
    const before = await runs(READER).read("p1", "kept");
    execFileSync(process.env.TEST_APPROVED_RUNS_RESTART!, { stdio: "pipe" });
    await admin.end({ timeout: 1 }).catch(() => {});
    clients = []; open();
    expect(await runs(READER).read("p1", "kept")).toEqual(before);
    expect(await code(runs(ANALYST, producer).run("p1", ask("lost", "crash")))).toBe("run_in_progress");
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_approved_runs set started_at = started_at - interval '2 minutes' where request_key = 'lost'`; });
    expect(await runs(READER).read("p1", "lost")).toMatchObject([{ attempt: 1, status: "abandoned" }]);
    await review("crash", "withdrawn");
    expect(await code(runs(ANALYST, producer).run("p1", ask("lost", "crash")))).toBe("definition_not_approved");
    expect(seen).toHaveLength(1);
    await review("crash", "approved");
    expect(await runs(ANALYST, producer).run("p1", ask("lost", "crash"))).toMatchObject({ attempt: 2, status: "succeeded" });
    expect((await runs(READER).read("p1", "lost")).map(row => row.status)).toEqual(["abandoned", "succeeded"]);
    // A stored result that no longer matches its digest is refused, not shown.
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_approved_run_outcomes set result = replace(result, 'vc-valuation', 'vc-valuatiom') where status = 'succeeded'`; });
    expect(await code(runs(READER).read("p1", "kept"))).toBe("run_altered");
  }, 60_000);
});

/** One statement as the application role with its tenant set, but without the application's tenant lock. */
function postgresRaw(target: () => string) {
  return async (work: (sql: postgres.TransactionSql) => Promise<unknown>) => {
    const sql = postgres(target(), { max: 1, onnotice: () => {} });
    try { return await sql.begin(async tx => { await tx`select set_config('gefi.organization_id', ${A}, true)`; return work(tx); }); } finally { await sql.end(); }
  };
}

// Collected with or without a database, so a run without one is not an empty file.
describe("saved runs on approved definitions", () => { it("uses the shared synthetic venture request", () => { expect(venture.request.dependencyId).toBe("vc-valuation-input"); }); });
