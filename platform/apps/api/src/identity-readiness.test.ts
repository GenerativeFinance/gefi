import { once } from "node:events";
import { chmod, lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import { createServer as createSocketServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { verifiedSubject } from "./authorization.js";
import { createNodeIdentity } from "./node-identity.js";
import { relayConfigFromEnvironment, startIdentityRelay } from "./identity-relay.js";
import { createReadiness } from "./readiness.js";
import type { RuntimeConfig } from "./runtime-config.js";

// Offline validation of the documented relay -> API readiness and startup diagnostics (#61). The actual gefi-auth
// Worker module answers on loopback. Every value below is a fixture: no OAuth app, secret, hosted route or GitHub call.
const fixture = vi.hoisted(() => ({ serve: vi.fn(), closeRepository: vi.fn(), closeReadiness: vi.fn() }));
vi.mock("@hono/node-server", () => ({ serve: fixture.serve }));
vi.mock("./runtime.js", () => ({ createRuntime: () => ({
  app: { fetch: vi.fn() }, config: { mode: "demo", port: 8787 }, tenantId: null,
  repository: { kind: "memory", close: fixture.closeRepository }, readiness: { close: fixture.closeReadiness }, closeBacktests: async () => {},
}) }));

const workerSource = fileURLToPath(new URL("../../../../infrastructure/cloudflare/workers/auth/src/index.ts", import.meta.url));
const audience = "gefi-api:user:fixture";
const staged = { GITHUB_OAUTH_CLIENT_ID: "fixture-client", GITHUB_OAUTH_CLIENT_SECRET: "fixture-only-secret", AUTH_USER_AUDIENCE: audience, AUTH_ENVIRONMENT: "dev" };
type Worker = { fetch(request: Request, env: Record<string, string>): Promise<Response> };

let worker: Worker, upstream: Server, origin: string, closedOrigin: string, directory: string;
let bindings: Record<string, string> = staged;
// "invalid" answers the probe with the right envelope but the wrong status: outside the startup contract.
// "hang" accepts the request and never answers, like a stalled gefi-auth.
let answer: "worker" | "invalid" | "hang" = "worker";
const providerCalls: string[] = [];
let syntheticProvider = false;

beforeAll(async () => {
  worker = (await import(/* @vite-ignore */ workerSource)).default;
  upstream = createServer(async (incoming, outgoing) => {
    if (answer === "hang") return;
    if (answer === "invalid") { outgoing.writeHead(200, { "content-type": "application/json" }); return outgoing.end(JSON.stringify({ ok: false, error: "auth_invalid" })); }
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string") headers.set(name, value);
    // Any provider call during a credential-free probe would be recorded here and refused.
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      providerCalls.push(String(input));
      // Only the audience case opts in to a synthetic provider answer; nothing leaves the process.
      if (!syntheticProvider || String(input) !== "https://api.github.com/applications/fixture-client/token") throw new Error("no provider in fixture");
      return Response.json({ app: { client_id: "fixture-client" }, user: { id: 1001, type: "User" }, expires_at: null });
    });
    try {
      const response = await worker.fetch(new Request(`https://gefi-auth${incoming.url}`, { method: incoming.method, headers }), bindings);
      outgoing.writeHead(response.status, { "content-type": "application/json" });
      outgoing.end(await response.text());
    } finally {
      vi.unstubAllGlobals();
    }
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  origin = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  const closed = createServer().listen(0, "127.0.0.1"); await once(closed, "listening");
  closedOrigin = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
  await new Promise<void>((resolve) => closed.close(() => resolve()));
});
afterAll(async () => { upstream.closeAllConnections(); await new Promise<void>((resolve) => upstream.close(() => resolve())); });

const relays: { close(): Promise<void> }[] = [];
beforeEach(async () => {
  bindings = staged; answer = "worker"; syntheticProvider = false; providerCalls.length = 0;
  directory = await mkdtemp(join(tmpdir(), "gefi-ready-")); await chmod(directory, 0o700);
});
afterEach(async () => {
  for (const relay of relays.splice(0)) await relay.close();
  await rm(directory, { recursive: true, force: true });
});

async function relay(socket: string, authOrigin = origin) {
  const started = await startIdentityRelay(relayConfigFromEnvironment({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: authOrigin }), fetch);
  relays.push(started);
  return started;
}

/** A socket that accepts connections and never answers: a stalled relay process. */
async function stalledRelay(socket: string) {
  const held: Socket[] = [];
  const server = createSocketServer((connection) => { held.push(connection); }).listen(socket);
  await once(server, "listening");
  relays.push({ close: () => new Promise<void>((resolve) => { for (const c of held) c.destroy(); server.close(() => resolve()); }) });
}

function viaRelay(socket: string) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const outgoing = request({ socketPath: socket, path: "/v1/verify", method: "POST", headers: { authorization: "Bearer gho_fixture" } }, async (response) => {
      let body = ""; for await (const chunk of response) body += chunk;
      resolve({ status: response.statusCode ?? 0, body });
    });
    outgoing.once("error", reject); outgoing.end();
  });
}

