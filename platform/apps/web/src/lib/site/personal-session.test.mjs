// #1256 sign-in for a person without a membership: the personal session, the return to My workspace, and sign-out.
// Synthetic identities, a signing key generated here, a fake Google token endpoint and a fake owner API
// (scripts/fixtures/session-api.mjs); no network and no live sign-in. The real session routes are proven against
// PostgreSQL in packages/db/tests/personal-workspace.test.ts. scripts/google-session.test.mjs and
// scripts/google-session-states.test.mjs keep covering the organisation sign-in, unchanged.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { allowedReturn, endGoogleSession, finishGoogle, readGoogleSession, startGoogle } from "../google-session.ts";
import { forwardControlRequest } from "../control-proxy.ts";
import { sessionApi } from "../../../scripts/fixtures/session-api.mjs";

const origin = "https://gefi.io";
const callbackPath = "/api/auth/google/callback";
const env = {
  GOOGLE_OAUTH_CLIENT_ID: "fixture.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "local-fixture-only",
  GEFI_MODE: "production",
  API_INTERNAL_URL: "https://control.example",
};
const WORKSPACE = "/workspace/personal", SAVE = "/workspace/personal?step=save", ACCESS = "/workspace/access";
const pair = (cookie) => cookie.split(";")[0];
// One signing key for the file: the module-level remote JWKS cache keeps the first key set it fetches.
const key = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...(await exportJWK(key.publicKey)), kid: "personal-fixture-key", alg: "RS256", use: "sig" };
const idToken = ({ sub, email, nonce }) => new SignJWT({ iss: "https://accounts.google.com", aud: env.GOOGLE_OAUTH_CLIENT_ID, nonce, email, email_verified: true })
  .setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(key.privateKey);

const member = { sub: "100000000000000000011", email: "member@synthetic.test" };
const person = { sub: "100000000000000000012", email: "person@synthetic.test" };
const other = { sub: "100000000000000000013", email: "other@synthetic.test" };

/** Fake Google and owner API. Only `member` has a membership. `reachable` false makes every owner API call fail. */
function fakeServices(t, options = {}) {
  const state = { identity: null, apiCalls: [], reachable: true, googleAddresses: [], owner: sessionApi({ member: (sub) => sub === member.sub, ...options }) };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const href = String(url);
    if (href === "https://www.googleapis.com/oauth2/v3/certs") return Response.json({ keys: [jwk] });
    if (href === "https://oauth2.googleapis.com/token") {
      state.googleAddresses.push(href, String(init.body));
      return Response.json({ id_token: await idToken(state.identity) });
    }
    assert.equal(new URL(href).origin, env.API_INTERNAL_URL, "nothing but Google and the owner API is called");
    state.apiCalls.push(`${init.method} ${new URL(href).pathname}`);
    if (!state.reachable) throw new TypeError("fetch failed");
    return state.owner.handle(href, init) ?? Response.json({ ok: true });
  });
  return state;
}

async function begin(query = "") {
  const start = await startGoogle(new Request(origin + "/api/auth/google/start" + query), env);
  assert.equal(start.status, 303);
  const target = new URL(start.headers.get("location"));
  return { start, target, flow: pair(start.headers.getSetCookie()[0]), state: target.searchParams.get("state"), nonce: target.searchParams.get("nonce") };
}
function cookies(response) {
  const byName = {};
  for (const value of response.headers.getSetCookie()) byName[value.split("=")[0]] = value;
  return byName;
}
/** One whole sign-in. `query` is what the browser asked the start route for. */
async function signIn(services, identity, query = "", extraCookie) {
  const flow = await begin(query);
  services.identity = { ...identity, nonce: flow.nonce };
  const cookie = [flow.flow, extraCookie].filter(Boolean).join("; ");
  const response = await finishGoogle(new Request(`${origin}${callbackPath}?${new URLSearchParams({ code: "fixture-code", state: flow.state })}`, { headers: { Cookie: cookie } }), env);
  const set = cookies(response)["__Host-gefi-session"];
  return { flow, response, location: response.headers.get("location"), session: set && !/Max-Age=0/.test(set) ? pair(set) : undefined };
}
const read = (session) => readGoogleSession(new Request(origin + "/", { headers: { Cookie: session } }), env);
const signOut = (session) => endGoogleSession(new Request(origin + "/api/auth/sign-out", { method: "POST", headers: { Origin: origin, Cookie: session } }), env);

