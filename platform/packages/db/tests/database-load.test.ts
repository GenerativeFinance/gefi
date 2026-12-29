// #1524: many requests, stopped requests and lost connections against one institution's lock, through the restricted application
// role. The URL must name a superuser on a disposable *_test database. Two repositories stand for two API processes.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect, type AddressInfo, type Server } from "node:net";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { postgresRepository, type Repository } from "../src/repository";
import { DATABASE_ROLES } from "../src/row-level-security";
import { QUEUE_LIMITS, type QueueLimits } from "../src/admission";
import { databaseBusy } from "../src/connection-limits";
import { createApp } from "../../../apps/api/src/index";

// The server that the API runs on, from the API's own dependencies.
const { serve } = createRequire(new URL("../../../apps/api/package.json", import.meta.url))("@hono/node-server") as {
  serve(options: { fetch: (...input: never[]) => unknown; hostname: string; port: number }, listening: () => void): Server };

const url = process.env.TEST_DATABASE_LOAD_URL;
const A = randomUUID(), B = randomUUID(), OTHERS = Array.from({ length: 12 }, () => randomUUID());
const limits = { waitForLock: 700, statement: 2_000, idleInTransaction: 1_800 };

describe.skipIf(!url)("one institution's lock under load, as the restricted application role", () => {
  let admin: postgres.Sql, first: Repository, second: Repository, server: Server, port: number;
  const open: Repository[] = [];
  const appUrl = () => { const target = new URL(url!); target.username = DATABASE_ROLES.application; target.password = ""; return target.toString(); };
  const apiProcess = (own = limits, queue?: QueueLimits) => { const repository = postgresRepository(appUrl(), own, queue); open.push(repository); return repository; };
  const models = async (name: string) => (await admin`select count(*)::int as n from models where name = ${name}`)[0]!.n as number;
  const outcome = (run: Promise<unknown>) => run.then(value => value, (error: unknown) => databaseBusy(error) ? "busy" : `failed: ${(error as Error).message}`);
  const post = (name: string, key: string) => fetch(`http://127.0.0.1:${port}/v1/models`, { method: "POST", body: JSON.stringify({ organizationId: A, name }),
    headers: { "content-type": "application/json", "idempotency-key": key } });
  /** Holds A's lock from another process until released. */
  const hold = async (repository = second) => {
    let release!: () => void, begun!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; }), started = new Promise<void>(resolve => { begun = resolve; });
    const ended = outcome(repository.transaction(A, async () => { begun(); await held; }));
    await started;
    return async () => { release(); return ended; };
  };

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("TEST_DATABASE_LOAD_URL must use a dedicated *_test database");
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await admin.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin`insert into organizations(id,name,slug) values (${A},'Load A','load-a'),(${B},'Load B','load-b')`;
    for (const [n, id] of OTHERS.entries()) await admin`insert into organizations(id,name,slug) values (${id},${`Load ${n}`},${`load-${n}`})`;
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    first = apiProcess(); second = apiProcess();
    const app = createApp(first, A, { mode: "demo" });
    server = await new Promise<Server>(resolve => { const started = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(started)); });
    port = (server.address() as AddressInfo).port;
  }, 60_000);
  afterAll(async () => { server?.close(); await Promise.all(open.map(repository => repository.close())); await admin?.end(); });

  it("is not a superuser and cannot leave its organisation, whatever a handler writes", async () => {
    const app = postgres(appUrl(), { max: 1 });
    try {
      expect([...await app`select rolsuper or rolbypassrls as privileged from pg_roles where rolname = current_user`]).toEqual([{ privileged: false }]);
      expect(await app`select id from organizations`).toHaveLength(0);
      await expect(app.begin(async sql => { await sql`select set_config('gefi.organization_id', ${A}, true)`; await sql`insert into models(id, organization_id, name) values (${randomUUID()}, ${B}, 'Forged')`; }))
        .rejects.toThrow("write outside scoped tenant");
    } finally { await app.end(); }
    const forged = await outcome(first.transaction(A, async state => { state.models.push({ id: randomUUID(), organizationId: B, name: "Forged", createdAt: new Date() } as never); }));
    expect(forged).toMatch(/^failed: /);
    expect(await models("Forged")).toBe(0);
  });

  it("serves 200 requests from two processes with one connection each at most, and stores each once", async () => {
    let peak = 0, watching = true;
    const watch = (async () => { while (watching) {
      peak = Math.max(peak, (await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and usename = ${DATABASE_ROLES.application} and state <> 'idle'`)[0]!.n);
    } })();
    const patient = { ...limits, waitForLock: 30_000, statement: 30_000 }, one = apiProcess(patient), two = apiProcess(patient);
    const add = (repository: Repository, n: number) => repository.transaction(A, async state => {
      state.models.push({ id: randomUUID(), organizationId: A, name: "Burst", createdAt: new Date() } as never); });
    await Promise.all(Array.from({ length: 200 }, (_, n) => add(n % 2 ? one : two, n)));
    watching = false; await watch;
    expect(await models("Burst")).toBe(200);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(2);
  }, 60_000);

  it("tells the requests behind a stopped one to retry, lets another institution work, and then recovers", async () => {
    const release = await hold(first);
    const queued = Array.from({ length: 20 }, () => outcome(first.transaction(A, async () => "served")));
    expect(await outcome(first.transaction(B, async () => "served"))).toBe("served");
    expect(new Set(await Promise.all(queued))).toEqual(new Set(["busy"]));
    // Those that gave up do not let the next one overtake the request still at work.
    const next = outcome(first.transaction(A, async () => "served"));
    await release();
    expect(await next).toBe("served");
  }, 20_000);

  it("answers 503 with a time to retry, and the same request then creates one model", async () => {
    const release = await hold(), key = randomUUID();
    const busy = await post("Retried", key);
    expect([busy.status, busy.headers.get("retry-after"), await busy.json()]).toEqual([503, "5", { error: "database_busy" }]);
    await release();
    expect(await models("Retried")).toBe(0);
    expect((await Promise.all(Array.from({ length: 5 }, () => post("Retried", key)))).map(response => response.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(await models("Retried")).toBe(1);
  }, 20_000);

  it("does nothing for a caller who left while waiting", async () => {
    const patient = apiProcess({ ...limits, waitForLock: 10_000, statement: 10_000 }), app = createApp(patient, A, { mode: "demo" });
    let arrived = 0; const seen = new Promise<void>(resolve => { const real = app.fetch; app.fetch = ((...input: Parameters<typeof real>) => { if (++arrived === 1) resolve(); return real(...input); }) as typeof real; });
    const own = await new Promise<Server>(resolve => { const started = serve({ fetch: (...input: Parameters<typeof app.fetch>) => app.fetch(...input), hostname: "127.0.0.1", port: 0 }, () => resolve(started)); });
    try {
      const release = await hold(), body = JSON.stringify({ organizationId: A, name: "Abandoned" });
      const caller = connect((own.address() as AddressInfo).port, "127.0.0.1");
      caller.write(`POST /v1/models HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
      await seen; await vi.waitFor(async () => expect((await admin`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`)[0]!.n).toBe(1));
      caller.destroy();
      await new Promise(resolve => setTimeout(resolve, 100));
      await release();
      // This one queued behind it, so it was dealt with.
      expect(await outcome(patient.transaction(A, async () => "served"))).toBe("served");
      expect(await models("Abandoned")).toBe(0);
    } finally { own.close(); }
  }, 20_000);

  it("refuses at once what is over the limit, at ten times the limit, and keeps nothing of it", async () => {
    setFlagsFromString("--expose_gc"); const gc = runInNewContext("gc") as () => void;
    const heap = () => { gc(); return process.memoryUsage().heapUsed; };
    const api = apiProcess({ ...limits, waitForLock: 15_000, statement: 30_000, idleInTransaction: 30_000 }), counts = () => api.queueCounts!();
    const timed = async (tenant: string) => { const began = performance.now(); expect(await outcome(api.transaction(tenant, async () => "served", {}))).toBe("served"); return performance.now() - began; };
    await timed(A); const aloneMs = await timed(B), start = counts();
    let peak = 0, watching = true;
    const watch = (async () => { while (watching) peak = Math.max(peak, (await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and usename = ${DATABASE_ROLES.application} and state <> 'idle'`)[0]!.n); })();
    const release = await hold(api), before = heap(), sent = QUEUE_LIMITS.perTenant * 10, began = performance.now();
    let refusedAfter = 0;
    const all = Array.from({ length: sent }, () => outcome(api.transaction(A, async () => "served", {})).then(said => { if (said === "busy") refusedAfter = performance.now() - began; return said; }));
    await vi.waitFor(() => expect(counts().full - start.full).toBe(sent - QUEUE_LIMITS.perTenant));
    const waiterBytes = Math.round((heap() - before) / QUEUE_LIMITS.perTenant), besideMs = await timed(B);
    expect(counts()).toMatchObject({ waiting: QUEUE_LIMITS.perTenant, atWork: 1, mostWaiting: QUEUE_LIMITS.perTenant });
    const drain = performance.now(); await release();
    const said = await Promise.all(all), drainMs = performance.now() - drain;
    watching = false; await watch;
    expect([said.filter(one => one === "served").length, said.filter(one => one === "busy").length]).toEqual([QUEUE_LIMITS.perTenant, sent - QUEUE_LIMITS.perTenant]);
    const end = counts(), leftBytes = heap() - before;
    // Every admitted one took a connection once: the holder, B's and those that waited. The refused ones took none.
    expect(end).toMatchObject({ waiting: 0, atWork: 0, admitted: start.admitted + 1 + 1 + QUEUE_LIMITS.perTenant, timedOut: 0, left: 0 });
    expect(peak).toBeLessThanOrEqual(2);
    expect(refusedAfter).toBeLessThan(5_000);
    expect(besideMs).toBeLessThan(2_000);
    expect(leftBytes).toBeLessThan(5_000_000);
    console.log(JSON.stringify({ sent, mostWaiting: end.mostWaiting, admitted: end.admitted - start.admitted, refused: end.full - start.full, peakConnections: peak, refusedWithinMs: Math.round(refusedAfter),
      otherOrganisationMs: { alone: Math.round(aloneMs), beside: Math.round(besideMs) }, perServedMs: Math.round(drainMs / QUEUE_LIMITS.perTenant), waiterBytes, leftBytes }));
  }, 60_000);

  it("bounds a whole process across organisations, and serves each one that was let in", async () => {
    const api = apiProcess({ ...limits, waitForLock: 15_000, statement: 30_000, idleInTransaction: 30_000 }, { perTenant: 5, total: 30 });
    const said = await Promise.all(OTHERS.flatMap(tenant => Array.from({ length: 10 }, () => outcome(api.transaction(tenant, async state => state.organizations[0]!.id === tenant ? "served" : "wrong", {})))));
    expect([said.filter(one => one === "served").length, said.filter(one => one === "busy").length]).toEqual([30, 90]);
    expect(api.queueCounts!()).toMatchObject({ waiting: 0, atWork: 0, admitted: 30, full: 90 });
    expect(await Promise.all(OTHERS.map(tenant => outcome(api.transaction(tenant, async () => "served", {}))))).toEqual(OTHERS.map(() => "served"));
  }, 60_000);

  it("takes no connection for a caller who left while waiting for a turn, and stores begun work of one who left later", async () => {
    const api = apiProcess({ ...limits, waitForLock: 10_000, statement: 10_000, idleInTransaction: 10_000 }), app = createApp(api, A, { mode: "demo" });
    const own = await new Promise<Server>(resolve => { const started = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(started)); });
    try {
      const release = await hold(api), body = JSON.stringify({ organizationId: A, name: "Left the queue" });
      const caller = connect((own.address() as AddressInfo).port, "127.0.0.1");
      caller.write(`POST /v1/models HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
      await vi.waitFor(() => expect(api.queueCounts!().waiting).toBe(1));
      caller.destroy();
      await vi.waitFor(() => expect(api.queueCounts!()).toMatchObject({ waiting: 0, atWork: 1, left: 1, admitted: 1 }));
      await release();
      expect(await models("Left the queue")).toBe(0);
      const leave = new AbortController();
      expect(await outcome(api.transaction(A, async state => {
        state.models.push({ id: randomUUID(), organizationId: A, name: "Left at work", createdAt: new Date() } as never); leave.abort(); return "served"; }, { signal: leave.signal }))).toBe("served");
      expect(await models("Left at work")).toBe(1);
    } finally { own.close(); }
  }, 20_000);

  it("rolls back everything when the connection is lost halfway, and serves the next request", async () => {
    const lost = await outcome(first.transaction(A, async state => {
      state.models.push({ id: randomUUID(), organizationId: A, name: "Lost", createdAt: new Date() } as never);
      await admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and usename = ${DATABASE_ROLES.application} and state = 'idle in transaction'`;
      await new Promise(resolve => setTimeout(resolve, 200));
    }));
    expect(lost).toMatch(/^failed: /);
    expect(await models("Lost")).toBe(0);
    expect(await outcome(first.transaction(A, async () => "served"))).toBe("served");
  }, 20_000);

  it("says busy when PostgreSQL takes no more connections or is not there, and recovers", async () => {
    const late = apiProcess();
    await admin.unsafe(`alter role ${DATABASE_ROLES.application} connection limit 0`);
    try { expect(await outcome(late.transaction(B, async () => "served"))).toBe("busy"); }
    finally { await admin.unsafe(`alter role ${DATABASE_ROLES.application} connection limit -1`); }
    expect(await outcome(late.transaction(B, async () => "served"))).toBe("served");
    const nowhere = new URL(appUrl()); nowhere.port = "1";
    const absent = postgresRepository(nowhere.toString(), limits); open.push(absent);
    expect(await outcome(absent.transaction(B, async () => "served"))).toBe("busy");
  }, 20_000);

  it("refuses a body over the limit before it reaches the lock", async () => {
    const release = await hold();
    const started = Date.now(), response = await post("x".repeat(1_100_000), randomUUID());
    expect(response.status).toBe(413);
    expect(Date.now() - started).toBeLessThan(limits.waitForLock);
    await release();
  }, 20_000);
});
