import assert from "node:assert/strict";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { finishGoogle, readGoogleSession, signOutGoogle, startGoogle } from "../src/lib/google-session.ts";
import { forwardControlRequest } from "../src/lib/control-proxy.ts";
import { sessionApi } from "./fixtures/session-api.mjs";

const origin = "https://gefi.io";
const env = {
  GOOGLE_OAUTH_CLIENT_ID: "fixture.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "local-fixture-only",
  GEFI_MODE: "production",
  API_INTERNAL_URL: "https://control.example",
  API_ACCESS_CLIENT_ID: "fixture-id.access",
  API_ACCESS_CLIENT_SECRET: "fixture-access-secret",
};
const callbackPath = "/api/auth/google/callback";
const cookiePair = (cookie) => cookie.split(";")[0];

test("production redirect and callback bind state, code verifier and Google identity to a private cookie", async (t) => {
  assert.equal((await startGoogle(new Request("https://preview.example/login"), env)).status, 503);
  assert.equal((await startGoogle(new Request(origin + "/login"), {})).status, 503);
  const start = await startGoogle(new Request(origin + "/api/auth/google/start?next=https://other.example"), env);
  const target = new URL(start.headers.get("location"));
  const flow = start.headers.getSetCookie()[0];
  assert.match(flow, /^__Host-gefi-google-flow=/);
  assert.match(flow, /Secure; HttpOnly; SameSite=Lax/);
  assert.equal(target.origin, "https://accounts.google.com");
  assert.equal(target.searchParams.get("redirect_uri"), origin + callbackPath);
  assert.equal(target.searchParams.get("scope"), "openid email");
  assert.equal(target.searchParams.get("code_challenge_method"), "S256");
  assert.equal(target.searchParams.has("client_secret"), false);
  assert.equal(target.searchParams.has("next"), false);

  const key = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(key.publicKey)), kid: "fixture-key", alg: "RS256", use: "sig" };
  const issue = (claims) => new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: jwk.kid })
    .setSubject("12345").setIssuedAt().setExpirationTime("1h").sign(key.privateKey);
  const claims = { iss: "https://accounts.google.com", aud: env.GOOGLE_OAUTH_CLIENT_ID,
    nonce: target.searchParams.get("nonce"), email_verified: true, email: "fixture@example.test" };
  let token = await issue(claims);
  let calls = 0;
  const owner = sessionApi();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    // The access token goes to the API on every call and to nobody else (#1283).
    assert.equal(new Headers(options?.headers).get("cf-access-client-secret"),
      new URL(url).origin === env.API_INTERNAL_URL ? env.API_ACCESS_CLIENT_SECRET : null);
    if (String(url) === "https://www.googleapis.com/oauth2/v3/certs") return Response.json({ keys: [jwk] });
    if (String(url) === "https://oauth2.googleapis.com/token") {
      calls++;
      assert.equal(options.redirect, "error");
      assert.equal(options.body.get("client_secret"), env.GOOGLE_OAUTH_CLIENT_SECRET);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(options.body.get("code_verifier")));
      assert.equal(Buffer.from(hash).toString("base64url"), target.searchParams.get("code_challenge"));
      return Response.json({ id_token: token });
    }
    if (String(url) === env.API_INTERNAL_URL + "/v1/browser-sessions") return owner.handle(url, options);
    assert.equal(String(url), env.API_INTERNAL_URL + "/v1/auth/me");
    assert.equal(options.headers.get("x-gefi-session"), [...owner.sessions.keys()][0]);
    assert.equal(options.headers.get("authorization"), "Bearer " + token);
    assert.equal(options.headers.has("cookie"), false);
    return Response.json({ ok: true });
  });
  const request = (state, flowCookie = cookiePair(flow)) => new Request(
    origin + callbackPath + "?" + new URLSearchParams({ code: "fixture-code", state }),
    { headers: { Cookie: flowCookie } },
  );
  assert.equal((await finishGoogle(request("incorrect-state"), env)).headers.get("location"), "/sign-in?error=google");
  assert.equal(calls, 0);
  const state = target.searchParams.get("state");
  for (const rejected of [{ ...claims, nonce: "wrong" }, { ...claims, aud: "another-app" }, { ...claims, email_verified: false }]) {
    token = await issue(rejected);
    assert.equal((await finishGoogle(request(state), env)).headers.get("location"), "/sign-in?error=google");
  }
  token = await issue(claims);
  const callback = await finishGoogle(request(state), env);
  assert.equal(callback.headers.get("location"), "/workspace/access");
  const [, session] = callback.headers.getSetCookie();
  assert.match(session, /^__Host-gefi-session=/);
  assert.equal(session.includes(token), false);
  assert.match(session, /Secure; HttpOnly; SameSite=Lax/);
  const authenticated = new Request(origin + "/api/control/v1/auth/me", { headers: { Cookie: cookiePair(session) } });
  assert.deepEqual(await readGoogleSession(authenticated, env), { id: [...owner.sessions.keys()][0], token, email: claims.email });
  assert.equal(await readGoogleSession(authenticated, { ...env, GOOGLE_OAUTH_CLIENT_SECRET: "different-fixture" }), undefined);
  assert.equal((await forwardControlRequest(authenticated, ["v1", "auth", "me"], env)).status, 200);
  assert.equal((await forwardControlRequest(new Request(authenticated, { method: "POST", headers: {
    Cookie: cookiePair(session), Origin: "https://other.example",
  } }), ["v1", "auth", "me"], env)).status, 403);

  assert.equal(signOutGoogle(new Request(origin + "/logout", { method: "POST" })).status, 403);
  const logout = signOutGoogle(new Request(origin + "/logout", { method: "POST", headers: { Origin: origin } }));
  assert.equal(logout.headers.get("location"), "/sign-in");
  assert.match(logout.headers.getSetCookie()[0], /Max-Age=0/);
});
