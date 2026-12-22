import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index.js";

const env = { GITHUB_OAUTH_CLIENT_ID: "our-app", GITHUB_OAUTH_CLIENT_SECRET: "secret", AUTH_USER_AUDIENCE: "gefi-api:user:test", AUTH_ENVIRONMENT: "dev" };
const request = () => new Request("https://gefi-auth/v1/verify", { method: "POST", headers: { Authorization: "Bearer gho_valid" } });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("Private GitHub identity verifier", () => {
  it("checks our app's token endpoint and emits only a user identity", async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ app: { client_id: "our-app" }, user: { id: 123, type: "User" } }));
    vi.stubGlobal("fetch", fetcher);
    const res = await worker.fetch(request(), env);
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.github.com/applications/our-app/token");
    expect(await res.json()).toMatchObject({ active: true, credential_type: "user", claims: { sub: "github|123", aud: env.AUTH_USER_AUDIENCE } });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
  it.each([
    { app: { client_id: "other-app" }, user: { id: 123, type: "User" } },
    { app: { client_id: "our-app" }, user: { id: 123, type: "Bot" } },
    { app: { client_id: "our-app" }, user: { id: "123", type: "User" } },
    { app: { client_id: "our-app" }, user: { id: 123, type: "User" }, expires_at: "2020-01-01T00:00:00Z" },
    { app: { client_id: "our-app" }, user: { id: 123, type: "User" }, expires_at: "invalid" },
    {},
  ])("rejects foreign, expired, malformed or non-user identity %#", async payload => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload)));
    expect((await worker.fetch(request(), env)).status).toBe(401);
  });
  it("rejects PATs/service tokens without contacting GitHub", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    for (const token of ["ghp_pat", "service-secret", "opaque-session"]) {
      const req = request(); req.headers.set("Authorization", `Bearer ${token}`);
      expect((await worker.fetch(req, env)).status).toBe(401);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("diagnoses missing bindings only on the credential-free probe", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const probe = new Request(request().url, { method: "POST" });
    for (const missing of ["GITHUB_OAUTH_CLIENT_ID", "GITHUB_OAUTH_CLIENT_SECRET", "AUTH_USER_AUDIENCE"] as const) {
      const config = { ...env, [missing]: "" };
      const startup = await worker.fetch(probe, config);
      expect(startup.status).toBe(503);
      expect(await startup.json()).toEqual({ ok: false, error: "auth_not_configured" });
      const userRequest = await worker.fetch(request(), config);
      expect(userRequest.status).toBe(503);
      expect(await userRequest.json()).toEqual({ ok: false, error: "auth_unavailable" });
    }
    expect((await worker.fetch(probe, env)).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("reports upstream unavailability without echoing a credential-bearing failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("fixture provider-secret", { status: 503 })));
    const result = await worker.fetch(request(), env);
    expect(result.status).toBe(503);
    expect(await result.json()).toEqual({ ok: false, error: "auth_unavailable" });
  });
  it("malformed provider JSON is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad-json")));
    expect((await worker.fetch(request(), env)).status).toBe(503);
  });
});
