// Local rehearsal of GEFI_MODE=staging (#1271): the real `src/serve.ts` entry point starts against an EMPTY disposable
// loopback PostgreSQL database, the real identity relay, and stand-ins for gefi-auth, the quant engine and the proof
// verifier. It prints the /ready body with the relay running and again with the relay stopped. Synthetic data only;
// no provider, hosted route or deployment is used.
//
//   TEST_STAGING_DATABASE_URL=postgres://user@127.0.0.1:5432/empty_db \
//     pnpm --dir platform --filter @gefi/api exec tsx scripts/staging-readiness-rehearsal.mts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { relayConfigFromEnvironment, startIdentityRelay } from "../src/identity-relay.js";

const databaseUrl = process.env.TEST_STAGING_DATABASE_URL;
if (!databaseUrl || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("TEST_STAGING_DATABASE_URL must name an empty disposable loopback PostgreSQL database");
}
const apiDir = fileURLToPath(new URL("..", import.meta.url));
const requireDb = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const postgres = requireDb("postgres");
const { drizzle } = requireDb("drizzle-orm/postgres-js");
const { migrate } = requireDb("drizzle-orm/postgres-js/migrator");
const organizationId = "12710000-0000-4000-8000-000000000001";

const db = postgres(databaseUrl, { max: 1 });
await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)) });
await db`insert into organizations(id,name,slug) values(${organizationId},'Staging rehearsal (synthetic)','staging-rehearsal')`;
await db.end();

const listen = async (handler: Parameters<typeof createServer>[1]) => {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
};
// Stand-in gefi-auth: the credential-free startup probe answers 401 auth_invalid, as the real verifier does.
const auth = await listen((_request, response) => { response.writeHead(401, { "content-type": "application/json" }); response.end('{"ok":false,"error":"auth_invalid"}'); });
const service = (name: string) => listen((_request, response) => { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ ok: true, service: name, mode: "demo" })); });
const quant = await service("gefi-quant-engine");
const verifier = await service("gefi-zk-verifier");
const directory = await mkdtemp(join(tmpdir(), "gefi-staging-"));
const socket = join(directory, "identity.sock");
const relay = await startIdentityRelay(relayConfigFromEnvironment({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: auth.origin }));
const port = 18000 + Math.floor(Math.random() * 1000);
const api = spawn("./node_modules/.bin/tsx", ["src/serve.ts"], {
  cwd: apiDir, stdio: ["ignore", "pipe", "pipe"],
  env: {
    PATH: process.env.PATH, GEFI_MODE: "staging", NODE_ENV: "production", PORT: String(port), DATABASE_URL: databaseUrl,
    GEFI_ORGANIZATION_ID: organizationId, GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: "gefi-api:user:staging",
    GEFI_IDENTITY_ENVIRONMENT: "staging", GEFI_BIND_HOST: "127.0.0.1", QUANT_ENGINE_URL: quant.origin, ZK_VERIFIER_URL: verifier.origin,
  },
});
let output = "";
api.stdout.on("data", chunk => { output += chunk; });
api.stderr.on("data", chunk => { output += chunk; });
try {
  for (let attempt = 0; attempt < 120 && !output.includes("listening"); attempt++) await wait(250);
  assert.match(output, /listening on port \d+; mode=staging storage=postgres/, output);
  const ready = async () => { const response = await fetch(`http://127.0.0.1:${port}/ready`); return { status: response.status, body: await response.json() }; };
  const running = await ready();
  console.log("startup:", output.trim().split("\n").at(-1));
  console.log("/ready with relay running:", JSON.stringify(running));
  await relay.close();
  const stopped = await ready();
  console.log("/ready with relay stopped:", JSON.stringify(stopped));
  assert.equal(running.body.mode, "staging"); assert.equal(running.body.ok, true);
  assert.equal(stopped.body.ok, false); assert.equal(stopped.body.dependencies.identity, "unavailable");
} finally {
  api.kill("SIGTERM");
  for (const { server } of [auth, quant, verifier]) server.close();
  await relay.close().catch(() => {});
  await rm(directory, { recursive: true, force: true });
}
