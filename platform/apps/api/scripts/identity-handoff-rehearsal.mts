// Offline operator rehearsal for the #61 handoff. The actual relay command and the actual canonical API entry point run
// as separate processes, in the documented order, against an EMPTY disposable PostgreSQL database. Only the private
// gefi-auth Worker is a stand-in: its real module answers on loopback with placeholder bindings, and its GitHub call is
// answered in this process. No OAuth app, secret, hosted route, provider call or deployment is used.
//
//   TEST_IDENTITY_HANDOFF_DATABASE_URL=postgres://user:pw@127.0.0.1:5432/empty_db \
//     pnpm --dir platform --filter @gefi/api exec tsx scripts/identity-handoff-rehearsal.mts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmod, lstat, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const databaseUrl = process.env.TEST_IDENTITY_HANDOFF_DATABASE_URL;
if (!databaseUrl || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("TEST_IDENTITY_HANDOFF_DATABASE_URL must name an empty disposable loopback PostgreSQL database");
}
const apiDir = fileURLToPath(new URL("..", import.meta.url));
const requireDb = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const postgres = requireDb("postgres");
const { drizzle } = requireDb("drizzle-orm/postgres-js");
const { migrate } = requireDb("drizzle-orm/postgres-js/migrator");
const worker = (await import(fileURLToPath(new URL("../../../../infrastructure/cloudflare/workers/auth/src/index.ts", import.meta.url)))).default as
  { fetch(request: Request, env: Record<string, string>): Promise<Response> };

// Placeholders only. The "secret" is a fixed fixture string the Worker needs to be present, never a credential.
const audience = "gefi-api:user:rehearsal";
const staged = { GITHUB_OAUTH_CLIENT_ID: "placeholder-client", GITHUB_OAUTH_CLIENT_SECRET: "placeholder-not-a-secret", AUTH_USER_AUDIENCE: audience, AUTH_ENVIRONMENT: "dev" };
const organizationId = "61000000-0000-4000-8000-0000000000a1";
const userId = "61000000-0000-4000-8000-0000000000a2";
const bearer = "gho_RehearsalFixture";
let bindings: Record<string, string> = staged;
let providerCalls = 0;
let revoked = false;
// The caller contract's membership roles (authorization.ts currentPrincipal).
const CONTRACT_ROLES = ["owner", "admin", "analyst", "developer", "regulator", "viewer", "reviewer", "support"];
const realFetch = globalThis.fetch;
const children: ChildProcess[] = [];
const servers: Server[] = [];
const observed: Record<string, unknown> = {};
let diagnostics = "";
const db = postgres(databaseUrl, { max: 1, onnotice: () => {} });
const directory = await mkdtemp(join(tmpdir(), "gefi-handoff-"));
await chmod(directory, 0o700);
const socket = join(directory, "auth.sock");

