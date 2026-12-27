// #1519: a synthetic Pages request reaches the unmodified API over private bindings, with the real identity relay and
// the real gefi-auth Worker. The Container is a Node server on loopback, because there is no container runtime here.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertPostgresMigrations } from "../../packages/db/src/migration-state.js";
import { createApp } from "../../apps/api/src/index.js";
import { relayConfigFromEnvironment, startIdentityRelay } from "../../apps/api/src/identity-relay.js";
import { createNodeIdentity } from "../../apps/api/src/node-identity.js";
import type { Repository } from "../../packages/db/src/repository.js";
import { candidateRepository, type Send } from "./repository.mjs";
import { openRepository, prepareReference, referenceUrl, startWorkerd, TENANTS, workerdRequire } from "./engines.mjs";

const { Miniflare, convertV4MiniflareOptions } = workerdRequire("miniflare"), { build } = workerdRequire("esbuild");
const { serve } = createRequire(new URL("../../apps/api/package.json", import.meta.url))("@hono/node-server");
const [A, B] = TENANTS, AUDIENCE = "gefi-api:user:dev", date = "2026-04-01";

// Stands in for the web app's server. It has no other way to reach data, so a missing binding can only refuse.
const pages = `const FORWARD = ["authorization", "content-type", "accept", "idempotency-key"];
export default { async fetch(request, env) {
  const url = new URL(request.url);
  if (!/^\\/(v1\\/|ready$|live$)/.test(url.pathname)) return Response.json({ error: "not_found" }, { status: 404 });
  if (!env.API) return Response.json({ error: "private_binding_missing" }, { status: 503, headers: { "cache-control": "no-store" } });
  const headers = new Headers();
  for (const name of FORWARD) if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  const answer = await env.API.fetch("https://api.internal" + url.pathname + url.search, { method: request.method, headers, body: request.body, redirect: "manual" });
  return new Response(answer.body, { status: answer.status, headers: { "content-type": answer.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
} };`;
// The private Worker in front of the Container. It has no route or public address.
const gateway = `export default { fetch(request, env) {
  return env.CONTAINER ? env.CONTAINER.fetch(request) : Response.json({ error: "container_binding_missing" }, { status: 503 });
} };`;

let setup: Awaited<ReturnType<typeof prepareReference>>, stores: ReturnType<typeof startWorkerd>, front: any, directory: string, socket: string, authOrigin: string;
let storesBound = true, seen: { path: string; headers: Record<string, unknown> }[] = [];
const closers: (() => Promise<unknown>)[] = [];
const send: Send = async (path, body) => storesBound ? stores.send(path, body) : { status: 503, body: { error: "store_binding_missing" } };

