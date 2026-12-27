// Builds the rendered configs with `wrangler deploy --dry-run` and runs the three Workers together in the local Workers runtime,
// over its own D1, R2 and Queue. No account, credential or network is used, and nothing is kept (#1605, #1607, #1618, #1619).
//
//   node local_check.mjs <directory written by `intel_plan.py plan --out`> [receipt.json]      needs `pnpm install` in platform/
//
// It is not evidence about a deployed Worker: Access, routes, live limits and Cloudflare's own queue settings are not covered.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const [plan, out] = process.argv.slice(2);
const here = new URL(".", import.meta.url), platform = new URL("../../../../platform/", here);
const web = createRequire(new URL("apps/web/package.json", platform));
const wranglerPackage = web.resolve("wrangler/package.json"), wrangler = createRequire(wranglerPackage);
const { Miniflare, convertV4MiniflareOptions } = wrangler("miniflare");
const run = promisify(execFile), folder = mkdtempSync(join(tmpdir(), "gefi-intel-workers-"));
const env = { PATH: process.env.PATH, HOME: folder, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false" };
const checks = {};
const workers = ["collector", "indexer", "reader"];

async function build(name, main) {
  const config = JSON.parse(readFileSync(join(folder, `${name}.wrangler.json`), "utf8"));
  const file = join(folder, `${name}.build.json`);
  writeFileSync(file, JSON.stringify({ ...config, main }));
  const target = join(folder, "built", main.replaceAll("/", "-"));
  const { stdout } = await run(process.execPath, [join(wranglerPackage, "../bin/wrangler.js"), "deploy", "--dry-run", "--config", file, "--outdir", target], { cwd: folder, env });
  const script = readdirSync(target).find((entry) => entry.endsWith(".js"));
  return { stdout, code: readFileSync(join(target, script), "utf8") };
}

// The shipped Workers always halt, so the runs below supply what the owner has not approved: usage, a budget and keys, all synthetic.
const RELEASED = `import fixtures from "../shutdown-fixtures.v1.json";
const usage = async () => ({ observed_at: new Date().toISOString().slice(0, 19) + "Z", counters: { "reader.requests": 0, "metadata.storage_bytes": 0 }, spend_minor: 0 });
const options = { usage, limits: { ...fixtures.limits, budget: { ...fixtures.limits.budget, approval: { ...fixtures.limits.budget.approval, date: "2020-01-01" } } } };\n`;
const HARNESS = {
  collector: `import { deliver } from "./collector.ts";
export default { async fetch(request, env) { const { fields, text } = await request.json(); return Response.json({ id: await deliver(env, fields, new TextEncoder().encode(text)) }); } };`,
  indexer: `import { indexer } from "./indexer.ts";\n${RELEASED}export default indexer(options);`,
  reader: `import { reader } from "./reader.ts";\n${RELEASED}export default reader(options);`,
};

let runtime;
try {
  cpSync(plan, folder, { recursive: true });
  cpSync(new URL("../shutdown-fixtures.v1.json", here), join(folder, "shutdown-fixtures.v1.json"));
  for (const name of workers) writeFileSync(join(folder, "workers", `${name}-harness.ts`), HARNESS[name]);
  const shipped = Object.fromEntries(await Promise.all(workers.map(async (name) => [name, await build(name, `workers/${name}.ts`)])));
  for (const name of workers) checks[`${name}: wrangler builds the rendered config without deploying`] = shipped[name].stdout.includes("--dry-run: exiting now");
  const harness = {};
  for (const name of workers) harness[name] = await build(name, `workers/${name}-harness.ts`);

  const secret = Buffer.alloc(32, 7).toString("base64");
  const keys = JSON.stringify([{ key_id: "synthetic-1", secret, issuer: "gefi-intel-collector", project: "gefi", repository: "GenerativeFinance/gefi", not_before: 0, not_after: null, revoked: false }]);
  const algorithm = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
  const pair = await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"]);
  const jwk = { ...await crypto.subtle.exportKey("jwk", pair.publicKey), kid: "k1" };
  const common = { modules: true, compatibilityDate: "2026-12-01" };
  const stores = { d1Databases: { INTEL_DB: "metadata" }, r2Buckets: { INTEL_ARTIFACTS: "artifacts" } };
  const open = { INTEL_KILL_SWITCH: "released", INTEL_INGEST_KEYS: keys };
  const access = { INTEL_ACCESS_ISSUER: "https://team.example", INTEL_ACCESS_AUDIENCE: "aud-1", INTEL_ACCESS_KEYS: JSON.stringify({ keys: [jwk] }), INTEL_PROJECT: "gefi" };
  runtime = new Miniflare(convertV4MiniflareOptions({ workers: [
    { name: "collector", ...common, script: harness.collector.code, r2Buckets: stores.r2Buckets, queueProducers: { INTEL_INGEST: "ingest" }, bindings: open },
    { name: "indexer", ...common, script: harness.indexer.code, ...stores, queueConsumers: { ingest: { maxBatchSize: 10, maxBatchTimeout: 1, maxRetries: 3 } }, bindings: open },
    { name: "reader", ...common, script: harness.reader.code, ...stores, bindings: { ...open, ...access } },
    { name: "reader-shipped", ...common, script: shipped.reader.code, ...stores, bindings: { ...open, ...access } },
    { name: "reader-engaged", ...common, script: harness.reader.code, ...stores, bindings: { ...open, ...access, INTEL_KILL_SWITCH: "engaged" } },
  ] }));
  const db = await runtime.getD1Database("INTEL_DB", "indexer"), collector = await runtime.getWorker("collector"), queue = await runtime.getQueueProducer("INTEL_INGEST", "collector");
  const migrations = new URL("ci/intelligence/store/migrations/", platform);
  const files = readdirSync(migrations).sort();
  // D1 takes one statement at a time. Only inside a trigger's body does `;` not end a statement.
  for (const file of files) {
    const text = readFileSync(new URL(file, migrations), "utf8").replace(/^\s*--.*$/gm, "");
    const statements = text.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g).map((statement) => statement.trim());
    await db.batch(statements.map((statement) => db.prepare(statement)));
  }
  await db.prepare("INSERT INTO projects VALUES ('gefi', '2026-12-27T00:00:00Z')").run();

  const now = Math.floor(Date.now() / 1000);
  const fields = (nonce, run_id = 7) => ({ key_id: "synthetic-1", issuer: "gefi-intel-collector", audience: "gefi-intel-indexer", project: "gefi", repository: "GenerativeFinance/gefi",
    revision: "a".repeat(40), run_id, issued_at: now, expires_at: now + 300, nonce: nonce.repeat(22) });
  const deliver = async (values, text) => (await collector.fetch("http://collector/", { method: "POST", body: JSON.stringify({ fields: values, text }) })).json();
  const rows = async (sql) => (await db.prepare(sql).all()).results;
  const until = async (done) => { for (let tries = 0; tries < 60; tries++) { if (await done()) return true; await new Promise((resolve) => setTimeout(resolve, 250)); } return false; };

  const { id } = await deliver(fields("a"), "{\"evidence\":1}\n");
  checks["a delivery crosses R2 and the queue into one D1 row"] = await until(async () => (await rows("SELECT message_id FROM ingest_deliveries")).some((row) => row.message_id === id));
  await deliver(fields("b"), "{\"evidence\":1}\n");
  checks["the same evidence under a new nonce adds no row"] = await until(async () => (await rows("SELECT nonce FROM ingest_nonces")).length === 2)
    && (await rows("SELECT message_id FROM ingest_deliveries")).length === 1;
  await deliver(fields("a", 8), "{\"evidence\":1}\n");
  await queue.send("{");
  await queue.send({ not: "an envelope" });
  checks["a replayed nonce and two malformed messages become dead letters"] = await until(async () => (await rows("SELECT reason FROM ingest_dead_letters")).length === 3)
    && (await rows("SELECT reason FROM ingest_dead_letters ORDER BY reason")).map((row) => row.reason).join() === "envelope_invalid,envelope_invalid,replay"
    && (await rows("SELECT message_id FROM ingest_deliveries")).length === 1;

  const digest = "a".repeat(64);
  await db.batch([`INSERT INTO batches VALUES ('gefi', 'b', 's', 'r', '${digest}', 'committed', 't')`, `INSERT INTO artifacts VALUES ('gefi', 'good', '${digest}', 5, 'text/plain', 'approved', 'b')`,
    "INSERT INTO rights VALUES ('gefi', 'good', 'storage', 'granted', 'basis', 'person', 't')", "INSERT INTO rights VALUES ('gefi', 'good', 'index', 'granted', 'basis', 'person', 't')"].map((sql) => db.prepare(sql)));
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const text = `${part({ alg: "RS256", kid: "k1" })}.${part({ iss: "https://team.example", aud: ["aud-1"], exp: now + 3600, iat: now, sub: "user-1", type: "app" })}`;
  const token = `${text}.${Buffer.from(await crypto.subtle.sign(algorithm.name, pair.privateKey, new TextEncoder().encode(text))).toString("base64url")}`;
  const ask = async (worker, headers) => { const response = await (await runtime.getWorker(worker)).fetch("https://intel.example/api/v1/artifacts/good", { headers }); return [response.status, (await response.json()).sha256]; };
  const signedIn = { "Cf-Access-Jwt-Assertion": token };
  checks["the reader answers a signed-in request with approved metadata"] = String(await ask("reader", signedIn)) === String([200, digest]);
  checks["the reader refuses a request without an Access token"] = (await ask("reader", {}))[0] === 403;
  checks["the shipped reader halts even with the switch released"] = (await ask("reader-shipped", signedIn))[0] === 503;
  checks["the reader halts with the switch engaged"] = (await ask("reader-engaged", signedIn))[0] === 503;

  const inputs = [...readdirSync(here).filter((name) => /\.(ts|mjs)$/.test(name) && !name.endsWith(".test.ts")).map((name) => new URL(name, here)), new URL("../isolation.v1.json", here),
    new URL("../limits.v1.json", here), new URL("../intel_plan.py", here), new URL("../shutdown-fixtures.v1.json", here), ...files.map((name) => new URL(name, migrations))]
    .map((url) => [url.pathname.split("/").at(-1), createHash("sha256").update(readFileSync(url)).digest("hex")]).sort(([a], [b]) => (a < b ? -1 : 1));
  const receipt = { schema: "gefi.intel-infra.workers-local-check.v1", passed: Object.values(checks).every(Boolean), checks, inputs: Object.fromEntries(inputs),
    runtime: { wrangler: wrangler("./package.json").version, miniflare: wrangler("miniflare/package.json").version, workerd: createRequire(wrangler.resolve("miniflare"))("workerd/package.json").version },
    scope: "local Workers runtime in memory; nothing was provisioned or deployed" };
  const receiptText = `${JSON.stringify(receipt, null, 1)}\n`;
  if (out) writeFileSync(out, receiptText);
  process.stdout.write(receiptText);
  process.exitCode = receipt.passed ? 0 : 1;
} finally {
  await runtime?.dispose();
  rmSync(folder, { recursive: true, force: true });
}
