// #1219: private readiness. Required bindings per deployment role, the auth
// probe's accepted reply, and the route's invisibility to anonymous callers.
import { describe, expect, it } from "vitest";
import type { ApiEnv } from "@gefi/shared-types";
import worker from "../index.js";
import { READINESS_HEADER, READINESS_PATH, checkReadiness, probeAuth } from "./readiness.js";

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
const KEY = "fixture-readiness-key";
const ok = (status = 200) => ({ fetch: async () => new Response("ok", { status }) }) as unknown as Fetcher;
const authReply = (status: number, error: string) =>
  ({ fetch: async () => Response.json({ ok: false, error }, { status }) }) as unknown as Fetcher;
const throwing = { fetch: async () => { throw new Error("binding exploded"); } } as unknown as Fetcher;

const ROLES = {
  dev: { ENVIRONMENT: "dev", API_PUBLIC_URL: "http://localhost:8787" },
  staging: { ENVIRONMENT: "staging", API_PUBLIC_URL: "https://staging-api.gefi.io" },
  edge: { ENVIRONMENT: "prod", API_PUBLIC_URL: "https://api.gefi.io", API_TOPOLOGY: "edge", REGIONAL_EU: ok(), REGIONAL_US: ok() },
  eu: { ENVIRONMENT: "prod", API_PUBLIC_URL: "https://eu.api.gefi.io", API_TOPOLOGY: "regional", WORKER_REGION: "eu" },
  us: { ENVIRONMENT: "prod", API_PUBLIC_URL: "https://us.api.gefi.io", API_TOPOLOGY: "regional" },
} as const;

function env(role: keyof typeof ROLES, overrides: Partial<ApiEnv> = {}): ApiEnv {
  return {
    WORKER_REGION: "us",
    SITE_PUBLIC_URL: "https://gefi.io",
    INTERNAL_SIGNING_KEY: "fixture-signing-key",
    AUTH_USER_AUDIENCE: "gefi-api:user:fixture",
    READINESS_KEY: KEY,
    DB: { prepare: () => ({ first: async () => null }) } as unknown as D1Database,
    ARTIFACTS: { head: async () => null } as unknown as R2Bucket,
    CACHE: { list: async () => ({ keys: [], list_complete: true }) } as unknown as KVNamespace,
    VECTORS: { describe: async () => ({}) } as unknown as VectorizeIndex,
    COMPLIANCE: ok(),
    AUTH: authReply(401, "auth_invalid"),
    ...ROLES[role],
    ...overrides,
  } as ApiEnv;
}

async function ready(e: ApiEnv, headers: Record<string, string> = { [READINESS_HEADER]: KEY }, method = "GET") {
  const res = await worker.fetch(new Request(`${e.API_PUBLIC_URL}${READINESS_PATH}`, { method, headers }), e, ctx);
  return { status: res.status, text: await res.text() };
}

