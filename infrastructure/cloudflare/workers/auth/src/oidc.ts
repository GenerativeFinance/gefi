import { createRemoteJWKSet, decodeJwt, errors, jwtVerify } from "jose";
import { meetsMfa, type OidcIssuer } from "./issuers.js";

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function keysFor(url: string) {
  let keys = keySets.get(url);
  if (!keys) { keys = createRemoteJWKSet(new URL(url), { timeoutDuration: 5000 }); keySets.set(url, keys); }
  return keys;
}

export type OidcOutcome =
  | { ok: true; sub: string; expiresAt: number; email?: string; emailVerified: boolean }
  | { ok: false; error: "auth_invalid" | "mfa_required" };

/** Select the configured entry by the token's unverified `iss`, then verify against that entry's own key set. */
export function selectIssuer(token: string, entries: OidcIssuer[]): OidcIssuer | undefined {
  let iss: unknown;
  try { iss = decodeJwt(token).iss; } catch { return; }
  return typeof iss === "string" ? entries.find(entry => entry.issuerValues.includes(iss as string)) : undefined;
}

/** Key-set timeouts, invalid key sets and generic failures are rethrown so the caller answers 503 (fail closed). */
export async function verifyOidc(token: string, entry: OidcIssuer, audience: string): Promise<OidcOutcome> {
  try {
    const { payload } = await jwtVerify(token, keysFor(entry.jwksUrl), {
      issuer: entry.issuerValues, audience, algorithms: ["RS256"], requiredClaims: ["sub", "iat", "exp"],
    });
    if (typeof payload.sub !== "string" || !new RegExp(entry.subjectPattern).test(payload.sub) ||
        payload.azp && payload.azp !== audience ||
        entry.requireEmailVerified && payload.email_verified !== true) return { ok: false, error: "auth_invalid" };
    if (!meetsMfa(entry.mfa, payload)) return { ok: false, error: "mfa_required" };
    return { ok: true, sub: `${entry.subjectPrefix}|${payload.sub}`, expiresAt: payload.exp!,
      email: typeof payload.email === "string" && payload.email.length <= 254 ? payload.email : undefined,
      emailVerified: payload.email_verified === true };
  } catch (error) {
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout) &&
        !(error instanceof errors.JWKSInvalid) && error.code !== "ERR_JOSE_GENERIC") return { ok: false, error: "auth_invalid" };
    throw error;
  }
}
