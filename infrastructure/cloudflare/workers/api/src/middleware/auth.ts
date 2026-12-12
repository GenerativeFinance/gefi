/** Verified user identity via the private gefi-auth service. */

import type { Action, GefiAuthClaims, Resource } from "@gefi/auth/types";
import { canPerform } from "@gefi/auth/rbac";
import { extractBearer, type LooseAuthClaims } from "@gefi/auth/verify";
import type { ApiEnv } from "@gefi/shared-types";
import type { RouteContext } from "../router.js";

const REGIONAL_HOST_RE = /^https:\/\/(eu|us)\.api\./;

function isRegionalSibling(env: ApiEnv): boolean {
  return REGIONAL_HOST_RE.test(env.API_PUBLIC_URL);
}

/** Result discriminator for `tryAuthenticate`. */
export type AuthResult =
  | { auth: GefiAuthClaims | LooseAuthClaims | null; response?: undefined }
  | { auth?: undefined; response: Response };

/** Exact method/path audience for participant credentials. */
export function isParticipantSubmission(request: Request): boolean {
  return request.method === "POST" && /^\/v1\/federation\/rounds\/[^/]+\/updates\/?$/.test(new URL(request.url).pathname);
}

/** Web Crypto verifies the MAC without a secret-dependent string comparison. */
export async function sameSecret(provided: string, expected: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const encoder = new TextEncoder();
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(expected));
  return crypto.subtle.verify("HMAC", key, signature, encoder.encode(provided));
}

const failure = (status: number, error: string): AuthResult => ({
  response: Response.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } }),
});

export async function tryAuthenticate(request: Request, env: ApiEnv): Promise<AuthResult> {
  const header = request.headers.get("Authorization");
  const token = extractBearer(header);
  if (isParticipantSubmission(request)) {
    if (!env.FEDERATION_INTERNAL_TOKEN) return failure(503, "federation_misconfigured");
    if (!token || !await sameSecret(token, env.FEDERATION_INTERNAL_TOKEN)) return failure(401, "node_token_required");
    // No user principal is ever created for a service credential. The
    // handler additionally verifies the round-bound participant secret.
    return { auth: null };
  }
  if (!header) return { auth: null };
  if (token && env.FEDERATION_INTERNAL_TOKEN && await sameSecret(token, env.FEDERATION_INTERNAL_TOKEN)) return failure(401, "auth_invalid");
  const github = Boolean(token && /^gho_[A-Za-z0-9]+$/.test(token));
  if (!token || token.length > 4096 ||
      !github && !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(token)) return failure(401, "auth_invalid");
  if (!env.AUTH || !env.AUTH_USER_AUDIENCE) return failure(503, "auth_unavailable");
  try {
    const res = await env.AUTH.fetch(new Request("https://gefi-auth/v1/verify", {
      method: "POST", headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(6000), redirect: "manual",
    }));
    if (res.status === 401) { await res.body?.cancel(); return failure(401, "auth_invalid"); }
    if (res.status !== 200) { await res.body?.cancel(); return failure(503, "auth_unavailable"); }
    const data = await res.json() as { active?: boolean; credential_type?: string; claims?: LooseAuthClaims };
    const c = data.claims;
    const now = Math.floor(Date.now() / 1000);
    const issuer = github ? "https://github.com" : "https://accounts.google.com";
    const subject = github ? /^github\|[1-9][0-9]*$/ : /^google\|\d{1,255}$/;
    if (data.active !== true || data.credential_type !== "user" || !c ||
        c.iss !== issuer || !subject.test(c.sub) ||
        c.aud !== env.AUTH_USER_AUDIENCE || !Number.isFinite(c.exp) || c.exp <= now ||
        !Number.isFinite(c.iat) || c.iat > now || c.exp > now + 300) return failure(401, "auth_invalid");
    // Copy only verified identity fields. Tenant/roles always come from
    // current local membership, never client input or identity metadata.
    const auth: LooseAuthClaims = {
      iss: c.iss, sub: c.sub, aud: c.aud, exp: c.exp, iat: c.iat,
      email: typeof c.email === "string" ? c.email : undefined, email_verified: c.email_verified === true,
    };
    const row = await env.DB.prepare(`SELECT t.id AS tenant_id, t.jurisdiction, t.entity_type,
        t.kyc_tier, t.subscription_tier, t.status, m.roles_json
      FROM users u JOIN memberships m ON m.user_id = u.id AND m.tenant_id = u.primary_tenant_id
      JOIN tenants t ON t.id = m.tenant_id AND t.jurisdiction = m.jurisdiction
      WHERE u.auth0_sub = ?`).bind(auth.sub).first<{
        tenant_id: string; jurisdiction: GefiAuthClaims["jurisdiction"]; entity_type: GefiAuthClaims["entity_type"];
        roles_json: string; status: string; kyc_tier: GefiAuthClaims["kyc_tier"]; subscription_tier: GefiAuthClaims["subscription_tier"];
      }>();
    if (row) {
      if (row.status === "suspended" || row.status === "closed") return failure(403, "tenant_inactive");
      const roles: unknown = JSON.parse(row.roles_json);
      const allowed = ["admin", "developer", "investor", "data_provider", "regulator", "auditor", "compliance_officer"];
      if (!Array.isArray(roles) || !roles.length || roles.some(r => !allowed.includes(r)) ||
          !["eu", "us"].includes(row.jurisdiction) || !row.tenant_id ||
          !["retail", "professional", "institutional", "data_provider"].includes(row.entity_type)) {
        return failure(503, "auth_unavailable");
      }
      Object.assign(auth, {
        tenant_id: row.tenant_id, jurisdiction: row.jurisdiction, entity_type: row.entity_type,
        roles, kyc_tier: row.kyc_tier, subscription_tier: row.subscription_tier,
      });
    }
    return { auth };
  } catch {
    return failure(503, "auth_unavailable");
  }
}

