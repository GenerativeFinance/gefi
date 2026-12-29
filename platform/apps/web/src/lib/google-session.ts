import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify } from "jose";
import { readWebConfig } from "../../runtime-config.mjs";
import { memberReturn } from "./m8/organization-sign-in.ts";
import identityIssuers from "./identity-issuers.json" with { type: "json" };

const PRODUCTION_ORIGIN = "https://gefi.io";
const CALLBACK = "/api/auth/google/callback";
const FLOW_COOKIE = "__Host-gefi-google-flow";
const SESSION_COOKIE = "__Host-gefi-session";
const SESSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const INVITATION = /^[A-Za-z0-9_-]{43}$/;
/** Refusals of `POST /v1/invitations/acceptances` that the join page explains (`JOIN_PROBLEMS` in m8/join.ts). */
const JOIN_REFUSALS = new Set(["not_found", "invitation_identity_mismatch", "account_unavailable", "invitation_expired", "invitation_revoked", "email_in_use"]);
const FLOW_SECONDS = 600;
const SESSION_SECONDS = 3600;
/** Where a sign-in without a listed return address goes: a member to the organization's access page, and a person whose
 * only session is a personal one to My workspace, because the access page would call that person signed out. */
const AFTER_SIGN_IN = { member: "/workspace/access", personal: "/workspace/personal" };
/** The only places a personal session may return to instead (#1256): My workspace, and its save step for a draft kept in
 * the browser. Exact strings; nothing is parsed, joined or decoded. A member may also return to the workspace page that
 * asked for the sign-in (`memberReturn`), and that page checks the access again. */
const RETURN_PATHS: readonly string[] = ["/workspace/personal", "/workspace/personal?step=save"];
const encoder = new TextEncoder();
const randomValue = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const sessionHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

type Env = Record<string, string | undefined>;
type MfaRequirement = { claim: "amr" | "acr"; anyOf: string[] } | null;
type OidcIssuer = { kind: string; issuer: string; issuerValues?: string[]; jwksUrl?: string; audienceBinding?: string; subjectPattern: string; mfa: MfaRequirement };
export type IssuerConfig = { environments: Record<string, { issuers: OidcIssuer[] }> };

/** The issuer whose client is the Google one, from the configuration the API and the verifier also read (#1272). With no
 * environment set, only an entry every environment shares counts, as in the API's `acceptedIssuers`. */
function googleIssuer(env: Env, { environments }: IssuerConfig) {
  const name = env.GEFI_IDENTITY_ENVIRONMENT;
  const lists = name ? (Object.hasOwn(environments, name) ? [environments[name].issuers] : []) : Object.values(environments).map(entry => entry.issuers);
  const entry = lists[0]?.find(candidate => candidate.kind === "oidc" && candidate.audienceBinding === "GOOGLE_OAUTH_CLIENT_ID" &&
    lists.every(list => list.some(other => JSON.stringify(other) === JSON.stringify(candidate))));
  return entry?.jwksUrl && entry.issuerValues ? { ...entry, jwksUrl: entry.jwksUrl, issuerValues: entry.issuerValues } : undefined;
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function keySet(url: string) {
  let keys = keySets.get(url);
  if (!keys) keySets.set(url, keys = createRemoteJWKSet(new URL(url)));
  return keys;
}

/** `value` when it is exactly one of the two listed paths; otherwise undefined. */
export function allowedReturn(value: unknown): string | undefined {
  return typeof value === "string" && RETURN_PATHS.includes(value) ? value : undefined;
}

function googleConfig(request: Request, env: Env, issuers: IssuerConfig = identityIssuers as unknown as IssuerConfig) {
  if (new URL(request.url).origin !== PRODUCTION_ORIGIN) return;
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
  const secret = env.GOOGLE_OAUTH_CLIENT_SECRET;
  const issuer = googleIssuer(env, issuers);
  if (!clientId?.endsWith(".apps.googleusercontent.com") || !secret || !issuer) return;
  // Sessions live in the owner API (#1273), so without one there is no sign-in to offer.
  let web;
  try { web = readWebConfig(env); } catch { return; }
  if (web.mode === "demo" || !web.apiUrl.startsWith("https:")) return;
  return { clientId, secret, issuer, apiUrl: web.apiUrl, apiHeaders: web.apiHeaders, callback: new URL(CALLBACK, PRODUCTION_ORIGIN).href };
}

function cookieValue(header: string | null, name: string) {
  const matches = (header ?? "").split(";").map(part => part.trim()).filter(part => part.startsWith(name + "="));
  if (matches.length !== 1) return;
  const value = matches[0].slice(name.length + 1);
  return value.length <= 3800 ? value : undefined;
}

function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function redirect(location: string, ...cookies: string[]) {
  const headers = new Headers({ ...sessionHeaders, Location: location });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
}

/** Tells the browser to drop what this site stored in it: drafts and retry keys belong to the person who typed them. */
function clearStorage(response: Response) {
  response.headers.set("Clear-Site-Data", '"storage"');
  return response;
}

function signInError(clearSession = false, error: "google" | "mfa" | "access" = "google") {
  const cookies = [cookie(FLOW_COOKIE, "", 0)];
  if (clearSession) cookies.push(cookie(SESSION_COOKIE, "", 0));
  const response = redirect(`/sign-in?error=${error}`, ...cookies);
  return clearSession ? clearStorage(response) : response;
}

// Domain separation gives the browser session its own encryption key, derived
// from the server-only Cloudflare secret. Rotating the client secret clears sessions.
async function keyFor(config: NonNullable<ReturnType<typeof googleConfig>>, purpose: string) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(config.secret), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({
    name: "HKDF", hash: "SHA-256", salt: encoder.encode(PRODUCTION_ORIGIN),
    info: encoder.encode(`gefi/google/${config.clientId}/${purpose}/v1`),
  }, material, 256));
}

