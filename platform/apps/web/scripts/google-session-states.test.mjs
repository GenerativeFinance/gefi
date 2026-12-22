// #1231 sign-in states for the web session (S04-T06). Synthetic identities, a fake Google token endpoint and a fake
// control API; no network and no live sign-in. These tests do not change behaviour. Where the current stateless
// design cannot meet a #1231 criterion, the case is a `todo` test that names the owning issue (#1273 server-side
// sessions, #61 identity). It runs and reports the gap without passing as success.
import assert from "node:assert/strict";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { finishGoogle, readGoogleSession, signOutGoogle, startGoogle } from "../src/lib/google-session.ts";
import { forwardControlRequest } from "../src/lib/control-proxy.ts";

const origin = "https://gefi.io";
const callbackPath = "/api/auth/google/callback";
const env = {
  GOOGLE_OAUTH_CLIENT_ID: "fixture.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "local-fixture-only",
  GEFI_MODE: "production",
  API_INTERNAL_URL: "https://control.example",
};
const pair = (cookie) => cookie.split(";")[0];
const ERROR = "/sign-in?error=google";
// One signing key for the file: the module-level remote JWKS cache keeps the first key set it fetches.
const key = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...(await exportJWK(key.publicKey)), kid: "s04-fixture-key", alg: "RS256", use: "sig" };

function idToken({ sub, email, nonce, seconds = 3600 }) {
  return new SignJWT({ iss: "https://accounts.google.com", aud: env.GOOGLE_OAUTH_CLIENT_ID, nonce, email, email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setSubject(sub).setIssuedAt().setExpirationTime(`${seconds}s`)
    .sign(key.privateKey);
}

/** Fake Google and control API. `singleUseCodes` mimics an identity provider that refuses a reused code. */
function fakeServices(t, { singleUseCodes = true, api = () => Response.json({ ok: true }) } = {}) {
  const state = { tokenCalls: 0, used: new Set(), identity: null, apiCalls: [] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const href = String(url);
    if (href === "https://www.googleapis.com/oauth2/v3/certs") return Response.json({ keys: [jwk] });
    if (href === "https://oauth2.googleapis.com/token") {
      state.tokenCalls++;
      const code = options.body.get("code");
      if (singleUseCodes && state.used.has(code)) return Response.json({ error: "invalid_grant" }, { status: 400 });
      state.used.add(code);
      return Response.json({ id_token: await idToken(state.identity) });
    }
    state.apiCalls.push({ href, authorization: options.headers.get("authorization") });
    return api(href, options);
  });
  return state;
}

async function begin() {
  const start = await startGoogle(new Request(origin + "/api/auth/google/start"), env);
  const target = new URL(start.headers.get("location"));
  return { flow: pair(start.headers.getSetCookie()[0]), state: target.searchParams.get("state"), nonce: target.searchParams.get("nonce") };
}

function callback({ flow, state, code = "fixture-code", extraCookie }) {
  const params = new URLSearchParams({ code });
  if (state !== undefined) params.set("state", state);
  const cookie = [flow, extraCookie].filter(Boolean).join("; ");
  return new Request(`${origin}${callbackPath}?${params}`, { headers: cookie ? { Cookie: cookie } : {} });
}

function cookies(response) {
  const byName = {};
  for (const value of response.headers.getSetCookie()) byName[value.split("=")[0]] = value;
  return byName;
}

function assertRejected(response) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), ERROR);
  const set = cookies(response);
  assert.match(set["__Host-gefi-google-flow"], /Max-Age=0/, "flow cookie cleared");
  assert.equal(set["__Host-gefi-session"], undefined, "no session cookie issued");
}

async function signIn(t, services, identity) {
  services.identity = { ...identity, nonce: undefined };
  const flow = await begin();
  services.identity.nonce = flow.nonce;
  const response = await finishGoogle(callback({ ...flow, code: `code-${identity.sub}-${flow.state.slice(0, 8)}` }), env);
  assert.equal(response.headers.get("location"), "/workspace/access");
  return { flow, response, session: pair(cookies(response)["__Host-gefi-session"]) };
}

