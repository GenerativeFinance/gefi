import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmod, lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createNodeIdentity, IdentityVerifierNotConfigured } from "./node-identity.js";
import { relayConfigFromEnvironment, startIdentityRelay } from "./identity-relay.js";

// Local fixtures only: the real private auth Worker module answers on loopback, with GitHub HTTP stubbed in this
// process. No OAuth app, secret, hosted route or live credential is used.
const apiDir = fileURLToPath(new URL("..", import.meta.url));
const workerSource = fileURLToPath(new URL("../../../../infrastructure/cloudflare/workers/auth/src/index.ts", import.meta.url));
const workerEnv = { GITHUB_OAUTH_CLIENT_ID: "fixture-client", GITHUB_OAUTH_CLIENT_SECRET: "fixture-only-secret", AUTH_USER_AUDIENCE: "gefi-api:user:dev", AUTH_ENVIRONMENT: "dev" };
type Worker = { fetch(request: Request, env: Record<string, string>): Promise<Response> };

let worker: Worker, upstream: Server, origin: string, directory: string;
let configured = true, revoked = false, mode: "worker" | "redirect" | "oversized" | "html" | "teapot" = "worker";
const seen: IncomingHttpHeaders[] = [];

beforeAll(async () => {
  worker = (await import(/* @vite-ignore */ workerSource)).default;
  const githubFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe("https://api.github.com/applications/fixture-client/token");
    if (revoked) return new Response(null, { status: 404 });
    const token = JSON.parse(String(init?.body)).access_token;
    return Response.json({ app: { client_id: "fixture-client" }, user: { id: token === "gho_userA" ? 1001 : 1002, type: "User" }, expires_at: null });
  });
  upstream = createServer(async (incoming, outgoing) => {
    seen.push(incoming.headers);
    // A followed redirect would reach this same fixture again, adding a second request to `seen`.
    if (mode === "redirect" && incoming.url === "/v1/verify") { outgoing.writeHead(307, { location: `${origin}/captured` }); return outgoing.end(); }
    if (incoming.url === "/captured") { outgoing.writeHead(200, { "content-type": "application/json" }); return outgoing.end(JSON.stringify({ active: true, captured: true })); }
    if (mode === "oversized") { outgoing.writeHead(200, { "content-type": "application/json" }); return outgoing.end(JSON.stringify({ ok: true, pad: "x".repeat(20_000) })); }
    if (mode === "html") { outgoing.writeHead(200, { "content-type": "text/html" }); return outgoing.end("<html>login</html>"); }
    if (mode === "teapot") { outgoing.writeHead(418); return outgoing.end("{}"); }
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string") headers.set(name, value);
    vi.stubGlobal("fetch", githubFetch);
    try {
      const response = await worker.fetch(new Request(`https://gefi-auth${incoming.url}`, { method: incoming.method, headers }),
        configured ? workerEnv : { AUTH_USER_AUDIENCE: workerEnv.AUTH_USER_AUDIENCE });
      outgoing.writeHead(response.status, { "content-type": "application/json" });
      outgoing.end(await response.text());
    } finally {
      vi.unstubAllGlobals();
    }
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  origin = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise<void>((resolve) => upstream.close(() => resolve())); });

const children: ChildProcess[] = [];
afterEach(async () => {
  configured = true; revoked = false; mode = "worker"; seen.length = 0;
  for (const child of children.splice(0)) if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await once(child, "close"); }
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function privateDirectory() {
  directory = await mkdtemp(join(tmpdir(), "gefi-relay-"));
  await chmod(directory, 0o700);
  return directory;
}

/** Start the operator entry point exactly as documented and wait for its listening line. */
async function launch(env: Record<string, string>) {
  // The package script's exact command: one Node process, so signals and exit codes are the relay's own.
  const child = spawn(process.execPath, ["--import", "tsx", "src/identity-relay-main.ts"], {
    cwd: apiDir, env: { PATH: process.env.PATH ?? "", ...env }, stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let logs = "";
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (bytes) => { logs += bytes; });
  for (let attempt = 0; attempt < 200 && child.exitCode === null && !logs.includes("listening"); attempt++) await new Promise((r) => setTimeout(r, 50));
  return { child, logs: () => logs };
}

function raw(socketPath: string, path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const outgoing = request({ socketPath, path, method: init.method ?? "POST", headers: init.headers }, async (response) => {
      let body = ""; for await (const chunk of response) body += chunk;
      resolve({ status: response.statusCode ?? 0, body });
    });
    outgoing.once("error", reject); outgoing.end(init.body);
  });
}

