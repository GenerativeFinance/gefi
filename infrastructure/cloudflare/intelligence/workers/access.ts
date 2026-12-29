// Checks the token Cloudflare Access adds to a request (#1606). The route alone proves nothing: a request that reaches the Worker
// another way carries no valid token. The reader has no egress, so the signing keys arrive as a public variable and the operator
// updates it when Access rotates them. A missing or old key set refuses everyone.
export type AccessConfig = { INTEL_ACCESS_ISSUER?: string; INTEL_ACCESS_AUDIENCE?: string; INTEL_ACCESS_KEYS?: string };
type Claims = { iss?: unknown; aud?: unknown; exp?: unknown; iat?: unknown; nbf?: unknown; sub?: unknown; type?: unknown };

const SKEW = 60, SESSION_SECONDS = 8 * 3600; // access.applications[].session_duration_hours in identities.v1.json
const bytes = (part: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error("encoding");
  return Uint8Array.from(atob(part.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
};
const json = (part: string) => JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes(part)));
const seconds = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** True only for a current token of this application, signed by a listed key. Every failure looks the same to the caller. */
export async function authorized(token: string | null, config: AccessConfig, now: number): Promise<boolean> {
  try {
    const { INTEL_ACCESS_ISSUER: issuer, INTEL_ACCESS_AUDIENCE: audience, INTEL_ACCESS_KEYS: keys } = config;
    if (!token || token.length > 8192 || !issuer || !audience || !keys) return false;
    const [head, body, signature, ...rest] = token.split(".");
    if (!head || !body || !signature || rest.length) return false;
    const header = json(head) as { alg?: unknown; kid?: unknown };
    const [listed, ...twins] = (JSON.parse(keys) as { keys: (JsonWebKey & { kid?: string })[] }).keys.filter((key) => key.kid === header.kid);
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !listed || twins.length || listed.kty !== "RSA") return false;
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: listed.n, e: listed.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(signature), new TextEncoder().encode(`${head}.${body}`))) return false;
    const { iss, aud, exp, iat, nbf, sub, type } = json(body) as Claims;
    return iss === issuer && (Array.isArray(aud) ? aud.includes(audience) : aud === audience) && type === "app" && typeof sub === "string" && sub !== ""
      && seconds(exp) && seconds(iat) && exp > now && iat <= now + SKEW && exp - iat <= SESSION_SECONDS && (nbf === undefined || (seconds(nbf) && nbf <= now + SKEW));
  } catch {
    return false;
  }
}