const alice = { sub: "100000000000000000001", email: "alice@synthetic.test" };
const bob = { sub: "100000000000000000002", email: "bob@synthetic.test" };

test("#1231 valid flow: accepted once, flow cookie cleared, session cookie set without the token", async (t) => {
  const services = fakeServices(t);
  const { response, session } = await signIn(t, services, alice);
  const set = cookies(response);
  assert.match(set["__Host-gefi-google-flow"], /Max-Age=0/);
  assert.match(set["__Host-gefi-session"], /Secure; HttpOnly; SameSite=Lax/);
  assert.ok(Number(/Max-Age=(\d+)/.exec(set["__Host-gefi-session"])[1]) <= 3600, "one-hour upper bound");
  assert.equal(services.tokenCalls, 1);
  const read = await readGoogleSession(new Request(origin + "/", { headers: { Cookie: session } }), env);
  assert.equal(read.email, alice.email);
  assert.equal(session.includes(read.token), false);
});

test("#1231 wrong state: rejected before any token call, flow cleared, no session", async (t) => {
  const services = fakeServices(t);
  const flow = await begin();
  assertRejected(await finishGoogle(callback({ ...flow, state: "not-the-issued-state" }), env));
  assert.equal(services.tokenCalls, 0);
});

test("#1231 missing state: rejected before any token call, flow cleared, no session", async (t) => {
  const services = fakeServices(t);
  const flow = await begin();
  assertRejected(await finishGoogle(callback({ ...flow, state: undefined }), env));
  assert.equal(services.tokenCalls, 0);
});

test("#1231 duplicated state or code parameters are rejected", async (t) => {
  const services = fakeServices(t);
  const flow = await begin();
  const request = new Request(`${origin}${callbackPath}?code=a&state=${flow.state}&state=${flow.state}`, { headers: { Cookie: flow.flow } });
  assertRejected(await finishGoogle(request, env));
  assert.equal(services.tokenCalls, 0);
});

test("#1231 expired session: unreadable after its expiry, and the proxy forwards no credential", async (t) => {
  const services = fakeServices(t);
  const { session } = await signIn(t, services, alice);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 3601 * 1000 });
  const request = new Request(origin + "/api/control/v1/auth/me", { headers: { Cookie: session } });
  assert.equal(await readGoogleSession(request, env), undefined);
  await forwardControlRequest(request, ["v1", "auth", "me"], env);
  assert.equal(services.apiCalls.at(-1).authorization, null);
});

test("#1231 expired flow: a callback after the ten-minute flow lifetime is rejected", async (t) => {
  const services = fakeServices(t);
  services.identity = alice;
  const flow = await begin();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 601 * 1000 });
  assertRejected(await finishGoogle(callback(flow), env));
  assert.equal(services.tokenCalls, 0);
});

test("#1231 replayed callback: the browser replay (flow cookie already cleared) fails", async (t) => {
  const services = fakeServices(t);
  const { flow } = await signIn(t, services, alice);
  const calls = services.tokenCalls;
  assertRejected(await finishGoogle(callback({ ...flow, flow: undefined }), env));
  assert.equal(services.tokenCalls, calls);
});

test("#1231 replayed callback with a captured flow cookie fails when the provider refuses the reused code", async (t) => {
  const services = fakeServices(t, { singleUseCodes: true });
  services.identity = { ...alice };
  const flow = await begin();
  services.identity.nonce = flow.nonce;
  const first = await finishGoogle(callback({ ...flow, code: "single-code" }), env);
  assert.equal(first.headers.get("location"), "/workspace/access");
  assertRejected(await finishGoogle(callback({ ...flow, code: "single-code" }), env));
});

