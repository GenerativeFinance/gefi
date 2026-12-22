import { chmod, lstat, unlink } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createConnection } from "node:net";
import { dirname, isAbsolute } from "node:path";

/** Operator-run relay between the canonical Node API's private identity socket and the private `gefi-auth`
 * verifier (#61). It serves only `POST /v1/verify`, forwards only `Authorization`, never follows redirects and
 * fails closed. It holds no OAuth secret, caches nothing and reads no tenant, role or identity header. */

export const VERIFY_PATH = "/v1/verify";
const MAX_RESPONSE_BYTES = 16_384;
const MAX_AUTHORIZATION_BYTES = 4_096;
/** Below the API's 6 s verifier timeout, so the API sees this relay's answer rather than its own abort. */
const UPSTREAM_TIMEOUT_MS = 5_500;
const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

export type RelayConfig = { socketPath: string; upstream: URL; socketMode: 0o600 | 0o660; timeoutMs: number };

export class RelayConfigurationError extends Error {}

/** `GEFI_IDENTITY_RELAY_SOCKET`, `GEFI_AUTH_ORIGIN` and optional `GEFI_IDENTITY_RELAY_SOCKET_MODE` (`0600` or `0660`). */
export function relayConfigFromEnvironment(env: NodeJS.ProcessEnv): RelayConfig {
  const socketPath = env.GEFI_IDENTITY_RELAY_SOCKET;
  if (!socketPath || !isAbsolute(socketPath)) throw new RelayConfigurationError("GEFI_IDENTITY_RELAY_SOCKET must be an absolute Unix socket path");
  let upstream: URL;
  try { upstream = new URL(env.GEFI_AUTH_ORIGIN ?? ""); } catch { throw new RelayConfigurationError("GEFI_AUTH_ORIGIN must be the gefi-auth origin URL"); }
  if (upstream.username || upstream.password || upstream.search || upstream.hash || (upstream.pathname !== "/" && upstream.pathname !== "")) {
    throw new RelayConfigurationError("GEFI_AUTH_ORIGIN must be an origin without credentials, path, query or fragment");
  }
  if (upstream.protocol !== "https:" && !(upstream.protocol === "http:" && LOOPBACK.has(upstream.hostname))) {
    throw new RelayConfigurationError("GEFI_AUTH_ORIGIN must use https, or http on a loopback host for local development");
  }
  const mode = env.GEFI_IDENTITY_RELAY_SOCKET_MODE ?? "0600";
  if (mode !== "0600" && mode !== "0660") throw new RelayConfigurationError("GEFI_IDENTITY_RELAY_SOCKET_MODE must be 0600 or 0660");
  return { socketPath, upstream: new URL(VERIFY_PATH, upstream.origin), socketMode: mode === "0600" ? 0o600 : 0o660, timeoutMs: UPSTREAM_TIMEOUT_MS };
}

const reply = (response: ServerResponse, status: number, body: string) => {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "content-length": Buffer.byteLength(body) });
  response.end(body);
};
const failure = (error: string) => JSON.stringify({ ok: false, error });

async function forward(config: RelayConfig, incoming: IncomingMessage, outgoing: ServerResponse, fetchImpl: typeof fetch) {
  if (incoming.method !== "POST" || incoming.url !== VERIFY_PATH) return reply(outgoing, 404, failure("not_found"));
  // The API sends no body. Refuse one rather than buffering or forwarding it.
  if (incoming.headers["transfer-encoding"] || Number(incoming.headers["content-length"] ?? 0) !== 0) return reply(outgoing, 400, failure("body_not_accepted"));
  const authorization = incoming.headers.authorization;
  if (authorization !== undefined && Buffer.byteLength(authorization) > MAX_AUTHORIZATION_BYTES) return reply(outgoing, 401, failure("auth_invalid"));
  let upstream: Response;
  try {
    upstream = await fetchImpl(config.upstream, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(config.timeoutMs),
      headers: authorization === undefined ? {} : { authorization },
    });
  } catch {
    return reply(outgoing, 503, failure("auth_unavailable"));
  }
  // Pass through only the verifier's own outcomes. Redirects, other statuses or oversized/non-JSON bodies are unavailable.
  if (![200, 401, 503].includes(upstream.status)) { await upstream.body?.cancel(); return reply(outgoing, 503, failure("auth_unavailable")); }
  let text: string;
  try {
    const reader = upstream.body?.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    while (reader) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("too_large"); }
      chunks.push(value);
    }
    text = Buffer.concat(chunks).toString("utf8");
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not_object");
  } catch {
    return reply(outgoing, 503, failure("auth_unavailable"));
  }
  return reply(outgoing, upstream.status, text);
}

/** The socket directory must exist, belong to this user and be writable by nobody else, so no other user can
 * create or replace the socket. A stale socket left by a stopped relay is removed; any other file is refused. */
async function prepareSocket(socketPath: string) {
  const directory = await lstat(dirname(socketPath)).catch(() => undefined);
  if (!directory?.isDirectory()) throw new RelayConfigurationError("The relay socket directory must exist");
  if (typeof process.getuid === "function" && directory.uid !== process.getuid()) throw new RelayConfigurationError("The relay socket directory must belong to the relay operator");
  if (directory.mode & 0o022) throw new RelayConfigurationError("The relay socket directory must not be writable by group or others");
  const readSocket = () => lstat(socketPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  const existing = await readSocket();
  if (!existing) return;
  if (!existing.isSocket()) throw new RelayConfigurationError("The relay socket path exists and is not a socket");

  const stale = await new Promise<boolean>((resolve) => {
    const probe = createConnection(socketPath);
    const finish = (canReplace: boolean) => {
      probe.destroy();
      resolve(canReplace);
    };
    probe.once("connect", () => finish(false));
    probe.once("error", (error: NodeJS.ErrnoException) => finish(error.code === "ECONNREFUSED" || error.code === "ENOENT"));
    probe.setTimeout(500, () => finish(false));
  });
  if (!stale) throw new RelayConfigurationError("The relay socket is already in use");

  // Another startup may have bound the path while the probe was pending.
  const current = await readSocket();
  if (!current) return;
  if (!current.isSocket() || current.dev !== existing.dev || current.ino !== existing.ino) {
    throw new RelayConfigurationError("The relay socket changed during startup");
  }
  await unlink(socketPath);
}

export async function startIdentityRelay(config: RelayConfig, fetchImpl: typeof fetch = fetch): Promise<{ server: Server; close(): Promise<void> }> {
  await prepareSocket(config.socketPath);
  const server = createServer({ maxHeaderSize: 8_192, requestTimeout: 10_000 }, (incoming, outgoing) => {
    incoming.resume();
    forward(config, incoming, outgoing, fetchImpl).catch(() => { if (!outgoing.headersSent) reply(outgoing, 503, failure("auth_unavailable")); else outgoing.destroy(); });
  });
  const previous = process.umask(0o177);
  try {
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(config.socketPath, () => { server.off("error", reject); resolve(); }); });
  } finally {
    process.umask(previous);
  }
  try {
    await chmod(config.socketPath, config.socketMode);
  } catch (error) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw error;
  }
  let closing: Promise<void> | undefined;
  return {
    server,
    close() {
      closing ??= new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
      return closing;
    },
  };
}