test("a member gets an organisation browser session as before, and the personal route is never asked", async (t) => {
  const services = fakeServices(t, { personal: true });
  const { location, session } = await signIn(services, member);
  assert.equal(location, ACCESS);
  assert.deepEqual(services.apiCalls, ["POST /v1/browser-sessions"]);
  const sealed = await read(session);
  assert.deepEqual(Object.keys(sealed).sort(), ["email", "id", "token"], "an organisation session carries no kind");
  assert.equal(services.owner.sessions.get(sealed.id).kind, "organization");
  // Sign-out ends it through the organisation route.
  const out = await signOut(session);
  assert.equal(out.headers.get("location"), "/sign-in");
  assert.equal(services.apiCalls.at(-1), "POST /v1/browser-sessions/current/revocations");
  assert.equal(services.owner.sessions.get(sealed.id).revoked, "signed_out");
});

test("a person without a membership gets a personal session and the same private cookie", async (t) => {
  const services = fakeServices(t, { personal: true });
  const { response, location, session } = await signIn(services, person);
  // Without a listed return address this person goes to My workspace: the access page knows organization sessions only and
  // would say "signed out".
  assert.equal(location, WORKSPACE);
  assert.deepEqual(services.apiCalls, ["POST /v1/browser-sessions", "POST /v1/personal/sessions"]);
  const set = cookies(response);
  assert.match(set["__Host-gefi-google-flow"], /Max-Age=0/);
  assert.match(set["__Host-gefi-session"], /^__Host-gefi-session=[^;]+; Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax$/);
  assert.ok(Number(/Max-Age=(\d+)/.exec(set["__Host-gefi-session"])[1]) <= 3600, "one-hour upper bound");
  const sealed = await read(session);
  assert.deepEqual({ email: sealed.email, kind: sealed.kind }, { email: person.email, kind: "personal" });
  assert.equal(session.includes(sealed.token), false, "the cookie does not show the token");
  assert.deepEqual([...services.owner.sessions.values()].map(row => [row.sub, row.kind, row.revoked]), [[person.sub, "personal", null]]);
  // A cookie sealed with another secret reads as signed out.
  assert.equal(await readGoogleSession(new Request(origin + "/", { headers: { Cookie: session } }), { ...env, GOOGLE_OAUTH_CLIENT_SECRET: "different-fixture" }), undefined);

  // The control proxy presents the personal session to the personal routes; the organisation routes do not know it.
  const proxied = (path) => forwardControlRequest(new Request(`${origin}/api/control/${path.join("/")}`, { headers: { Cookie: session } }), path, env);
  assert.equal((await proxied(["v1", "personal", "workspace"])).status, 200);
  const organisation = await proxied(["v1", "auth", "me"]);
  assert.deepEqual([organisation.status, await organisation.json()], [401, { error: "session_revoked" }]);
});

test("where personal workspaces are not offered, or the cap is reached, the person gets today's answer and no cookie", async (t) => {
  for (const options of [{ personal: false }, { personal: true, room: () => false }]) {
    const services = fakeServices(t, options);
    const { response, location, session } = await signIn(services, person, `?next=${encodeURIComponent(SAVE)}`);
    assert.equal(location, "/sign-in?error=access");
    assert.equal(session, undefined);
    assert.equal(cookies(response)["__Host-gefi-session"], undefined, "no session cookie issued");
    assert.match(cookies(response)["__Host-gefi-google-flow"], /Max-Age=0/);
    assert.deepEqual(services.apiCalls, ["POST /v1/browser-sessions", "POST /v1/personal/sessions"]);
    assert.equal(services.owner.sessions.size, 0);
    t.mock.restoreAll();
  }
});

test("an owner API failure that is not a refusal of membership never falls back to a personal session", async (t) => {
  const services = fakeServices(t, { personal: true });
  services.reachable = false;
  const { location, session } = await signIn(services, person);
  assert.equal(location, "/sign-in?error=google");
  assert.equal(session, undefined);
  assert.deepEqual(services.apiCalls, ["POST /v1/browser-sessions"]);
});

