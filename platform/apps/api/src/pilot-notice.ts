// The synthetic-data notice of the staging deployment (#1293). Until the gate review (#1287) records "go", a pilot user
// may enter synthetic, fictional or public-source data only. Staging therefore refuses to start a run until the caller's
// session (#1273) has accepted the notice. The web app prints the text; this module keeps the record and the refusal.
import type { Hono, HonoRequest } from "hono";
import { z } from "zod";
import type { MemoryStore } from "@gefi/db";
import { AccessError } from "./authorization.js";
import { SESSION_HEADER, acknowledgeSessionNotice } from "./browser-sessions.js";
import type { AppEnv } from "./index.js";

/** Must equal `PILOT_NOTICE.version` in `apps/web/src/lib/pilot-notice.ts`; a test compares them. */
export const PILOT_NOTICE_VERSION = "pilot-notice-1";

/**
 * Whether a request starts a calculation, a replay or another run. The rule is by the route's own noun, so a later
 * route that creates a run under one of these names is refused without a change here.
 */
export function createsRun(method: string, path: string): boolean {
  return method === "POST" && (/\/(?:runs|cash-runs|replays|resumptions|calculations|validations|attempts|rounds|aggregate|backtests\/(?:previews|comparisons))$/.test(path) || path.startsWith("/v1/ai/tools/"));
}

const current = (store: MemoryStore, request: HonoRequest) => store.browserSessions.find(row => row.id === request.header(SESSION_HEADER) && !row.revokedAt);

/** Staging only. Runs after the session check, before any handler, so a refused request writes nothing. */
export function requirePilotNotice(store: MemoryStore, request: HonoRequest): void {
  if (createsRun(request.method, request.path) && current(store, request)?.noticeVersion !== PILOT_NOTICE_VERSION) {
    throw new AccessError(403, "pilot_notice_not_acknowledged");
  }
}

const Acknowledgement = z.object({ noticeVersion: z.string().min(1).max(64) }).strict();

export function registerPilotNoticeRoutes(app: Hono<AppEnv>, required: boolean) {
  const view = (session: MemoryStore["browserSessions"][number]) => ({ expiresAt: session.expiresAt.toISOString(), notice: { required, version: PILOT_NOTICE_VERSION,
    acknowledgedVersion: session.noticeVersion, acknowledgedAt: session.noticeAcknowledgedAt?.toISOString() ?? null } });

  app.get("/v1/browser-sessions/current", (c) => {
    c.header("Cache-Control", "private, no-store");
    const session = current(c.get("store"), c.req);
    return session ? c.json(view(session)) : c.json({ error: "session_required" }, 400);
  });

  app.post("/v1/browser-sessions/current/acknowledgements", async (c) => {
    const store = c.get("store"), session = current(store, c.req);
    if (!session) return c.json({ error: "session_required" }, 400);
    const body = Acknowledgement.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_acknowledgement_request" }, 400);
    // The caller names the text it showed. An older page must not accept a text its reader never saw.
    if (body.data.noticeVersion !== PILOT_NOTICE_VERSION) return c.json({ error: "pilot_notice_version_changed" }, 409);
    // The record is final per session, so a session that accepted an earlier text has to sign in again.
    if (session.noticeVersion !== null && session.noticeVersion !== PILOT_NOTICE_VERSION) return c.json({ error: "pilot_notice_sign_in_again" }, 409);
    const first = session.noticeVersion === null;
    acknowledgeSessionNotice(store, session.id, PILOT_NOTICE_VERSION);
    return c.json(view(session), first ? 201 : 200);
  });
}