async function seal(payload: Record<string, string>, config: NonNullable<ReturnType<typeof googleConfig>>, purpose: string, seconds: number) {
  return new EncryptJWT(payload).setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuer(PRODUCTION_ORIGIN).setAudience(purpose).setExpirationTime(`${seconds}s`)
    .encrypt(await keyFor(config, purpose));
}

async function unseal(token: string, config: NonNullable<ReturnType<typeof googleConfig>>, purpose: string) {
  const { payload } = await jwtDecrypt(token, await keyFor(config, purpose), {
    issuer: PRODUCTION_ORIGIN, audience: purpose, keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"], requiredClaims: ["exp"],
  });
  return payload;
}

/** `kind` is set only for the session of a person without a membership (#1256); an organisation session has none. */
type Session = { id: string; token: string; email: string; kind?: "personal" };
const SESSIONS = "/v1/browser-sessions", PERSONAL_SESSIONS = "/v1/personal/sessions";

function callSessionApi(config: NonNullable<ReturnType<typeof googleConfig>>, path: string, token: string, id?: string, body: Record<string, string> = {}) {
  const headers = new Headers({ ...config.apiHeaders, authorization: `Bearer ${token}`, "content-type": "application/json" });
  if (id) headers.set("x-gefi-session", id);
  return fetch(new URL(path, config.apiUrl), {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000), headers, body: JSON.stringify(body),
  });
}

