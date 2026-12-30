// #1548: project backtests over HTTP, on PostgreSQL through the restricted application role. Synthetic data only.
//   scripts/test-backtest-studies.sh sets TEST_BACKTEST_STUDIES_DATABASE_URL and TEST_BACKTEST_STUDIES_RESTART.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization";
import { type BacktestProducer, backtestProducer } from "../../../apps/api/src/backtest-producer";
import { createApp } from "../../../apps/api/src/index";
import { Attempts, Compared, Preview, Studies, Study } from "../../../apps/web/src/lib/m8/project-backtests";
import { postgresRepository, type Repository } from "../src/repository";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client";

const url = process.env.TEST_BACKTEST_STUDIES_DATABASE_URL;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const inputs = JSON.parse(readFileSync(at("fixtures/backtest-inputs.json"), "utf8")) as Record<string, any>;
const A = "15480000-0000-4000-8000-00000000000a", B = "15480000-0000-4000-8000-00000000000b";
const user = (n: number) => `15480000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const AUTHOR = 1, REVIEWER = 2, ANALYST = 3, READER = 4, OTHER_TENANT = 5;
type Answer = { status: number; body: any };

if (url) describe("project backtests over HTTP", () => {
  let admin: postgres.Sql, repository: Repository, client: TenantClient, real: BacktestProducer;
  const started: unknown[] = [];
  const connect = () => {
    const target = new URL(url); target.username = "gefi_app";
    admin = postgres(url, { max: 2, onnotice: () => {} });
    repository = postgresRepository(target.toString()); client = postgresTenantClient(target.toString());
  };
  const appOf = (organizationId: string, producer: BacktestProducer) => {
    const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "backtests-test", verifyIdentity: async request => {
      const n = /^Bearer gho_backtests(\d+)$/.exec(request.headers.get("authorization") ?? "")?.[1], now = Math.floor(Date.now() / 1000);
      return n ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|1548${n}`, aud: "backtests-test", iat: now - 1, exp: now + 60 } } : { active: false };
    } };
    return createApp(repository, organizationId, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { client, producer });
  };
  const counted = (): BacktestProducer => ({ ...real, approved: { ...real.approved, produce: (request, changes) => { started.push(request); return real.approved.produce(request, changes); } } });
  async function call(n: number, method: "GET" | "POST", path: string, body?: unknown, key?: string, producer = counted(), project = "p1"): Promise<Answer> {
    const response = await appOf(n === OTHER_TENANT ? B : A, producer).request(`/v1/projects/${project}/backtests${path}`, { method,
      headers: { Authorization: `Bearer gho_backtests${n}`, "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }
  const saving = (input: unknown, headVersion: number | null = null, name = "Synthetic study") => ({ name, input, changeReason: "Synthetic", headVersion, derivedFrom: headVersion });
  const save = (id: string, input: unknown, headVersion: number | null = null) => call(AUTHOR, "POST", `/studies/${id}/versions`, saving(input, headVersion));
  const review = (id: string, decision: string, version = 1, n = REVIEWER) => call(n, "POST", `/studies/${id}/versions/${version}/reviews`, { decision, reason: "Synthetic decision" });
  const run = (id: string, key: string, version = 1, n = ANALYST, producer = counted()) => call(n, "POST", `/studies/${id}/versions/${version}/runs`, {}, key, producer);
  async function approved(id: string, input: unknown) {
    expect((await save(id, input)).status).toBe(201);
    expect((await review(id, "approved")).status).toBe(201);
  }

  beforeAll(async () => {
    connect();
    real = await backtestProducer(execFileSync("python3", ["-c", "import os,sys;print(os.path.realpath(sys.executable))"], { encoding: "utf8" }).trim());
    await migrate(drizzle(admin), { migrationsFolder: at("../drizzle") });
    await admin.unsafe(readFileSync(at("../scripts/setup-database-roles.sql"), "utf8"));
    await admin`insert into organizations(id, name, slug) values (${A}, 'Synthetic A', 'backtests-a'), (${B}, 'Synthetic B', 'backtests-b')`;
    const all = ["models:read", "models:write", "runs:read", "runs:write", "results:review"];
    await admin`insert into domain_projects(id, organization_id) values ('p1', ${A}), ('p2', ${A}), ('p1', ${B})`;
    for (const [n, org, permissions] of [[AUTHOR, A, all], [REVIEWER, A, ["models:read", "results:review"]], [ANALYST, A, ["models:read", "runs:read", "runs:write"]], [READER, A, ["models:read"]], [OTHER_TENANT, B, all]] as const) {
      await admin`insert into users(id, email, display_name, identity_subject) values (${user(n)}, ${`b${n}@example.test`}, ${`Synthetic ${n}`}, ${`github|1548${n}`})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${user(n)}, 'analyst')`;
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, 'p1', ${user(n)}, ${permissions as unknown as string[]})`;
    }
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), client?.close()]); await admin?.end(); });

  it("previews, saves, approves, runs and reopens one study without calculating twice", async () => {
    const input = inputs["steady-momentum"], preview = await call(AUTHOR, "POST", "/previews", input);
    expect(preview).toMatchObject({ status: 200, body: { spend: { amount: "0" }, maxOrders: 100 } });
    expect(JSON.stringify(preview.body)).not.toMatch(/"(net|gross|interval|status)"/);
    expect(await save("first", input)).toMatchObject({ status: 201, body: { version: 1, delivery: "first", preview: preview.body } });
    // The reviewer sees the exact input, and the author cannot approve it.
    expect((await call(REVIEWER, "GET", "/studies/first/versions/1")).body).toMatchObject({ name: "Synthetic study", input, approval: { status: "draft" }, runs: null });
    expect(await review("first", "approved", 1, AUTHOR)).toMatchObject({ status: 409, body: { error: "independent_reviewer_required" } });
    const before = started.length;
    expect(await run("first", "first-1")).toMatchObject({ status: 409, body: { error: "definition_not_approved", detail: { status: "draft" } } });
    expect(started.length).toBe(before);
    await review("first", "approved");
    const done = await run("first", "first-1");
    expect(done).toMatchObject({ status: 201, body: { status: "succeeded", attempt: 1, delivery: "first", result: { version: "backtest-run-1.0.0", strategy: input.strategy, definition: { definitionId: "first", version: 1 } } } });
    const { delivery: _, ...saved } = done.body;
    expect((await run("first", "first-1")).body).toEqual({ ...saved, delivery: "repeated" });
    expect((await call(ANALYST, "GET", "/runs/first-1")).body).toEqual({ attempts: [saved] });
    expect(started.length).toBe(before + 1);
    expect((await call(ANALYST, "GET", "/studies/first/versions/1")).body.runs).toMatchObject([{ requestKey: "first-1", version: 1, attempt: 1, status: "succeeded" }]);
    expect((await call(READER, "GET", "")).body.studies).toMatchObject([{ definitionId: "first", version: 1, approval: "approved" }]);
  }, 60_000);

  it("a changed scope needs a new approval, and a caller cannot supply an input to a run", async () => {
    await approved("scope", inputs["steady-momentum"]);
    const changed = structuredClone(inputs["steady-momentum"]);
    changed.plan.costs.feeBps = "3";
    expect((await save("scope", changed, 1)).body).toMatchObject({ version: 2 });
    expect(await run("scope", "scope-2", 2)).toMatchObject({ status: 409, body: { error: "definition_not_approved" } });
    expect((await run("scope", "scope-1", 1)).body.status).toBe("succeeded");
    expect(await call(AUTHOR, "POST", "/studies/scope/versions", saving(inputs["steady-momentum"], 1))).toMatchObject({ status: 409, body: { error: "version_conflict" } });
    // The body of a run request is ignored: only the study, version and key count.
    const sent = await call(ANALYST, "POST", "/studies/scope/versions/1/runs", { input: changed, changes: { feeBps: "0" } }, "scope-3");
    expect(sent.body.result.setup.plan).toEqual(inputs["steady-momentum"].plan);
    await review("scope", "withdrawn");
    expect((await run("scope", "scope-4")).body).toMatchObject({ error: "definition_not_approved", detail: { status: "withdrawn" } });
    expect((await call(ANALYST, "GET", "/runs/scope-1")).body.attempts).toMatchObject([{ status: "succeeded", approvalNow: "withdrawn" }]);
  }, 60_000);

  it("refuses unusable inputs with the model's reason and saves nothing", async () => {
    const change = (work: (input: any) => void) => { const copy = structuredClone(inputs["steady-momentum"]); work(copy); return copy; };
    for (const [code, input] of [["DATA_NOT_PERMITTED", change(i => { i.feed.classification = "customer"; })], ["SAME_BAR_FILL", change(i => { i.plan.costs.latencyBars = 0; })],
      ["COSTS_REQUIRED", change(i => { Object.assign(i.plan.costs, { feeBps: "0", halfSpreadBps: "0", impactBpsPerParticipation: "0" }); })], ["AFTER_CUTOFF", change(i => { i.plan.informationCutoff = "2027-02-01T00:00:00Z"; })],
      ["PLAN_INVALID", change(i => { i.plan.informationCutoff = "31 December 2020"; })]] as const) {
      expect(await call(AUTHOR, "POST", "/previews", input), code).toMatchObject({ status: 400, body: { error: "input_refused", detail: { code } } });
      expect(await save("refused", input), code).toMatchObject({ status: 400, body: { detail: { code } } });
    }
    // A slip in one entry names that entry, and is never reported as an outage.
    for (const [field, value] of [["plan.costs.feeBps", ""], ["plan.costs.feeBps", "1,5"], ["plan.costs.feeBps", "-1"], ["plan.costs.feeBps", "1e30000000"], ["plan.blockLength", null], ["plan.blockLength", 1e21], ["maxOrders", 1.5], ["feed.id", "a b"]] as const) {
      const input = change(i => { const path = field.split("."), last = path.pop()!; path.reduce((at, name) => at[name], i)[last] = value; });
      const refused = { status: 400, body: { error: "input_refused", detail: { code: "FIELD_INVALID", field } } };
      expect(await call(AUTHOR, "POST", "/previews", input), field).toEqual(refused);
      expect(await save("refused", input), field).toEqual(refused);
    }
    expect((await call(AUTHOR, "POST", "/previews", change(i => { i.code = "import os"; }))).body.detail).toEqual({ code: "FIELD_INVALID", field: "" });
    let deep: unknown = 1; for (let i = 0; i < 1_000; i++) deep = [deep];
    for (const given of ["text", deep, null]) expect((await call(AUTHOR, "POST", "/previews", given)).status).toBe(400);
    expect((await call(READER, "GET", "/studies/refused/versions/1")).status).toBe(404);
  }, 60_000);

  it("text the database cannot read back is refused before it is saved", async () => {
    const input = inputs["steady-momentum"];
    for (const name of ["a\u0000b", "a\ud800b"]) {
      expect(await call(AUTHOR, "POST", "/studies/poison/versions", saving(input, null, name))).toEqual({ status: 400, body: { error: "request_invalid" } });
      expect(await call(AUTHOR, "POST", "/studies/poison/versions", { ...saving(input), changeReason: name })).toEqual({ status: 400, body: { error: "request_invalid" } });
    }
    // The same characters written out, a full pair and other scripts are ordinary text.
    for (const [i, name] of ["\\u0000 is a NUL", "Étude 📈 研究"].entries()) expect((await call(AUTHOR, "POST", `/studies/text-${i}/versions`, saving(input, null, name))).status).toBe(201);
    const list = await call(READER, "GET", "");
    expect(list.status).toBe(200);
    expect(list.body.studies.map((row: any) => row.name)).toEqual(expect.arrayContaining(["\\u0000 is a NUL", "Étude 📈 研究"]));
  }, 60_000);

  it("tells the fifth preview at once to try again, and recovers", async () => {
    const answers = await Promise.all(Array.from({ length: 12 }, () => real.preview(inputs["steady-momentum"])));
    expect(answers.filter(row => "reason" in row && row.reason === "backtest_busy")).toHaveLength(8);
    expect(await call(AUTHOR, "POST", "/previews", inputs["steady-momentum"], undefined, { ...real, preview: async () => ({ reason: "backtest_busy" }) })).toMatchObject({ status: 429, body: { error: "backtest_busy" } });
    expect(await call(AUTHOR, "POST", "/previews", inputs["steady-momentum"])).toMatchObject({ status: 200 });
  }, 60_000);

  it("compares two builds on two feeds, shows the reversal and refuses what cannot be compared", async () => {
    const names = ["steady-momentum", "steady-breakout", "delayed-momentum", "delayed-breakout"];
    for (const name of names) { await approved(name, inputs[name]); expect((await run(name, `grid-${name}`)).body.status, name).toBe("succeeded"); }
    const compare = (runs: string[], n = ANALYST, producer = counted()) => call(n, "POST", "/comparisons", { runs }, undefined, producer);
    const { status, body } = await compare(names.map(name => `grid-${name}`));
    expect(status).toBe(200);
    expect(body.comparison).toMatchObject({ directionChanges: true, pooled: null, feeds: [{ feed: { id: "steady" } }, { feed: { id: "delayed" } }] });
    const [steady, delayed] = body.comparison.feeds.map((row: any) => Math.sign(Number(row.difference)));
    expect(steady * delayed).toBe(-1);
    expect(body.runs.map((row: any) => row.approvalNow)).toEqual(Array(4).fill("approved"));
    // #1549: the page accepts exactly these answers.
    const asked = (path: string, sent?: unknown) => call(AUTHOR, sent ? "POST" : "GET", path, sent).then(answer => answer.body);
    expect(Compared.safeParse(body).error).toBeUndefined();
    expect(Preview.safeParse(await asked("/previews", inputs["steady-momentum"])).error).toBeUndefined();
    expect(Studies.safeParse(await asked("")).error).toBeUndefined();
    expect(Study.safeParse(await asked("/studies/steady-momentum/versions/1")).error).toBeUndefined();
    expect(Attempts.safeParse(await asked("/runs/grid-steady-momentum")).error).toBeUndefined();

    const costly = structuredClone(inputs["steady-breakout"]); costly.plan.costs.feeBps = "9";
    await approved("costly", costly); await run("costly", "grid-costly");
    expect((await compare(["grid-steady-momentum", "grid-costly"])).body).toEqual({ error: "comparison_refused", detail: { code: "SETUP_DIFFERS" } });
    expect((await compare(["grid-steady-momentum"])).body.detail).toEqual({ code: "COMPARISON_INVALID" });
    expect((await compare(["grid-steady-momentum", "absent"])).status).toBe(404);
    // The same calculation on another interpreter is another runtime.
    const elsewhere = { ...real, approved: { ...real.approved, environmentSha256: "e".repeat(64) } };
    await run("steady-breakout", "grid-elsewhere", 1, ANALYST, elsewhere);
    expect((await compare(["grid-steady-momentum", "grid-elsewhere"])).body.detail).toEqual({ code: "RUNTIME_DIFFERS" });
  }, 120_000);

  it("a missing permission, another project and another tenant learn nothing", async () => {
    await approved("private", inputs["steady-momentum"]); await run("private", "private-1");
    for (const [n, project] of [[OTHER_TENANT, "p1"], [ANALYST, "p2"]] as const) for (const path of ["/studies/private/versions/1", "/runs/private-1"]) {
      expect(await call(n, "GET", path, undefined, undefined, counted(), project), `${n} ${project} ${path}`).toEqual({ status: 404, body: { error: "not_found" } });
    }
    for (const work of [run("private", "x", 1, READER), call(READER, "GET", "/runs/private-1"), call(READER, "POST", "/comparisons", { runs: ["private-1", "first-1"] }), call(READER, "POST", "/previews", inputs["steady-momentum"]),
      call(ANALYST, "POST", "/studies/mine/versions", saving(inputs["steady-momentum"])), call(ANALYST, "POST", "/studies/private/versions/1/reviews", { decision: "withdrawn", reason: "x" })]) expect(await work).toEqual({ status: 404, body: { error: "not_found" } });
    // A grant that ends stops the next read.
    await admin`update domain_project_grants set permissions = ${["models:read"]} where user_id = ${user(ANALYST)}`;
    expect((await call(ANALYST, "GET", "/runs/private-1")).status).toBe(404);
    await admin`update domain_project_grants set permissions = ${["models:read", "runs:read", "runs:write"]} where user_id = ${user(ANALYST)}`;
    const off = createApp(repository, A, { mode: "authenticated", audience: "x", verifyIdentity: async () => ({ active: false }) });
    expect((await off.request("/v1/projects/p1/backtests")).status).toBe(401);
  }, 60_000);

  it("a leaving organisation stores no new input and starts no run after its cutoff, and can still read (#1518)", async () => {
    await approved("leaving", inputs["steady-momentum"]);
    const freeze = (at: string | null) => admin`update organizations set frozen_at = ${at} where id = ${A}`;
    const count = async () => (await admin`select (select count(*)::int from domain_backtest_inputs) as inputs, (select count(*)::int from domain_approved_runs) as runs`)[0];
    // An input that is not stored yet: saving a stored one again adds nothing.
    const late = structuredClone(inputs["steady-momentum"]) as { feed: { currency: string } }; late.feed.currency = "CHF";
    expect((await call(AUTHOR, "POST", "/previews", late)).status).toBe(200);
    const before = await count(), starts = started.length;
    await freeze("2026-12-28T00:00:00Z");
    try {
      const refused = { status: 409, body: { error: "organization_frozen" } };
      expect(await save("late", late)).toEqual(refused);
      expect(await run("leaving", "after-cutoff")).toEqual(refused);
      expect([await count(), started.length]).toEqual([before, starts]);
      expect((await call(READER, "GET", "/studies/leaving/versions/1")).status).toBe(200);
    } finally { await freeze(null); }
  }, 60_000);

  it("the database keeps inputs as stored and refuses a digest that is not theirs", async () => {
    const target = new URL(url); target.username = "gefi_app";
    const sql = postgres(target.toString(), { max: 1, onnotice: () => {} });
    const attempt = (statement: string) => sql.begin(async tx => { await tx`select set_config('gefi.organization_id', ${A}, true)`; await tx.unsafe(statement); }).then(() => "ok", error => error.code as string);
    const row = (digest: string, org = A) => `insert into domain_backtest_inputs(organization_id, project_id, input_sha256, input, actor_id) values ('${org}', 'p1', ${digest}, '{}', '${user(AUTHOR)}')`;
    expect(await attempt(row(`'${"0".repeat(64)}'`))).toBe("23514");
    expect(await attempt(row("encode(sha256('{}'), 'hex')", B))).toBe("42501");
    expect(await attempt(row("encode(sha256('{}'), 'hex')"))).toBe("ok");
    for (const statement of ["update domain_backtest_inputs set input = '[]'", "delete from domain_backtest_inputs"]) {
      expect(await attempt(statement)).toMatch(/^(23514|42501)$/);
      expect(await admin.unsafe(statement).then(() => "ok", error => error.code)).toBe("23514");
    }
    await sql.end();
  }, 60_000);

  it("a crashed server and a lost attempt change no saved result", async () => {
    await approved("crash", inputs["steady-momentum"]);
    const kept = (await run("crash", "crash-kept")).body;
    let entered!: () => void; const inside = new Promise<void>(done => { entered = done; });
    void run("crash", "crash-lost", 1, ANALYST, { ...real, approved: { ...real.approved, produce: () => { entered(); return new Promise(() => {}); } } }).catch(() => {});
    await inside;
    expect((await call(ANALYST, "GET", "/runs/crash-lost")).body.attempts).toMatchObject([{ status: "running", result: null }]);
    execFileSync(process.env.TEST_BACKTEST_STUDIES_RESTART!, { stdio: "pipe" });
    await admin.end({ timeout: 1 }).catch(() => {});
    connect();
    const { delivery: _, ...saved } = kept;
    expect((await call(ANALYST, "GET", "/runs/crash-kept")).body.attempts).toEqual([saved]);
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_approved_runs set started_at = started_at - interval '2 minutes' where request_key = 'crash-lost'`; });
    expect((await call(ANALYST, "GET", "/studies/crash/versions/1")).body.runs.find((row: any) => row.requestKey === "crash-lost")).toMatchObject({ status: "abandoned" });
    expect((await run("crash", "crash-lost")).body).toMatchObject({ attempt: 2, status: "succeeded" });
    expect((await call(ANALYST, "GET", "/runs/crash-lost")).body.attempts.map((row: any) => row.status)).toEqual(["abandoned", "succeeded"]);
  }, 60_000);
});

// Collected with or without a database, so a run without one is not an empty file.
describe("project backtests over HTTP", () => { it("uses synthetic feeds only", () => {
  expect(Object.entries(inputs).filter(([name]) => name !== "note").every(([, input]) => input.feed.classification === "synthetic")).toBe(true);
}); });
