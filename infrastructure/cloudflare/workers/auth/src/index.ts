/** Private identity verifier. No public routes or token/claim cache. */
export interface AuthEnv {
  GITHUB_OAUTH_CLIENT_ID?: string;
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  AUTH_USER_AUDIENCE: string;
}

const reply = (status: number, error: string) => Response.json({ ok: false, error }, {
  status, headers: { "Cache-Control": "no-store" },
});

export default {
  async fetch(request: Request, env: AuthEnv): Promise<Response> {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/verify") {
      return reply(404, "not_found");
    }
    const githubConfigured = Boolean(env.GITHUB_OAUTH_CLIENT_ID && env.GITHUB_OAUTH_CLIENT_SECRET);
    const googleClientId = env.GOOGLE_OAUTH_CLIENT_ID;
    if ((!githubConfigured && !googleClientId) || !env.AUTH_USER_AUDIENCE) {
      // The credential-free private startup probe can diagnose missing bindings.
      // Credentialed requests retain the ordinary unavailable response.
      return reply(503, request.headers.has("Authorization") ? "auth_unavailable" : "auth_not_configured");
    }
    const token = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
    if (!token || token.length > 4096) return reply(401, "auth_invalid");
    try {
      if (/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(token)) {
        if (!googleClientId) return reply(401, "auth_invalid");
        const { googleIssuer, verifyGoogle } = await import("./google.js");
        const user = await verifyGoogle(token, googleClientId);
        if (!user) return reply(401, "auth_invalid");
        const now = Math.floor(Date.now() / 1000);
        if (user.expiresAt <= now) return reply(401, "auth_invalid");
        return Response.json({ active: true, credential_type: "user", claims: {
          iss: googleIssuer, sub: user.sub, aud: env.AUTH_USER_AUDIENCE,
          iat: now, exp: Math.min(user.expiresAt, now + 300),
          email: user.email, email_verified: Boolean(user.email),
        } }, { headers: { "Cache-Control": "no-store" } });
      }

      if (!/^gho_[A-Za-z0-9]+$/.test(token)) return reply(401, "auth_invalid");
      if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) return reply(503, "auth_unavailable");
      // Check against OUR OAuth app, not /user (which also accepts other
      // apps' tokens and PATs). A revoked or foreign token returns 404.
      const res = await fetch(`https://api.github.com/applications/${encodeURIComponent(env.GITHUB_OAUTH_CLIENT_ID)}/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${env.GITHUB_OAUTH_CLIENT_ID}:${env.GITHUB_OAUTH_CLIENT_SECRET}`)}`,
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
      if (data.app?.client_id !== env.GITHUB_OAUTH_CLIENT_ID ||
          !Number.isSafeInteger(data.user?.id) || (data.user?.id ?? 0) <= 0 || data.user?.type !== "User") {
        return reply(401, "auth_invalid");
      }
      const now = Math.floor(Date.now() / 1000);
      const expiry = data.expires_at == null ? now + 300 : Math.floor(Date.parse(data.expires_at) / 1000);
      if (!Number.isFinite(expiry) || expiry <= now) return reply(401, "auth_invalid");
      return Response.json({
        active: true, credential_type: "user", claims: {
          iss: "https://github.com", sub: `github|${data.user.id}`,
          aud: env.AUTH_USER_AUDIENCE, iat: now, exp: Math.min(expiry, now + 300),
          // Public GitHub email is not proof of email verification.
          email: data.user.email ?? undefined, email_verified: false,
        },
      }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return reply(503, "auth_unavailable");
    }
  },
} satisfies ExportedHandler<AuthEnv>;
