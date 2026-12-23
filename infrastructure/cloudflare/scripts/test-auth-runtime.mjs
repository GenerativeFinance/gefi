// Real workerd + D1 + R2 + service binding; only GitHub HTTP is mocked.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { MIGRATIONS_DIRECTORY, applyMigrations, createdObjects, readMigrations } from "./d1-migrations.mjs";
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, Response, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const { build } = wranglerRequire("esbuild");
const bundle = async name => (await build({ entryPoints: [`workers/${name}/src/index.ts`], bundle: true, write: false, format: "esm", platform: "browser", target: "es2022" })).outputFiles[0].text;
const apiScript = await bundle("api");
const authScript = await bundle("auth");
const signingKey = "fixture-edge-signing-key-32-characters-minimum";
const apiWorker = (name, bindings, services, region = "us") => ({
  name, modules: true, script: apiScript, compatibilityDate: "2026-04-01", compatibilityFlags: ["nodejs_compat"],
  bindings: {
    WORKER_REGION: region, SITE_PUBLIC_URL: "https://gefi.io", AUTH_USER_AUDIENCE: `gefi-api:user:${bindings.ENVIRONMENT}`,
    FEDERATION_INTERNAL_TOKEN: "service-secret", ...bindings,
  },
  serviceBindings: { AUTH: `auth-${bindings.ENVIRONMENT}`, ...services },
  d1Databases: { DB: `auth-runtime-${region}` }, r2Buckets: ["ARTIFACTS"],
});
const READINESS_KEY = "fixture-readiness-key";
const readyWorker = (name, auth) => ({
  ...apiWorker(name, { ENVIRONMENT: "staging", API_PUBLIC_URL: "https://staging-api.gefi.io", READINESS_KEY },
    { AUTH: auth, COMPLIANCE: "compliance-stub", VECTORS: "vectors-stub" }),
  d1Databases: { DB: `readiness-${name}` }, kvNamespaces: ["CACHE"],
});
let providerStatus = 200;
let providerCalls = 0;
// `issuers` differs from the environment only where a test needs a signed-in user: GitHub is accepted in dev alone (#1256).
const authWorker = (environment, issuers = environment, name = `auth-${environment}`) => ({
  name, modules: true, script: authScript, compatibilityDate: "2026-12-01",
  bindings: { GITHUB_OAUTH_CLIENT_ID: `fixture-app-${environment}`, GITHUB_OAUTH_CLIENT_SECRET: "test-secret", AUTH_USER_AUDIENCE: `gefi-api:user:${environment}`, AUTH_ENVIRONMENT: issuers, GOOGLE_OAUTH_CLIENT_ID: `fixture-google-${environment}` },
  outboundService: async req => {
    assert.equal(req.url, `https://api.github.com/applications/fixture-app-${environment}/token`);
    assert.equal(req.method, "POST");
    providerCalls++;
    return new Response(JSON.stringify({ app: { client_id: `fixture-app-${environment}` }, user: { id: 123, type: "User" } }), { status: providerStatus, headers: { "Content-Type": "application/json" } });
  },
});
// Miniflare 5 exposes the supported converter for the v4-style test fixture.
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [
  apiWorker("api", { FEDERATION_PUBLIC_REFERENCE_MODE: "true", ENVIRONMENT: "dev", API_PUBLIC_URL: "http://localhost:8787" }),
  apiWorker("edge", { ENVIRONMENT: "prod", API_PUBLIC_URL: "https://api.gefi.io", INTERNAL_SIGNING_KEY: signingKey }, { REGIONAL_EU: "eu", AUTH: "auth-prod-routing" }),
  apiWorker("edge-without-eu", { ENVIRONMENT: "prod", API_PUBLIC_URL: "https://api.gefi.io", INTERNAL_SIGNING_KEY: signingKey }, { AUTH: "auth-prod-routing" }),
  apiWorker("eu", { ENVIRONMENT: "prod", API_PUBLIC_URL: "https://eu.api.gefi.io", INTERNAL_SIGNING_KEY: signingKey }, { AUTH: "auth-prod-routing" }, "eu"),
  authWorker("dev"),
  authWorker("prod"),
  authWorker("prod", "dev", "auth-prod-routing"),
  // #1219 readiness: a staging API Worker with every binding it requires (Vectorize is a wrapped
  // an RPC stub because workerd has no local index), and one whose auth service is bound but unconfigured.
  readyWorker("ready-staging", "auth-staging"),
  readyWorker("ready-auth-unconfigured", "auth-unconfigured"),
  authWorker("staging"),
  { name: "auth-unconfigured", modules: true, script: authScript, compatibilityDate: "2026-12-01", bindings: { AUTH_USER_AUDIENCE: "gefi-api:user:staging" } },
  { name: "compliance-stub", modules: true, script: "export default { fetch(r) { return new URL(r.url).pathname === '/health' ? Response.json({ ok: true }) : new Response(null, { status: 404 }); } };" },
  { name: "vectors-stub", modules: true, compatibilityDate: "2026-04-01", script: "import { WorkerEntrypoint } from 'cloudflare:workers'; export default class extends WorkerEntrypoint { async describe() { return { dimensions: 0 }; } }" },
  // Two empty D1 databases for #1218: one built from the whole journal, one upgraded from 0005 with rows in place.
  { name: "d1-clean", modules: true, script: "export default { fetch() { return new Response(null, { status: 204 }); } };", d1Databases: { DB: "d1-clean" } },
  { name: "d1-upgrade", modules: true, script: "export default { fetch() { return new Response(null, { status: 204 }); } };", d1Databases: { DB: "d1-upgrade" } },
] }));
let checks = 0;
const path = "/v1/federation/rounds/r1";
const call = (route, token, method = "GET", body, participantToken = "participant-secret") => mf.dispatchFetch(`http://localhost:8787${route}`, {
  method, headers: { Authorization: `Bearer ${token}`, "X-Participant-Token": participantToken, "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
async function check(route, token, status, method = "GET", body, secret) {
  const res = await call(route, token, method, body, secret);
  assert.equal(res.status, status, `${method} ${route}: ${await res.text()}`); checks++;
}
// Every migration in workers/api/migrations, in journal order, through the loader both harnesses share (#1217).
let journal;
async function migrate(db) {
  journal = await applyMigrations(db);
}
// The newest migration's objects, and migration 0005's five triggers by name, must exist in workerd's D1.
const ATTEMPT_TRIGGERS = ["immutable_model_run_attempt_delete", "immutable_model_run_attempt_update", "immutable_model_run_evidence",
  "model_run_attempt_matches_parent", "retained_replayed_model_run"];
async function checkJournal(db) {
  const present = new Set((await db.prepare("SELECT type || ':' || name AS object FROM sqlite_master").all()).results.map(row => row.object));
  const newest = readMigrations().at(-1);
  const expected = [...createdObjects(newest.statements), ...ATTEMPT_TRIGGERS.map(name => ({ type: "trigger", name }))];
  const missing = expected.filter(({ type, name }) => !present.has(`${type}:${name}`)).map(({ type, name }) => `${type} ${name}`);
  assert.deepEqual(missing, [], `D1 lacks objects of ${newest.name} or 0005: ${missing.join(", ")}`);
  assert.equal(journal.at(-1).name, newest.name, "the loader applied the newest migration");
  checks++;
}

// #1218: a passed exact replay must carry a runner identity, in workerd's D1 as in node:sqlite (replay.test.ts).
const SHA = "a".repeat(64), OTHER = "b".repeat(64);
const MATCHING = { status: "passed", runner_provider: "openai", runner_model_string: "gpt-test", output_sha: SHA };
const IDENTITY_MATRIX = [
  ["passed, matching provider, model and digest", MATCHING, "stored"],
  ["passed, wrong provider", { ...MATCHING, runner_provider: "deterministic" }, /CHECK/],
  ["passed, wrong model", { ...MATCHING, runner_model_string: "gpt-other" }, /CHECK/],
  ["passed, wrong output digest", { ...MATCHING, output_sha: OTHER }, /CHECK/],
  ["blocked, no runner", { status: "blocked" }, "stored"],
  ["passed, runner provider NULL", { ...MATCHING, runner_provider: null }, /exact_replay_identity_required/],
  ["passed, runner model NULL", { ...MATCHING, runner_model_string: null }, /exact_replay_identity_required/],
  ["passed, both NULL", { ...MATCHING, runner_provider: null, runner_model_string: null }, /exact_replay_identity_required/],
  ["passed, runner provider blank", { ...MATCHING, runner_provider: " " }, /exact_replay_identity_required/],
];
// The upgrade starts from the journal as it stood when 0005 was the newest migration (found by number, not listed).
const UPGRADE_BASE = readMigrations().find(m => m.name.startsWith("0005_")).name;
const EXCEPTIONS = readFileSync(new URL("../workers/api/queries/exact_replay_identity_exceptions.sql", import.meta.url), "utf8");
async function seedRun(db) {
  await db.exec([
    "INSERT INTO tenants (id,slug,display_name,jurisdiction,entity_type,status,created_at,updated_at) VALUES ('t1','t1','T1','us','institutional','active',1,1);",
    "INSERT INTO models (id,slug,developer_tenant_id,jurisdiction,name,category,risk_class,created_at,updated_at) VALUES ('m1','m1','t1','us','M1','risk','low',1,1);",
    `INSERT INTO model_versions (id,model_id,version,artifact_r2_key,artifact_sha256,artifact_size,created_at) VALUES ('v1','m1','1.0.0','k','${"0".repeat(64)}',1,1);`,
    `INSERT INTO model_runs (id,model_id,version_id,tenant_id,user_id,jurisdiction,provider,model_string,input_sha,output_sha,input_json,output_json,created_at) VALUES ('r1','m1','v1','t1',NULL,'us','openai','gpt-test','${SHA}','${SHA}','{}','{"text":"x"}',1);`,
  ].join("\n"));
}
async function insertAttempt(db, id, values) {
  const row = { id, parent_run_id: "r1", tenant_id: "t1", mode: "exact_replay", status: "blocked", reason: "r", original_provider: "openai",
    original_model_string: "gpt-test", runner_provider: null, runner_model_string: null, input_sha: SHA, original_output_sha: SHA, output_sha: null,
    output_json: null, created_at: 1, ...values };
  const keys = Object.keys(row);
  await db.prepare(`INSERT INTO model_run_attempts (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).bind(...Object.values(row)).run();
}
const refusal = async promise => { try { await promise; return null; } catch (error) { return String(error?.message ?? error); } };
const attemptRows = async db => JSON.stringify((await db.prepare("SELECT * FROM model_run_attempts ORDER BY id").all()).results);

async function checkReplayIdentity() {
  // Clean install: the loader applies exactly the directory, then every case behaves as in storage.
  const clean = await mf.getD1Database("DB", "d1-clean");
  const applied = await applyMigrations(clean);
  assert.deepEqual(applied.map(m => m.name), readdirSync(MIGRATIONS_DIRECTORY).filter(f => f.endsWith(".sql")).sort(), "clean install applies the whole directory");
  await seedRun(clean);
  for (const [index, [name, values, expected]] of IDENTITY_MATRIX.entries()) {
    const error = await refusal(insertAttempt(clean, `c${index}`, values));
    if (expected === "stored") assert.equal(error, null, `${name}: stored in workerd D1`);
    else assert.match(error ?? "stored", expected, `${name}: refused in workerd D1`);
    checks++;
  }
  assert.deepEqual((await clean.prepare(EXCEPTIONS).all()).results, [], "no exception on a database built with 0006");
  checks++;

  // Upgrade: 0001–0005 with the five rows 0005 alone accepts, then the rest of the journal.
  const upgrade = await mf.getD1Database("DB", "d1-upgrade");
  await applyMigrations(upgrade, { through: UPGRADE_BASE });
  await seedRun(upgrade);
  const accepted = [["u1", MATCHING], ["u2", { status: "blocked" }], ["u3", { ...MATCHING, runner_provider: null }],
    ["u4", { ...MATCHING, runner_model_string: null }], ["u5", { ...MATCHING, runner_provider: null, runner_model_string: null }]];
  for (const [id, values] of accepted) await insertAttempt(upgrade, id, values);
  const before = await attemptRows(upgrade);
  const rest = await applyMigrations(upgrade, { after: UPGRADE_BASE });
  assert.ok(rest.some(m => m.name.startsWith("0006_")), "the upgrade applies 0006");
  assert.equal(await attemptRows(upgrade), before, "the upgrade leaves every existing attempt byte-identical");
  assert.deepEqual((await upgrade.prepare(EXCEPTIONS).all()).results.map(row => row.id), ["u3", "u4", "u5"], "the exception query finds exactly the three");
  assert.match(await refusal(insertAttempt(upgrade, "u6", { ...MATCHING, runner_provider: null })) ?? "stored", /exact_replay_identity_required/, "a new NULL-identity pass is refused");
  assert.equal(await refusal(insertAttempt(upgrade, "u7", MATCHING)), null, "a new matching pass is stored");
  assert.equal(await refusal(insertAttempt(upgrade, "u8", { status: "blocked" })), null, "a new blocked attempt is stored");
  checks += 6;
}

async function checkRegionalAuth() {
  const db = await mf.getD1Database("DB", "eu");
  await migrate(db);
  await db.exec([
    "INSERT INTO tenants (id,slug,display_name,jurisdiction,entity_type,status,created_at,updated_at) VALUES ('eu-member','eu-member','EU Member','eu','institutional','active',1,1);",
    "INSERT INTO users (id,auth0_sub,email,primary_tenant_id,jurisdiction,created_at) VALUES ('eu-user','github|123','eu@example.test','eu-member','eu',1);",
    `INSERT INTO memberships (tenant_id,user_id,jurisdiction,roles_json,created_at) VALUES ('eu-member','eu-user','eu','["admin"]',1);`,
  ].join("\n"));
  // #1256: with both apps' credentials bound, staging and prod refuse a GitHub token without calling GitHub.
  for (const environment of ["staging", "prod"]) {
    const verifier = await mf.getWorker(`auth-${environment}`), calls = providerCalls;
    const refused = await verifier.fetch("https://gefi-auth/v1/verify", { method: "POST", headers: { Authorization: "Bearer gho_valid" } });
    assert.deepEqual([refused.status, (await refused.json()).error, providerCalls], [401, "auth_invalid", calls]);
    checks++;
  }
  const edge = await mf.getWorker("edge");
  const disconnected = await mf.getWorker("edge-without-eu");
  const regional = await mf.getWorker("eu");
  const headers = { Authorization: "Bearer gho_valid" };
  const target = "https://api.gefi.io/v1/auth/me?region=eu";
  const direct = await regional.fetch("https://eu.api.gefi.io/v1/auth/me", { headers });
  assert.equal(direct.status, 401);
  assert.equal((await direct.json()).error, "edge_jwt_required");
  checks++;

  const forwarded = await edge.fetch(target, { headers });
  assert.equal(forwarded.status, 200);
  assert.equal(forwarded.headers.get("X-Gefi-Forwarded"), "true");
  assert.equal((await forwarded.json()).user.tenant_id, "eu-member");
  checks++;

  const local = await disconnected.fetch("https://api.gefi.io/v1/auth/me?region=us", { headers });
  assert.equal(local.status, 200);
  assert.equal((await local.json()).user.tenant_id, "a");
  checks++;

  const callsBeforeOutage = providerCalls;
  const unavailable = await disconnected.fetch(target, { headers });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error, "region_unavailable");
  assert.equal(providerCalls, callsBeforeOutage);
  checks++;

  const serviceAsUser = await edge.fetch(target, { headers: { Authorization: "Bearer service-secret" } });
  assert.equal(serviceAsUser.status, 401);
  assert.equal((await serviceAsUser.json()).error, "auth_invalid");
  assert.equal(providerCalls, callsBeforeOutage);
  checks++;

  providerStatus = 503;
  const providerOutage = await edge.fetch(target, { headers });
  assert.equal(providerOutage.status, 503);
  assert.equal((await providerOutage.json()).error, "auth_unavailable");
  providerStatus = 200;
  checks++;
}

// #1219: the private readiness route over real workerd service bindings, called twice as the issue asks.
async function checkReadiness() {
  const configured = await mf.getWorker("ready-staging");
  const unconfigured = await mf.getWorker("ready-auth-unconfigured");
  const url = "https://staging-api.gefi.io/_ready";
  const ready = await configured.fetch(url, { headers: { "X-Gefi-Readiness-Key": READINESS_KEY } });
  const readyBody = await ready.text();
  assert.equal(ready.status, 200, `readiness with every binding: ${readyBody}`);
  assert.deepEqual(JSON.parse(readyBody), { ok: true, worker: "gefi-api", role: "staging", checks: {
    d1: "ready", kv: "ready", r2: "ready", vectorize: "ready", auth: "ready", auth_audience: "ready", compliance: "ready" } });
  checks++;

  const notReady = await unconfigured.fetch(url, { headers: { "X-Gefi-Readiness-Key": READINESS_KEY } });
  const notReadyBody = await notReady.json();
  assert.equal(notReady.status, 503, "readiness with the auth service unconfigured");
  assert.equal(notReadyBody.ok, false);
  assert.equal(notReadyBody.checks.auth, "failed");
  assert.deepEqual(Object.entries(notReadyBody.checks).filter(([, state]) => state !== "ready").map(([name]) => name), ["auth"]);
  checks++;

  // Public liveness on the same unconfigured Worker still says 200: the gap readiness closes.
  assert.equal((await unconfigured.fetch("https://staging-api.gefi.io/health")).status, 200);
  for (const headers of [{}, { "X-Gefi-Readiness-Key": "wrong" }, { Authorization: "Bearer gho_valid" }]) {
    const hidden = await configured.fetch(url, { headers });
    const text = await hidden.text();
    assert.equal(hidden.status, 404, `anonymous readiness: ${text}`);
    assert.deepEqual(JSON.parse(text), { ok: false, error: "not_found", path: "/_ready" }, "the anonymous 404 names no binding");
  }
  checks += 2;
}

try {
  await checkReadiness();
  const db = await mf.getD1Database("DB", "api");
  await migrate(db);
  await checkJournal(db);
  await db.exec([
    "INSERT INTO tenants (id,slug,display_name,jurisdiction,entity_type,status,created_at,updated_at) VALUES ('owner','owner','Owner','us','institutional','active',1,1),('a','a','A','us','data_provider','active',1,1),('b','b','B','us','data_provider','active',1,1);",
    "INSERT INTO users (id,auth0_sub,email,primary_tenant_id,jurisdiction,created_at) VALUES ('u1','github|123','a@example.test','a','us',1);",
    `INSERT INTO memberships (tenant_id,user_id,jurisdiction,roles_json,created_at) VALUES ('a','u1','us','["admin"]',1);`,
    "INSERT INTO models (id,slug,developer_tenant_id,jurisdiction,name,category,risk_class,created_at,updated_at) VALUES ('m1','m1','owner','us','M1','risk','low',1,1);",
    "INSERT INTO federation_rounds (id,model_id,jurisdiction,round_number,status,secure_aggregation,dp_noise_multiplier,created_at,updated_at) VALUES ('r1','m1','us',1,'collect',0,0,1,1);",
    `INSERT INTO federation_participants (id,round_id,tenant_id,jurisdiction,status,invited_at,node_token_hash) VALUES ('p1','r1','a','us','accepted',1,'${createHash("sha256").update("participant-secret").digest("hex")}');`,
  ].join("\n"));
  await checkReplayIdentity();
  await checkRegionalAuth();
  await check(path, "gho_valid", 200);
  await check("/v1/auth/me", "gho_valid", 200);
  await check(path, "service-secret", 401);
  providerStatus = 404; await check(path, "gho_valid", 401);
  providerStatus = 503; await check(path, "gho_valid", 503);
  const payload = { participant_id: "p1", tenant_id: "a", vector: [1, 2], sample_count: 2 };
  await check(`${path}/updates`, "service-secret", 403, "POST", { ...payload, tenant_id: "b" });
  await check(`${path}/updates`, "service-secret", 401, "POST", payload, "wrong-secret");
  // Valid service submission succeeds during a user-provider outage.
  await check(`${path}/updates`, "service-secret", 201, "POST", payload);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM federation_updates").first()).n, 1);
  providerStatus = 200;
  await db.exec(`UPDATE memberships SET tenant_id='b'; UPDATE users SET primary_tenant_id='b';`);
  await check(path, "gho_valid", 403);
  await check(`${path}/invite`, "gho_valid", 403, "POST", { tenant_id: "b", jurisdiction: "us" });
  await check(`${path}/aggregate`, "gho_valid", 403, "POST", {});
  await db.exec("DELETE FROM memberships;");
  await check(path, "gho_valid", 403);
  console.log(`PASS: ${checks} workerd authentication/tenancy checks; ${journal.length} real D1 migrations (${journal.map(m => m.name).join(", ")}) and R2 submission; GitHub HTTP mocked.`);
} finally { await mf.dispose(); }