test("a preview origin and a deployment without sign-in secrets still answer 503", async () => {
  for (const [url, bindings] of [["https://preview.example/api/auth/google/start?next=/workspace/personal", env], [origin + "/api/auth/google/start?next=/workspace/personal", {}],
    [origin + "/api/auth/google/start", { ...env, API_INTERNAL_URL: "http://control.example" }]]) {
    assert.equal((await startGoogle(new Request(url), bindings)).status, 503);
    assert.equal((await finishGoogle(new Request(url.replace("/start", "/callback")), bindings)).status, 503);
  }
});

test("return after sign-in: the two listed paths are honoured, for a person and for a member", async (t) => {
  assert.equal(allowedReturn(WORKSPACE), WORKSPACE);
  assert.equal(allowedReturn(SAVE), SAVE);
  const services = fakeServices(t, { personal: true });
  for (const [identity, next] of [[person, WORKSPACE], [person, SAVE], [member, WORKSPACE], [member, SAVE]]) {
    const { location, session } = await signIn(services, identity, `?next=${encodeURIComponent(next)}`);
    assert.equal(location, next);
    assert.ok(session);
  }
});

const UNLISTED = [
  "", "/", "/workspace/access", "/workspace/personal/", "/workspace/personal?step=report", "/workspace/personal?step=save&x=1",
  "/workspace/personal?step=save#x", "/workspace/personal#x", "/workspace/personal?run=RUN-0001&v=1", "/Workspace/Personal", " /workspace/personal", "/workspace/personal ",
  "/workspace/personal/../access", "/workspace/personal/..%2f..%2fadmin", "/sign-in",
  // A full address, a scheme-relative one, a backslash and control characters.
  "https://other.example", "https://other.example/workspace/personal", "https://gefi.io/workspace/personal", "//other.example", "//other.example/workspace/personal",
  "/\\other.example", "\\\\other.example", "/workspace/personal\\", "/workspace\\personal", "/workspace/personal\n", "/workspace/personal\t", "/workspace/personal\u0000",
  "javascript:alert(1)", "data:text/html,x",
  // Encoded forms: what is left after the one decoding a query string gets is not a listed path.
  "%2Fworkspace%2Fpersonal", "/workspace/personal%3Fstep=save", "/workspace/personal?step%3Dsave", "/workspace%2Fpersonal", "%2F%2Fother.example", "/%2Fother.example",
  "/workspace/personal%00", "/workspace/personal%0a",
];

