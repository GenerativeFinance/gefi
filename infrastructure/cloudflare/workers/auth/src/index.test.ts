import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index.js";

const env = { GITHUB_OAUTH_CLIENT_ID: "our-app", GITHUB_OAUTH_CLIENT_SECRET: "secret", AUTH_USER_AUDIENCE: "gefi-api:user:test" };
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
  it("missing provider secret is unavailable", async () => {
    expect((await worker.fetch(request(), { ...env, GITHUB_OAUTH_CLIENT_SECRET: undefined })).status).toBe(503);
  });
  it("malformed provider JSON is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad-json")));
    expect((await worker.fetch(request(), env)).status).toBe(503);
  });
});
