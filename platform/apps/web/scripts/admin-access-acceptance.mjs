// Read-only canonical owner API on the explicitly authorized existing disposable database.
// Never migrates, seeds, admits a model, creates a grant or accepts an API mutation.
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { readFileSync, appendFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const database = new URL(process.env.GEFI_CASH_DATABASE_URL ?? "invalid:");
assert.equal(database.protocol, "postgres:");
assert.equal(database.host, "127.0.0.1:3889");
assert.equal(database.pathname, "/gefi_s03_design_cash_fresh");
const org = "11111111-1111-4111-8111-111111111111";
const owner = "22222222-2222-4222-8222-222222222222";
const fromDb = createRequire(resolve(platform, "packages/db/package.json"));
const { default: postgres } = await import(pathToFileURL(fromDb.resolve("postgres")).href);
const sql = postgres(database.href, { max: 1, onnotice: () => {} });
try {
  const rows = await sql`select u.identity_subject, m.role from users u join memberships m on m.user_id=u.id where u.id=${owner} and m.organization_id=${org}`;
  assert.equal(rows.length, 1); assert.equal(rows[0].identity_subject, "github|1072"); assert.equal(rows[0].role, "owner");
} finally { await sql.end(); }
const { createRuntime } = await import(pathToFileURL(resolve(platform, "apps/api/src/runtime.ts")).href);
const runtime = createRuntime({ GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: org, DATABASE_URL: database.href }, {
  mode: "authenticated", identityEnvironment: "dev", audience: "admin-fixture",
  verifyIdentity: async req => {
    if (req.headers.get("authorization") !== "Bearer gho_cashowner") return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: "github|1072", aud: "admin-fixture", iat, exp: iat + 60 } };
  },
});
const modeFile = "/private/tmp/s03-admin-access-mode.txt";
const traceFile = "/private/tmp/s03-admin-access-trace.jsonl";
const api = createServer(async (req, res) => {
  if (req.method !== "GET" || !["/v1/auth/me", "/v1/projects"].includes(req.url)) { res.writeHead(405); res.end("Read-only fixture: only identity and project GETs are served"); return; }
  try {
    const result = await runtime.app.request(req.url, { method: "GET", headers: req.headers });
    const bytes = Buffer.from(await result.arrayBuffer());
    appendFileSync(traceFile, JSON.stringify({ at: new Date().toISOString(), route: req.url, method: "GET", status: result.status, source: "actual canonical Hono/PostgreSQL" }) + "\n");
    res.writeHead(result.status, Object.fromEntries(result.headers)); res.end(bytes);
  } catch { res.writeHead(500); res.end("Actual local owner read failed"); }
});
const proxy = createServer((req, res) => {
  const target = new URL(req.url, "http://127.0.0.1:4126").pathname === "/api/workspace/access";
  let mode = "pass"; try { mode = readFileSync(modeFile, "utf8").trim(); } catch {}
  if (target && mode === "unavailable") { res.writeHead(503, { "Cache-Control": "no-store" }); res.end(); return; }
  const headers = { ...req.headers, host: "127.0.0.1:4125" };
  if (target) { delete headers.authorization; if (mode !== "signed_out") headers.authorization = "Bearer gho_cashowner"; }
  const upstream = request({ hostname: "127.0.0.1", port: 4125, path: req.url, method: req.method, headers }, response => {
    if (target && mode === "slow") {
      const chunks = []; response.on("data", chunk => chunks.push(chunk)); response.on("end", () => setTimeout(() => { res.writeHead(response.statusCode, response.headers); res.end(Buffer.concat(chunks)); }, 8000));
    } else { res.writeHead(response.statusCode, response.headers); response.pipe(res); }
  });
  upstream.on("error", () => { res.writeHead(502); res.end("Local web build unavailable"); }); req.pipe(upstream);
});
api.listen(4127, "127.0.0.1"); proxy.listen(4126, "127.0.0.1");
process.stdout.write("Read-only real owner API4127; fixture identity proxy4126→web4125; existing disposable PostgreSQL3889 only\n");
process.on("SIGINT", async () => {
  api.closeAllConnections?.(); proxy.closeAllConnections?.(); api.close(); proxy.close();
  await Promise.allSettled([runtime.repository.close(), runtime.readiness.close()]); process.exit();
});
