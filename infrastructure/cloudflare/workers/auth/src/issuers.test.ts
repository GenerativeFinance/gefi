// #1272: configured issuers, MFA assurance and fail-closed outage, against a local test issuer and key set.
// fetch is stubbed, so nothing reaches the network.
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { handle } from "./index.js";
import { bundledIssuers, type IssuerConfig, type OidcIssuer } from "./issuers.js";

const ISSUER = "https://issuer.test.invalid";
const JWKS = "https://issuer.test.invalid/jwks";
const clientId = "test-client";
const audience = "gefi-api:user:test";
const oidc = (mfa: OidcIssuer["mfa"] = null, jwksUrl = JWKS): OidcIssuer => ({
  kind: "oidc", issuer: ISSUER, issuerValues: [ISSUER], jwksUrl, audienceBinding: "GOOGLE_OAUTH_CLIENT_ID",
  subjectPrefix: "test", subjectPattern: "^\\d{1,255}$", requireEmailVerified: true, mfa,
});
const config = (issuers: IssuerConfig["environments"][string]["issuers"]): IssuerConfig => ({ environments: { test: { issuers } } });
const env = { GOOGLE_OAUTH_CLIENT_ID: clientId, AUTH_USER_AUDIENCE: audience, AUTH_ENVIRONMENT: "test" };

let key: CryptoKeyPair; let other: CryptoKeyPair; let jwk: Record<string, unknown>;
beforeAll(async () => {
  key = await generateKeyPair("RS256", { extractable: true }) as CryptoKeyPair;
  other = await generateKeyPair("RS256", { extractable: true }) as CryptoKeyPair;
  jwk = { ...await exportJWK(key.publicKey), kid: "k1", alg: "RS256", use: "sig" };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const keySet = () => vi.stubGlobal("fetch", vi.fn(async (url: string) => {
  expect(String(url)).toBe(JWKS);
  return Response.json({ keys: [jwk] });
}));

type Options = { iss?: string; aud?: string; iat?: number; exp?: number; nbf?: number; kid?: string; signer?: CryptoKey; claims?: Record<string, unknown> };
async function token(o: Options = {}) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({ email: "user@synthetic.test", email_verified: true, ...o.claims })
    .setProtectedHeader({ alg: "RS256", kid: o.kid ?? "k1" }).setIssuer(o.iss ?? ISSUER).setSubject("4242")
    .setAudience(o.aud ?? clientId).setIssuedAt(o.iat ?? now).setExpirationTime(o.exp ?? now + 600);
  if (o.nbf !== undefined) jwt.setNotBefore(o.nbf);
  return jwt.sign(o.signer ?? key.privateKey);
}
const verify = (value: string, source: IssuerConfig, bindings: Record<string, string> = env) =>
  handle(new Request("https://gefi-auth/v1/verify", { method: "POST", headers: { Authorization: `Bearer ${value}` } }), bindings as never, source);
const body = async (response: Response) => ({ status: response.status, ...(await response.json() as object) });

describe("configured OIDC issuer", () => {
  it("accepts a token from the configured issuer and namespaces the subject with the configured prefix", async () => {
    keySet();
    const response = await verify(await token(), config([oidc()]));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ claims: { iss: ISSUER, sub: "test|4242", aud: audience } });
  });

  const now = () => Math.floor(Date.now() / 1000);
  it.each<[string, () => Promise<string>]>([
    ["wrong issuer", () => token({ iss: "https://other-issuer.test.invalid" })],
    ["wrong audience", () => token({ aud: "another-client" })],
    ["expired token", () => token({ iat: now() - 7200, exp: now() - 3600 })],
    ["not-yet-valid token", () => token({ nbf: now() + 3600 })],
    ["bad signature", async () => token({ signer: other.privateKey })],
    ["unknown kid", () => token({ kid: "not-in-the-key-set" })],
  ])("refuses a %s with 401 auth_invalid", async (_name, make) => {
    keySet();
    expect(await body(await verify(await make(), config([oidc()])))).toMatchObject({ status: 401, ok: false, error: "auth_invalid" });
  });

  it("refuses an unverified email address when the entry requires it", async () => {
    keySet();
    expect((await verify(await token({ claims: { email_verified: false } }), config([oidc()]))).status).toBe(401);
  });
});

