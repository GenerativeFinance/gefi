// Runs with `node --test`. SQLite stands in for D1 with the real migrations, and a map for R2. `local_check.mjs` repeats the
// main path in the local Workers runtime.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import limits from "../limits.v1.json" with { type: "json" };
import shutdown from "../shutdown-fixtures.v1.json" with { type: "json" };
import vectors from "./fixtures/ingest-vectors.v1.json" with { type: "json" };
import { authorized } from "./access.ts";
import { type Env as CollectorEnv, collector, deliver } from "./collector.ts";
import { EgressRefused, allowed, get } from "./egress.ts";
import { Refused, authenticate, keyring, sha256 } from "./envelope.ts";
import { decide } from "./gate.ts";
import { type Env as IndexerEnv, LAST_ATTEMPT, accept, indexer } from "./indexer.ts";
import { type Env as ReaderEnv, reader, select } from "./reader.ts";

const NOW = vectors.cases[0].now, DAY = 86_400;
const KEYS = JSON.stringify(vectors.keys), PAYLOAD = new TextEncoder().encode(vectors.payload);
const approved = shutdown.limits;
const usage = async () => ({ observed_at: iso(NOW), counters: { "reader.requests": 1, "metadata.storage_bytes": 1 }, spend_minor: 1 });
const running = { usage, limits: approved, now: () => NOW * 1000 };
function iso(at: number) { return `${new Date(at * 1000).toISOString().slice(0, 19)}Z`; }

