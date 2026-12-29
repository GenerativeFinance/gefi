// My workspace (#1256): the routes under /v1/personal and the one middleware that guards all of them.
//
// The main /v1 middleware in index.ts lets this prefix pass without a membership, as it does for the billing webhook.
// Everything a personal request may do is therefore decided here, and nothing under the prefix runs before `guard`.
// A caller is a verified identity; no users row, membership, role or grant is read, and none is created. Each request
// runs in the personal unit of work, which loads that identity's rows only, so an organisation request never sees a
// personal row and a personal request never sees organisation data.
//
// Owner's answers of 25 Dec 2026 (counsel has not reviewed any of them): off by default and capped at 25 workspaces
// for the pilot (answer 2); an organisation member may also have a workspace that the organisation's admins cannot
// open (answer 6). Synthetic figures only; refused in production mode (#1287).
import type { Context, Hono, MiddlewareHandler } from "hono";
import { PERSONAL_STORE_ERRORS, type PersonalState, type Repository } from "@gefi/db";
import { AccessError, verifiedIdentity, type ApiSecurity } from "../authorization.js";
import type { AppEnv } from "../index.js";
import { isQuotaRoute } from "../request-quota.js";
import { checkPersonalSession, createWorkspace, listRuns, personalWorkspacesOffered, readRun, readRunVersion, readWorkspace, saveRun, visitorMark, type Answer } from "./workspace.js";
import { PERSONAL_SESSIONS_PATH, PERSONAL_SESSION_REVOCATION_PATH, isPersonalSessionCreateRoute, openPersonalSession, revokePersonalSession } from "./sessions.js";
import { createReport, eraseRun, exportReport, listActivity, listReports, readReport, saveReportVersion, selfCheckReport, type ReportAnswer } from "./reports.js";

export const PERSONAL_PREFIX = "/v1/personal";
/** The same header as the organisation routes (browser-sessions.ts). */
const SESSION_HEADER = "x-gefi-session";
/**
 * `?workspace=<id>`: the workspace the caller has on screen. Two people can use one browser, and RUN-0001 is another run
 * for each of them. A request that names a workspace is answered only for the person it belongs to. `?visitor=<mark>` is the
 * same for a person who has no workspace yet (FirstVisit in the contract), so one person's page never makes another's.
 */
const EXPECTED_WORKSPACE = "workspace", EXPECTED_VISITOR = "visitor";
const BODY_LIMIT_BYTES = 16 * 1024;
/** The three-part form of a browser's identity token, as `verifiedIdentity` accepts it. A `gho_` token is not one. */
const IDENTITY_TOKEN = /^Bearer [a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/;

/** True for the prefix itself and everything below it, and for nothing else (`/v1/personalities` is not personal). */
export function isPersonalRoute(path: string): boolean {
  return path === PERSONAL_PREFIX || path.startsWith(`${PERSONAL_PREFIX}/`);
}

export type PersonalRouteOptions = { repository: Repository; tenantId: string | null; security?: ApiSecurity; demo: boolean };

class Refused extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 503, readonly code: string) { super(code); }
}
/**
 * The whole request body as text, or null when it is larger than the limit. A declared length over the limit is refused
 * without reading; a body without a declared length is counted as it arrives and dropped at the limit.
 */
async function boundedBody(request: Request): Promise<string | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^[0-9]{1,15}$/.test(declared) || Number(declared) > BODY_LIMIT_BYTES)) return null;
  if (!request.body) return "";
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_LIMIT_BYTES) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The handler answered with a refusal: write nothing. */
class Rollback extends Error {}

