// #1219: public liveness stays exactly as it was. These rows pin the issue's
// findings table so the readiness work cannot change `/health` by accident.
import { describe, expect, it } from "vitest";
import type { ApiEnv } from "@gefi/shared-types";
import worker from "../index.js";
import authWorker from "../../../auth/src/index.js";

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;

function boundEnv(overrides: Partial<ApiEnv> = {}): ApiEnv {
  return {
    ENVIRONMENT: "staging",
    WORKER_REGION: "us",
    API_PUBLIC_URL: "https://staging-api.gefi.io",
    SITE_PUBLIC_URL: "https://gefi.io",
    INTERNAL_SIGNING_KEY: "fixture-signing-key",
    AUTH_USER_AUDIENCE: "gefi-api:user:staging",
    DB: { prepare: () => ({ first: async () => null }) } as unknown as D1Database,
    ARTIFACTS: { head: async () => null } as unknown as R2Bucket,
    CACHE: { list: async () => ({ keys: [], list_complete: true }) } as unknown as KVNamespace,
    VECTORS: { describe: async () => ({}) } as unknown as VectorizeIndex,
    COMPLIANCE: { fetch: async () => new Response("ok") } as unknown as Fetcher,
    AUTH: { fetch: async () => Response.json({ ok: false, error: "auth_invalid" }, { status: 401 }) } as unknown as Fetcher,
    ...overrides,
  } as ApiEnv;
}

async function health(env: ApiEnv) {
  const res = await worker.fetch(new Request("https://staging-api.gefi.io/health"), env, ctx);
  const body = (await res.json()) as { ok: boolean; failed?: string[]; worker: string };
  return { status: res.status, body };
}

describe("GET /health liveness is unchanged (#1219 findings)", () => {
  it("all bindings present and answering: 200 ok", async () => {
    const { status, body } = await health(boundEnv());
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.failed).toBeUndefined();
    expect(Object.keys(body).sort()).toEqual(["environment", "ok", "region", "ts", "worker"]);
  });

  it("AUTH undefined: still 200 ok (liveness does not read AUTH)", async () => {
    const { status, body } = await health(boundEnv({ AUTH: undefined }));
    expect([status, body.ok]).toEqual([200, true]);
  });

  it("COMPLIANCE undefined: still 200 ok", async () => {
    const { status, body } = await health(boundEnv({ COMPLIANCE: undefined as unknown as Fetcher }));
    expect([status, body.ok]).toEqual([200, true]);
  });

  it("COMPLIANCE answering 503: 503 failed [compliance]", async () => {
    const env = boundEnv({ COMPLIANCE: { fetch: async () => new Response("down", { status: 503 }) } as unknown as Fetcher });
    const { status, body } = await health(env);
    expect([status, body.ok, body.failed]).toEqual([503, false, ["compliance"]]);
  });

  it("D1 throwing: 503 failed [d1]", async () => {
    const env = boundEnv({ DB: { prepare: () => ({ first: async () => { throw new Error("d1 down"); } }) } as unknown as D1Database });
    const { status, body } = await health(env);
    expect([status, body.ok, body.failed]).toEqual([503, false, ["d1"]]);
  });

  it("auth Worker has no health route: GET /health is 404 not_found", async () => {
    const res = await authWorker.fetch(new Request("https://gefi-auth/health"), { AUTH_USER_AUDIENCE: "a" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: "not_found" });
  });
});
