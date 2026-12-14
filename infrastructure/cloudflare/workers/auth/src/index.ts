/** Private identity verifier. No public routes or token/claim cache. Accepted issuers come from `issuers.json` (#1272). */
import { bundledIssuers, issuersFor, type GithubOAuthIssuer, type IssuerConfig, type OidcIssuer } from "./issuers.js";

export interface AuthEnv {
  GITHUB_OAUTH_CLIENT_ID?: string;
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  AUTH_USER_AUDIENCE: string;
  /** Selects the entry of `issuers.json`: dev, staging or prod. Unset or unknown fails closed. */
  AUTH_ENVIRONMENT?: string;
}

const reply = (status: number, error: string) => Response.json({ ok: false, error }, {
  status, headers: { "Cache-Control": "no-store" },
});
const binding = (env: AuthEnv, name: string) => (env as unknown as Record<string, unknown>)[name];
const text = (value: unknown) => typeof value === "string" && value ? value : undefined;

/** Verify one request against an issuer configuration. Exported so tests can supply a local test issuer. */
export async function handle(request: Request, env: AuthEnv, source: IssuerConfig = bundledIssuers): Promise<Response> {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/verify") {
    return reply(404, "not_found");
  }
  const entries = issuersFor(source, env.AUTH_ENVIRONMENT) ?? [];
  const oidc = entries.filter((entry): entry is OidcIssuer => entry.kind === "oidc" && Boolean(text(binding(env, entry.audienceBinding))));
  const github = entries.find((entry): entry is GithubOAuthIssuer => entry.kind === "github-oauth");
  const githubConfigured = Boolean(github && text(binding(env, github.clientIdBinding)) && text(binding(env, github.clientSecretBinding)));
  if ((!githubConfigured && !oidc.length) || !env.AUTH_USER_AUDIENCE) {
    // The credential-free private startup probe can diagnose missing bindings.
    // Credentialed requests retain the ordinary unavailable response.
    return reply(503, request.headers.has("Authorization") ? "auth_unavailable" : "auth_not_configured");
  }
  const token = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token || token.length > 4096) return reply(401, "auth_invalid");
  try {
    if (/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(token)) {
      const { selectIssuer, verifyOidc } = await import("./oidc.js");
      const entry = selectIssuer(token, oidc);
      if (!entry) return reply(401, "auth_invalid");
      const user = await verifyOidc(token, entry, text(binding(env, entry.audienceBinding))!);
      if (!user.ok) return reply(401, user.error);
      const now = Math.floor(Date.now() / 1000);
      if (user.expiresAt <= now) return reply(401, "auth_invalid");
      return Response.json({ active: true, credential_type: "user", claims: {
        iss: entry.issuer, sub: user.sub, aud: env.AUTH_USER_AUDIENCE,
        iat: now, exp: Math.min(user.expiresAt, now + 300),
        email: user.email, email_verified: user.emailVerified && Boolean(user.email),
      } }, { headers: { "Cache-Control": "no-store" } });
    }

    if (!/^gho_[A-Za-z0-9]+$/.test(token)) return reply(401, "auth_invalid");
    // An environment without a github-oauth entry refuses GitHub tokens outright.
    if (!github) return reply(401, "auth_invalid");
    const clientId = text(binding(env, github.clientIdBinding));
    const clientSecret = text(binding(env, github.clientSecretBinding));
    if (!clientId || !clientSecret) return reply(503, "auth_unavailable");
    // GitHub OAuth tokens carry no assurance claim, so a configured MFA requirement can never be met.
    if (github.mfa) return reply(401, "mfa_required");
    // Check against OUR OAuth app, not /user (which also accepts other
    // apps' tokens and PATs). A revoked or foreign token returns 404.
    const res = await fetch(`${github.apiOrigin}/applications/${encodeURIComponent(clientId)}/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "gefi-auth",
        "X-GitHub-Api-Version": "2026-03-10",
      },
      body: JSON.stringify({ access_token: token }),
      signal: AbortSignal.timeout(5000),
      redirect: "manual",
    });
    if (res.status === 404) { await res.body?.cancel(); return reply(401, "auth_invalid"); }
    if (res.status !== 200) { await res.body?.cancel(); return reply(503, "auth_unavailable"); }
    const data = await res.json() as {
      app?: { client_id?: string }; user?: { id?: number; type?: string; email?: string | null };
      expires_at?: string | null;
    };
    if (data.app?.client_id !== clientId ||
        !Number.isSafeInteger(data.user?.id) || (data.user?.id ?? 0) <= 0 || data.user?.type !== "User" ||
        !new RegExp(github.subjectPattern).test(String(data.user?.id))) {
      return reply(401, "auth_invalid");
    }
    const now = Math.floor(Date.now() / 1000);
    const expiry = data.expires_at == null ? now + 300 : Math.floor(Date.parse(data.expires_at) / 1000);
    if (!Number.isFinite(expiry) || expiry <= now) return reply(401, "auth_invalid");
    return Response.json({
      active: true, credential_type: "user", claims: {
        iss: github.issuer, sub: `${github.subjectPrefix}|${data.user!.id}`,
        aud: env.AUTH_USER_AUDIENCE, iat: now, exp: Math.min(expiry, now + 300),
        // Public GitHub email is not proof of email verification.
        email: data.user!.email ?? undefined, email_verified: false,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return reply(503, "auth_unavailable");
  }
}

export default {
  fetch: (request: Request, env: AuthEnv) => handle(request, env),
} satisfies ExportedHandler<AuthEnv>;
