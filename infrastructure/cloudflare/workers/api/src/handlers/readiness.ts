/**
 * Private readiness check (#1219). Public `GET /health` stays the liveness
 * check it always was; this module answers a different question: does the
 * Worker it runs in hold every binding its deployment role requires, and do
 * those bindings answer?
 *
 * Roles:
 *   - `dev`      — `ENVIRONMENT=dev`. Data bindings required; AUTH and
 *                  COMPLIANCE are probed when bound but may be absent.
 *   - `staging`  — data bindings, AUTH, COMPLIANCE.
 *   - `edge`     — `ENVIRONMENT=prod`, `API_TOPOLOGY=edge`: data bindings,
 *                  AUTH, COMPLIANCE, REGIONAL_EU and REGIONAL_US.
 *   - `regional` — `ENVIRONMENT=prod`, `API_TOPOLOGY=regional`: data
 *                  bindings, AUTH, COMPLIANCE. No regional bindings.
 *
 * The edge and the `us` sibling share ENVIRONMENT and WORKER_REGION, so the
 * role comes from the explicit `API_TOPOLOGY` marker set in wrangler.jsonc.
 * The marker must agree with the host shape of `API_PUBLIC_URL`, which is how
 * `index.ts` already gates sibling traffic; a missing or contradicting marker
 * is reported as a failed `topology` entry, never guessed.
 *
 * The route is private. It answers only a request that carries the
 * `X-Gefi-Readiness-Key` header matching the `READINESS_KEY` secret. Without
 * that secret configured the route does not exist. Every other request gets
 * the same 404 body as an unknown path, so an anonymous caller learns nothing
 * about bindings. The body never carries configuration values: only binding
 * names and one of `ready`, `missing` or `failed`.
 */

import type { ApiEnv } from "@gefi/shared-types";

export const READINESS_PATH = "/_ready";
export const READINESS_HEADER = "X-Gefi-Readiness-Key";

export type ReadinessState = "ready" | "missing" | "failed";
export type ApiRole = "dev" | "staging" | "edge" | "regional";

export interface ReadinessReport {
  ready: boolean;
  role: ApiRole | null;
  checks: Record<string, ReadinessState>;
}

const REGIONAL_HOST_RE = /^(eu|us)\.api\./;

function resolveRole(env: ApiEnv): ApiRole | null {
  if (env.ENVIRONMENT === "dev") return "dev";
  if (env.ENVIRONMENT === "staging") return "staging";
  if (env.ENVIRONMENT !== "prod") return null;
  let publicUrl: URL;
  try {
    publicUrl = new URL(env.API_PUBLIC_URL);
  } catch {
    return null;
  }
  if (publicUrl.protocol !== "https:" || publicUrl.username || publicUrl.password) return null;
  const regionalHost = REGIONAL_HOST_RE.test(publicUrl.hostname);
  if (env.API_TOPOLOGY === "edge" && !regionalHost) return "edge";
  if (env.API_TOPOLOGY === "regional" && regionalHost) return "regional";
  return null;
}

async function probe(present: boolean, run: () => Promise<boolean>): Promise<ReadinessState> {
  if (!present) return "missing";
  try {
    return (await run()) ? "ready" : "failed";
  } catch {
    return "failed";
  }
}

/** Credential-free `POST /v1/verify`: only `401 auth_invalid` proves a configured verifier. */
export async function probeAuth(auth: Fetcher | undefined): Promise<ReadinessState> {
  return probe(Boolean(auth), async () => {
    const res = await auth!.fetch(new Request("https://gefi-auth/v1/verify", { method: "POST" }));
    if (res.status !== 401) {
      await res.body?.cancel();
      return false;
    }
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    return body?.error === "auth_invalid";
  });
}

async function probeFetcherHealth(binding: Fetcher | undefined, url: string): Promise<ReadinessState> {
  return probe(Boolean(binding), async () => {
    const res = await binding!.fetch(url);
    await res.body?.cancel();
    return res.ok;
  });
}

export async function checkReadiness(env: ApiEnv): Promise<ReadinessReport> {
  const role = resolveRole(env);
  const checks: Record<string, ReadinessState> = {};
  if (!role) checks.topology = "failed";

  checks.d1 = await probe(Boolean(env.DB), async () => {
    await env.DB.prepare("SELECT 1").first();
    return true;
  });
  checks.kv = await probe(Boolean(env.CACHE), async () => {
    await env.CACHE.list({ limit: 1 });
    return true;
  });
  checks.r2 = await probe(Boolean(env.ARTIFACTS), async () => {
    await env.ARTIFACTS.head("__readiness_probe__");
    return true;
  });
  checks.vectorize = await probe(Boolean(env.VECTORS), async () => {
    await env.VECTORS.describe();
    return true;
  });

  // An unknown role is held to the strictest set: nothing optional.
  const servicesRequired = role !== "dev";
  if (servicesRequired || env.AUTH) checks.auth = await probeAuth(env.AUTH);
  if (servicesRequired || env.AUTH) {
    checks.auth_audience = env.AUTH_USER_AUDIENCE ? "ready" : "missing";
  }
  if (servicesRequired || env.COMPLIANCE) {
    checks.compliance = await probeFetcherHealth(env.COMPLIANCE, "https://gefi-compliance.internal/health");
  }
  if (role === "edge" || role === null) {
    checks.regional_eu = await probeFetcherHealth(env.REGIONAL_EU, "https://eu.api.gefi.io/health");
    checks.regional_us = await probeFetcherHealth(env.REGIONAL_US, "https://us.api.gefi.io/health");
  }

  const ready = Object.values(checks).every((state) => state === "ready");
  return { ready, role, checks };
}

async function sameSecret(given: string, expected: string): Promise<boolean> {
  // Compare digests so the comparison time does not depend on where the inputs differ.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

const noStore = { "Cache-Control": "no-store" };

/** The 404 an unknown path gets in `index.ts`, so the route is indistinguishable from absent. */
export function readinessNotFound(pathname: string): Response {
  return Response.json({ ok: false, error: "not_found", path: pathname }, { status: 404, headers: noStore });
}

export async function readinessHandler(request: Request, env: ApiEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  const key = env.READINESS_KEY;
  const given = request.headers.get(READINESS_HEADER);
  if (request.method !== "GET" || !key || !given || !(await sameSecret(given, key))) {
    return readinessNotFound(pathname);
  }
  const report = await checkReadiness(env);
  return Response.json(
    { ok: report.ready, worker: "gefi-api", role: report.role, checks: report.checks },
    { status: report.ready ? 200 : 503, headers: noStore },
  );
}
