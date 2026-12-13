import { createRemoteJWKSet, errors, jwtVerify } from "jose";

export const googleIssuer = "https://accounts.google.com";
const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 5000 });

export async function verifyGoogle(token: string, clientId: string) {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: [googleIssuer, "accounts.google.com"], audience: clientId,
      algorithms: ["RS256"], requiredClaims: ["sub", "iat", "exp"],
    });
    if (typeof payload.sub !== "string" || !/^\d{1,255}$/.test(payload.sub) ||
        payload.azp && payload.azp !== clientId || payload.email_verified !== true) return;
    return { sub: `google|${payload.sub}`, expiresAt: payload.exp!,
      email: typeof payload.email === "string" && payload.email.length <= 254 ? payload.email : undefined };
  } catch (error) {
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout) &&
        !(error instanceof errors.JWKSInvalid) && error.code !== "ERR_JOSE_GENERIC") return;
    throw error;
  }
}
