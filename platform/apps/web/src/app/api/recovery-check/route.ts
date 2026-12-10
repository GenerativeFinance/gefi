/**
 * GF-P14 (#94) fixture responses for the recovery check only. Not found unless the server runs with
 * GEFI_RECOVERY_CHECK=1. ?run=id&status=401|403|409|429|503&retryAfter=s answers the first request of a
 * run with that status; later requests of the run succeed. Writes echo the idempotency key they carried.
 */
export const dynamic = "force-dynamic";

const calls = new Map<string, number>();
const headers = { "cache-control": "private, no-store", "content-type": "application/json" };
const ERRORS: Record<number, string> = { 401: "verified_identity_required", 403: "project_permission_required", 409: "version_conflict", 429: "rate_limited", 503: "owner_unavailable" };

async function answer(request: Request, operation: "read" | "write") {
  if (process.env.GEFI_RECOVERY_CHECK !== "1") return new Response(null, { status: 404, headers });
  const url = new URL(request.url);
  const run = url.searchParams.get("run") ?? "default";
  const status = Number(url.searchParams.get("status"));
  const count = (calls.get(run) ?? 0) + 1;
  calls.set(run, count);
  const failing = count === 1 && ERRORS[status] && !(status === 409 && operation === "read");
  if (failing) {
    const extra: Record<string, string> = {};
    const retryAfter = url.searchParams.get("retryAfter");
    if (retryAfter && (status === 429 || status === 503)) extra["retry-after"] = retryAfter;
    return new Response(JSON.stringify({ error: ERRORS[status] }), { status, headers: { ...headers, ...extra } });
  }
  const body = operation === "write"
    ? { saved: true, version: 3, note: (await request.json().catch(() => ({})))?.note ?? null, idempotencyKey: request.headers.get("idempotency-key") }
    : { version: 2, note: "Latest note held by the fixture service (version 2)." };
  return new Response(JSON.stringify({ ...body, call: count }), { status: 200, headers });
}

export const GET = (request: Request) => answer(request, "read");
export const POST = (request: Request) => answer(request, "write");