function database(projects = ["gefi"]) {
  const db = new DatabaseSync(":memory:");
  const folder = new URL("../../../../platform/ci/intelligence/store/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(new URL(file, folder), "utf8"));
  for (const project of projects) db.exec(`INSERT INTO projects VALUES ('${project}', '2026-12-27T00:00:00Z')`);
  const prepare = (sql: string, values: never[] = []) => ({
    bind: (...next: never[]) => prepare(sql, next), first: async () => db.prepare(sql).get(...values) ?? null, run: async () => db.prepare(sql).run(...values),
  });
  const batch = async (statements: { run: () => Promise<unknown> }[]) => {
    db.exec("BEGIN");
    try { for (const statement of statements) await statement.run(); db.exec("COMMIT"); } catch (error) { db.exec("ROLLBACK"); throw error; }
  };
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { db, count, binding: { prepare, batch } as unknown as D1Database };
}

function bucket() {
  const objects = new Map<string, Uint8Array<ArrayBuffer>>();
  const binding = {
    put: async (key: string, data: Uint8Array<ArrayBuffer>) => { if (!objects.has(key)) objects.set(key, data.slice()); },
    get: async (key: string) => objects.has(key) ? new Response(objects.get(key)).blob().then((blob) => ({ size: blob.size, body: blob.stream(), arrayBuffer: () => blob.arrayBuffer() })) : null,
  };
  return { objects, binding: binding as unknown as R2Bucket };
}

function system(projects?: string[]) {
  const store = database(projects), blobs = bucket(), sent: string[] = [];
  const env: CollectorEnv & IndexerEnv = { INTEL_DB: store.binding, INTEL_ARTIFACTS: blobs.binding, INTEL_INGEST: { send: async (body: string) => { sent.push(body); } } as unknown as Queue<string>,
    INTEL_INGEST_KEYS: KEYS, INTEL_KILL_SWITCH: "released" };
  return { store, blobs, sent, env };
}
const fields = (nonce = "n".repeat(22)) => ({ key_id: "synthetic-1", issuer: "gefi-intel-collector", audience: "gefi-intel-indexer", project: "gefi",
  repository: "GenerativeFinance/gefi", revision: "a".repeat(40), run_id: 7, issued_at: NOW, expires_at: NOW + 300, nonce });

function message(body: unknown, attempts = 1, sentAt = NOW, id = "m1") {
  const state = { acked: 0, retried: 0 };
  return { id, body, attempts, timestamp: new Date(sentAt * 1000), ack: () => { state.acked++; }, retry: () => { state.retried++; }, state };
}
async function consume(env: IndexerEnv, messages: ReturnType<typeof message>[], options: object = running) {
  const all = { retried: 0 };
  await indexer(options).queue({ messages, retryAll: () => { all.retried++; } } as unknown as MessageBatch, env);
  return all.retried;
}
const refusal = (reason: string) => (error: unknown) => (error instanceof Refused || error instanceof EgressRefused) && error.reason === reason;

// `10.0` and `10` are one number in JavaScript, so this one case cannot be told apart here. It is within its cap either way.
const SAME_IN_JAVASCRIPT = "float counter";
for (const { name, state, expect } of shutdown.cases) {
  test(`gate: ${name}`, () => assert.deepEqual(decide(state, approved), name === SAME_IN_JAVASCRIPT ? { decision: "run", reasons: [], warnings: [] } : expect));
}

test("the gate halts on the shipped limits, because no budget is approved", () => {
  const counters = Object.fromEntries(limits.usage_caps.map((cap) => [cap.metric, 0]));
  assert.deepEqual(decide({ schema: "gefi.intel-infra.runtime-state.v1", kill_switch: "released", evaluated_at: iso(NOW), usage: { observed_at: iso(NOW), counters, spend_minor: 0 } }),
    { decision: "halt", reasons: ["budget_unapproved"], warnings: [] });
});

test("a policy that could not stop a Worker halts it", () => {
  const state = shutdown.cases[0].state, change = (edit: (policy: any) => void) => { const policy = structuredClone(approved); edit(policy); return decide(state, policy).reasons; };
  const edits: ((policy: any) => void)[] = [(p) => { p.usage_caps = []; }, (p) => { p.usage_caps[0].limit = 0; }, (p) => { p.usage_caps[0].limit = "9"; }, (p) => { p.usage_caps[1] = p.usage_caps[0]; },
    (p) => { p.kill_switch.default = "released"; }, (p) => { p.kill_switch.release_value = "engaged"; }, (p) => { p.kill_switch.max_usage_staleness_minutes = 1e9; }, (p) => { p.budget.status = "fine"; },
    (p) => { p.budget.monthly_ceiling_minor = null; }, (p) => { p.budget.halt_at_percent = 1000; }, (p) => { p.budget.approval = null; }, (p) => { p.budget.approval.role = "anyone"; }, (p) => { p.schema = "v2"; }, (p) => { delete p.budget; }];
  for (const edit of edits) assert.deepEqual(change(edit), ["limits_malformed"], String(edit));
});

for (const { name, now, envelope, expect } of vectors.cases) {
  test(`envelope: ${name}`, async () => {
    const outcome = await authenticate(envelope, keyring(KEYS), vectors.audience, now).then(() => "accepted", (error) => (error as Refused).reason);
    assert.equal(outcome, expect);
  });
}

test("no keyring, a weak key, a repeated key or a malformed one refuses everything", () => {
  const [key] = vectors.keys;
  for (const bad of [undefined, "", "[]", "{}", "null", JSON.stringify([key, key]), JSON.stringify([{ ...key, secret: btoa("short") }]), JSON.stringify([{ ...key, revoked: "no" }]),
    JSON.stringify([{ ...key, not_after: "never" }]), JSON.stringify([{ ...key, not_before: null }])]) assert.throws(() => keyring(bad), refusal("keyring_invalid"), bad);
});

test("egress: only exact allowlisted hosts, over https, from the collector", () => {
  const storage = "https://productionresultssa7.blob.core.windows.net/a?sig=1";
  assert.equal(allowed("collector", storage).href, storage);
  for (const [address, reason] of [["http://api.github.com/x", "url_scheme_refused"], ["https://u:p@api.github.com/x", "url_userinfo_refused"], ["https://api.github.com:8443/x", "url_port_refused"],
    ["https://api.github.com.evil.example/x", "url_host_refused"], ["https://productionresultssa20.blob.core.windows.net/x", "url_host_refused"], ["https://140.82.112.5/x", "url_host_refused"],
    ["https://gefi.io/x", "url_host_refused"], ["nonsense", "url_invalid"]]) assert.throws(() => allowed("collector", address), refusal(reason), address);
  for (const worker of ["indexer", "reader", "nobody"]) assert.throws(() => allowed(worker, storage), refusal("url_host_refused"));
});

test("egress: the token stays with GitHub, and a redirect elsewhere is refused before any request", async () => {
  const run = async (steps: (string | null)[]) => {
    const seen: [string, string | null][] = [];
    const call = (async (url: string, init: RequestInit) => {
      seen.push([new URL(url).hostname, new Headers(init.headers).get("Authorization")]);
      assert.equal(init.redirect, "manual");
      const next = steps.shift();
      return next === undefined ? new Response("ok") : new Response(null, { status: 302, headers: next === null ? {} : { Location: next } });
    }) as unknown as typeof fetch;
    return { result: await get("collector", "https://api.github.com/zip", "secret", 3, call).then(() => "ok", (error) => error.reason), seen };
  };
  const storage = "https://productionresultssa7.blob.core.windows.net/a";
  assert.deepEqual(await run([storage]), { result: "ok", seen: [["api.github.com", "Bearer secret"], ["productionresultssa7.blob.core.windows.net", null]] });
  assert.deepEqual((await run([storage, "https://api.github.com/back"])).seen.map(([, token]) => token), ["Bearer secret", null, null]);
  assert.deepEqual(await run(["https://evil.example/"]), { result: "url_host_refused", seen: [["api.github.com", "Bearer secret"]] });
  assert.equal((await run([null])).result, "redirect_without_location");
  assert.equal((await run(["/1", "/2", "/3", "/4"])).result, "too_many_redirects");
});

test("a delivery travels from the collector to one immutable row", async () => {
  const { store, sent, env } = system();
  const id = await deliver(env, fields(), PAYLOAD), first = message(sent[0]);
  assert.equal(await consume(env, [first]), 0);
  assert.deepEqual(first.state, { acked: 1, retried: 0 });
  assert.deepEqual({ ...store.db.prepare("SELECT * FROM ingest_deliveries").get() }, { project_id: "gefi", message_id: id, repository: "GenerativeFinance/gefi", revision: "a".repeat(40),
    run_id: 7, payload_sha256: await sha256(PAYLOAD), bytes: PAYLOAD.length, key_id: "synthetic-1", recorded_at: NOW });
  for (const sql of ["UPDATE ingest_deliveries SET run_id = 8", "DELETE FROM ingest_deliveries", "UPDATE ingest_nonces SET message_id = 'x'"]) assert.throws(() => store.db.exec(sql), /immutable|kept/);
});

test("the same message again, and the same evidence under a new nonce, are duplicates", async () => {
  const { store, sent, env } = system();
  await deliver(env, fields(), PAYLOAD);
  await deliver(env, fields("k".repeat(22)), PAYLOAD);
  assert.deepEqual([await accept(env, sent[0], NOW, NOW), await accept(env, sent[0], NOW, NOW), await accept(env, sent[1], NOW, NOW)], ["recorded", "duplicate", "duplicate"]);
  assert.deepEqual([store.count("ingest_deliveries"), store.count("ingest_nonces")], [1, 2]);
});

test("a nonce spent on other evidence is a replay, and records nothing", async () => {
  const { store, sent, env } = system();
  await deliver(env, fields(), PAYLOAD);
  await deliver(env, { ...fields(), run_id: 8 }, PAYLOAD);
  await accept(env, sent[0], NOW, NOW);
  await assert.rejects(accept(env, sent[1], NOW, NOW), refusal("replay"));
  assert.equal(store.count("ingest_deliveries"), 1);
});

test("time spent in the queue does not expire a delivery, but a late send does", async () => {
  const { sent, env } = system();
  await deliver(env, fields(), PAYLOAD);
  assert.equal(await accept(env, sent[0], NOW + 5, NOW + 20 * 3600), "recorded");
  await assert.rejects(accept(env, sent[0], NOW + 361, NOW + 361), refusal("expired"));
});

test("changed or oversized bytes, a missing project and a bad envelope are final; missing bytes are tried again", async () => {
  const cases: [string, (s: ReturnType<typeof system>) => void, string[] | undefined, number, boolean][] = [
    ["payload_modified", (s) => { for (const key of s.blobs.objects.keys()) s.blobs.objects.set(key, new TextEncoder().encode("other")); }, undefined, 1, true],
    ["payload_too_large", (s) => { for (const key of s.blobs.objects.keys()) s.blobs.objects.set(key, new Uint8Array(4 * 1024 * 1024 + 1)); }, undefined, 1, true],
    ["project_unknown", () => {}, [], 1, true],
    ["payload_missing", (s) => { s.blobs.objects.clear(); }, undefined, 1, false],
    ["payload_missing", (s) => { s.blobs.objects.clear(); }, undefined, LAST_ATTEMPT, true],
    ["keyring_invalid", (s) => { delete s.env.INTEL_INGEST_KEYS; }, undefined, 1, false],
  ];
  for (const [reason, change, projects, attempts, dead] of cases) {
    const s = system(projects);
    await deliver(s.env, fields(), PAYLOAD);
    change(s);
    const one = message(s.sent[0], attempts);
    await consume(s.env, [one]);
    assert.deepEqual(one.state, dead ? { acked: 1, retried: 0 } : { acked: 0, retried: 1 }, reason);
    assert.deepEqual(s.store.db.prepare("SELECT reason FROM ingest_dead_letters").all().map((row) => row.reason), dead ? [reason] : []);
    assert.equal(s.store.count("ingest_deliveries") + s.store.count("ingest_nonces"), 0);
  }
});

test("one bad message does not hold up the next, and its content is not kept", async () => {
  const { store, sent, env } = system();
  await deliver(env, fields(), PAYLOAD);
  const bad = message({ token: "ghp_synthetic" }, 1, NOW, "bad"), good = message(sent[0], 1, NOW, "good");
  await consume(env, [bad, good]);
  assert.deepEqual([bad.state.acked, good.state.acked, store.count("ingest_deliveries")], [1, 1, 1]);
  assert.equal(JSON.stringify(store.db.prepare("SELECT * FROM ingest_dead_letters").all()).includes("ghp_"), false);
});

test("a message is not acknowledged when its dead letter cannot be stored", async () => {
  const { store, env } = system();
  store.db.exec("DROP TABLE ingest_dead_letters");
  const bad = message("{");
  await consume(env, [bad]);
  assert.deepEqual(bad.state, { acked: 0, retried: 1 });
});

test("a halted Worker touches no store", async () => {
  const env = new Proxy({ INTEL_KILL_SWITCH: "engaged" } as Record<string, unknown>, { get: (target, name) => { if (name in target || typeof name === "symbol") return target[name as string]; throw new Error(`read ${name}`); } }) as never;
  const one = message("{");
  assert.equal(await consume(env, [one], running), 1);
  assert.deepEqual(one.state, { acked: 0, retried: 0 });
  await collector(running).scheduled(null, env);
  assert.equal((await reader(running).fetch(new Request("https://intel.example/api/v1/artifacts/a"), env)).status, 503);
});

test("as shipped, every Worker halts, and the collector has no processing step", async () => {
  const { env, sent } = system();
  assert.equal(await consume(env, [message("{")], { now: running.now }), 1);
  await collector().scheduled(null, env);
  assert.equal((await reader().fetch(new Request("https://intel.example/api/v1/artifacts/a"), env as unknown as ReaderEnv)).status, 503);
  await assert.rejects(collector(running).scheduled(null, env), refusal("processor_unconfigured"));
  assert.equal(sent.length, 0);
});

test("a failing usage source halts", async () => {
  const { env } = system();
  assert.equal(await consume(env, [message("{")], { ...running, usage: async () => { throw new Error("down"); } }), 1);
});

test("nonces outlive every message the queue may still hold", () => {
  const { store } = system();
  const wall = Math.floor(Date.now() / 1000), row = (n: string, at: number) => store.db.exec(`INSERT INTO ingest_deliveries SELECT 'gefi', 'intake:${n.repeat(64)}', 'a/b', '${"a".repeat(40)}', 1, '${"0".repeat(64)}', 1, 'k', 1; INSERT INTO ingest_nonces VALUES ('gefi', '${n.repeat(22)}', 'intake:${n.repeat(64)}', 'k', ${at})`);
  row("1", wall - DAY);
  row("2", wall - 3 * DAY);
  assert.throws(() => store.db.exec(`DELETE FROM ingest_nonces WHERE nonce = '${"1".repeat(22)}'`), /nonce_in_use/);
  store.db.exec(`DELETE FROM ingest_nonces WHERE nonce = '${"2".repeat(22)}'`);
  assert.equal(store.count("ingest_nonces"), 1);
});

const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...await crypto.subtle.exportKey("jwk", pair.publicKey), kid: "k1" };
const access = { INTEL_ACCESS_ISSUER: "https://team.example", INTEL_ACCESS_AUDIENCE: "aud-1", INTEL_ACCESS_KEYS: JSON.stringify({ keys: [jwk] }) };
const claims = { iss: "https://team.example", aud: ["aud-1"], exp: NOW + 3600, iat: NOW, nbf: NOW, sub: "user-1", type: "app" };
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
async function token(change: object = {}, header: object = {}, key = pair.privateKey) {
  const text = `${part({ alg: "RS256", kid: "k1", ...header })}.${part({ ...claims, ...change })}`;
  return `${text}.${Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(text))).toString("base64url")}`;
}

