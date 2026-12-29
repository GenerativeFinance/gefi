// My workspace (#1256): the server-side session of a person who signs in with a browser and has no membership.
// One record per sign-in, shaped like the organisation's browser session (#1273) without a users row: the web app
// presents its id beside the identity token on every personal request, so it can be ended before the token expires.
// No token is stored; the record keeps the SHA-256 of the token's nonce, so one sign-in opens one session.
//
// Owner's answers of 25 Dec 2026 that this file carries out (counsel has not reviewed any of them): for the pilot any
// verified Google account may create a workspace up to a cap of 25 (answer 2), so a session is opened only for a person
// who has a workspace or while the cap has room; no MFA change (answer 8). Off unless the deployment switches personal
// workspaces on, and refused in production mode: the guard in routes.ts decides that before anything here runs.
import { createHash, randomUUID } from "node:crypto";
import type { PersonalSessionRow, PersonalState } from "@gefi/db";
import { WORKSPACE_CAP, workspaceLimit } from "./workspace.js";

export const PERSONAL_SESSIONS_PATH = "/v1/personal/sessions";
export const PERSONAL_SESSION_REVOCATION_PATH = "/v1/personal/sessions/current/revocations";
/** The longest a personal session lasts; the table's CHECK refuses more. */
export const PERSONAL_SESSION_SECONDS = 3600;

/** Refusals of the two session routes that the workspace routes do not have. Nothing is stored for any of them. */
export type SessionErrorCode = "identity_token_required" | "unauthorized" | "workspace_limit_reached" | "sign_in_already_used" | "personal_session_required";
export type SessionRefusal = { status: 400 | 401 | 403 | 409; body: { error: SessionErrorCode } };
export type SessionAnswer<T> = { status: 200 | 201; body: T } | SessionRefusal;

/** Opening a personal session: the one personal route an identity token may call without a session id. */
export function isPersonalSessionCreateRoute(method: string, path: string): boolean {
  return method === "POST" && path === PERSONAL_SESSIONS_PATH;
}

// The next lines repeat `verifiedTokenClaims` of ../browser-sessions.ts, which does not export it and is being changed
// by two open pull requests (#2010, #1993). Unify once they merge.
/** `exp` and `nonce` of a bearer the private verifier has already accepted for this request. */
function verifiedTokenClaims(authorization: string): { exp: number; nonce: string } | undefined {
  try {
    const claims = JSON.parse(Buffer.from(authorization.slice("Bearer ".length).split(".")[1] ?? "", "base64url").toString("utf8"));
    if (Number.isInteger(claims?.exp) && typeof claims.nonce === "string" && claims.nonce.length > 0) return { exp: claims.exp, nonce: claims.nonce };
  } catch { /* A `gho_` token has no claims. */ }
}

/**
 * Opens one session for the verified identity of this unit of work. It lasts at most an hour and never past the
 * token's own expiry. A sign-in that already opened a session, personal or organisation, opens no second one: this
 * state cannot see other sessions, so the table's unique constraint and trigger refuse it when the work is written,
 * and the guard answers 409 sign_in_already_used.
 */
export function openPersonalSession(state: PersonalState, request: { authorization: string },
  options: { limit?: number; now?: Date; newId?: () => string } = {}): SessionAnswer<{ id: string; expiresAt: string }> {
  const claims = verifiedTokenClaims(request.authorization);
  if (!claims) return { status: 400, body: { error: "identity_token_required" } };
  // Enrolment is capped: a person without a workspace gets a session only while one more workspace could be made.
  if (!state.workspace && state.workspaceCount >= Math.min(options.limit ?? workspaceLimit(), WORKSPACE_CAP))
    return { status: 403, body: { error: "workspace_limit_reached" } };
  const createdAt = options.now ?? new Date();
  const expiresAt = new Date(Math.min(createdAt.getTime() + PERSONAL_SESSION_SECONDS * 1000, claims.exp * 1000));
  if (!(expiresAt.getTime() > createdAt.getTime())) return { status: 401, body: { error: "unauthorized" } };
  const row: PersonalSessionRow = { id: (options.newId ?? randomUUID)(), organizationId: state.organizationId, identitySubject: state.subject,
    signInDigest: createHash("sha256").update(claims.nonce).digest("hex"), createdAt, expiresAt, revokedAt: null, revokedReason: null };
  state.sessions.push(row);
  return { status: 201, body: { id: row.id, expiresAt: expiresAt.toISOString() } };
}

/**
 * Ends the personal session the request named. The guard has already refused a session that is unknown, expired,
 * ended or another person's (401), so the row here is this person's open one. An organisation browser session is not
 * ended here; it has its own route.
 */
export function revokePersonalSession(state: PersonalState, request: { sessionId: string | undefined; body: unknown }, now = new Date()): SessionAnswer<{ revoked: 1 }> {
  const id = request.sessionId?.toLowerCase();
  const index = id === undefined ? -1 : state.sessions.findIndex(row => row.id.toLowerCase() === id && row.identitySubject === state.subject && !row.revokedAt);
  if (index < 0) return { status: 400, body: { error: "personal_session_required" } };
  const reason = (request.body as { reason?: unknown } | null | undefined)?.reason === "replaced" ? "replaced" : "signed_out";
  state.sessions[index] = { ...state.sessions[index]!, revokedAt: now, revokedReason: reason };
  return { status: 200, body: { revoked: 1 } };
}