async function timed<T>(work: Promise<T>) {
  const started = performance.now();
  const value = await work;
  return { value, ms: performance.now() - started };
}

// Quant and verifier point at a closed loopback port; only the identity dependency is asserted.
const config = (): RuntimeConfig => ({ mode: "demo", port: 8787, quantUrl: closedOrigin, verifierUrl: closedOrigin });
async function readinessFor(socket: string) {
  const identity = createNodeIdentity({ GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: audience })!;
  const readiness = createReadiness(config(), "memory", identity.checkAvailability);
  try { return await readiness.check(); } finally { await readiness.close(); }
}

describe("documented /ready identity states", { timeout: 30_000 }, () => {
  it("reports identity ready through a running relay with staged Worker bindings, without calling the provider", async () => {
    const socket = join(directory, "auth.sock");
    await relay(socket);
    const state = await readinessFor(socket);
    expect(state.dependencies.identity).toBe("ready");
    expect(state.productionReady).toBe(false);
    expect(providerCalls).toEqual([]);
  });

  it("reports identity unavailable for each documented refusal and recovers when the relay returns", async () => {
    const socket = join(directory, "auth.sock");
    // No relay has started: the socket path is absent.
    expect((await readinessFor(socket)).dependencies.identity).toBe("unavailable");
    // A regular file where the socket belongs.
    await writeFile(join(directory, "file.sock"), "not a socket");
    expect((await readinessFor(join(directory, "file.sock"))).dependencies.identity).toBe("unavailable");
    // Each Worker binding missing in turn: the probe returns 503 auth_not_configured.
    const running = await relay(socket);
    for (const missing of Object.keys(staged)) {
      bindings = Object.fromEntries(Object.entries(staged).filter(([name]) => name !== missing));
      const state = await readinessFor(socket);
      expect(state.dependencies.identity, missing).toBe("unavailable");
      expect(state.ok, missing).toBe(false);
    }
    bindings = staged;
    expect((await readinessFor(socket)).dependencies.identity).toBe("ready");
    // The relay stops (SIGTERM path): it removes its socket, so the API reports the verifier unavailable.
    await running.close();
    expect((await readinessFor(socket)).dependencies.identity).toBe("unavailable");
    // gefi-auth unreachable behind a running relay: the relay answers 503 auth_unavailable.
    await relay(socket, closedOrigin);
    expect((await readinessFor(socket)).dependencies.identity).toBe("unavailable");
    await relays.pop()!.close();
    await relay(socket);
    answer = "invalid";
    expect((await readinessFor(socket)).dependencies.identity).toBe("unavailable");
    answer = "worker";
    expect((await readinessFor(socket)).dependencies.identity).toBe("ready");
    expect(providerCalls).toEqual([]);
  });
});

describe("documented timeouts and teardown", { timeout: 30_000 }, () => {
  it("a stalled gefi-auth gets 503 auth_unavailable at the relay's 5.5 s timeout; /ready gives up first at 2 s", async () => {
    const socket = join(directory, "auth.sock");
    expect(relayConfigFromEnvironment({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin }).timeoutMs).toBe(5_500);
    const running = await relay(socket);
    answer = "hang";
    const direct = await timed(viaRelay(socket));
    expect(direct.value).toEqual({ status: 503, body: JSON.stringify({ ok: false, error: "auth_unavailable" }) });
    expect(direct.ms).toBeGreaterThanOrEqual(5_400);
    expect(direct.ms).toBeLessThan(7_500);
    const ready = await timed(readinessFor(socket));
    expect(ready.value.dependencies.identity).toBe("unavailable");
    expect(ready.ms).toBeGreaterThanOrEqual(1_900);
    expect(ready.ms).toBeLessThan(4_000);
    // Teardown: the relay finishes the abandoned request at its own timeout, then removes its socket.
    const stopped = await timed(running.close());
    expect(stopped.ms).toBeLessThan(7_500);
    await expect(lstat(socket)).rejects.toMatchObject({ code: "ENOENT" });
    answer = "worker";
    expect(providerCalls).toEqual([]);
  });

  it("a relay that accepts but never answers is unavailable within the API's 2 s probe", async () => {
    const socket = join(directory, "auth.sock");
    await stalledRelay(socket);
    const ready = await timed(readinessFor(socket));
    expect(ready.value.dependencies.identity).toBe("unavailable");
    expect(ready.value.ok).toBe(false);
    expect(ready.ms).toBeGreaterThanOrEqual(1_900);
    expect(ready.ms).toBeLessThan(4_000);
  });
});

