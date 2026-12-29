// #1276: an invited person joins and gets a session in one Google sign-in. Synthetic identities, a fake Google and a fake
// control API whose answers are the ones apps/api/src/member-routes.ts gives. No network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { finishGoogle, startGoogle, startInvitedGoogle } from "../src/lib/google-session.ts";
import { invitationIn, JOIN_PROBLEMS, joinLink, joinProblem } from "../src/lib/m8/join.ts";
import { sessionApi } from "./fixtures/session-api.mjs";

const origin = "https://gefi.io", invitation = "A".repeat(42) + "_";
const env = { GOOGLE_OAUTH_CLIENT_ID: "fixture.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: "local-fixture-only", GEFI_MODE: "production", API_INTERNAL_URL: "https://control.example" };
const key = await generateKeyPair("RS256", { extractable: true }), jwk = { ...(await exportJWK(key.publicKey)), kid: "join", alg: "RS256", use: "sig" };
const form = (value, from = origin) => new Request(`${origin}/api/auth/google/start`, { method: "POST", headers: from ? { Origin: from } : {}, body: new URLSearchParams(value === undefined ? {} : { invitation: value }) });

/** `accept` answers the acceptance; a session opens only for a member. */
function services(t, accept, { member = false } = {}) {
  const calls = [], owner = sessionApi(), state = { member, nonce: "", calls };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const href = String(url);
    if (href.endsWith("/oauth2/v3/certs")) return Response.json({ keys: [jwk] });
    if (href === "https://oauth2.googleapis.com/token") {
      assert.ok(!String(options.body).includes(invitation), "Google never gets the invitation");
      return Response.json({ id_token: await new SignJWT({ iss: "https://accounts.google.com", aud: env.GOOGLE_OAUTH_CLIENT_ID, nonce: state.nonce, email: "new@synthetic.test", email_verified: true, ...state.claims })
        .setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setSubject("100000000000000000009").setIssuedAt().setExpirationTime("1h").sign(key.privateKey) });
    }
    const path = new URL(href).pathname;
    calls.push(path);
    if (path === "/v1/invitations/acceptances") {
      assert.deepEqual(JSON.parse(options.body), { token: invitation });
      assert.equal(options.headers.has("x-gefi-session"), false);
      return accept(state);
    }
    return state.member ? owner.handle(href, options) : Response.json({ error: "membership_required" }, { status: 403 });
  });
  return state;
}
const join = (state) => { state.member = true; return Response.json({ role: "viewer" }, { status: 201 }); };
const refuse = (error, status = 409) => () => Response.json({ error }, { status });
async function signIn(state, start) {
  const target = new URL(start.headers.get("location")), flow = start.headers.getSetCookie()[0];
  assert.equal(target.origin, "https://accounts.google.com");
  assert.ok(!target.href.includes(invitation) && !flow.includes(invitation), "the invitation is in no address and not readable in the cookie");
  state.nonce = target.searchParams.get("nonce");
  const answer = await finishGoogle(new Request(`${origin}/api/auth/google/callback?${new URLSearchParams({ code: "c", state: target.searchParams.get("state") })}`, { headers: { Cookie: flow.split(";")[0] } }), env);
  return { to: answer.headers.get("location"), session: answer.headers.getSetCookie().some((value) => /^__Host-gefi-session=[^;]/.test(value)), cleared: answer.headers.getSetCookie().some((value) => /^__Host-gefi-google-flow=;/.test(value)) };
}
const IN = { to: "/workspace/access", session: true, cleared: true };