export function registerPersonalRoutes(app: Hono<AppEnv>, { repository, tenantId, security, demo }: PersonalRouteOptions) {
  // The state of the request's unit of work, by request context. Kept in this closure, not in the context's variables,
  // so no other route can read it.
  const states = new WeakMap<object, PersonalState>();
  const stateOf = (c: Context<AppEnv>) => {
    const state = states.get(c);
    if (!state) throw new Error("personal_state_missing");
    return state;
  };
  // The request body, read by the guard before the unit of work opens.
  const bodies = new WeakMap<object, string>();
  const send = <T>(c: Context<AppEnv>, answer: Answer<T>) => c.json(answer.body as object, answer.status);

  const guard: MiddlewareHandler<AppEnv> = async (c, next) => {
    const refuse = (status: number, error: string) => { c.res = c.json({ error }, status as 400); };
    try {
      // Fail closed, in this order: what the deployment can do, the session rule, what it offers, then who is asking.
      if (demo) throw new Refused(409, "authenticated_mode_required");
      const personal = repository.personal;
      if (!personal || !tenantId) throw new Refused(503, "personal_workspace_unavailable");
      // #1273 holds for every /v1 route: a browser's identity token without a session id is refused, whatever the deployment
      // offers (packages/db/tests/browser-sessions.test.ts walks every registered route). The token is not read for this.
      const authorization = c.req.header("authorization") ?? "", sessionId = c.req.header(SESSION_HEADER);
      // The one exception is opening a personal session, and only on a deployment that offers personal workspaces: where
      // they are not offered the route opens nothing, so the rule holds for it as for every other route.
      const opening = sessionId === undefined && isPersonalSessionCreateRoute(c.req.method, c.req.path) && personalWorkspacesOffered();
      if (sessionId === undefined && IDENTITY_TOKEN.test(authorization) && !opening) throw new Refused(401, "session_required");
      if (!personalWorkspacesOffered()) throw new Refused(403, "personal_workspace_not_offered");
      if (!security || security.mode !== "authenticated") throw new AccessError(503, "identity_verifier_required");
      const identity = await verifiedIdentity(c.req.raw, security);
      if (!identity.emailVerified) throw new Refused(403, "verified_email_required");
      // A person's own allowance (#1524), as for someone who tries an invitation: it uses none of the organisation's.
      const wait = isQuotaRoute(c.req.method, c.req.path) ? security.quota?.take({ userId: identity.subject, organizationId: `personal ${identity.subject}` }) : null;
      if (wait) throw new AccessError(429, "too_many_requests", wait);
      // The body is read here, before the unit of work opens: the unit of work holds the partition's write lock, which
      // every organisation write waits for, so it must never wait for a caller to finish sending.
      if (c.req.method !== "GET" && c.req.method !== "HEAD") {
        const text = await boundedBody(c.req.raw);
        if (text === null) throw new Refused(413, "payload_too_large");
        bodies.set(c, text);
      }
      await personal(tenantId, { subject: identity.subject, sessionId: sessionId ?? null }, async state => {
        const session = opening ? null : checkPersonalSession(state, { sessionId, githubToken: authorization.startsWith("Bearer gho_") });
        if (session) throw new Refused(session.status, session.body.error);
        const expected = c.req.query(EXPECTED_WORKSPACE), visitor = c.req.query(EXPECTED_VISITOR);
        if ((expected !== undefined && expected !== state.workspace?.id) || (visitor !== undefined && visitor !== visitorMark(state))) throw new Refused(409, "workspace_changed");
        states.set(c, state);
        await next();
        // Hono turns a thrown handler error into a response. Propagate it so the transaction rolls back.
        if (c.error) throw c.error;
        if (c.res.status >= 400) throw new Rollback();
      }, { signal: c.req.raw.signal });
    } catch (error) {
      if (error instanceof Rollback) {
        // No route under the prefix matched: the same body as an unknown record.
        if (c.res.status === 404 && !(c.res.headers.get("content-type") ?? "").includes("json")) refuse(404, "not_found");
      } else if (error instanceof Refused) refuse(error.status, error.code);
      else if (error instanceof AccessError) {
        refuse(error.status, error.message);
        if (error.retryAfterSeconds) c.header("Retry-After", String(error.retryAfterSeconds));
      }
      // The sign-in already opened a session (personal or organisation); the database refused the second. Nothing was stored.
      else if ((error as Error)?.message === "personal_sign_in_already_used") refuse(409, "sign_in_already_used");
      // The store refused or failed, for example the audit event could not be written. Nothing was saved, and the
      // answer says so in place of the handler's. It is not "no store on this deployment": the next request may work.
      else if ((PERSONAL_STORE_ERRORS as readonly string[]).includes((error as Error)?.message) || /^[0-9A-Z]{5}$/.test((error as { code?: string })?.code ?? ""))
        refuse(503, "personal_store_failed");
      else throw error;
    } finally {
      states.delete(c);
      bodies.delete(c);
      c.header("Cache-Control", "private, no-store");
    }
  };
  // "/v1/personal/*" also matches the bare prefix.
  app.use(`${PERSONAL_PREFIX}/*`, guard);

  /** The body the guard read, as JSON; undefined when it is not JSON, which every handler refuses as an invalid request. */
  const body = (c: Context<AppEnv>): unknown => { try { return JSON.parse(bodies.get(c) ?? ""); } catch { return undefined; } };
  const write = (c: Context<AppEnv>) => ({ idempotencyKey: c.req.header("idempotency-key"), body: body(c) });

  app.get(`${PERSONAL_PREFIX}/workspace`, c => { const answer = readWorkspace(stateOf(c)); return c.json(answer.body, answer.status); });
  app.post(`${PERSONAL_PREFIX}/workspace`, c => send(c, createWorkspace(stateOf(c), write(c))));
  app.post(`${PERSONAL_PREFIX}/runs`, c => send(c, saveRun(stateOf(c), write(c))));
  app.get(`${PERSONAL_PREFIX}/runs`, c => send(c, listRuns(stateOf(c))));
  app.get(`${PERSONAL_PREFIX}/runs/:runId`, c => send(c, readRun(stateOf(c), c.req.param("runId"))));
  app.get(`${PERSONAL_PREFIX}/runs/:runId/versions/:version`, c => send(c, readRunVersion(stateOf(c), c.req.param("runId"), c.req.param("version"))));
  // Sign-in for a person without a membership (sessions.ts). Both run below the guard, like every route above.
  app.post(PERSONAL_SESSIONS_PATH, c => { const answer = openPersonalSession(stateOf(c), { authorization: c.req.header("authorization") ?? "" }); return c.json(answer.body, answer.status); });
  app.post(PERSONAL_SESSION_REVOCATION_PATH, c => { const answer = revokePersonalSession(stateOf(c), { sessionId: c.req.header(SESSION_HEADER), body: body(c) }); return c.json(answer.body, answer.status); });

  // Stored private report drafts and erasing a run (reports.ts). All run below the guard, like every route above. Owner's
  // answers 4, 5 and 7 of 25 Dec 2026, which counsel has not reviewed: "Only you" only, figures erased with ids and digests kept.
  const answered = <T>(c: Context<AppEnv>, answer: ReportAnswer<T>) => c.json(answer.body as object, answer.status);
  app.post(`${PERSONAL_PREFIX}/reports`, c => answered(c, createReport(stateOf(c), write(c))));
  app.get(`${PERSONAL_PREFIX}/reports`, c => answered(c, listReports(stateOf(c))));
  app.get(`${PERSONAL_PREFIX}/reports/:reportId`, c => answered(c, readReport(stateOf(c), c.req.param("reportId"))));
  app.post(`${PERSONAL_PREFIX}/reports/:reportId/versions`, c => answered(c, saveReportVersion(stateOf(c), c.req.param("reportId"), write(c))));
  app.post(`${PERSONAL_PREFIX}/reports/:reportId/versions/:version/self-check`, c =>
    answered(c, selfCheckReport(stateOf(c), c.req.param("reportId"), c.req.param("version"), { body: body(c) })));
  app.get(`${PERSONAL_PREFIX}/reports/:reportId/versions/:version/export`, c => {
    const answer = exportReport(stateOf(c), c.req.param("reportId"), c.req.param("version"), { audience: c.req.query("audience") });
    if (!("file" in answer)) return answered(c, answer);
    // The digest is of exactly the bytes sent, so the owner can check the file they keep.
    return c.body(answer.file.text, 200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${answer.file.name}"`,
      "X-Content-SHA256": answer.file.sha256, ETag: `"sha256-${answer.file.sha256}"`, "X-Content-Type-Options": "nosniff" });
  });
  app.get(`${PERSONAL_PREFIX}/activity`, c => answered(c, listActivity(stateOf(c))));
  app.post(`${PERSONAL_PREFIX}/runs/:runId/erasure`, c => answered(c, eraseRun(stateOf(c), c.req.param("runId"), { body: body(c) })));
}