describe("API-side settings (checklist item 4 and 6)", { timeout: 30_000 }, () => {
  it("refuses a relative socket or a missing audience before any connection", () => {
    expect(() => createNodeIdentity({ GEFI_IDENTITY_SOCKET: "auth.sock", GEFI_IDENTITY_AUDIENCE: audience })).toThrow("absolute Unix socket path");
    expect(() => createNodeIdentity({ GEFI_IDENTITY_SOCKET: join(directory, "auth.sock") })).toThrow("GEFI_IDENTITY_AUDIENCE is required");
    expect(() => createNodeIdentity({ GEFI_IDENTITY_SOCKET: join(directory, "auth.sock"), GEFI_IDENTITY_AUDIENCE: " " })).toThrow("GEFI_IDENTITY_AUDIENCE is required");
    expect(() => createNodeIdentity({ GEFI_IDENTITY_AUDIENCE: audience })).toThrow("absolute Unix socket path");
    expect(createNodeIdentity({})).toBeUndefined();
  });

  it("passes readiness with a mismatched audience but rejects every user envelope as 401", async () => {
    const socket = join(directory, "auth.sock");
    await relay(socket);
    syntheticProvider = true;
    const request = new Request("https://canonical-api/v1/auth/me", { headers: { authorization: "Bearer gho_fixture" } });
    // verifiedSubject is the check every authenticated route (including /v1/auth/me) applies to the envelope.
    const matched = createNodeIdentity({ GEFI_IDENTITY_ENVIRONMENT: "dev", GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: audience })!;
    await expect(verifiedSubject(request, matched)).resolves.toBe("github|1001");
    const mismatched = createNodeIdentity({ GEFI_IDENTITY_ENVIRONMENT: "dev", GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: "gefi-api:user:other" })!;
    // The credential-free probe cannot see the API's audience, so readiness alone does not catch item 4.
    await expect(mismatched.checkAvailability!()).resolves.toBeUndefined();
    await expect(verifiedSubject(request, mismatched)).rejects.toMatchObject({ status: 401, message: "unauthorized" });
  });
});

describe("documented owner startup refusals", { timeout: 30_000 }, () => {
  const saved = { ...process.env };
  let signals: NodeJS.SignalsListener[];
  beforeEach(() => {
    vi.resetModules(); fixture.serve.mockReset().mockReturnValue({ close: vi.fn() });
    fixture.closeRepository.mockReset(); fixture.closeReadiness.mockReset();
    signals = [...process.listeners("SIGTERM"), ...process.listeners("SIGINT")];
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const name of ["SIGTERM", "SIGINT"] as const)
      for (const fn of process.listeners(name)) if (!signals.includes(fn)) process.removeListener(name, fn);
  });
  async function start(socket: string) {
    process.env.GEFI_IDENTITY_SOCKET = socket;
    process.env.GEFI_IDENTITY_AUDIENCE = audience;
    return import("./serve.js").then(() => undefined, (error: Error) => error);
  }
  const unavailable = "The private identity verifier relay is unavailable or returned an invalid startup response";
  const notConfigured = "The private identity verifier is missing its OAuth app or audience configuration";

  it("listens only after the relay and staged bindings answer the credential-free probe", async () => {
    const socket = join(directory, "auth.sock");
    await relay(socket);
    expect(await start(socket)).toBeUndefined();
    expect(fixture.serve).toHaveBeenCalledOnce();
    expect(providerCalls).toEqual([]);
  });

  it("maps missing Worker bindings to the OAuth/audience message", async () => {
    const socket = join(directory, "auth.sock");
    await relay(socket);
    for (const missing of Object.keys(staged)) {
      vi.resetModules();
      bindings = Object.fromEntries(Object.entries(staged).filter(([name]) => name !== missing));
      const error = await start(socket);
      expect(error?.message, missing).toBe(notConfigured);
    }
    expect(fixture.serve).not.toHaveBeenCalled();
    expect(fixture.closeRepository).toHaveBeenCalledTimes(Object.keys(staged).length);
    expect(fixture.closeReadiness).toHaveBeenCalledTimes(Object.keys(staged).length);
  });

  it("maps an absent socket, a stopped relay, an unreachable gefi-auth and an invalid answer to the relay message", async () => {
    const socket = join(directory, "auth.sock");
    const cases: [string, () => Promise<void>][] = [
      ["absent socket", async () => {}],
      ["unreachable gefi-auth", async () => { await relay(socket, closedOrigin); }],
      ["stopped relay", async () => { await relays.pop()!.close(); }],
      ["invalid startup response", async () => { await relay(socket); answer = "invalid"; }],
      ["stalled relay", async () => { await relays.pop()!.close(); answer = "worker"; await stalledRelay(socket); }],
    ];
    for (const [label, arrange] of cases) {
      vi.resetModules();
      await arrange();
      const error = await start(socket);
      expect(error?.message, label).toBe(unavailable);
      // The operator-facing message carries no socket path, origin or audience.
      for (const secretish of [socket, closedOrigin, audience]) expect(error?.message, label).not.toContain(secretish);
    }
    expect(fixture.serve).not.toHaveBeenCalled();
  });
});
