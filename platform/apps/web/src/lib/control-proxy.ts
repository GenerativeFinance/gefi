import { readWebConfig } from "../../runtime-config.mjs";

export async function forwardControlRequest(request: Request, path: string[], env = process.env): Promise<Response> {
  let config;
  try { config = readWebConfig(env); }
  catch { return Response.json({ error: "runtime_not_configured" }, { status: 503 }); }
  if (!path.length || !["v1", "health", "ready", "live"].includes(path[0])
      || path.some((segment) => [".", ".."].includes(segment) || segment.includes("/"))) {
    return Response.json({ error: "invalid_control_path" }, { status: 400 });
  }
  const headers = new Headers();
  for (const name of ["authorization", "content-type", "accept", "idempotency-key", "x-request-id"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const target = new URL(`/${path.map(encodeURIComponent).join("/")}`, config.apiUrl);
  target.search = new URL(request.url).search;
  let body: ArrayBuffer | undefined;
  if (!["GET", "HEAD"].includes(request.method)) {
    if (Number(request.headers.get("content-length")) > 1_048_576) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    body = await request.arrayBuffer();
    if (body.byteLength > 1_048_576) return Response.json({ error: "request_too_large" }, { status: 413 });
  }
  try {
    const upstream = await fetch(target, {
      method: request.method, headers, body, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    const responseHeaders = new Headers({ "cache-control": "no-store" });
    const contentType = upstream.headers.get("content-type");
    if (contentType) responseHeaders.set("content-type", contentType);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch { return Response.json({ error: "control_api_unavailable" }, { status: 503 }); }
}