test("Access: only a current token of this application, signed by a listed key", async () => {
  assert.equal(await authorized(await token(), access, NOW), true);
  assert.equal(await authorized(await token({ aud: "aud-1" }), access, NOW), true);
  const other = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const [head, , signature] = (await token()).split(".");
  const bad: [string, string | null][] = [["none", null], ["empty", ""], ["two parts", "a.b"], ["expired", await token({ exp: NOW })], ["issuer", await token({ iss: "https://other.example" })],
    ["audience", await token({ aud: ["aud-2"] })], ["service token", await token({ sub: "" })], ["type", await token({ type: "org" })], ["future", await token({ iat: NOW + 61 })], ["not yet", await token({ nbf: NOW + 61 })],
    ["session too long", await token({ exp: NOW + 8 * 3600 + 1 })], ["no expiry", await token({ exp: undefined })], ["other key", await token({}, {}, other.privateKey)], ["unknown kid", await token({}, { kid: "k2" })],
    ["alg none", `${part({ alg: "none", kid: "k1" })}.${part(claims)}.`], ["alg HS256", await token({}, { alg: "HS256" })], ["changed claims", `${head}.${part({ ...claims, sub: "admin" })}.${signature}`]];
  for (const [name, value] of bad) assert.equal(await authorized(value, access, NOW), false, name);
  for (const name of Object.keys(access)) assert.equal(await authorized(await token(), { ...access, [name]: undefined }, NOW), false, name);
  assert.equal(await authorized(await token(), { ...access, INTEL_ACCESS_KEYS: JSON.stringify({ keys: [jwk, jwk] }) }, NOW), false);
});