describe("configured MFA assurance", () => {
  const amr = oidc({ claim: "amr", anyOf: ["mfa", "otp"] });
  const acr = oidc({ claim: "acr", anyOf: ["urn:test:loa:2"] });
  it("refuses a token without the configured amr value with the distinct code mfa_required", async () => {
    keySet();
    expect(await body(await verify(await token(), config([amr])))).toMatchObject({ status: 401, error: "mfa_required" });
    expect(await body(await verify(await token({ claims: { amr: ["pwd"] } }), config([amr])))).toMatchObject({ status: 401, error: "mfa_required" });
  });
  it("accepts a token carrying a configured amr value", async () => {
    keySet();
    expect((await verify(await token({ claims: { amr: ["pwd", "mfa"] } }), config([amr]))).status).toBe(200);
  });
  it("applies an acr requirement by exact value", async () => {
    keySet();
    expect(await body(await verify(await token({ claims: { acr: "urn:test:loa:1" } }), config([acr])))).toMatchObject({ error: "mfa_required" });
    expect((await verify(await token({ claims: { acr: "urn:test:loa:2" } }), config([acr]))).status).toBe(200);
  });
  it("never accepts a GitHub OAuth token when the GitHub entry requires MFA (GitHub asserts none)", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const github = { ...bundledIssuers.environments.dev!.issuers.find(entry => entry.kind === "github-oauth")!, mfa: { claim: "amr" as const, anyOf: ["mfa"] } };
    const response = await verify("gho_synthetic", config([github]), { ...env, GITHUB_OAUTH_CLIENT_ID: "app", GITHUB_OAUTH_CLIENT_SECRET: "fixture" });
    expect(await body(response)).toMatchObject({ status: 401, error: "mfa_required" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("environment scoping and fail-closed behaviour", () => {
  it("refuses gho_ tokens with 401 in an environment whose configuration has no github-oauth entry", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const response = await verify("gho_synthetic", config([oidc()]), { ...env, GITHUB_OAUTH_CLIENT_ID: "app", GITHUB_OAUTH_CLIENT_SECRET: "fixture" });
    expect(await body(response)).toMatchObject({ status: 401, error: "auth_invalid" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("bundled configuration accepts GitHub in dev only (#1256)", async () => {
    const github = Object.entries(bundledIssuers.environments).filter(([, { issuers }]) => issuers.some(entry => entry.kind === "github-oauth")).map(([name]) => name);
    expect(github).toEqual(["dev"]);
    for (const { issuers } of Object.values(bundledIssuers.environments)) expect(issuers.some(entry => entry.kind === "oidc")).toBe(true);
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    for (const environment of ["staging", "prod"]) {
      const bindings = { ...env, AUTH_ENVIRONMENT: environment, GITHUB_OAUTH_CLIENT_ID: "app", GITHUB_OAUTH_CLIENT_SECRET: "fixture" };
      expect(await body(await verify("gho_synthetic", bundledIssuers, bindings))).toMatchObject({ status: 401, error: "auth_invalid" });
      // GitHub credentials alone no longer configure these environments.
      expect(await body(await verify("gho_synthetic", bundledIssuers, { ...bindings, GOOGLE_OAUTH_CLIENT_ID: "" }))).toMatchObject({ status: 503, error: "auth_unavailable" });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("answers 503 for an unset or unknown AUTH_ENVIRONMENT instead of falling back", async () => {
    keySet();
    for (const environment of [undefined, "", "production-typo"]) {
      const response = await verify(await token(), config([oidc()]), { ...env, AUTH_ENVIRONMENT: environment as never });
      expect(response.status).toBe(503);
    }
  });
  it("fails closed with 503 auth_unavailable when the key set cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down (synthetic)"); }));
    const response = await verify(await token(), config([oidc(null, "https://issuer.test.invalid/jwks-outage")]));
    expect(await body(response)).toMatchObject({ status: 503, error: "auth_unavailable" });
  });
  it("fails closed with 503 when the key set is not a valid JWKS", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ keys: "not-a-list" })));
    const response = await verify(await token(), config([oidc(null, "https://issuer.test.invalid/jwks-invalid")]));
    expect(response.status).toBe(503);
  });
  it("bundled configuration: every environment lists only known kinds, and no entry requires MFA until the #1256 sign-in test", () => {
    expect(Object.keys(bundledIssuers.environments).sort()).toEqual(["dev", "prod", "staging"]);
    for (const { issuers } of Object.values(bundledIssuers.environments)) {
      for (const entry of issuers) {
        expect(["oidc", "github-oauth"]).toContain(entry.kind);
        expect(entry.mfa).toBeNull();
      }
    }
  });
});