test("return after sign-in: anything else falls back to the usual page, and next never reaches Google", async (t) => {
  for (const value of [...UNLISTED, undefined, null, 1, {}, [WORKSPACE]]) assert.equal(allowedReturn(value), undefined, JSON.stringify(value));
  const services = fakeServices(t, { personal: true });
  const queries = [...UNLISTED.map(value => `?next=${encodeURIComponent(value)}`),
    // Raw, as typed into an address.
    "?next=https://other.example", "?next=//other.example", "?next=/\\other.example", "?next",
    // Two values, even two listed ones, are ambiguous and count as none.
    `?next=${encodeURIComponent(WORKSPACE)}&next=${encodeURIComponent(WORKSPACE)}`, `?next=${encodeURIComponent(WORKSPACE)}&next=https://other.example`,
    // Other spellings of the parameter are not read.
    `?Next=${encodeURIComponent(WORKSPACE)}`, `?return=${encodeURIComponent(WORKSPACE)}`, `?redirect_uri=${encodeURIComponent("https://other.example")}`];
  let n = 0;
  for (const query of queries) {
    const identity = n++ % 2 ? member : person;
    const { flow, location, session } = await signIn(services, identity, query);
    // The usual page of that kind of session: the organization's access page, or the person's own space.
    assert.equal(location, identity === member ? ACCESS : WORKSPACE, query);
    assert.ok(session, query);
    assert.equal(flow.target.searchParams.has("next"), false, query);
    assert.equal(flow.target.searchParams.get("redirect_uri"), origin + callbackPath, query);
  }
  // A listed path does not reach Google either: not in the address, the state, or the token request.
  for (const next of [WORKSPACE, SAVE]) {
    const { flow } = await signIn(services, person, `?next=${encodeURIComponent(next)}`);
    assert.equal(flow.target.origin + flow.target.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.deepEqual([...flow.target.searchParams.keys()].sort(), ["client_id", "code_challenge", "code_challenge_method", "nonce", "redirect_uri", "response_type", "scope", "state"]);
    for (const text of [flow.target.href, decodeURIComponent(flow.target.href), ...services.googleAddresses.map(decodeURIComponent)])
      assert.equal(/workspace|personal|step=save/.test(text), false, text);
    // The flow cookie is sealed: the path is not readable in it.
    assert.equal(/workspace|personal/.test(flow.flow), false);
  }
});

test("a member returns to the workspace page that asked for the sign-in; a personal session never does", async (t) => {
  const services = fakeServices(t, { personal: true }), page = "/reviews/bundle?project=PRJ-014&run=RUN-1", query = `?next=${encodeURIComponent(page)}`;
  const asMember = await signIn(services, member, query);
  assert.equal(asMember.location, page);
  assert.ok(asMember.session);
  assert.equal(asMember.flow.target.href.includes("PRJ-014"), false, "the address is not sent to Google");
  assert.equal((await signIn(services, person, query)).location, WORKSPACE);
  for (const bad of ["/reviews/../admin", "//evil.example", "/admin", "/api/auth/sign-out"])
    assert.equal((await signIn(services, member, `?next=${encodeURIComponent(bad)}`)).location, ACCESS, bad);
});

test("the return address is bound to the sealed flow: a callback cannot add or change it", async (t) => {
  const services = fakeServices(t, { personal: true });
  // The callback's own query is not read for a destination.
  for (const extra of [{ next: SAVE }, { next: "https://other.example" }]) {
    const fresh = await begin();
    services.identity = { ...person, nonce: fresh.nonce };
    const response = await finishGoogle(new Request(`${origin}${callbackPath}?${new URLSearchParams({ code: "fixture-code", state: fresh.state, ...extra })}`, { headers: { Cookie: fresh.flow } }), env);
    // The usual page of a personal session, not the save step named in the callback's query.
    assert.equal(response.headers.get("location"), WORKSPACE);
  }
  // A flow cookie that was changed does not unseal.
  const listed = await begin(`?next=${encodeURIComponent(SAVE)}`);
  services.identity = { ...person, nonce: listed.nonce };
  const tampered = listed.flow.slice(0, -4) + (listed.flow.endsWith("AAAA") ? "BBBB" : "AAAA");
  const refused = await finishGoogle(new Request(`${origin}${callbackPath}?${new URLSearchParams({ code: "fixture-code", state: listed.state })}`, { headers: { Cookie: tampered } }), env);
  assert.equal(refused.headers.get("location"), "/sign-in?error=google");
});

test("personal sign-out calls the personal revocation, and says so when the API cannot be reached", async (t) => {
  const services = fakeServices(t, { personal: true });
  const { session } = await signIn(services, person, `?next=${encodeURIComponent(WORKSPACE)}`);
  const { id } = await read(session);

  // Unreachable: the browser is signed out, the session stays open on the server, and the page is told.
  services.reachable = false;
  const failed = await signOut(session);
  assert.equal(failed.status, 303);
  assert.equal(failed.headers.get("location"), "/sign-in?error=sign-out");
  assert.match(cookies(failed)["__Host-gefi-session"], /Max-Age=0/);
  assert.equal(services.apiCalls.at(-1), "POST /v1/personal/sessions/current/revocations");
  assert.equal(services.owner.sessions.get(id).revoked, null);

  // Reachable: ended by the personal route, never by the organisation one (which would answer 401 and leave it open).
  services.reachable = true;
  const before = services.apiCalls.length;
  const ended = await signOut(session);
  assert.equal(ended.headers.get("location"), "/sign-in");
  assert.deepEqual(services.apiCalls.slice(before), ["POST /v1/personal/sessions/current/revocations"]);
  assert.equal(services.owner.sessions.get(id).revoked, "signed_out");
  // Already ended reads as ended.
  assert.equal((await signOut(session)).headers.get("location"), "/sign-in");
  // The ended session opens nothing through the proxy.
  const proxied = await forwardControlRequest(new Request(`${origin}/api/control/v1/personal/workspace`, { headers: { Cookie: session } }), ["v1", "personal", "workspace"], env);
  assert.equal(proxied.status, 401);
  // Sign-out still needs the site's own Origin.
  const foreign = await endGoogleSession(new Request(origin + "/api/auth/sign-out", { method: "POST", headers: { Origin: "https://other.example", Cookie: session } }), env);
  assert.equal(foreign.status, 403);
});

test("a personal session that is still open when the deployment stops offering My workspace is reported as not ended", async (t) => {
  const services = fakeServices(t, { personal: true });
  const { session } = await signIn(services, person);
  const { id } = await read(session);
  const closed = sessionApi({ member: (sub) => sub === member.sub, personal: false });
  closed.sessions.set(id, services.owner.sessions.get(id));
  services.owner = closed;
  assert.equal((await signOut(session)).headers.get("location"), "/sign-in?error=sign-out");
  assert.equal(closed.sessions.get(id).revoked, null);
});

test("signing in again replaces the previous session through the route of its own kind; two people never share one", async (t) => {
  const services = fakeServices(t, { personal: true });
  const first = await signIn(services, person);
  const firstId = (await read(first.session)).id;
  // The same browser signs in as another person without a membership: the first personal session is ended as replaced.
  const second = await signIn(services, other, "", first.session);
  const secondId = (await read(second.session)).id;
  assert.notEqual(firstId, secondId);
  assert.deepEqual([services.owner.sessions.get(firstId).revoked, services.owner.sessions.get(secondId).revoked], ["replaced", null]);
  assert.ok(services.apiCalls.includes("POST /v1/personal/sessions/current/revocations"));
  assert.equal(services.apiCalls.includes("POST /v1/browser-sessions/current/revocations"), false);
  assert.deepEqual([(await read(second.session)).email, services.owner.sessions.get(secondId).sub], [other.email, other.sub]);
  // The replaced cookie opens nothing.
  const stale = await forwardControlRequest(new Request(`${origin}/api/control/v1/personal/workspace`, { headers: { Cookie: first.session } }), ["v1", "personal", "workspace"], env);
  assert.equal(stale.status, 401);
  // Then a member signs in over the personal session: that one is ended by the personal route, the member's is an organisation session.
  const third = await signIn(services, member, "", second.session);
  assert.equal(services.owner.sessions.get(secondId).revoked, "replaced");
  assert.equal((await read(third.session)).kind, undefined);
  // A sign-in that cannot end the session it replaces does not continue.
  const fresh = await signIn(services, person);
  services.reachable = false;
  const blocked = await begin();
  const response = await finishGoogle(new Request(`${origin}${callbackPath}?${new URLSearchParams({ code: "fixture-code", state: blocked.state })}`, { headers: { Cookie: `${blocked.flow}; ${fresh.session}` } }), env);
  assert.equal(response.headers.get("location"), "/sign-in?error=google");
});

test("one sign-in opens one session: a replayed callback is refused", async (t) => {
  const services = fakeServices(t, { personal: true });
  const { flow } = await signIn(services, person, `?next=${encodeURIComponent(SAVE)}`);
  services.identity = { ...person, nonce: flow.nonce };
  const replay = await finishGoogle(new Request(`${origin}${callbackPath}?${new URLSearchParams({ code: "fixture-code", state: flow.state })}`, { headers: { Cookie: flow.flow } }), env);
  // The organisation route refuses the person (403) and the personal route refuses the reused sign-in (409).
  assert.equal(replay.headers.get("location"), "/sign-in?error=access");
  assert.equal(cookies(replay)["__Host-gefi-session"], undefined);
  assert.equal(services.owner.sessions.size, 1);
});

test("a session cookie of an unknown kind reads as signed out", async () => {
  // Sealed here with the module's own derivation, as the sign-in would, but with a kind the reader does not know.
  const { EncryptJWT } = await import("jose");
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(env.GOOGLE_OAUTH_CLIENT_SECRET), "HKDF", false, ["deriveBits"]);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: encoder.encode(origin),
    info: encoder.encode(`gefi/google/${env.GOOGLE_OAUTH_CLIENT_ID}/session/v1`) }, material, 256));
  const seal = (payload) => new EncryptJWT(payload).setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setIssuer(origin).setAudience("session").setExpirationTime("60s").encrypt(secret);
  const base = { id: "00000000-0000-4000-8000-000000000001", token: "a.b.c", email: person.email };
  assert.deepEqual(await read(`__Host-gefi-session=${await seal(base)}`), base);
  assert.deepEqual(await read(`__Host-gefi-session=${await seal({ ...base, kind: "personal" })}`), { ...base, kind: "personal" });
  for (const kind of ["organization", "admin", "", "Personal"]) assert.equal(await read(`__Host-gefi-session=${await seal({ ...base, kind })}`), undefined, kind);
});

