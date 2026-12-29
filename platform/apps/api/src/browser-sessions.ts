// Server-side browser sessions (#1273). The web app opens one record per sign-in and presents its id beside the
// identity token on every request, so a session can be ended before the token expires.
import { createHash, randomUUID } from "node:crypto";
import type { Hono, HonoRequest } from "hono";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { AccessError, currentPrincipal, isBrowserSessionCreateRoute } from "./authorization.js";
import type { AppEnv } from "./index.js";

export const SESSION_HEADER = "x-gefi-session";
const SESSION_SECONDS = 3600;
export type RevocationReason = "signed_out" | "replaced" | "administrator" | "membership_removed" | "user_disabled";

/**
 * Refuses a request whose session is unknown, expired, revoked, another subject's, or no longer backed by an active
 * member. An identity token without a session id is refused on every route but the one that opens a session.
 */
export function checkBrowserSession(store: MemoryStore, request: HonoRequest, subject: string, organizationId: string): void {
  const id = request.header(SESSION_HEADER);
  if (id === undefined) {
    // GitHub tokens (`gho_`) come from command-line callers, which have no browser session.
    if ((request.header("authorization") ?? "").startsWith("Bearer gho_") || isBrowserSessionCreateRoute(request.method, request.path)) return;
    throw new AccessError(401, "session_required");
  }
  const session = store.browserSessions.find(row => row.id === id && row.organizationId === organizationId.toLowerCase());
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() || session.identitySubject !== subject) {
    throw new AccessError(401, "session_revoked");
  }
  try { currentPrincipal(store, subject, organizationId); }
  catch { throw new AccessError(401, "session_revoked"); }
}

/** Ends every open session of one user in this organization. Membership removal (#1276) calls it in its own transaction. */
export function revokeUserSessions(store: MemoryStore, target: { organizationId: string; userId: string }, reason: RevocationReason, actorId: string): number {
  const open = store.browserSessions.filter(row => row.organizationId === target.organizationId && row.userId === target.userId && !row.revokedAt);
  for (const row of open) revoke(store, row, reason, actorId);
  return open.length;
}

/** Records the notice version this session accepted, once (#1293). */
export function acknowledgeSessionNotice(store: MemoryStore, sessionId: string, version: string): void {
  const session = store.browserSessions.find(row => row.id === sessionId && !row.revokedAt);
  if (!session) throw new AccessError(401, "session_revoked");
  if (session.noticeVersion !== null) return;
  session.noticeVersion = version;
  session.noticeAcknowledgedAt = new Date();
  audit(store, session, "browser_session.notice_acknowledged", session.userId, { noticeVersion: version });
}

function revoke(store: MemoryStore, row: MemoryStore["browserSessions"][number], reason: RevocationReason, actorId: string) {
  row.revokedAt = new Date();
  row.revokedReason = reason;
  row.revokedBy = actorId;
  audit(store, row, "browser_session.revoked", actorId, { userId: row.userId, reason });
}

function audit(store: MemoryStore, row: MemoryStore["browserSessions"][number], kind: string, actorId: string, payload: Record<string, unknown>) {
  appendAuditEvent(store, { organizationId: row.organizationId, actorId, kind, subjectType: "browser_session",
    subjectId: row.id, payload });
}

/** `exp` and `nonce` of a bearer the private verifier has already accepted for this request. */
function verifiedTokenClaims(authorization: string): { exp: number; nonce: string } | undefined {
  try {
    const claims = JSON.parse(Buffer.from(authorization.slice("Bearer ".length).split(".")[1] ?? "", "base64url").toString("utf8"));
    if (Number.isInteger(claims?.exp) && typeof claims.nonce === "string" && claims.nonce.length > 0) return { exp: claims.exp, nonce: claims.nonce };
  } catch { /* A `gho_` token has no claims. */ }
}

export function registerBrowserSessionRoutes(app: Hono<AppEnv>) {
  app.post("/v1/browser-sessions", (c) => {
    const store = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    const claims = verifiedTokenClaims(c.req.header("authorization") ?? "");
    if (!claims) return c.json({ error: "identity_token_required" }, 400);
    const createdAt = new Date();
    const expiresAt = new Date(Math.min(createdAt.getTime() + SESSION_SECONDS * 1000, claims.exp * 1000));
    if (expiresAt <= createdAt) throw new AccessError(401, "unauthorized");
    const signInDigest = createHash("sha256").update(claims.nonce).digest("hex");
    // The unique constraint also covers sessions that have already expired.
    if (store.browserSessions.some(row => row.signInDigest === signInDigest)) return c.json({ error: "sign_in_already_used" }, 409);
    const row = { id: randomUUID(), organizationId: principal.organizationId, userId: principal.userId, identitySubject: principal.subject,
      signInDigest, createdAt, expiresAt, revokedAt: null, revokedReason: null, revokedBy: null, noticeVersion: null, noticeAcknowledgedAt: null };
    store.browserSessions.push(row);
    audit(store, row, "browser_session.created", principal.userId, { expiresAt: expiresAt.toISOString() });
    return c.json({ id: row.id, expiresAt: expiresAt.toISOString() }, 201);
  });

  app.post("/v1/browser-sessions/current/revocations", async (c) => {
    const store = c.get("store"), principal = c.get("principal");
    const session = store.browserSessions.find(row => row.id === c.req.header(SESSION_HEADER));
    if (!principal || !session) return c.json({ error: "session_required" }, 400);
    const body = await c.req.json().catch(() => null) as { reason?: unknown } | null;
    revoke(store, session, body?.reason === "replaced" ? "replaced" : "signed_out", principal.userId);
    return c.json({ revoked: 1 });
  });

  app.post("/v1/users/:userId/browser-sessions/revocations", (c) => {
    const store = c.get("store"), principal = c.get("principal");
    const userId = c.req.param("userId");
    const member = principal && store.memberships.find(m => m.userId === userId && m.organizationId === principal.organizationId);
    if (!principal || !member) return c.json({ error: "not_found" }, 404);
    // As for a role change or a removal (`member-routes.ts`): only an owner acts on an owner.
    if (principal.role !== "owner" && member.role === "owner") return c.json({ error: "role_exceeds_actor" }, 403);
    return c.json({ revoked: revokeUserSessions(store, { organizationId: principal.organizationId, userId }, "administrator", principal.userId) });
  });
}