async function listen(handler: (request: Request) => Response | Promise<Response>) {
  const server = serve({ fetch: handler, hostname: "127.0.0.1", port: 0 });
  await once(server, "listening");
  closers.push(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** One API container: the canonical app, the socket identity adapter, and a readiness check of its own store. */
async function container(repository: Repository, storage: string, checkStore: () => Promise<void>, socketPath = socket) {
  const identity = createNodeIdentity({ GEFI_IDENTITY_SOCKET: socketPath, GEFI_IDENTITY_AUDIENCE: AUDIENCE, GEFI_IDENTITY_ENVIRONMENT: "dev" })!;
  const state = (work: Promise<void>) => work.then(() => "ready", () => "unavailable");
  const app = createApp(repository, A.org, identity, undefined, undefined, undefined, async () => {
    const dependencies = { store: await state(checkStore()), identity: await state(identity.checkAvailability!()) };
    return { ok: Object.values(dependencies).every(value => value === "ready"), service: "gefi-api", storage, migration: setup.reference.migration, productionReady: false, dependencies } as never;
  });
  return listen(async request => { seen.push({ path: new URL(request.url).pathname, headers: Object.fromEntries(request.headers) }); return app.fetch(request); });
}

before(async () => {
  setup = await prepareReference(referenceUrl());
  directory = await mkdtemp(join(tmpdir(), "gefi-route-"));
  await chmod(directory, 0o700);
  stores = startWorkerd(join(directory, "stores"));
  const postgresql = openRepository("postgresql", setup.appUrl, send, setup.reference), store = candidateRepository("durable-object", send, setup.reference);
  closers.push(() => postgresql.close());
  await store.provision(A.org, await postgresql.transaction(A.org, async state => structuredClone(state)));

  const auth = await build({ entryPoints: [fileURLToPath(new URL("../../../infrastructure/cloudflare/workers/auth/src/index.ts", import.meta.url))], bundle: true, format: "esm", write: false, platform: "neutral", external: ["cloudflare:*"] });
  // GitHub's token check is answered here with synthetic ids. No request leaves this process.
  const provider = async (request: any) => {
    const { access_token: token } = JSON.parse(await request.text());
    const known = TENANTS.find(tenant => tenant.token === `Bearer ${token}`);
    const { Response: WorkerResponse } = workerdRequire("miniflare");
    return known ? WorkerResponse.json({ app: { client_id: "synthetic-app" }, user: { id: Number(known.subject.split("|")[1]), type: "User" }, expires_at: null }) : new WorkerResponse(null, { status: 404 });
  };
  socket = join(directory, "auth.sock");
  authOrigin = await listen(async request => {
    const answer = await (await front.getWorker("auth")).fetch(`https://gefi-auth${new URL(request.url).pathname}`, { method: "POST", headers: { authorization: request.headers.get("authorization") ?? "" } });
    return new Response(await answer.text(), { status: answer.status, headers: { "content-type": "application/json" } });
  });
  const broken = candidateRepository("durable-object", send, { ...setup.reference, migration: "0000_other" });
  const down = openRepository("postgresql", "postgres://gefi_app@127.0.0.1:1/gefi_storage_parity", send, setup.reference);
  closers.push(() => down.close());
  const origins = {
    "reference-down": await container(down, "postgresql", async () => { throw new Error("unavailable"); }),
    reference: await container(postgresql, "postgresql", () => assertPostgresMigrations(setup.appUrl).then(() => {})),
    candidate: await container(store.repository, "durable-object", () => store.assertMigrated(A.org)),
    mismatched: await container(store.repository, "durable-object", () => broken.assertMigrated(A.org)),
    unverified: await container(store.repository, "durable-object", () => store.assertMigrated(A.org), join(directory, "absent.sock")),
  };
  const relayTo = (origin: string) => async (request: any) => {
    const answer = await fetch(new URL(new URL(request.url).pathname, origin), { method: request.method, headers: Object.fromEntries(request.headers), body: request.body ? await request.arrayBuffer() : undefined });
    return new (workerdRequire("miniflare").Response)(await answer.arrayBuffer(), { status: answer.status, headers: { "content-type": answer.headers.get("content-type") ?? "" } });
  };
  const worker = (name: string, script: string, serviceBindings = {}, more = {}) => ({ name, modules: true, compatibilityDate: date, script, serviceBindings, ...more });
  front = new Miniflare(convertV4MiniflareOptions({ workers: [
    ...Object.entries(origins).flatMap(([name, origin]) => [worker(`pages-${name}`, pages, { API: `api-${name}` }), worker(`api-${name}`, gateway, { CONTAINER: relayTo(origin) })]),
    worker("pages-unbound", pages),
    worker("pages-no-container", pages, { API: "api-no-container" }), worker("api-no-container", gateway),
    worker("auth", auth.outputFiles[0].text, {}, { compatibilityDate: "2026-12-01", outboundService: provider,
      bindings: { GITHUB_OAUTH_CLIENT_ID: "synthetic-app", GITHUB_OAUTH_CLIENT_SECRET: "fixture-only", AUTH_USER_AUDIENCE: AUDIENCE, AUTH_ENVIRONMENT: "dev" } }),
  ] }));
  const relay = await startIdentityRelay(relayConfigFromEnvironment({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: authOrigin }), fetch);
  closers.unshift(() => relay.close());
});
after(async () => {
  for (const close of closers) await close();
  await front?.dispose();
  await stores?.stop();
  await setup?.sql.end();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const ask = async (route: string, path: string, headers: Record<string, string> = {}, init = {}) => {
  const response = await (await front.getWorker(`pages-${route}`)).fetch(`https://web.example${path}`, { headers, ...init });
  const text = await response.text();
  return { status: response.status, body: (response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text) as any };
};
const asA = { authorization: A.token };

test("a signed-in member gets the same answers through the private route on both stores", async () => {
  for (const path of ["/v1/auth/me", "/v1/projects", "/v1/audit", "/v1/models"]) {
    const reference = await ask("reference", path, asA);
    assert.equal(reference.status, 200, path);
    assert.deepEqual(await ask("candidate", path, asA), reference, path);
  }
  assert.match(JSON.stringify((await ask("candidate", "/v1/auth/me", asA)).body), new RegExp(A.user));
});

test("no token, a forged token and another organisation's member are refused on both stores", async () => {
  for (const [headers, status] of [[{}, 401], [{ authorization: "Bearer gho_forged" }, 401], [{ authorization: B.token }, 403]] as const) {
    const reference = await ask("reference", "/v1/models", headers);
    assert.equal(reference.status, status);
    assert.deepEqual(await ask("candidate", "/v1/models", headers), reference);
  }
});

test("caller-supplied tenant and identity headers never reach the API", async () => {
  seen = [];
  await ask("candidate", "/v1/models", { ...asA, "x-organization-id": B.org, "x-gefi-user": B.user, cookie: "synthetic=1", "x-forwarded-user": B.subject });
  assert.equal(seen.length, 1);
  for (const name of ["x-organization-id", "x-gefi-user", "cookie", "x-forwarded-user"]) assert.equal(seen[0]!.headers[name], undefined, name);
});

test("readiness reports the migration and names what is missing", async () => {
  for (const route of ["reference", "candidate"]) {
    const { status, body } = await ask(route, "/ready");
    assert.deepEqual([status, body.migration, body.productionReady, body.dependencies], [200, setup.reference.migration, false, { store: "ready", identity: "ready" }], route);
  }
  assert.deepEqual(await ask("mismatched", "/ready").then(answer => [answer.status, answer.body.dependencies]), [503, { store: "unavailable", identity: "ready" }]);
  assert.deepEqual(await ask("unverified", "/ready").then(answer => [answer.status, answer.body.dependencies]), [503, { store: "ready", identity: "unavailable" }]);
});

test("each missing binding refuses the request and nothing falls back to demo data", async () => {
  seen = [];
  assert.deepEqual(await ask("unbound", "/v1/models", asA), { status: 503, body: { error: "private_binding_missing" } });
  assert.deepEqual(await ask("no-container", "/v1/models", asA), { status: 503, body: { error: "container_binding_missing" } });
  assert.equal(seen.length, 0);
  assert.deepEqual(await ask("unverified", "/v1/models", asA), { status: 503, body: { error: "identity_verifier_unavailable" } });
  storesBound = false;
  try {
    const { status, body } = await ask("candidate", "/v1/models", asA);
    // The API answers an unreachable PostgreSQL the same way.
    assert.deepEqual([status, body], [500, "Internal Server Error"]);
    assert.deepEqual(await ask("reference-down", "/v1/models", asA), { status, body });
    assert.equal((await ask("candidate", "/ready")).body.dependencies.store, "unavailable");
  } finally { storesBound = true; }
  assert.equal((await ask("candidate", "/v1/models", asA)).status, 200);
});

test("the store protocol is not reachable through the public Worker", async () => {
  for (const path of [`/durable-object/${A.org}/begin`, `/d1/${A.org}/commit`, `/${randomUUID()}`]) {
    assert.deepEqual(await ask("candidate", path, asA, { method: "POST" }), { status: 404, body: { error: "not_found" } });
  }
});