test("the fake owner API answers the personal session routes with the codes the real ones return", () => {
  const routes = readFileSync(new URL("../../../../api/src/personal/routes.ts", import.meta.url), "utf8");
  const sessions = readFileSync(new URL("../../../../api/src/personal/sessions.ts", import.meta.url), "utf8");
  const fixture = readFileSync(new URL("../../../scripts/fixtures/session-api.mjs", import.meta.url), "utf8");
  for (const path of ["/v1/personal/sessions", "/v1/personal/sessions/current/revocations"]) {
    assert.ok(sessions.includes(`"${path}"`), path);
    assert.ok(fixture.includes(`"${path}"`), path);
  }
  for (const code of ["sign_in_already_used", "session_required", "personal_workspace_not_offered", "workspace_limit_reached", "personal_session_required"]) {
    assert.ok((routes + sessions).includes(`"${code}"`), `the API returns ${code}`);
    assert.ok(fixture.includes(`"${code}"`), `the fixture returns ${code}`);
  }
});

const SENTENCE = "Sign-in is temporarily unavailable. Try the sample or request access.";

test("the sign-in page offers My workspace, carries only a listed return address, and does not import the personal client", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const page = read("../../app/(public)/sign-in/page.tsx"), choices = read("../../components/site/sign-in-choices.tsx");
  assert.match(page, /Open My workspace/);
  // One agreed sentence says that sign-in is off. Its two actions follow it as links.
  assert.equal((page + choices).split(SENTENCE).length, 2, "the agreed sentence is written once");
  assert.match(choices, /href="\/explore\/models\/cash-flow-runway">Try the sample<\/Link>/);
  assert.match(choices, /href="\/contact\?topic=access">Request access<\/Link>/);
  // The address given to the start route is built from the checked value only.
  assert.match(page, /const next = allowedReturn\(query\.next\);/);
  assert.match(page, /<SignInChoices enabled=\{enabled\} next=\{next\} back=\{back\} \/>/);
  assert.equal(/query\.next/.test((page + choices).replace("allowedReturn(query.next)", "").replace("memberReturn(query.next)", "")), false, "the raw value is used nowhere else");
  assert.equal(/personal-workspace|components\/m8\/personal|\/api\/control/.test(page + choices), false);
});