test("the reader returns approved metadata with both rights, and one answer for everything else", async () => {
  const { store, env: base } = system(["gefi", "other"]);
  store.db.exec(`INSERT INTO batches VALUES ('gefi', 'b', 's', 'r', '${"1".repeat(64)}', 'committed', 't'), ('other', 'b', 's', 'r', '${"1".repeat(64)}', 'committed', 't')`);
  const add = (project: string, id: string, digit: string, state: string, storage: string, index: string | null) => {
    store.db.exec(`INSERT INTO artifacts VALUES ('${project}', '${id}', '${digit.repeat(64)}', 5, 'text/plain', '${state}', 'b')`);
    for (const [kind, decision] of [["storage", storage], ["index", index]]) if (decision) store.db.exec(`INSERT INTO rights VALUES ('${project}', '${id}', '${kind}', '${decision}', 'basis', 'person', 't')`);
  };
  add("gefi", "good", "a", "approved", "granted", "granted");
  add("gefi", "waiting", "b", "quarantine", "granted", "granted");
  add("gefi", "withdrawn", "c", "withdrawn", "granted", "granted");
  add("gefi", "denied", "d", "approved", "granted", "denied");
  add("gefi", "unknown", "e", "approved", "unknown", "granted");
  add("gefi", "silent", "f", "approved", "granted", null);
  add("gefi", "elsewhere", "9", "approved", "granted", null);
  store.db.exec("INSERT INTO rights VALUES ('gefi', 'elsewhere', 'rag', 'granted', 'basis', 'person', 't')");
  add("other", "theirs", "a", "approved", "granted", "granted");
  const env = { ...base, ...access, INTEL_PROJECT: "gefi" } as unknown as ReaderEnv, jwt = await token();
  const ask = async (path: string, init: RequestInit = {}, assertion: string | null = jwt, using = env) => {
    const response = await reader(running).fetch(new Request(`https://intel.example${path}`, { ...init, headers: assertion ? { "Cf-Access-Jwt-Assertion": assertion } : {} }), using);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return [response.status, await response.json()];
  };
  assert.deepEqual(await ask("/api/v1/artifacts/good"), [200, { artifact_id: "good", sha256: "a".repeat(64), bytes: 5, media_type: "text/plain" }]);
  for (const id of ["waiting", "withdrawn", "denied", "unknown", "silent", "elsewhere", "theirs", "absent", "good/../good2", "good'--", ""]) assert.deepEqual(await ask(`/api/v1/artifacts/${id}`), [404, { error: "not_found" }], id);
  assert.deepEqual(await ask("/api/v1/artifacts/good", {}, null), [403, { error: "forbidden" }]);
  assert.deepEqual(await ask("/api/v1/artifacts/absent", {}, null), [403, { error: "forbidden" }]);
  for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await ask("/api/v1/artifacts/good", { method }))[0], 405);
  assert.equal((await ask("/api/v1/artifacts/good", {}, jwt, { ...env, INTEL_PROJECT: undefined }))[0], 404);
  store.db.exec("DROP TABLE rights");
  assert.deepEqual(await ask("/api/v1/artifacts/good"), [503, { error: "store_unavailable" }]);
  await assert.rejects(select(env.INTEL_DB, "DELETE FROM artifacts"));
  await assert.rejects(select(env.INTEL_DB, "SELECT 1; DELETE FROM artifacts"));
});

test("the source keeps each Worker to its declared powers", () => {
  const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const files = readdirSync(new URL(".", import.meta.url)).filter((name) => name.endsWith(".ts") && name !== "workers.test.ts");
  assert.deepEqual(files.sort(), ["access.ts", "collector.ts", "egress.ts", "envelope.ts", "gate.ts", "indexer.ts", "reader.ts"]);
  for (const name of files) {
    assert.doesNotMatch(read(name), /\b(eval|WebSocket|connect|importScripts|Function)\s*\(|\bimport\s*\(|\bnode:|cloudflare:/, name);
    if (name !== "egress.ts") assert.doesNotMatch(read(name), /(?<!async )\bfetch\b/, name);
    for (const [, from] of read(name).matchAll(/from "([^"]+)"/g)) assert.match(from, /^\.\.?\/[a-z0-9.-]+$/, name);
  }
  assert.doesNotMatch(read("reader.ts"), /\.(put|delete|send|sendBatch|batch|exec|run)\(|INTEL_ARTIFACTS/);
  assert.equal(read("reader.ts").match(/\.prepare\(/g)?.length, 1);
  assert.doesNotMatch(read("indexer.ts"), /egress|\.(put|delete|send)\(/);
});
