// #1272 API side: accepted issuers come from identity-issuers.json (the verifier's issuers.json); the verifier's
// distinct `mfa_required` refusal reaches the caller; refusals map to 401 and outages to 503 through the relay.
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMemoryStore } from "@gefi/db";
import { AccessError, acceptedIssuers, currentPrincipal, privateBindingVerifier, verifiedSubject, type ApiSecurity } from "./authorization.js";
import { createNodeIdentity } from "./node-identity.js";
import { relayConfigFromEnvironment, startIdentityRelay } from "./identity-relay.js";

const audience = "gefi-api:user:test";
const now = () => Math.floor(Date.now() / 1000);
const envelope = (iss: string, sub: string) => ({ active: true, credential_type: "user", claims: { iss, sub, aud: audience, iat: now() - 1, exp: now() + 60 } });
const security = (value: unknown, identityEnvironment?: string): Exclude<ApiSecurity, { mode: "demo" }> =>
  ({ mode: "authenticated", audience, verifyIdentity: async () => value, identityEnvironment });
const jwt = new Request("https://api.test", { headers: { authorization: "Bearer aaa.bbb.ccc" } });
const gho = new Request("https://api.test", { headers: { authorization: "Bearer gho_synthetic" } });

describe("accepted issuers from configuration", () => {
  it("accepts Google in every environment and with none set, and GitHub in dev only (#1256)", async () => {
    for (const environment of [undefined, "dev", "staging", "prod"]) {
      expect(await verifiedSubject(jwt, security(envelope("https://accounts.google.com", "google|4242"), environment))).toBe("google|4242");
    }
    const github = envelope("https://github.com", "github|7");
    expect(await verifiedSubject(gho, security(github, "dev"))).toBe("github|7");
    // Even if a misconfigured verifier vouches for it.
    for (const environment of [undefined, "staging", "prod"]) {
      await expect(verifiedSubject(gho, security(github, environment))).rejects.toMatchObject({ status: 401, message: "unauthorized" });
    }
  });
  it("refuses an issuer that no configuration lists, or one used with the other credential kind", async () => {
    for (const [request, value] of [
      [jwt, envelope("https://issuer.unconfigured.invalid", "google|4242")],
      [jwt, envelope("https://github.com", "github|7")],
      [gho, envelope("https://accounts.google.com", "google|4242")],
    ] as const) {
      await expect(verifiedSubject(request, security(value, "dev"))).rejects.toMatchObject({ status: 401, message: "unauthorized" });
    }
  });
  it("refuses a subject without the issuer's configured prefix and pattern", async () => {
    for (const sub of ["github|4242", "google|", "google|abc", "4242"]) {
      await expect(verifiedSubject(jwt, security(envelope("https://accounts.google.com", sub)))).rejects.toMatchObject({ status: 401 });
    }
    await expect(verifiedSubject(gho, security(envelope("https://github.com", "github|0"), "dev"))).rejects.toMatchObject({ status: 401 });
  });
  it("fails closed with 503 for an unknown identity environment", async () => {
    await expect(verifiedSubject(jwt, security(envelope("https://accounts.google.com", "google|1"), "production-typo")))
      .rejects.toMatchObject({ status: 503, message: "identity_environment_unknown" });
  });
  it("with no environment set accepts only issuers every environment accepts", () => {
    const common = acceptedIssuers().map(e => e.issuer);
    for (const environment of ["dev", "staging", "prod"]) {
      const listed = acceptedIssuers(environment).map(e => e.issuer);
      expect(common.every(issuer => listed.includes(issuer))).toBe(true);
    }
  });
});

describe("users resolve by issuer and subject only", () => {
  it("an email match with a different subject never resolves", () => {
    const store = createMemoryStore();
    const org = "00000000-0000-4000-8000-000000000001";
    store.users.push({ id: "u1", email: "same@synthetic.test", displayName: "A", identitySubject: "google|1", disabledAt: null, createdAt: new Date() });
    store.memberships.push({ id: "m1", organizationId: org, userId: "u1", role: "owner", createdAt: new Date() });
    expect(currentPrincipal(store, "google|1", org).userId).toBe("u1");
    expect(() => currentPrincipal(store, "google|2", org)).toThrow(AccessError);
    expect(() => currentPrincipal(store, "github|1", org)).toThrow(AccessError);
  });
});