// The real page in plain Node, as scripts/session-responses.test.mjs renders it: only `next/headers` and the Cloudflare
// context are stubbed, so the session check, the return address and both states of the provider are the page's own.
register("data:text/javascript," + encodeURIComponent(`
import { existsSync } from "node:fs";
import ts from ${JSON.stringify(import.meta.resolve("typescript"))};
const src = ${JSON.stringify(new URL("../../", import.meta.url).href)};
const stubs = {
  "next/headers": "export const headers = async () => globalThis.pageHeaders;",
  "@opennextjs/cloudflare": "export const getCloudflareContext = () => { throw new Error('plain Node'); };",
};
export async function resolve(specifier, context, next) {
  if (stubs[specifier]) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
  if (specifier.startsWith("next/")) return next(specifier + ".js", context);
  if (specifier.startsWith("@/") || /^\\.\\.?\\//.test(specifier) && context.parentURL?.startsWith(src)) {
    const base = specifier.startsWith("@/") ? src + specifier.slice(2) : new URL(specifier, context.parentURL).href;
    for (const suffix of ["", ".ts", ".tsx"]) if (/\\.[a-z]+$/.test(base + suffix) && existsSync(new URL(base + suffix))) return next(base + suffix, context);
  }
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (!url.endsWith(".tsx")) return next(url, context);
  const { source } = await next(url, { ...context, format: "module" });
  return { format: "module", shortCircuit: true, source: ts.transpileModule(source.toString(), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText };
}`), import.meta.url);