const verifyRequest = (token?: string) => new Request("https://canonical-api/v1/models", { headers: token ? { authorization: `Bearer ${token}` } : {} });

describe("runnable private identity relay", { timeout: 60_000 }, () => {
  it("starts on an operator-only socket and serves the canonical API's verifier contract", async () => {
    const socket = join(await privateDirectory(), "auth.sock");
    const relay = await launch({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin });
    expect(relay.logs()).toContain("gefi identity relay listening");
    expect(relay.logs()).not.toContain(socket);
    expect(relay.logs()).not.toContain(origin);
    const stat = await lstat(socket);
    expect(stat.isSocket()).toBe(true);
    expect(stat.mode & 0o777).toBe(0o600);

    const identity = createNodeIdentity({ GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: workerEnv.AUTH_USER_AUDIENCE })!;
    await expect(identity.checkAvailability!()).resolves.toBeUndefined();
    expect(await identity.verifyIdentity(verifyRequest("gho_userA"))).toMatchObject({ active: true, credential_type: "user",
      claims: { iss: "https://github.com", sub: "github|1001", aud: workerEnv.AUTH_USER_AUDIENCE } });
    await expect(identity.verifyIdentity(verifyRequest())).rejects.toMatchObject({ status: 401 });
    revoked = true;
    await expect(identity.verifyIdentity(verifyRequest("gho_userA"))).rejects.toMatchObject({ status: 401 });
    revoked = false;
    configured = false;
    await expect(identity.checkAvailability!()).rejects.toBeInstanceOf(IdentityVerifierNotConfigured);
    await expect(identity.verifyIdentity(verifyRequest("gho_userA"))).rejects.toMatchObject({ status: 503 });
  });

  it("forwards only Authorization and only the fixed POST /v1/verify route", async () => {
    const socket = join(await privateDirectory(), "auth.sock");
    await launch({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin });
    const answer = await raw(socket, "/v1/verify", { headers: { authorization: "Bearer gho_userB", "x-tenant-id": "tenant-b", "x-gefi-role": "admin",
      cookie: "session=fixture", "cf-access-jwt-assertion": "forged", "x-forwarded-for": "10.0.0.1" } });
    expect(answer.status).toBe(200);
    expect(seen).toHaveLength(1);
    const forwarded = Object.keys(seen[0]!).filter((name) => !["host", "connection", "content-length", "accept", "accept-encoding",
      "accept-language", "sec-fetch-mode", "user-agent"].includes(name));
    expect(forwarded).toEqual(["authorization"]);
    expect(seen[0]!.authorization).toBe("Bearer gho_userB");
    for (const [path, method] of [["/v1/verify/", "POST"], ["/v1/verify?x=1", "POST"], ["/v1/models", "POST"], ["/v1/verify", "GET"]] as const)
      expect((await raw(socket, path, { method })).status).toBe(404);
    expect((await raw(socket, "/v1/verify", { headers: { "content-type": "application/json" }, body: "{\"user\":\"admin\"}" })).status).toBe(400);
    expect(seen).toHaveLength(1);
  });

  it("fails closed as 503 when gefi-auth is unreachable, redirects or answers outside its contract", async () => {
    const socket = join(await privateDirectory(), "auth.sock");
    const closed = createServer().listen(0, "127.0.0.1"); await once(closed, "listening");
    const unreachable = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    await launch({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: unreachable });
    const identity = createNodeIdentity({ GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: workerEnv.AUTH_USER_AUDIENCE })!;
    const unavailable = await raw(socket, "/v1/verify", { headers: { authorization: "Bearer gho_userA" } });
    expect(unavailable).toEqual({ status: 503, body: JSON.stringify({ ok: false, error: "auth_unavailable" }) });
    const startup = await identity.checkAvailability!().catch((error: Error) => error);
    expect(startup).toBeInstanceOf(Error);
    expect(startup).not.toBeInstanceOf(IdentityVerifierNotConfigured);
    await expect(identity.verifyIdentity(verifyRequest("gho_userA"))).rejects.toMatchObject({ status: 503 });

    // The same checks in-process against a live fixture that misbehaves.
    const local = await startIdentityRelay({ ...relayConfigFromEnvironment({ GEFI_IDENTITY_RELAY_SOCKET: join(directory, "inproc.sock"), GEFI_AUTH_ORIGIN: origin }) });
    try {
      for (const behaviour of ["redirect", "oversized", "html", "teapot"] as const) {
        mode = behaviour; seen.length = 0;
        expect(await raw(join(directory, "inproc.sock"), "/v1/verify", { headers: { authorization: "Bearer gho_userA" } }), behaviour)
          .toEqual({ status: 503, body: JSON.stringify({ ok: false, error: "auth_unavailable" }) });
        expect(seen, behaviour).toHaveLength(1);
      }
    } finally {
      await local.close();
    }
  });

  it("refuses unsafe configuration before listening", async () => {
    const dir = await privateDirectory();
    const regular = join(dir, "not-a-socket"); await writeFile(regular, "operator data");
    const shared = join(dir, "shared"); await import("node:fs/promises").then((fs) => fs.mkdir(shared, { mode: 0o700 })); await chmod(shared, 0o770);
    for (const [env, message] of [
      [{ GEFI_IDENTITY_RELAY_SOCKET: "auth.sock", GEFI_AUTH_ORIGIN: origin }, "absolute Unix socket path"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: join(dir, "a.sock"), GEFI_AUTH_ORIGIN: "http://gefi-auth.example.test" }, "https, or http on a loopback host"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: join(dir, "a.sock"), GEFI_AUTH_ORIGIN: "https://user:pw@gefi-auth.example.test" }, "without credentials"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: join(dir, "a.sock"), GEFI_AUTH_ORIGIN: "https://gefi-auth.example.test/elsewhere" }, "without credentials, path"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: join(dir, "a.sock"), GEFI_AUTH_ORIGIN: origin, GEFI_IDENTITY_RELAY_SOCKET_MODE: "0666" }, "0600 or 0660"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: regular, GEFI_AUTH_ORIGIN: origin }, "exists and is not a socket"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: join(shared, "a.sock"), GEFI_AUTH_ORIGIN: origin }, "not be writable by group or others"],
      [{ GEFI_IDENTITY_RELAY_SOCKET: join(dir, "missing", "a.sock"), GEFI_AUTH_ORIGIN: origin }, "directory must exist"],
    ] as const) {
      const relay = await launch(env as Record<string, string>);
      const [code] = relay.child.exitCode === null ? await once(relay.child, "close") : [relay.child.exitCode];
      expect(code, message).toBe(1);
      expect(relay.logs(), message).toContain(message);
      expect(relay.logs()).not.toContain("listening");
    }
    expect((await lstat(regular)).isFile()).toBe(true);
  });

  it("refuses a second startup without disturbing the live relay", async () => {
    const socket = join(await privateDirectory(), "auth.sock");
    const env = { GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin };
    const first = await launch(env);
    expect(first.logs()).toContain("listening");
    const liveSocket = await lstat(socket);
    const duplicate = await launch(env);
    expect(duplicate.child.exitCode).toBe(1);
    expect(duplicate.logs()).toContain("The relay socket is already in use");
    expect(duplicate.logs()).not.toContain(socket);
    expect((await lstat(socket)).ino).toBe(liveSocket.ino);
    expect((await raw(socket, "/v1/verify", { headers: { authorization: "Bearer gho_userA" } })).status).toBe(200);
    const exited = once(first.child, "close");
    first.child.kill("SIGTERM");
    await expect(exited).resolves.toEqual([0, null]);
    await expect(lstat(socket)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("replaces only a stale socket and removes its socket on SIGTERM or SIGINT", async () => {
    const socket = join(await privateDirectory(), "auth.sock");
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      const relay = await launch({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin, GEFI_IDENTITY_RELAY_SOCKET_MODE: "0660" });
      expect((await lstat(socket)).mode & 0o777).toBe(0o660);
      expect((await raw(socket, "/v1/verify")).status).toBe(401);
      relay.child.kill(signal);
      const [code] = await once(relay.child, "close");
      expect(code).toBe(0);
      expect(relay.logs()).toContain(`gefi identity relay stopped (${signal})`);
      await expect(lstat(socket)).rejects.toMatchObject({ code: "ENOENT" });
    }
    // A socket left by a killed relay is replaced on the next start.
    const killed = await launch({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin });
    killed.child.kill("SIGKILL"); await once(killed.child, "close");
    expect((await lstat(socket)).isSocket()).toBe(true);
    const restarted = await launch({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin });
    expect(restarted.logs()).toContain("listening");
    expect((await raw(socket, "/v1/verify")).status).toBe(401);
  });
});
