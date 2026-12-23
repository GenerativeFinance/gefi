import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import worker from "./index.js";

afterEach(() => vi.restoreAllMocks());

it("accepts a signed Google token for this client and emits a namespaced identity only", async () => {
  const clientId = "fixture.apps.googleusercontent.com";
  const now = Math.floor(Date.now() / 1000);
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...await exportJWK(publicKey), kid: "test-google", alg: "RS256", use: "sig" };
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ keys: [jwk] }));
  const env = { GOOGLE_OAUTH_CLIENT_ID: clientId, AUTH_USER_AUDIENCE: "gefi-api:user:test", AUTH_ENVIRONMENT: "dev" };
  const token = (aud: string) => new SignJWT({ email_verified: true, email: "fixture@example.test", roles: ["owner"] })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setIssuedAt(now).setExpirationTime(now + 3600)
    .setIssuer("https://accounts.google.com").setSubject("12345").setAudience(aud).sign(privateKey);
  const verify = (value: string) => worker.fetch(new Request("https://auth.internal/v1/verify", {
    method: "POST", headers: { Authorization: `Bearer ${value}` },
  }), env);
  const response = await verify(await token(clientId));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ claims: {
    iss: "https://accounts.google.com", sub: "google|12345", aud: env.AUTH_USER_AUDIENCE,
    iat: expect.any(Number), exp: expect.any(Number), email: "fixture@example.test", email_verified: true,
  } });
  expect((await verify(await token("another-client"))).status).toBe(401);
  expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(["https://www.googleapis.com/oauth2/v3/certs"]);
});