/** The sign-in page as a visitor gets it. `offered` is a deployment where Google sign-in is configured. */
async function signInPage(t, { offered, search = {}, session }) {
  const { default: SignIn } = await import("../../app/(public)/sign-in/page.tsx");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const before = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  t.after(() => { for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value; });
  Object.assign(process.env, env);
  globalThis.pageHeaders = new Headers({ host: offered ? "gefi.io" : "preview.example", ...(session ? { cookie: session } : {}) });
  const html = renderToStaticMarkup(await SignIn({ searchParams: Promise.resolve(search) }));
  const text = words(html, "\n").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
  const links = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, body]) => [words(body), href.replaceAll("&amp;", "&")]);
  const headings = [...html.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, level, body]) => [level, body]);
  return { html, text, links, headings };
}
const count = (text, part) => text.split(part).length - 1;
/** The text of rendered markup, for comparing words only. */
const words = (html, between = "") => html.split(/<[^>]*>/).join(between);
const HEADINGS = [["h1", "Sign in to GeFi"], ["h2", "My workspace · Only you"], ["h2", "Your organization’s projects"]];

test("signed out, both ways in are said, and a provider's button is shown only where that provider is configured", async (t) => {
  for (const offered of [false, true]) {
    const { html, text, links, headings } = await signInPage(t, { offered });
    assert.deepEqual(headings, HEADINGS);
    // What the private space is for, who can open it, and which figures it takes, before anybody signs in.
    for (const line of ["Your saved runs and the reports you build from them, where this site offers it", "Only you", "Synthetic figures only for now"]) assert.equal(count(text, `\n${line}\n`), 1, line);
    // The lead says what signing in is for, and that a private space is not offered on every site.
    assert.equal(count(text, "Signing in is for two things: a private space for your saved runs and reports, where this site offers it, and your organization’s projects."), 1);
    assert.deepEqual(links.filter(([, href]) => href === "/workspace/access").length, 1);
    assert.deepEqual(links.filter(([, href]) => href.startsWith("/contact")), [["Request access", "/contact?topic=access"]], "one way to ask for access");
    assert.equal(/href="[^"]*"[^>]*>\s*<\/a>/.test(html), false, "no empty link");
    const google = links.filter(([name, href]) => /google/i.test(name + href));
    if (offered) {
      // Each card signs in to the place it names: My workspace, or the organization's access page.
      assert.deepEqual(google, [["Continue with Google", "/api/auth/google/start?next=%2Fworkspace%2Fpersonal"], ["Sign in as a member with Google", "/api/auth/google/start"]]);
      assert.equal(/unavailable/i.test(text), false);
      assert.equal(links.some(([name]) => name === "Try the sample"), false);
    } else {
      assert.deepEqual(google, [], "nothing on the page starts a sign-in that cannot work");
      assert.equal(/google/i.test(text), false);
      assert.equal(count(text, SENTENCE), 1);
      // "Temporarily" is not the whole truth: the page also says that this site has no sign-in service.
      assert.equal(count(text, "No sign-in service is connected to this site today."), 1);
      assert.equal(text.match(/unavailable/gi).length, 1, "sign-in being off is said once");
      assert.deepEqual(links.filter(([name]) => name === "Try the sample"), [["Try the sample", "/explore/models/cash-flow-runway"]]);
    }
    assert.equal(/<form|<button|role="alert"|Signed in as/.test(html), false);
  }
});