/**
 * Cross-region rejection. Only runs on regional siblings; on the public
 * edge it's a no-op (the edge forwards based on the JWT's jurisdiction
 * or `cf.country` and lets the regional sibling do the final check).
 */
export function enforceCrossRegion(rc: Pick<RouteContext, "env" | "auth">): Response | null {
  if (!isRegionalSibling(rc.env)) return null;
  if (!rc.auth || !rc.auth.jurisdiction) return null;
  if (rc.auth.jurisdiction !== rc.env.WORKER_REGION) {
    return Response.json(
      {
        ok: false,
        error: "cross_region_denied",
        detail: `token jurisdiction=${rc.auth.jurisdiction} but worker region=${rc.env.WORKER_REGION}`,
      },
      { status: 403 },
    );
  }
  return null;
}

/** Handler-level: assert the user is fully onboarded with the given permissions. */
export type RequireAuthResult =
  | { claims: GefiAuthClaims; response?: undefined }
  | { claims?: undefined; response: Response };

export function requireAuth(
  rc: Pick<RouteContext, "auth">,
  ...permissions: Array<[Action, Resource]>
): RequireAuthResult {
  if (!rc.auth) {
    return {
      response: Response.json({ ok: false, error: "auth_required" }, { status: 401 }),
    };
  }
  if (!rc.auth.tenant_id || !rc.auth.jurisdiction || !rc.auth.entity_type || !rc.auth.roles) {
    return {
      response: Response.json(
        { ok: false, error: "auth_onboarding_incomplete" },
        { status: 403 },
      ),
    };
  }
  const claims = rc.auth as GefiAuthClaims;
  for (const [action, resource] of permissions) {
    if (!canPerform(claims, action, resource)) {
      return {
        response: Response.json(
          { ok: false, error: "permission_denied", action, resource },
          { status: 403 },
        ),
      };
    }
  }
  return { claims };
}

/**
 * Soft-auth used by the onboarding handler only. Requires a verified
 * token but does NOT require GeFi custom claims (the user wouldn't have
 * any yet — they're calling onboard precisely to get them).
 */
export function requireLooseAuth(rc: Pick<RouteContext, "auth">):
  | { claims: LooseAuthClaims; response?: undefined }
  | { claims?: undefined; response: Response } {
  if (!rc.auth) {
    return {
      response: Response.json({ ok: false, error: "auth_required" }, { status: 401 }),
    };
  }
  return { claims: rc.auth };
}