describe("verifier outcomes through privateBindingVerifier", () => {
  const binding = (status: number, body: unknown) => ({ fetch: async () => new Response(JSON.stringify(body), { status }) });
  it("passes the distinct mfa_required refusal through unchanged", async () => {
    await expect(privateBindingVerifier(binding(401, { ok: false, error: "mfa_required" }))(jwt)).rejects.toMatchObject({ status: 401, message: "mfa_required" });
  });
  it("maps every other 401 to unauthorized and a non-JSON 401 too", async () => {
    await expect(privateBindingVerifier(binding(401, { ok: false, error: "auth_invalid" }))(jwt)).rejects.toMatchObject({ status: 401, message: "unauthorized" });
    await expect(privateBindingVerifier({ fetch: async () => new Response("nope", { status: 401 }) })(jwt)).rejects.toMatchObject({ status: 401, message: "unauthorized" });
  });
  it("maps a verifier outage to 503 and never to demo access", async () => {
    await expect(privateBindingVerifier(binding(503, { ok: false, error: "auth_unavailable" }))(jwt)).rejects.toMatchObject({ status: 503 });
    await expect(verifiedSubject(jwt, { mode: "authenticated", audience, verifyIdentity: async () => { throw new Error("offline"); } }))
      .rejects.toMatchObject({ status: 503, message: "identity_verifier_unavailable" });
  });
});

describe("refusals and outages through identity-relay.ts and the node identity socket", () => {
  let upstream: Server; let origin: string; let directory: string; let relay: { close(): Promise<void> };
  let answer: { status: number; body: unknown } = { status: 401, body: { ok: false, error: "auth_invalid" } };
  beforeAll(async () => {
    upstream = createServer((_incoming, outgoing) => {
      outgoing.writeHead(answer.status, { "content-type": "application/json" });
      outgoing.end(JSON.stringify(answer.body));
    });
    await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    directory = await mkdtemp(join(tmpdir(), "gefi-issuers-"));
    const socket = join(directory, "identity.sock");
    relay = await startIdentityRelay(relayConfigFromEnvironment({ GEFI_IDENTITY_RELAY_SOCKET: socket, GEFI_AUTH_ORIGIN: origin }));
    process.env.TEST_SOCKET = socket;
  });
  afterAll(async () => { await relay.close(); upstream.close(); await rm(directory, { recursive: true, force: true }); });
  const identity = () => createNodeIdentity({ GEFI_IDENTITY_SOCKET: process.env.TEST_SOCKET, GEFI_IDENTITY_AUDIENCE: audience, GEFI_IDENTITY_ENVIRONMENT: "staging" })!;

  // The verifier answers 401 auth_invalid for each of these (infrastructure/cloudflare/workers/auth/src/issuers.test.ts).
  it.each(["wrong issuer", "wrong audience", "expired token", "not-yet-valid token", "bad signature", "unknown kid"])(
    "the verifier's 401 for a %s reaches the API as 401 unauthorized", async () => {
      answer = { status: 401, body: { ok: false, error: "auth_invalid" } };
      await expect(verifiedSubject(jwt, identity())).rejects.toMatchObject({ status: 401, message: "unauthorized" });
    });
  it("mfa_required passes through the relay unchanged", async () => {
    answer = { status: 401, body: { ok: false, error: "mfa_required" } };
    await expect(verifiedSubject(jwt, identity())).rejects.toMatchObject({ status: 401, message: "mfa_required" });
  });
  it("a verifier outage reaches the API as 503", async () => {
    answer = { status: 503, body: { ok: false, error: "auth_unavailable" } };
    await expect(verifiedSubject(jwt, identity())).rejects.toMatchObject({ status: 503 });
  });
  it("the node identity carries the configured environment", () => {
    expect(identity().identityEnvironment).toBe("staging");
  });
});