test("a listed return address is carried, and any other value leaves no trace on the page", async (t) => {
  for (const offered of [false, true]) {
    const plain = (await signInPage(t, { offered })).html;
    for (const next of [WORKSPACE, SAVE]) {
      const { links } = await signInPage(t, { offered, search: { next } });
      assert.deepEqual(links.filter(([name]) => name === "Continue with Google"), offered ? [["Continue with Google", `/api/auth/google/start?next=${encodeURIComponent(next)}`]] : []);
      // Only a person sent here from the save step has a calculation to go back to.
      assert.deepEqual(links.filter(([name]) => name === "Back to your calculation"), next === SAVE ? [["Back to your calculation", SAVE]] : []);
    }
    for (const next of [...UNLISTED, undefined, [WORKSPACE], [SAVE, SAVE]]) assert.equal((await signInPage(t, { offered, search: { next } })).html, plain, JSON.stringify(next));
  }
});

test("the page a member came from is carried to the member's sign-in only, and offered again once signed in", async (t) => {
  const back = "/workspace/runs?project=PRJ-014&run=RUN-1";
  const { links } = await signInPage(t, { offered: true, search: { next: back } });
  assert.deepEqual(links.filter(([name]) => name.includes("Google")), [["Continue with Google", "/api/auth/google/start?next=%2Fworkspace%2Fpersonal"],
    ["Sign in as a member with Google", `/api/auth/google/start?${new URLSearchParams({ next: back })}`]]);
  const off = await signInPage(t, { offered: false, search: { next: back } });
  assert.match(off.text, /Sign-in is not available on this site today\./);
  assert.deepEqual(off.links.filter(([name]) => name.includes("Google")), []);
});

test("each known sign-in error is announced with its own sentence, and an unknown code says nothing", async (t) => {
  const messages = {
    google: "Google sign-in could not be completed. Please try again.",
    mfa: "This workspace requires multi-factor sign-in. Turn on 2-Step Verification for your Google account, then sign in again.",
    access: "You are not signed in, and nothing was saved. This Google account is not a member of an organization here, and My workspace could not be opened for it. This site may not offer My workspace yet. Ask your organization's administrator, or request access below.",
    "sign-out": "You are signed out of this browser, but the session could not be ended on the server. It expires within an hour.",
  };
  for (const [error, message] of Object.entries(messages)) {
    const { html, text, headings } = await signInPage(t, { offered: true, search: { error } });
    assert.equal(count(html, 'role="alert"'), 1, error);
    assert.equal(count(text, message), 1, error);
    // The alert comes before the two cards, and "request access below" is true: the link follows it.
    assert.ok(text.indexOf(message) > text.indexOf("Sign in to GeFi") && text.indexOf(message) < text.indexOf(headings[1][1]), error);
    assert.ok(text.indexOf("Request access") > text.indexOf(message), error);
  }
  for (const error of ["", "constructor", "other", ["google"], undefined]) assert.equal(/role="alert"/.test((await signInPage(t, { offered: true, search: { error } })).html), false, String(error));
});

test("signed in, the page keeps its three actions and says whose session it is, for a person and for a member", async (t) => {
  const services = fakeServices(t, { personal: true });
  for (const [identity, sentence, primary] of [
    [person, "My workspace is private to you. Synthetic data only. Do not enter real company figures.", "Open My workspace"],
    [member, "Your organization manages access to its projects.", "Check workspace access"],
  ]) {
    const { session } = await signIn(services, identity);
    for (const next of [undefined, SAVE]) {
      const { html, text, links, headings } = await signInPage(t, { offered: true, session, search: { next } });
      assert.deepEqual(headings, HEADINGS.slice(0, 1), "the two ways in are for a signed-out person");
      assert.ok(text.includes(`Signed in as ${identity.email}. ${sentence}`));
      assert.deepEqual(links, [["Check workspace access", ACCESS], ["Open My workspace", next ?? WORKSPACE]]);
      assert.match(html, new RegExp(`class="btn p"[^>]*>${primary}</a>`));
      assert.equal(count(html, "btn p"), 1, "one primary action");
      assert.match(html, /<form action="\/api\/auth\/sign-out" method="post"><button class="btn" type="submit">Sign out<\/button><\/form>/);
    }
    // A session that was ended elsewhere reads as signed out, although its cookie is still here.
    await signOut(session);
    const ended = await signInPage(t, { offered: true, session });
    assert.equal(/Signed in as/.test(ended.text), false);
    assert.deepEqual(ended.headings, HEADINGS);
  }
});