/** True once the API no longer accepts the session: revoked now, or already refused. */
async function revokeSession(config: NonNullable<ReturnType<typeof googleConfig>>, session: Session, reason: "signed_out" | "replaced") {
  try {
    // A personal session is ended by the personal route. The organisation route would answer 401 for it, which reads
    // as "ended" below while the session stayed open.
    const response = await callSessionApi(config, `${session.kind === "personal" ? PERSONAL_SESSIONS : SESSIONS}/current/revocations`, session.token, session.id, { reason });
    await response.body?.cancel();
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}

/**
 * Accepts the invitation as the person Google has just identified (#1276), who is not a member yet. Returns undefined to go
 * on to the session, or a code for the join page. An invitation this person has already used goes on too: the answer to
 * their first try may have been lost, and the session still needs a current membership.
 */
async function acceptInvitation(config: NonNullable<ReturnType<typeof googleConfig>>, token: string, invitation: string): Promise<string | undefined> {
  let error: unknown;
  try {
    const response = await callSessionApi(config, "/v1/invitations/acceptances", token, undefined, { token: invitation });
    if (response.status === 201) { await response.body?.cancel(); return; }
    error = (await response.json()).error;
  } catch { return "unanswered"; }
  if (error === "invitation_used" || error === "already_member") return;
  return typeof error === "string" && JOIN_REFUSALS.has(error) ? error : "unanswered";
}

export function googleEnabled(request: Request, env: Env = process.env) {
  return Boolean(googleConfig(request, env));
}

/** Starts sign-in for an invited person. The invitation arrives in a form, so it is in no address and no server log. */
export async function startInvitedGoogle(request: Request, env: Env = process.env) {
  if (new URL(request.url).origin !== PRODUCTION_ORIGIN || request.headers.get("origin") !== PRODUCTION_ORIGIN) {
    return new Response(null, { status: 403, headers: sessionHeaders });
  }
  const invitation = (await request.formData().catch(() => undefined))?.get("invitation");
  if (typeof invitation !== "string" || !INVITATION.test(invitation)) return redirect("/join?error=not_found");
  return startGoogle(request, env, invitation);
}

export async function startGoogle(request: Request, env: Env = process.env, invitation?: string) {
  const config = googleConfig(request, env);
  if (!config) return new Response("Google sign-in is unavailable.", { status: 503, headers: sessionHeaders });
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue();
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))).toString("base64url");
  const target = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  target.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.callback, response_type: "code",
    scope: "openid email", state, nonce, code_challenge: challenge, code_challenge_method: "S256",
    // An invitation names one address, so the person chooses the account even when Google knows only one.
    ...(invitation ? { prompt: "select_account" } : {}),
  }).toString();
  // Where to return afterwards travels inside the sealed flow cookie, never in the address sent to Google. An invited
  // person has no page to return to.
  const requested = new URL(request.url).searchParams.getAll("next");
  const next = !invitation && requested.length === 1 ? allowedReturn(requested[0]) ?? memberReturn(requested[0]) : undefined;
  const flow = await seal({ state, nonce, verifier, ...(next ? { next } : {}), ...(invitation ? { invitation } : {}) }, config, "flow", FLOW_SECONDS);
  return redirect(target.href, cookie(FLOW_COOKIE, flow, FLOW_SECONDS));
}