describe("readiness: required bindings per role", () => {
  it.each(Object.keys(ROLES) as (keyof typeof ROLES)[])("%s with every required binding answering is ready", async (role) => {
    const { status, text } = await ready(env(role));
    expect(status, text).toBe(200);
    const body = JSON.parse(text);
    expect(body.ok).toBe(true);
    expect(Object.values(body.checks).every((s) => s === "ready")).toBe(true);
  });

  it.each(["staging", "edge", "eu", "us"] as const)("%s: AUTH undefined is missing with 503", async (role) => {
    const { status, text } = await ready(env(role, { AUTH: undefined }));
    expect(status).toBe(503);
    expect(JSON.parse(text).checks.auth).toBe("missing");
  });

  it.each(["staging", "edge", "eu", "us"] as const)("%s: COMPLIANCE undefined is missing with 503", async (role) => {
    const { status, text } = await ready(env(role, { COMPLIANCE: undefined as unknown as Fetcher }));
    expect(status).toBe(503);
    expect(JSON.parse(text).checks.compliance).toBe("missing");
  });

  it("dev: AUTH and COMPLIANCE may be absent", async () => {
    const report = await checkReadiness(env("dev", { AUTH: undefined, COMPLIANCE: undefined as unknown as Fetcher }));
    expect(report).toEqual({ ready: true, role: "dev", checks: { d1: "ready", kv: "ready", r2: "ready", vectorize: "ready" } });
  });

  it("dev: a bound AUTH that is unconfigured still fails", async () => {
    const report = await checkReadiness(env("dev", { AUTH: authReply(503, "auth_not_configured") }));
    expect([report.ready, report.checks.auth]).toEqual([false, "failed"]);
  });

  it.each(["REGIONAL_EU", "REGIONAL_US"] as const)("prod edge without %s is not ready", async (binding) => {
    const report = await checkReadiness(env("edge", { [binding]: undefined }));
    expect(report.ready).toBe(false);
    expect(report.checks[binding.toLowerCase()]).toBe("missing");
  });

  it("prod edge with a regional sibling answering 503 is not ready", async () => {
    const report = await checkReadiness(env("edge", { REGIONAL_EU: ok(503) }));
    expect([report.ready, report.checks.regional_eu]).toEqual([false, "failed"]);
  });

  it.each(["eu", "us"] as const)("%s sibling is not required to hold regional bindings", async (role) => {
    const report = await checkReadiness(env(role));
    expect(report.role).toBe("regional");
    expect(report.checks).not.toHaveProperty("regional_eu");
    expect(report.checks).not.toHaveProperty("regional_us");
  });

  it("prod without API_TOPOLOGY is not ready and holds the strictest set", async () => {
    const report = await checkReadiness(env("us", { API_TOPOLOGY: undefined }));
    expect(report.role).toBeNull();
    expect(report.checks.topology).toBe("failed");
    expect(report.checks.regional_eu).toBe("missing");
  });

  it.each([
    ["edge marker on a sibling host", "us", { API_TOPOLOGY: "edge" }],
    ["regional marker on the edge host", "edge", { API_TOPOLOGY: "regional" }],
    ["edge without a public URL", "edge", { API_PUBLIC_URL: undefined }],
    ["malformed edge URL", "edge", { API_PUBLIC_URL: "not a URL" }],
    ["edge with an HTTP public URL", "edge", { API_PUBLIC_URL: "http://api.gefi.io" }],
    ["edge marker on a sibling host in uppercase", "edge", { API_PUBLIC_URL: "https://EU.API.GEFI.IO" }],
    ["regional URL with embedded user info", "us", { API_PUBLIC_URL: "https://eu.api.gefi.io@api.gefi.io" }],
    ["unknown ENVIRONMENT", "staging", { ENVIRONMENT: "preview" }],
  ] as const)("%s is a failed topology", async (_label, role, overrides) => {
    const report = await checkReadiness(env(role, overrides as Partial<ApiEnv>));
    expect([report.ready, report.role, report.checks.topology]).toEqual([false, null, "failed"]);
  });

  it.each([
    ["d1", { DB: { prepare: () => ({ first: async () => { throw new Error("down"); } }) } as unknown as D1Database }],
    ["kv", { CACHE: { list: async () => { throw new Error("down"); } } as unknown as KVNamespace }],
    ["r2", { ARTIFACTS: { head: async () => { throw new Error("down"); } } as unknown as R2Bucket }],
    ["vectorize", { VECTORS: { describe: async () => { throw new Error("down"); } } as unknown as VectorizeIndex }],
    ["compliance", { COMPLIANCE: throwing }],
  ] as const)("%s outage is failed with 503", async (check, overrides) => {
    const { status, text } = await ready(env("staging", overrides as Partial<ApiEnv>));
    expect(status).toBe(503);
    expect(JSON.parse(text).checks[check]).toBe("failed");
  });

  it("a missing AUTH_USER_AUDIENCE is missing even when the verifier answers", async () => {
    const report = await checkReadiness(env("staging", { AUTH_USER_AUDIENCE: undefined }));
    expect([report.ready, report.checks.auth_audience]).toEqual([false, "missing"]);
  });
});

