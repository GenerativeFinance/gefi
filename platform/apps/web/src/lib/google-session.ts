import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify } from "jose";

const GOOGLE_ISSUER = "https://accounts.google.com";
const GOOGLE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const PRODUCTION_ORIGIN = "https://gefi.io";
const CALLBACK = "/api/auth/google/callback";
const FLOW_COOKIE = "__Host-gefi-google-flow";
const SESSION_COOKIE = "__Host-gefi-session";
const FLOW_SECONDS = 600;
const SESSION_SECONDS = 3600;
const encoder = new TextEncoder();
const randomValue = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const sessionHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

type Env = Record<string, string | undefined>;

function googleConfig(request: Request, env: Env) {
  if (new URL(request.url).origin !== PRODUCTION_ORIGIN) return;
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
  const secret = env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId?.endsWith(".apps.googleusercontent.com") || !secret) return;
  return { clientId, secret, callback: new URL(CALLBACK, PRODUCTION_ORIGIN).href };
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

function signInError(clearSession = false) {
  const cookies = [cookie(FLOW_COOKIE, "", 0)];
  if (clearSession) cookies.push(cookie(SESSION_COOKIE, "", 0));
  return redirect("/sign-in?error=google", ...cookies);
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

export function googleEnabled(request: Request, env: Env = process.env) {
  return Boolean(googleConfig(request, env));
}

export async function startGoogle(request: Request, env: Env = process.env) {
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
  }).toString();
  const flow = await seal({ state, nonce, verifier }, config, "flow", FLOW_SECONDS);
  return redirect(target.href, cookie(FLOW_COOKIE, flow, FLOW_SECONDS));
}

export async function finishGoogle(request: Request, env: Env = process.env) {
  const config = googleConfig(request, env);
  if (!config) return new Response("Google sign-in is unavailable.", { status: 503, headers: sessionHeaders });
  const query = new URL(request.url).searchParams;
  const cookies = request.headers.get("cookie");
  const flow = cookieValue(cookies, FLOW_COOKIE);
  if (!flow) return signInError();

  let clearSession = false;
  const reject = () => signInError(clearSession);
  try {
    const { state, nonce, verifier } = await unseal(flow, config, "flow");
    if (typeof state !== "string" || typeof nonce !== "string" || typeof verifier !== "string") return reject();

    // Only a browser with an authenticated pending flow is trying to replace its current session.
    clearSession = cookieValue(cookies, SESSION_COOKIE) !== undefined;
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
    const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
      issuer: [GOOGLE_ISSUER, "accounts.google.com"], audience: config.clientId,
      algorithms: ["RS256"], requiredClaims: ["sub", "iat", "exp", "nonce"],
    });
    if (payload.nonce !== nonce || payload.azp && payload.azp !== config.clientId ||
        typeof payload.sub !== "string" || !/^\d{1,255}$/.test(payload.sub) ||
        typeof payload.email !== "string" || payload.email.length > 254 || payload.email_verified !== true) return reject();

    const seconds = Math.min(SESSION_SECONDS, payload.exp! - Math.floor(Date.now() / 1000));
    if (seconds <= 0) return reject();
    const session = await seal({ token, email: payload.email }, config, "session", seconds);
    if (session.length > 3800) return reject();
    return redirect("/workspace/access", cookie(FLOW_COOKIE, "", 0), cookie(SESSION_COOKIE, session, seconds));
  } catch {
    return reject();
  }
}

export async function readGoogleSession(request: Request, env: Env = process.env) {
  const config = googleConfig(request, env);
  const session = config && cookieValue(request.headers.get("cookie"), SESSION_COOKIE);
  if (!config || !session) return;
  try {
    const { token, email } = await unseal(session, config, "session");
    if (typeof token === "string" && typeof email === "string") return { token, email };
  } catch {
    return;
  }
}

export function signOutGoogle(request: Request) {
  if (new URL(request.url).origin !== PRODUCTION_ORIGIN || request.headers.get("origin") !== PRODUCTION_ORIGIN) {
    return new Response(null, { status: 403, headers: sessionHeaders });
  }
  return redirect("/sign-in", cookie(SESSION_COOKIE, "", 0), cookie(FLOW_COOKIE, "", 0));
}