export async function finishGoogle(request: Request, env: Env = process.env, issuers?: IssuerConfig) {
  const config = googleConfig(request, env, issuers);
  if (!config) return new Response("Google sign-in is unavailable.", { status: 503, headers: sessionHeaders });
  const query = new URL(request.url).searchParams;
  const cookies = request.headers.get("cookie");
  const flow = cookieValue(cookies, FLOW_COOKIE);
  if (!flow) return signInError();

  let clearSession = false;
  const reject = (error?: "mfa" | "access") => signInError(clearSession, error);
  try {
    const { state, nonce, verifier, next, invitation } = await unseal(flow, config, "flow");
    if (typeof state !== "string" || typeof nonce !== "string" || typeof verifier !== "string") return reject();

    // Only a browser with an authenticated pending flow is trying to replace its current session.
    clearSession = cookieValue(cookies, SESSION_COOKIE) !== undefined;
    // A copy of the replaced cookie must stop working too, so a sign-in that cannot revoke it does not continue.
    const previous = await readGoogleSession(request, env);
    if (previous && !await revokeSession(config, previous, "replaced")) return reject();
    const code = query.get("code");
    if (!code || code.length > 2048 || query.has("error") ||
        query.getAll("code").length !== 1 || query.getAll("state").length !== 1 || state !== query.get("state")) return reject();

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({
        code, code_verifier: verifier, client_id: config.clientId, client_secret: config.secret,
        redirect_uri: config.callback, grant_type: "authorization_code",
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return reject();
    }
    const { id_token: token } = await response.json();
    if (typeof token !== "string" || token.length > 2400) return reject();
    const { payload } = await jwtVerify(token, keySet(config.issuer.jwksUrl), {
      issuer: config.issuer.issuerValues, audience: config.clientId,
      algorithms: ["RS256"], requiredClaims: ["sub", "iat", "exp", "nonce"],
    });
    if (payload.nonce !== nonce || payload.azp && payload.azp !== config.clientId ||
        typeof payload.sub !== "string" || !new RegExp(config.issuer.subjectPattern).test(payload.sub) ||
        typeof payload.email !== "string" || payload.email.length > 254 || payload.email_verified !== true) return reject();

    const { mfa } = config.issuer;
    const assurance = mfa && [payload[mfa.claim]].flat();
    if (mfa && !assurance!.some(value => typeof value === "string" && mfa.anyOf.includes(value))) return reject("mfa");

    const invited = typeof invitation === "string";
    if (invited) {
      const problem = await acceptInvitation(config, token, invitation);
      if (problem) {
        const refused = redirect(`/join?error=${problem}`, cookie(FLOW_COOKIE, "", 0), ...(clearSession ? [cookie(SESSION_COOKIE, "", 0)] : []));
        return clearSession ? clearStorage(refused) : refused;
      }
    }
    let created = await callSessionApi(config, SESSIONS, token);
    let personal = false;
    if (created.status === 403) {
      // Not a member of the organisation here. The same token may open a personal session, where the deployment offers
      // My workspace (#1256); anything but 201 keeps the answer a person without access gets today. An invitation to an
      // organisation never ends in a personal session.
      await created.body?.cancel();
      if (invited) return reject("access");
      created = await callSessionApi(config, PERSONAL_SESSIONS, token);
      if (created.status !== 201) {
        await created.body?.cancel();
        return reject("access");
      }
      personal = true;
    }
    if (created.status !== 201) {
      await created.body?.cancel();
      return reject();
    }
    const { id, expiresAt } = await created.json();
    if (typeof id !== "string" || !SESSION_ID.test(id)) return reject();
    const now = Math.floor(Date.now() / 1000);
    const seconds = Math.min(SESSION_SECONDS, payload.exp! - now, Math.floor(Date.parse(expiresAt) / 1000) - now);
    if (!(seconds > 0)) return reject();
    const session = await seal(personal ? { id, token, email: payload.email, kind: "personal" } : { id, token, email: payload.email }, config, "session", seconds);
    if (session.length > 3800) return reject();
    const signedIn = redirect(allowedReturn(next) ?? (personal ? AFTER_SIGN_IN.personal : memberReturn(next) ?? AFTER_SIGN_IN.member), cookie(FLOW_COOKIE, "", 0), cookie(SESSION_COOKIE, session, seconds));
    return previous && previous.email !== payload.email ? clearStorage(signedIn) : signedIn;
  } catch {
    return reject();
  }
}

/** The sealed session. It holds the upstream bearer: server code only, never a response. The API decides if it is still open. */
export async function readGoogleSession(request: Request, env: Env = process.env): Promise<Session | undefined> {
  const config = googleConfig(request, env);
  const session = config && cookieValue(request.headers.get("cookie"), SESSION_COOKIE);
  if (!config || !session) return;
  try {
    const { id, token, email, kind } = await unseal(session, config, "session");
    if (typeof id !== "string" || typeof token !== "string" || typeof email !== "string") return;
    if (kind === undefined) return { id, token, email };
    if (kind === "personal") return { id, token, email, kind };
  } catch {
    return;
  }
}

export function signOutGoogle(request: Request) {
  if (new URL(request.url).origin !== PRODUCTION_ORIGIN || request.headers.get("origin") !== PRODUCTION_ORIGIN) {
    return new Response(null, { status: 403, headers: sessionHeaders });
  }
  return clearStorage(redirect("/sign-in", cookie(SESSION_COOKIE, "", 0), cookie(FLOW_COOKIE, "", 0)));
}

/** Sign-out: the same `Origin` check and cookies as `signOutGoogle`, after ending the session in the API. */
export async function endGoogleSession(request: Request, env: Env = process.env) {
  const response = signOutGoogle(request);
  if (response.status === 403) return response;
  const config = googleConfig(request, env);
  const session = await readGoogleSession(request, env);
  // The browser is signed out either way. If the API could not be reached, say so: a copied cookie lasts until it expires.
  if (config && session && !await revokeSession(config, session, "signed_out")) response.headers.set("Location", "/sign-in?error=sign-out");
  return response;
}