describe("readiness: credential-free auth probe", () => {
  it("sends a credential-free POST /v1/verify", async () => {
    const seen: Request[] = [];
    const auth = { fetch: async (r: Request) => { seen.push(r); return Response.json({ error: "auth_invalid" }, { status: 401 }); } } as unknown as Fetcher;
    expect(await probeAuth(auth)).toBe("ready");
    expect(seen).toHaveLength(1);
    expect([seen[0]!.method, new URL(seen[0]!.url).pathname, seen[0]!.headers.has("Authorization")]).toEqual(["POST", "/v1/verify", false]);
  });

  it.each([
    ["401 auth_invalid", authReply(401, "auth_invalid"), "ready"],
    ["503 auth_not_configured", authReply(503, "auth_not_configured"), "failed"],
    ["503 auth_unavailable", authReply(503, "auth_unavailable"), "failed"],
    ["200 (an unexpected acceptance)", authReply(200, "ok"), "failed"],
    ["401 with another error code", authReply(401, "token_expired"), "failed"],
    ["401 with a non-JSON body", { fetch: async () => new Response("nope", { status: 401 }) } as unknown as Fetcher, "failed"],
    ["404 not_found (wrong service bound)", authReply(404, "not_found"), "failed"],
    ["a thrown error", throwing, "failed"],
    ["an unbound AUTH", undefined, "missing"],
  ] as const)("%s → %s", async (_label, auth, expected) => {
    expect(await probeAuth(auth as Fetcher | undefined)).toBe(expected);
  });
});

describe("readiness: private route", () => {
  const anonymous: [string, Record<string, string>, string?][] = [
    ["no header", {}],
    ["wrong key", { [READINESS_HEADER]: "not-the-key" }],
    ["empty key", { [READINESS_HEADER]: "" }],
    ["a user bearer token", { Authorization: "Bearer gho_valid" }],
    ["the right key on POST", { [READINESS_HEADER]: KEY }, "POST"],
  ];
  it.each(anonymous)("%s: 404 that names no binding", async (_label, headers, method) => {
    for (const role of ["staging", "edge", "eu"] as const) {
      const { status, text } = await ready(env(role, { AUTH: undefined }), headers, method);
      expect(status).toBe(404);
      expect(JSON.parse(text)).toEqual({ ok: false, error: "not_found", path: READINESS_PATH });
      expect(text).not.toMatch(/auth|compliance|regional|d1|vectorize|missing|failed/i);
    }
  });

  it("without READINESS_KEY configured the route does not exist, even for a matching header", async () => {
    const { status } = await ready(env("staging", { READINESS_KEY: undefined }), { [READINESS_HEADER]: "" });
    expect(status).toBe(404);
    const second = await ready(env("staging", { READINESS_KEY: "" }), { [READINESS_HEADER]: "" });
    expect(second.status).toBe(404);
  });

  it("the 404 matches the router's unknown-path 404", async () => {
    const e = env("staging");
    const unknown = await worker.fetch(new Request(`${e.API_PUBLIC_URL}/_nope`), e, ctx);
    const hidden = await worker.fetch(new Request(`${e.API_PUBLIC_URL}${READINESS_PATH}`), e, ctx);
    expect(hidden.status).toBe(unknown.status);
    expect(Object.keys(await hidden.json())).toEqual(Object.keys(await unknown.json()));
  });

  it("a regional sibling answers readiness itself without an edge JWT", async () => {
    const { status, text } = await ready(env("eu"));
    expect(status).toBe(200);
    expect(JSON.parse(text).role).toBe("regional");
  });

  it("the edge does not forward readiness to a region", async () => {
    let forwarded = 0;
    const counting = { fetch: async () => { forwarded++; return new Response("ok"); } } as unknown as Fetcher;
    const e = env("edge", { REGIONAL_EU: counting });
    const res = await worker.fetch(new Request(`${e.API_PUBLIC_URL}${READINESS_PATH}?region=eu`, { headers: { [READINESS_HEADER]: KEY } }), e, ctx);
    const body = (await res.json()) as { role: string };
    expect(body.role).toBe("edge");
    expect(forwarded).toBe(1); // the readiness probe's own /health call, not a forwarded request
    expect(res.headers.get("X-Gefi-Forwarded")).toBeNull();
  });

  it("the body carries no configuration values", async () => {
    const e = env("edge");
    const { text } = await ready(e);
    for (const value of [KEY, e.INTERNAL_SIGNING_KEY, e.AUTH_USER_AUDIENCE!, e.API_PUBLIC_URL, "gefi.io"]) {
      expect(text).not.toContain(value);
    }
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["checks", "ok", "role", "worker"]);
  });

  it("responses are not cacheable", async () => {
    const e = env("staging");
    const res = await worker.fetch(new Request(`${e.API_PUBLIC_URL}${READINESS_PATH}`, { headers: { [READINESS_HEADER]: KEY } }), e, ctx);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });
});