test("#1231 replay is refused by GeFi itself, not only by the provider (gap: #1273 server-side flow and session records)", { todo: "stateless flow cookie; single use needs #1273" }, async (t) => {
  const services = fakeServices(t, { singleUseCodes: false });
  services.identity = { ...alice };
  const flow = await begin();
  services.identity.nonce = flow.nonce;
  await finishGoogle(callback({ ...flow, code: "reusable-code" }), env);
  assertRejected(await finishGoogle(callback({ ...flow, code: "reusable-code" }), env));
});

test("#1231 account switch in the same browser: the new session replaces the old and reads as the new subject", async (t) => {
  const services = fakeServices(t);
  const a = await signIn(t, services, alice);
  const b = await signIn(t, services, bob);
  assert.equal(pair(cookies(b.response)["__Host-gefi-session"]).split("=")[0], "__Host-gefi-session");
  const read = await readGoogleSession(new Request(origin + "/", { headers: { Cookie: b.session } }), env);
  assert.equal(read.email, bob.email);
  // Two session cookies in one header are ambiguous and read as signed out, never as either account.
  const both = new Request(origin + "/", { headers: { Cookie: `${a.session}; ${b.session}` } });
  assert.equal(await readGoogleSession(both, env), undefined);
});

test("#1231 account switch: the previous account's session is invalid after the switch (gap: #1273 server-side sessions)", { todo: "stateless cookie stays valid until expiry; #1273" }, async (t) => {
  const services = fakeServices(t);
  const a = await signIn(t, services, alice);
  await signIn(t, services, bob);
  assert.equal(await readGoogleSession(new Request(origin + "/", { headers: { Cookie: a.session } }), env), undefined);
});

test("#1231 rejected callback for a pending sign-in clears the previous browser session (#61)", async (t) => {
  const services = fakeServices(t);
  const a = await signIn(t, services, alice);
  const flow = await begin();
  const response = await finishGoogle(callback({ ...flow, state: "wrong", extraCookie: a.session }), env);
  assert.match(cookies(response)["__Host-gefi-session"] ?? "", /Max-Age=0/);
});

test("#1231 callback with no pending sign-in leaves the browser session alone (#61)", async (t) => {
  const services = fakeServices(t);
  const existing = await signIn(t, services, alice);
  const response = await finishGoogle(callback({
    state: "unexpected", code: "unexpected", extraCookie: existing.session,
  }), env);
  assertRejected(response);
});

test("#1231 revoked membership on the next request (#61): the proxy rechecks every request and passes the denial through", async (t) => {
  let revoked = false;
  const services = fakeServices(t, { api: () => revoked
    ? Response.json({ error: "membership_revoked" }, { status: 403 })
    : Response.json({ ok: true, organization: "synthetic-org" }) });
  const { session } = await signIn(t, services, alice);
  const read = () => forwardControlRequest(new Request(origin + "/api/control/v1/auth/me", { headers: { Cookie: session } }), ["v1", "auth", "me"], env);
  assert.equal((await read()).status, 200);
  revoked = true;
  const denied = await read();
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, "membership_revoked");
  assert.equal(JSON.stringify(await (await read()).json()).includes("synthetic-org"), false);
  assert.equal(services.apiCalls.length, 3, "no cached success is reused");
  assert.ok(services.apiCalls.every(call => call.authorization?.startsWith("Bearer ")));
});

test("#1231 sign-out clears both cookies, and the cleared session forwards no credential", async (t) => {
  const services = fakeServices(t);
  await signIn(t, services, alice);
  const logout = signOutGoogle(new Request(origin + "/logout", { method: "POST", headers: { Origin: origin } }));
  const set = cookies(logout);
  assert.match(set["__Host-gefi-session"], /Max-Age=0/);
  assert.match(set["__Host-gefi-google-flow"], /Max-Age=0/);
  const after = new Request(origin + "/api/control/v1/auth/me", { headers: { Cookie: pair(set["__Host-gefi-session"]) } });
  assert.equal(await readGoogleSession(after, env), undefined);
  await forwardControlRequest(after, ["v1", "auth", "me"], env);
  assert.equal(services.apiCalls.at(-1).authorization, null);
});
