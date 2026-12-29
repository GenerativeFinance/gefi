// #1273: the upstream bearer never appears in the sign-in page, auth routes, access route or control proxy responses.
// The real page and route modules run in plain Node; only `next/headers` and the Cloudflare context are stubbed.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { sessionApi } from "./fixtures/session-api.mjs";

const src = new URL("../src/", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`
import { existsSync } from "node:fs";
import ts from ${JSON.stringify(import.meta.resolve("typescript"))};
const stubs = {
  "next/headers": "export const headers = async () => globalThis.pageHeaders;",
  "@opennextjs/cloudflare": "export const getCloudflareContext = () => { throw new Error('plain Node'); };",
};
export async function resolve(specifier, context, next) {
  if (stubs[specifier]) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
  if (specifier.startsWith("next/")) return next(specifier + ".js", context);
  if (specifier.startsWith("@/") || /^\\.\\.?\\//.test(specifier) && context.parentURL?.startsWith(${JSON.stringify(src)})) {
    const base = specifier.startsWith("@/") ? ${JSON.stringify(src)} + specifier.slice(2) : new URL(specifier, context.parentURL).href;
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

const origin = "https://gefi.io";
Object.assign(process.env, {
  GOOGLE_OAUTH_CLIENT_ID: "fixture.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: "local-fixture-only",
  GEFI_MODE: "production", API_INTERNAL_URL: "https://control.example",
});
const route = (path) => import(`${src}app/api/${path}/route.ts`);
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: SignIn } = await import(`${src}app/(public)/sign-in/page.tsx`);
const organizationId = "00000000-0000-4000-8000-000000000010";

test("no response carries the upstream bearer", async (t) => {
  const key = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(key.publicKey)), kid: "responses", alg: "RS256", use: "sig" };
  const owner = sessionApi();
  let token, nonce;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const href = String(url);
    if (href.endsWith("/certs")) return Response.json({ keys: [jwk] });
    if (href.endsWith("/token")) {
      token = await new SignJWT({ nonce, email: "alice@synthetic.test", email_verified: true }).setProtectedHeader({ alg: "RS256", kid: jwk.kid })
        .setIssuer("https://accounts.google.com").setAudience(process.env.GOOGLE_OAUTH_CLIENT_ID).setSubject("42").setIssuedAt().setExpirationTime("1h").sign(key.privateKey);
      return Response.json({ id_token: token });
    }
    return owner.handle(href, options) ?? (href.endsWith("/v1/projects") ? Response.json({ organizationId, projectIds: ["alpha"] })
      : Response.json({ userId: "00000000-0000-4000-8000-000000000001", email: "alice@synthetic.test", organizationId, roles: ["analyst"] },
        // An upstream that echoes the bearer in a header must not reach the browser with it.
        { headers: { "x-echo": options.headers.get("authorization") ?? "" } }));
  });
  const seen = [];
  const inspect = async (name, response) => {
    seen.push([name, [...response.headers].map(([header, value]) => `${header}: ${value}`).join("\n") + "\n" + await response.clone().text()]);
    return response;
  };
  const page = async (name, cookie, search = {}) => {
    globalThis.pageHeaders = new Headers({ host: "gefi.io", ...(cookie ? { cookie } : {}) });
    const html = renderToStaticMarkup(await SignIn({ searchParams: Promise.resolve(search) }));
    seen.push([name, html]);
    return html;
  };

  const start = await inspect("start", await (await route("auth/google/start")).GET(new Request(`${origin}/api/auth/google/start`)));
  const target = new URL(start.headers.get("location"));
  nonce = target.searchParams.get("nonce");
  const callback = await inspect("callback", await (await route("auth/google/callback")).GET(new Request(
    `${origin}/api/auth/google/callback?${new URLSearchParams({ code: "fixture", state: target.searchParams.get("state") })}`,
    { headers: { cookie: start.headers.getSetCookie()[0].split(";")[0] } })));
  assert.equal(callback.headers.get("location"), "/workspace/access");
  const cookie = callback.headers.getSetCookie()[1].split(";")[0];

  const access = await inspect("access", await (await route("workspace/access")).GET(new Request(`${origin}/api/workspace/access`, { headers: { cookie } })));
  assert.equal(access.status, 200);
  const control = await route("control/[...path]");
  const proxied = await inspect("control", await control.GET(new Request(`${origin}/api/control/v1/auth/me`, { headers: { cookie } }), { params: Promise.resolve({ path: ["v1", "auth", "me"] }) }));
  assert.equal(proxied.status, 200);
  assert.match(await page("page, signed in", cookie), /Signed in as alice@synthetic\.test/);
  const signOut = await inspect("sign-out", await (await route("auth/sign-out")).POST(new Request(`${origin}/api/auth/sign-out`, { method: "POST", headers: { cookie, origin } })));
  assert.equal(signOut.headers.get("location"), "/sign-in");

  // The copied cookie still decrypts, but every reader now treats the browser as signed out.
  const refused = await inspect("access, revoked", await (await route("workspace/access")).GET(new Request(`${origin}/api/workspace/access`, { headers: { cookie } })));
  assert.equal(refused.status, 401);
  assert.deepEqual(await refused.json(), { error: "session_revoked" });
  const revoked = await page("page, revoked", cookie);
  assert.doesNotMatch(revoked, /Signed in as/);
  assert.match(revoked, /Continue with Google/);
  assert.match(await page("page, mfa", undefined, { error: "mfa" }), /multi-factor/);
  assert.doesNotMatch(await page("page, unknown error", undefined, { error: "constructor" }), /role="alert"/);

  const [, payload, signature] = token.split(".");
  assert.equal(seen.length, 10);
  for (const [name, text] of seen) for (const part of [token, payload, signature]) assert.equal(text.includes(part), false, `${name} contains the bearer`);
});