test("an invited person joins, then gets a session, in that order", async (t) => {
  const state = services(t, join);
  assert.deepEqual(await signIn(state, await startInvitedGoogle(form(invitation), env)), IN);
  assert.deepEqual(state.calls, ["/v1/invitations/acceptances", "/v1/browser-sessions"]);
});
test("a second use by the same member signs them in; for anyone else the API refuses the session", async (t) => {
  for (const code of ["invitation_used", "already_member"]) {
    assert.deepEqual(await signIn(services(t, refuse(code), { member: true }), await startInvitedGoogle(form(invitation), env)), IN);
    t.mock.restoreAll();
    const other = services(t, refuse(code));
    assert.deepEqual(await signIn(other, await startInvitedGoogle(form(invitation), env)), { to: "/sign-in?error=access", session: false, cleared: true });
    assert.deepEqual(other.calls, ["/v1/invitations/acceptances", "/v1/browser-sessions"], "an invitation never opens a personal session");
    t.mock.restoreAll();
  }
});
test("each refusal goes to the join page with its own words, asks for no session, and leaks no unknown code", async (t) => {
  const api = readFileSync(new URL("../../api/src/member-routes.ts", import.meta.url), "utf8"), route = api.slice(api.indexOf('app.post("/v1/invitations/acceptances"'));
  for (const code of Object.keys(JOIN_PROBLEMS).filter((name) => name !== "unanswered")) {
    assert.ok(route.includes(`"${code}"`), `${code} is an answer of the API`);
    const state = services(t, refuse(code));
    assert.deepEqual(await signIn(state, await startInvitedGoogle(form(invitation), env)), { to: `/join?error=${code}`, session: false, cleared: true });
    assert.deepEqual(state.calls, ["/v1/invitations/acceptances"]);
    t.mock.restoreAll();
  }
  for (const answer of [refuse("x&y=1", 500), () => new Response("<html>", { status: 502 }), () => { throw new Error("offline"); }]) {
    assert.equal((await signIn(services(t, answer), await startInvitedGoogle(form(invitation), env))).to, "/join?error=unanswered");
    t.mock.restoreAll();
  }
});
test("a refusal that ends the session of this browser also clears its stored drafts", async (t) => {
  const state = services(t, refuse("invitation_expired"), { member: true });
  const run = async (start, session = "") => {
    const target = new URL(start.headers.get("location"));
    state.nonce = target.searchParams.get("nonce");
    return finishGoogle(new Request(`${origin}/api/auth/google/callback?${new URLSearchParams({ code: "c", state: target.searchParams.get("state") })}`, { headers: { Cookie: `${start.headers.getSetCookie()[0].split(";")[0]}${session}` } }), env);
  };
  const signedIn = await run(await startGoogle(new Request(`${origin}/api/auth/google/start`), env));
  const session = signedIn.headers.getSetCookie().find((value) => /^__Host-gefi-session=[^;]/.test(value)).split(";")[0];
  const refused = await run(await startInvitedGoogle(form(invitation), env), `; ${session}`);
  assert.equal(refused.headers.get("location"), "/join?error=invitation_expired");
  assert.equal(refused.headers.get("clear-site-data"), '"storage"');
  assert.ok(refused.headers.getSetCookie().some((value) => /^__Host-gefi-session=;/.test(value)));
  assert.equal((await run(await startInvitedGoogle(form(invitation), env))).headers.get("clear-site-data"), null);
});
test("an identity that Google has not proved never reaches the invitation", async (t) => {
  for (const claims of [{ email_verified: false }, { nonce: "other" }, { aud: "another-app" }]) {
    const state = Object.assign(services(t, join), { claims });
    assert.equal((await signIn(state, await startInvitedGoogle(form(invitation), env))).to, "/sign-in?error=google");
    assert.deepEqual(state.calls, []);
    t.mock.restoreAll();
  }
});
test("only this site's own form starts it, with a whole invitation", async () => {
  for (const from of ["https://other.example", null]) assert.equal((await startInvitedGoogle(form(invitation, from), env)).status, 403);
  for (const value of [undefined, "", "short", `${invitation}A`]) assert.equal((await startInvitedGoogle(form(value), env)).headers.get("location"), "/join?error=not_found");
  assert.equal((await startInvitedGoogle(form(invitation), {})).status, 503);
});
test("a member returns to the page they came from, and an invited person has no such page", async (t) => {
  const next = "?next=/workspace/models", state = services(t, join, { member: true });
  assert.deepEqual(await signIn(state, await startGoogle(new Request(`${origin}/api/auth/google/start${next}`), env)), { ...IN, to: "/workspace/models" });
  const asked = new Request(`${origin}/api/auth/google/start${next}`, form(invitation));
  assert.deepEqual(await signIn(state, await startInvitedGoogle(asked, env)), IN);
});
test("ordinary sign-in accepts no invitation, whatever its address says", async (t) => {
  const state = services(t, join, { member: true });
  assert.deepEqual(await signIn(state, await startGoogle(new Request(`${origin}/api/auth/google/start?invitation=x`), env)), IN);
  assert.deepEqual(state.calls, ["/v1/browser-sessions"]);
});
test("the link keeps the invitation after the #, and only a whole one is read back", () => {
  const link = new URL(joinLink(origin, invitation));
  assert.deepEqual([link.pathname, link.search, invitationIn(link.hash)], ["/join", "", invitation]);
  assert.deepEqual(["", "#", "#short", `#${invitation}x`].map(invitationIn), [null, null, null, null]);
  assert.deepEqual([joinProblem("toString"), joinProblem(["a"]), joinProblem(undefined)], [undefined, undefined, undefined]);
});

test("the join page lets the browser send its origin, and an invited person always chooses the account", async () => {
  // Under "no-referrer" a browser sends "Origin: null" with the page's own form, which startInvitedGoogle refuses.
  const page = readFileSync(new URL("../src/app/(public)/join/page.tsx", import.meta.url), "utf8");
  assert.match(page, /referrer: "same-origin"/);
  assert.equal((await startInvitedGoogle(form(invitation, "null"), env)).status, 403);
  const prompt = (response) => new URL(response.headers.get("location")).searchParams.get("prompt");
  assert.equal(prompt(await startInvitedGoogle(form(invitation), env)), "select_account");
  assert.equal(prompt(await startGoogle(new Request(`${origin}/api/auth/google/start`), env)), null);
});
