import { readGoogleSession } from "./google-session.ts";
import { readWebConfig } from "../../runtime-config.mjs";

const MAX_REQUEST_BYTES = 1_048_576;

async function readControlBody(request: Request, signal: AbortSignal): Promise<ArrayBuffer | null> {
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    void request.body?.cancel().catch(() => undefined);
    return null;
  }
  signal.throwIfAborted();
  if (!request.body) return new ArrayBuffer(0);

  const reader = request.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    let size = 0;
    let buffer: Uint8Array<ArrayBuffer> | undefined;
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return buffer ? buffer.buffer.slice(0, size) : new ArrayBuffer(0);
      if (value.byteLength > MAX_REQUEST_BYTES - size) {
        cancel();
        return null;
      }
      if (value.byteLength === 0) continue;
      // Bound retained storage regardless of the number and size of the chunks.
      buffer ??= new Uint8Array(MAX_REQUEST_BYTES);
      buffer.set(value, size);
      size += value.byteLength;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

const jsonRequired = () => Response.json({ error: "json_required" }, { status: 415, headers: { "Cache-Control": "no-store" } });

export async function forwardControlRequest(request: Request, path: string[], env: Record<string, string | undefined> = process.env): Promise<Response> {
  let config;
  try { config = readWebConfig(env); }
  catch { return Response.json({ error: "runtime_not_configured" }, { status: 503, headers: { "cache-control": "no-store" } }); }
  if (!path.length || !["v1", "health", "ready", "live"].includes(path[0])
      || path.some((segment) => [".", ".."].includes(segment) || segment.includes("/"))) {
    return Response.json({ error: "invalid_control_path" }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  const headers = new Headers(config.apiHeaders);
  for (const name of ["authorization", "content-type", "accept", "idempotency-key", "x-request-id", "x-gefi-tool-source"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let mustBeEmpty = false;
  if (!headers.has("authorization") && config.mode !== "demo" && path[0] === "v1"
      && new URL(config.apiUrl).protocol === "https:") {
    const session = await readGoogleSession(request, env);
    if (session) {
      if (!["GET", "HEAD"].includes(request.method) && request.headers.get("origin") !== new URL(request.url).origin) {
        return Response.json({ error: "cross_origin_request" }, { status: 403, headers: { "Cache-Control": "no-store" } });
      }
      // A plain HTML form cannot send JSON, so it can never act with this person's session. A form names its type even when
      // it is empty. A request without a type may pass only if it turns out to have no content: a server hands over a body
      // stream for those too, so `request.body` does not tell.
      const type = request.headers.get("content-type");
      if (!["GET", "HEAD"].includes(request.method) && type?.split(";")[0].trim().toLowerCase() !== "application/json") {
        if (type !== null) return jsonRequired();
        mustBeEmpty = true;
      }
      headers.set("authorization", `Bearer ${session.token}`);
      headers.set("x-gefi-session", session.id);
    }
  }
  const target = new URL(`/${path.map(encodeURIComponent).join("/")}`, config.apiUrl);
  target.search = new URL(request.url).search;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]);
  try {
    const body = ["GET", "HEAD"].includes(request.method) ? undefined : await readControlBody(request, signal);
    if (body === null) {
      return Response.json({ error: "request_too_large" }, { status: 413, headers: { "cache-control": "no-store" } });
    }
    if (mustBeEmpty && body?.byteLength) return jsonRequired();
    const upstream = await fetch(target, {
      method: request.method, headers, body, redirect: "error", cache: "no-store", signal,
    });
    const responseHeaders = new Headers({ "cache-control": "no-store" });
    const contentType = upstream.headers.get("content-type");
    if (contentType) responseHeaders.set("content-type", contentType);
    const retryAfter = upstream.headers.get("retry-after");
    if (upstream.status === 429 && retryAfter && /^[1-9][0-9]?$/.test(retryAfter)) responseHeaders.set("retry-after", retryAfter);
    const artifactDigest = upstream.headers.get("x-content-sha256");
    if (upstream.ok && artifactDigest && /^[a-f0-9]{64}$/.test(artifactDigest)) {
      responseHeaders.set("x-content-sha256", artifactDigest);
      const etag = upstream.headers.get("etag");
      if (etag === `"sha256-${artifactDigest}"`) responseHeaders.set("etag", etag);
      // The existing document-export operation returns a scoped JSON artifact.
      // Preserve only its selected-revision filename, never arbitrary headers.
      const disposition = upstream.headers.get("content-disposition");
      const attachment = /^attachment; filename="gefi-document-([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})-[a-f0-9]{64}\.json"$/.exec(disposition ?? "");
      if (request.method === "POST" && path.length === 5 && path[0] === "v1" &&
          path[1] === "generative" && path[2] === "drafts" && path[4] === "exports" &&
          attachment?.[1] === path[3] && contentType?.split(";")[0].trim().toLowerCase() === "application/json") {
        responseHeaders.set("content-disposition", disposition!);
        responseHeaders.set("x-content-type-options", "nosniff");
      }
      const [api, domain, resource, runId, reviews, reviewId, operation] = path;
      if (path.length === 7 && api === "v1" && domain === "financial" && resource === "cash-runs"
          && reviews === "reviews" && operation === "export") {
        const binding = upstream.headers.get("x-gefi-review-binding");
        const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
        if (uuid.test(runId) && uuid.test(reviewId) && binding && /^[a-f0-9]{64}$/.test(binding)
            && upstream.headers.get("x-gefi-cash-run") === runId && upstream.headers.get("x-gefi-cash-review") === reviewId) {
          responseHeaders.set("x-gefi-cash-run", runId);
          responseHeaders.set("x-gefi-cash-review", reviewId);
          responseHeaders.set("x-gefi-review-binding", binding);
        }
      }
      // #1267: the digest of an evidence export's contents list. The page and the offline check compare the archive with it.
      const contentsDigest = upstream.headers.get("x-contents-sha256");
      if (request.method === "GET" && path.length === 6 && path[0] === "v1" && path[1] === "projects" && path[3] === "evidence-exports"
          && contentsDigest && /^[a-f0-9]{64}$/.test(contentsDigest)) {
        responseHeaders.set("x-contents-sha256", contentsDigest);
      }
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return Response.json({ error: request.signal.aborted ? "control_request_cancelled" : "control_api_unavailable" }, {
      status: request.signal.aborted ? 499 : 503,
      headers: { "cache-control": "no-store" },
    });
  }
}