function start(args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, ["--import", "tsx", ...args], { cwd: apiDir, env: { PATH: process.env.PATH ?? "", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  let logs = "";
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (bytes) => { logs += bytes; });
  (child as ChildProcess & { logs?: () => string }).logs = () => logs;
  return { child, logs: () => logs };
}
async function until(process: ReturnType<typeof start>, text: string) {
  for (let i = 0; i < 300 && process.child.exitCode === null && !process.logs().includes(text); i++) await wait(50);
  return process.logs().includes(text);
}
async function exitOf(process: ReturnType<typeof start>) {
  if (process.child.exitCode === null && process.child.signalCode === null) await once(process.child, "exit");
  return process.child.exitCode;
}
async function stop(process: ReturnType<typeof start>, signal: NodeJS.Signals = "SIGTERM") {
  process.child.kill(signal);
  const started = performance.now();
  const code = await exitOf(process);
  return { code, ms: Math.round(performance.now() - started) };
}
const freePort = async () => { const s = createServer().listen(0, "127.0.0.1"); await once(s, "listening"); const { port } = s.address() as AddressInfo; s.close(); return port; };
const relayEnv = (origin: string) => ({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin });
const apiEnv = (port: number) => ({ NODE_ENV: "test", GEFI_MODE: "demo", PORT: String(port), DATABASE_URL: databaseUrl!,
  GEFI_ORGANIZATION_ID: organizationId, GEFI_IDENTITY_ENVIRONMENT: "dev", GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: audience });
// Startup errors surface as an uncaught throw; capture only the operator-facing message, never the environment.
const startupMessage = (logs: string) => logs.match(/Error: (The private identity verifier[^\n]*|PostgreSQL[^\n]*)/)?.[1];

try {
  const [state] = await db`select to_regclass('public.organizations') as existing`;
  assert.equal(state.existing, null, "the disposable database must be empty");
  await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)) });
  await db`insert into organizations(id,name,slug) values(${organizationId},'Rehearsal fixture','identity-rehearsal')`;
  await db`insert into users(id,email,display_name,identity_subject) values(${userId},'rehearsal@example.test','Rehearsal user','github|6199')`;
  await db`insert into memberships(organization_id,user_id,role) values(${organizationId},${userId},'developer')`;

  // gefi-auth stand-in on loopback. Its only outbound call is answered here.
  globalThis.fetch = async (input: RequestInfo | URL) => {
    assert.equal(String(input), "https://api.github.com/applications/placeholder-client/token");
    providerCalls++;
    if (revoked) return new Response(null, { status: 404 });
    return Response.json({ app: { client_id: "placeholder-client" }, user: { id: 6199, type: "User" }, expires_at: null });
  };
  const auth = createServer(async (incoming, outgoing) => {
    const headers: Record<string, string> = incoming.headers.authorization ? { authorization: incoming.headers.authorization } : {};
    const response = await worker.fetch(new Request(`https://gefi-auth${incoming.url}`, { method: incoming.method, headers }), bindings);
    outgoing.writeHead(response.status, { "content-type": "application/json" }).end(await response.text());
  }).listen(0, "127.0.0.1");
  await once(auth, "listening");
  servers.push(auth);
  const origin = `http://127.0.0.1:${(auth.address() as AddressInfo).port}`;

  // 1. API before the relay: refuses to listen.
  let port = await freePort();
  let api = start(["src/serve.ts"], apiEnv(port));
  observed.apiWithoutRelay = { exit: await exitOf(api), message: startupMessage(api.logs()), listened: api.logs().includes("listening") };

  // 2. Relay up, Worker missing a binding: the API refuses with the OAuth/audience message.
  let relay = start(["src/identity-relay-main.ts"], relayEnv(origin));
  assert.ok(await until(relay, "gefi identity relay listening"));
  observed.relaySocketMode = ((await lstat(socket)).mode & 0o777).toString(8);
  bindings = { AUTH_USER_AUDIENCE: audience, AUTH_ENVIRONMENT: "dev" };
  api = start(["src/serve.ts"], apiEnv(port));
  observed.apiWithMissingBindings = { exit: await exitOf(api), message: startupMessage(api.logs()), listened: api.logs().includes("listening") };

  // 3. Staged placeholders: the API starts, /ready reports identity ready, a fixture user resolves.
  bindings = staged;
  port = await freePort();
  api = start(["src/serve.ts"], apiEnv(port));
  assert.ok(await until(api, "gefi-api listening"), api.logs());
  const base = `http://127.0.0.1:${port}`;
  const ready = async () => { const r = await realFetch(`${base}/ready`); const b = await r.json(); return { status: r.status, identity: b.dependencies?.identity, postgres: b.dependencies?.postgres }; };
  const me = async () => { const r = await realFetch(`${base}/v1/auth/me`, { headers: { authorization: `Bearer ${bearer}` } }); return { status: r.status, body: await r.json() }; };
  const probesBefore = providerCalls;
  observed.readyStaged = await ready();
  observed.readyCalledProvider = providerCalls !== probesBefore;
  const signedIn = await me();
  observed.meStaged = { status: signedIn.status, userId: signedIn.body?.userId, organizationId: signedIn.body?.organizationId, roles: signedIn.body?.roles };
  observed.meAttributes = Object.keys(signedIn.body ?? {}).sort();
  observed.rolesInContract = (signedIn.body?.roles ?? []).every((role: string) => CONTRACT_ROLES.includes(role));

  // Participant and service credentials are not user identities: refused before the verifier, no provider call.
  const beforeOther = providerCalls;
  const asOther = async (authorization: string) => { const r = await realFetch(`${base}/v1/auth/me`, { headers: { authorization } }); return { status: r.status, body: await r.text() }; };
  observed.participantCredential = await asOther("Participant fixture-participant-credential");
  observed.serviceCredential = await asOther("Bearer fixture-service-credential");
  observed.otherCredentialsCalledProvider = providerCalls !== beforeOther;

  // A revoked synthetic identity is refused (the stub provider answers 404, as GitHub does for a revoked token).
  revoked = true;
  const revokedMe = await me();
  observed.meRevoked = { status: revokedMe.status, error: revokedMe.body?.error };
  revoked = false;

  // 4. Relay stopped while the API runs: /ready unavailable within the 2 s probe, /v1/auth/me 503, socket removed.
  observed.relayStop = await stop(relay);
  observed.relaySocketAfterStop = await lstat(socket).then(() => "present", () => "removed");
  let t = performance.now();
  observed.readyRelayStopped = { ...(await ready()), ms: Math.round(performance.now() - t) };
  const outage = await me();
  observed.meRelayStopped = { status: outage.status, error: outage.body?.error };

  // 5. Relay back: recovery without restarting the API.
  relay = start(["src/identity-relay-main.ts"], relayEnv(origin));
  assert.ok(await until(relay, "gefi identity relay listening"));
  observed.readyRecovered = await ready();
  observed.meRecovered = { status: (await me()).status };

  // 6. Teardown in reverse order: API, then relay. Both exit 0 and the socket is removed.
  observed.apiStop = await stop(api);
  observed.relayFinalStop = await stop(relay, "SIGINT");
  observed.relaySocketAfterTeardown = await lstat(socket).then(() => "present", () => "removed");
  observed.providerCalls = providerCalls; // one per credentialed user /v1/auth/me that reached the Worker; none from probes
  // Diagnostics never carry the bearer, the placeholder secret, the socket path or the database URL.
  diagnostics = children.map((child) => (child as ChildProcess & { logs?: () => string }).logs?.() ?? "").join("\n");
  observed.diagnosticsLeak = [bearer, "gho_", staged.GITHUB_OAUTH_CLIENT_SECRET, socket, databaseUrl!].filter((value) => diagnostics.includes(value));
  console.log(JSON.stringify(observed, null, 2));

  assert.deepEqual(observed.apiWithoutRelay, { exit: 1, message: "The private identity verifier relay is unavailable or returned an invalid startup response", listened: false });
  assert.deepEqual(observed.apiWithMissingBindings, { exit: 1, message: "The private identity verifier is missing its OAuth app or audience configuration", listened: false });
  assert.equal(observed.relaySocketMode, "600");
  assert.equal((observed.readyStaged as { identity: string }).identity, "ready");
  assert.equal((observed.readyStaged as { postgres: string }).postgres, "ready");
  assert.equal(observed.readyCalledProvider, false);
  assert.deepEqual(observed.meStaged, { status: 200, userId, organizationId, roles: ["developer"] });
  assert.deepEqual(observed.relayStop, { code: 0, ms: (observed.relayStop as { ms: number }).ms });
  assert.equal(observed.relaySocketAfterStop, "removed");
  assert.equal((observed.readyRelayStopped as { identity: string; status: number }).identity, "unavailable");
  assert.equal((observed.readyRelayStopped as { status: number }).status, 503);
  assert.deepEqual(observed.meRelayStopped, { status: 503, error: "identity_verifier_unavailable" });
  assert.equal((observed.readyRecovered as { identity: string }).identity, "ready");
  assert.equal((observed.meRecovered as { status: number }).status, 200);
  assert.equal((observed.apiStop as { code: number }).code, 0);
  assert.equal((observed.relayFinalStop as { code: number }).code, 0);
  assert.equal(observed.relaySocketAfterTeardown, "removed");
  assert.deepEqual(observed.meAttributes, ["email", "organizationId", "roles", "userId"]);
  assert.equal(observed.rolesInContract, true);
  assert.deepEqual(observed.participantCredential, { status: 401, body: JSON.stringify({ error: "unauthorized" }) });
  assert.deepEqual(observed.serviceCredential, { status: 401, body: JSON.stringify({ error: "unauthorized" }) });
  assert.equal(observed.otherCredentialsCalledProvider, false);
  assert.deepEqual(observed.meRevoked, { status: 401, error: "unauthorized" });
  assert.deepEqual(observed.diagnosticsLeak, []);
  assert.ok(diagnostics.includes("gefi-api listening") && diagnostics.includes("gefi identity relay listening"), "diagnostics were captured");
  assert.equal(observed.providerCalls, 3);
  console.log("PASS: offline operator handoff rehearsal");
} finally {
  globalThis.fetch = realFetch;
  for (const child of children) if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await once(child, "exit"); }
  for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.end();
  await rm(directory, { recursive: true, force: true });
}
