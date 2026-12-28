// #1231 sign-in states for the web session (S04-T06). Synthetic identities, a fake Google token endpoint and a fake
// control API; no network and no live sign-in. #1273 closed the two gaps this file used to carry as `todo` tests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { endGoogleSession, finishGoogle, readGoogleSession, signOutGoogle, startGoogle } from "../src/lib/google-session.ts";
import { forwardControlRequest } from "../src/lib/control-proxy.ts";
import { sessionApi } from "./fixtures/session-api.mjs";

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

function idToken({ sub, email, nonce, seconds = 3600, ...claims }) {
  return new SignJWT({ iss: "https://accounts.google.com", aud: env.GOOGLE_OAUTH_CLIENT_ID, nonce, email, email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setSubject(sub).setIssuedAt().setExpirationTime(`${seconds}s`)
    .sign(key.privateKey);
}

/** Fake Google and control API. `singleUseCodes` mimics an identity provider that refuses a reused code. */
function fakeServices(t, { singleUseCodes = true, api = () => Response.json({ ok: true }) } = {}) {
  const state = { tokenCalls: 0, used: new Set(), identity: null, apiCalls: [], owner: sessionApi() };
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
    return state.owner.handle(href, options) ?? api(href, options);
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

async function signIn(t, services, identity, extraCookie) {
  services.identity = { ...identity, nonce: undefined };
  const flow = await begin();
  services.identity.nonce = flow.nonce;
  const response = await finishGoogle(callback({ ...flow, extraCookie, code: `code-${identity.sub}-${flow.state.slice(0, 8)}` }), env);
  assert.equal(response.headers.get("location"), "/workspace/access");
  return { flow, response, session: pair(cookies(response)["__Host-gefi-session"]) };
}

/** Status and body of one request through the control proxy with this cookie. */
async function me(session, webEnv = env) {
  const response = await forwardControlRequest(new Request(origin + "/api/control/v1/auth/me", { headers: { Cookie: session } }), ["v1", "auth", "me"], webEnv);
  return [response.status, await response.json()];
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

test("#1231 replay is refused by GeFi itself, not only by the provider (#1273)", async (t) => {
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

test("#1231 account switch: the previous account's session is invalid after the switch (#1273)", async (t) => {
  const services = fakeServices(t);
  const a = await signIn(t, services, alice);
  const b = await signIn(t, services, bob, a.session);
  assert.deepEqual(await me(a.session), [401, { error: "session_revoked" }]);
  assert.equal((await me(b.session))[0], 200);
  assert.deepEqual([...services.owner.sessions.values()].map(session => session.revoked), ["replaced", null]);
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

test("#1231 drafts stored in the browser are cleared at sign-out, at an account switch and when a sign-in ends the session", async (t) => {
  const services = fakeServices(t);
  const cleared = (response) => response.headers.get("clear-site-data");
  const first = await signIn(t, services, alice);
  assert.equal(cleared(first.response), null, "a first sign-in keeps the tab");
  const again = await signIn(t, services, alice, first.session);
  assert.equal(cleared(again.response), null, "the same person keeps their drafts");
  const switched = await signIn(t, services, bob, again.session);
  assert.equal(cleared(switched.response), '"storage"');
  const rejected = await finishGoogle(callback({ ...await begin(), state: "wrong", extraCookie: switched.session }), env);
  assert.equal(cleared(rejected), '"storage"');
  const signOut = (from) => endGoogleSession(new Request(origin + "/logout", { method: "POST", headers: { Origin: from } }), env);
  assert.equal(cleared(await signOut(origin)), '"storage"');
  assert.equal(cleared(await signOut("https://other.example")), null, "another site cannot clear anything");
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
  assert.equal(services.apiCalls.filter(call => call.href.endsWith("/v1/auth/me")).length, 3, "no cached success is reused");
  assert.ok(services.apiCalls.every(call => call.authorization?.startsWith("Bearer ")));
});

test("#1524 a change with the browser session needs this site's origin and a JSON body", async (t) => {
  const services = fakeServices(t);
  const { session } = await signIn(t, services, alice);
  const send = async (headers, body = "{}", method = "POST") => {
    const before = services.apiCalls.length;
    const response = await forwardControlRequest(new Request(origin + "/api/control/v1/models", { method, body, duplex: "half", headers: { Cookie: session, ...headers } }), ["v1", "models"], env);
    return [response.status, services.apiCalls.length - before];
  };
  assert.deepEqual(await send({ Origin: origin, "content-type": "Application/JSON; charset=utf-8" }), [200, 1]);
  assert.deepEqual(await send({ Origin: origin }, null, "DELETE"), [200, 1], "a change without a body needs no content type");
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", "application/jsonp"]) assert.deepEqual(await send({ Origin: origin, "content-type": type }), [415, 0], type);
  assert.deepEqual(await send({ Origin: origin }), [415, 0], "text sent without a type");
  // A running server gives a change without a body an empty stream, not null.
  const stream = (...parts) => new ReadableStream({ start(controller) { for (const part of parts) controller.enqueue(new TextEncoder().encode(part)); controller.close(); } });
  for (const method of ["POST", "DELETE"]) assert.deepEqual(await send({ Origin: origin }, stream(), method), [200, 1], `${method} with an empty stream`);
  assert.deepEqual(await send({ Origin: origin }, stream("", "{}")), [415, 0], "content without a type, sent in parts");
  assert.deepEqual(await send({ Origin: origin, "content-type": "application/x-www-form-urlencoded" }, stream()), [415, 0], "a form without fields");
  assert.deepEqual(await send({ Origin: "https://attacker.example" }, stream()), [403, 0], "another site, without a body");
  for (const other of [undefined, "null", "https://attacker.example", origin + ".attacker.example", origin.replace("https", "http")]) {
    assert.deepEqual(await send({ ...(other && { Origin: other }), "content-type": "application/json" }), [403, 0], other);
  }
});

test("#1524 the proxy passes on only a short, whole number of seconds to wait", async (t) => {
  let wait = "10";
  const services = fakeServices(t, { api: () => Response.json({ error: "too_many_requests" }, { status: 429, headers: { "retry-after": wait } }) });
  const { session } = await signIn(t, services, alice);
  const read = async () => { const response = await forwardControlRequest(new Request(origin + "/api/control/v1/models", { headers: { Cookie: session } }), ["v1", "models"], env); return [response.status, response.headers.get("retry-after")]; };
  assert.deepEqual(await read(), [429, "10"]);
  for (wait of ["0", "100", "Wed, 21 Oct 2026 07:28:00 GMT", "1; x=y"]) assert.deepEqual(await read(), [429, null], wait);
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

test("#1273 sign-out ends the session in the API: a copy of the cookie is refused", async (t) => {
  const services = fakeServices(t);
  const { session } = await signIn(t, services, alice);
  assert.equal((await me(session))[0], 200);
  const signOut = (headers) => endGoogleSession(new Request(origin + "/logout", { method: "POST", headers }), env);
  assert.equal((await signOut({ Cookie: session, Origin: "https://other.example" })).status, 403);
  assert.equal((await me(session))[0], 200, "a cross-origin sign-out ends nothing");
  const response = await signOut({ Cookie: session, Origin: origin });
  assert.equal(response.headers.get("location"), "/sign-in");
  assert.match(cookies(response)["__Host-gefi-session"], /Max-Age=0/);
  assert.deepEqual(await me(session), [401, { error: "session_revoked" }]);
  assert.deepEqual([...services.owner.sessions.values()].map(entry => entry.revoked), ["signed_out"]);
  assert.equal((await signOut({ Cookie: session, Origin: origin })).headers.get("location"), "/sign-in", "already ended is signed out");
});

test("#1273 sign-out during an API outage clears the browser and says the server session was not ended", async (t) => {
  const services = fakeServices(t);
  const { session } = await signIn(t, services, alice);
  services.owner.handle = () => Response.json({ error: "identity_verifier_unavailable" }, { status: 503 });
  const response = await endGoogleSession(new Request(origin + "/logout", { method: "POST", headers: { Cookie: session, Origin: origin } }), env);
  assert.equal(response.headers.get("location"), "/sign-in?error=sign-out");
  assert.match(cookies(response)["__Host-gefi-session"], /Max-Age=0/);
});

test("#1273 a sign-in that cannot revoke the replaced session, or cannot open one, issues no session", async (t) => {
  const services = fakeServices(t);
  const a = await signIn(t, services, alice);
  const { handle } = services.owner;
  for (const [refuse, status, location] of [["revocations", 503, ERROR], ["browser-sessions", 503, ERROR], ["browser-sessions", 403, "/sign-in?error=access"]]) {
    services.owner.handle = (url, options) => url.endsWith(refuse) ? Response.json({ error: "refused" }, { status }) : handle(url, options);
    const flow = await begin();
    services.identity = { ...bob, nonce: flow.nonce };
    const response = await finishGoogle(callback({ ...flow, code: `refused-${flow.state}`, extraCookie: refuse === "revocations" ? a.session : undefined }), env);
    assert.equal(response.headers.get("location"), location);
    assert.doesNotMatch(cookies(response)["__Host-gefi-session"] ?? "Max-Age=0", /Max-Age=[1-9]/);
  }
});

test("#1273 the session lasts no longer than the token or the API's record", async (t) => {
  const services = fakeServices(t);
  const { handle } = services.owner;
  for (const [token, record] of [[120, 3600], [3600, 120]]) {
    services.owner.handle = (url, options) => url.endsWith("/v1/browser-sessions")
      ? Response.json({ id: crypto.randomUUID(), expiresAt: new Date(Date.now() + record * 1000).toISOString() }, { status: 201 }) : handle(url, options);
    const { response } = await signIn(t, services, { ...alice, seconds: token });
    const age = Number(/Max-Age=(\d+)/.exec(cookies(response)["__Host-gefi-session"])[1]);
    assert.ok(age > 0 && age <= 120, `${token} ${record}: ${age}`);
  }
});

test("#1273 the proxy attaches the bearer and session id in production and staging, and neither in demo", async (t) => {
  const services = fakeServices(t);
  const { session } = await signIn(t, services, alice);
  const sent = [];
  services.owner.handle = (url, options) => { sent.push([options.headers.has("authorization"), options.headers.has("x-gefi-session")]); };
  for (const GEFI_MODE of ["production", "staging", "demo"]) await me(session, { ...env, GEFI_MODE });
  assert.deepEqual(sent, [[true, true], [true, true], [false, false]]);
});

test("#1273 a client cannot supply its own session id header", async (t) => {
  const services = fakeServices(t);
  let forwarded;
  services.owner.handle = (url, options) => { forwarded = options.headers.get("x-gefi-session"); };
  await forwardControlRequest(new Request(origin + "/api/control/v1/auth/me", { headers: { "x-gefi-session": "chosen", authorization: "Bearer a.b.c" } }), ["v1", "auth", "me"], env);
  assert.equal(forwarded, null);
});

test("#1273 required MFA: a token without the configured value gets error=mfa and no cookie", async (t) => {
  const services = fakeServices(t);
  const configured = JSON.parse(readFileSync(new URL("../src/lib/identity-issuers.json", import.meta.url), "utf8"));
  const requiring = (mfa) => {
    const copy = structuredClone(configured);
    for (const { issuers } of Object.values(copy.environments)) for (const entry of issuers) if (entry.kind === "oidc") entry.mfa = mfa;
    return copy;
  };
  const amr = requiring({ claim: "amr", anyOf: ["mfa"] }), acr = requiring({ claim: "acr", anyOf: ["urn:test:2"] });
  for (const [issuers, claims, location] of [
    [amr, {}, "/sign-in?error=mfa"], [amr, { amr: ["pwd"] }, "/sign-in?error=mfa"], [amr, { amr: ["pwd", "mfa"] }, "/workspace/access"],
    [acr, { acr: "urn:test:1" }, "/sign-in?error=mfa"], [acr, { acr: "urn:test:2" }, "/workspace/access"],
  ]) {
    const flow = await begin(), opened = services.owner.sessions.size;
    services.identity = { ...alice, ...claims, nonce: flow.nonce };
    const response = await finishGoogle(callback({ ...flow, code: `mfa-${flow.state}` }), env, issuers);
    assert.equal(response.headers.get("location"), location, JSON.stringify(claims));
    assert.equal("__Host-gefi-session" in cookies(response), location === "/workspace/access");
    assert.equal(services.owner.sessions.size - opened, location === "/workspace/access" ? 1 : 0);
  }
});

test("#1273 sign-in is unavailable without an owner API, in demo mode, or with an unknown identity environment", async () => {
  for (const change of [{ GEFI_MODE: undefined }, { GEFI_MODE: "demo" }, { API_INTERNAL_URL: undefined }, { API_INTERNAL_URL: "http://control.example" }, { GEFI_IDENTITY_ENVIRONMENT: "typo" }]) {
    assert.equal((await startGoogle(new Request(origin + "/api/auth/google/start"), { ...env, ...change })).status, 503, JSON.stringify(change));
  }
  assert.equal((await startGoogle(new Request(origin + "/api/auth/google/start"), { ...env, GEFI_IDENTITY_ENVIRONMENT: "prod" })).status, 303);
});
