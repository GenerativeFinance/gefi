// Real workerd + D1 + R2 + service binding; only GitHub HTTP is mocked.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, Response, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const { build } = wranglerRequire("esbuild");
const bundle = async name => (await build({ entryPoints: [`workers/${name}/src/index.ts`], bundle: true, write: false, format: "esm", platform: "browser", target: "es2022" })).outputFiles[0].text;
let providerStatus = 200;
// Miniflare 5 exposes the supported converter for the v4-style test fixture.
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [
  { name: "api", modules: true, script: await bundle("api"), compatibilityDate: "2026-04-01", compatibilityFlags: ["nodejs_compat"],
    bindings: { FEDERATION_PUBLIC_REFERENCE_MODE:"true", WORKER_REGION: "us", ENVIRONMENT: "dev", API_PUBLIC_URL: "http://localhost:8787", SITE_PUBLIC_URL: "http://localhost:8788", AUTH_USER_AUDIENCE: "gefi-api:user:dev", FEDERATION_INTERNAL_TOKEN: "service-secret" },
    serviceBindings: { AUTH: "auth" }, d1Databases: ["DB"], r2Buckets: ["ARTIFACTS"],
  },
  { name: "auth", modules: true, script: await bundle("auth"), compatibilityDate: "2026-12-01",
    bindings: { GITHUB_OAUTH_CLIENT_ID: "our-app", GITHUB_OAUTH_CLIENT_SECRET: "test-secret", AUTH_USER_AUDIENCE: "gefi-api:user:dev" },
    outboundService: async req => {
      assert.equal(req.url, "https://api.github.com/applications/our-app/token");
      assert.equal(req.method, "POST");
      return new Response(JSON.stringify({ app: { client_id: "our-app" }, user: { id: 123, type: "User" } }), { status: providerStatus, headers: { "Content-Type": "application/json" } });
    },
  },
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
try {
  const db = await mf.getD1Database("DB", "api");
  for (const file of ["0001_init_auth.sql", "0002_init_marketplace.sql", "0003_init_federation.sql", "0004_immutable_contribution_artifacts.sql"]) {
    const sql = await readFile(`workers/api/migrations/${file}`, "utf8");
    // D1 exec expects statements on individual lines.
    for(const statement of sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").split(/;(?=\s*(?:CREATE|INSERT|ALTER|DROP|PRAGMA|$))/i).filter(s=>s.trim()))await db.prepare(statement.trim()).run();
  }
  await db.exec([
    "INSERT INTO tenants (id,slug,display_name,jurisdiction,entity_type,status,created_at,updated_at) VALUES ('owner','owner','Owner','us','institutional','active',1,1),('a','a','A','us','data_provider','active',1,1),('b','b','B','us','data_provider','active',1,1);",
    "INSERT INTO users (id,auth0_sub,email,primary_tenant_id,jurisdiction,created_at) VALUES ('u1','github|123','a@example.test','a','us',1);",
    `INSERT INTO memberships (tenant_id,user_id,jurisdiction,roles_json,created_at) VALUES ('a','u1','us','["admin"]',1);`,
    "INSERT INTO models (id,slug,developer_tenant_id,jurisdiction,name,category,risk_class,created_at,updated_at) VALUES ('m1','m1','owner','us','M1','risk','low',1,1);",
    "INSERT INTO federation_rounds (id,model_id,jurisdiction,round_number,status,secure_aggregation,dp_noise_multiplier,created_at,updated_at) VALUES ('r1','m1','us',1,'collect',0,0,1,1);",
    `INSERT INTO federation_participants (id,round_id,tenant_id,jurisdiction,status,invited_at,node_token_hash) VALUES ('p1','r1','a','us','accepted',1,'${createHash("sha256").update("participant-secret").digest("hex")}');`,
  ].join("\n"));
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
  console.log(`PASS: ${checks} workerd authentication/tenancy checks; real D1 migrations and R2 submission; GitHub HTTP mocked.`);
} finally { await mf.dispose(); }
