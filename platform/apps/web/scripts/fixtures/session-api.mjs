// A fake owner API for the web session tests (#1273): the three session routes and the per-request session check, with
// the codes `apps/api/src/browser-sessions.ts` returns. packages/db/tests/browser-sessions.test.ts tests the real ones.
// With options it also plays the two personal session routes (#1256, `apps/api/src/personal/sessions.ts`), whose real
// answers packages/db/tests/personal-workspace.test.ts proves. Without options every caller is a member, as before.
import { randomUUID } from "node:crypto";

/**
 * @param {object} [options]
 * @param {(subject: string) => boolean} [options.member] who has a membership; everyone by default
 * @param {boolean} [options.personal] whether the deployment offers personal workspaces; not by default
 * @param {(subject: string) => boolean} [options.room] whether the enrolment cap still has room for this person
 */
export function sessionApi({ member = () => true, personal = false, room = () => true } = {}) {
  const sessions = new Map();
  const digests = new Set();
  const refuse = (status, error) => Response.json({ error }, { status });
  const open = (claims, kind) => {
    if (digests.has(claims.nonce)) return refuse(409, "sign_in_already_used");
    digests.add(claims.nonce);
    const id = randomUUID();
    sessions.set(id, { sub: claims.sub, revoked: null, kind });
    return Response.json({ id, expiresAt: new Date(Math.min(Date.now() + 3600_000, claims.exp * 1000)).toISOString() }, { status: 201 });
  };
  /** Answers a session route or refusal; undefined when the request may go on to another route. */
  function handle(url, options) {
    const { pathname } = new URL(url);
    const token = options.headers.get("authorization")?.slice("Bearer ".length);
    if (!token) return refuse(401, "unauthorized");
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
    const id = options.headers.get("x-gefi-session");
    if (pathname === "/v1/browser-sessions") return member(claims.sub) ? open(claims, "organization") : refuse(403, "membership_required");
    if (pathname === "/v1/personal/sessions" && id === null) {
      // Where personal workspaces are not offered, the session rule of every route answers first.
      if (!personal) return refuse(401, "session_required");
      return room(claims.sub) ? open(claims, "personal") : refuse(403, "workspace_limit_reached");
    }
    if (id === null) return refuse(401, "session_required");
    if (pathname.startsWith("/v1/personal/")) {
      if (!personal) return refuse(403, "personal_workspace_not_offered");
      const session = sessions.get(id);
      if (!session || session.revoked || session.sub !== claims.sub) return refuse(401, "session_revoked");
      if (pathname !== "/v1/personal/sessions/current/revocations") return;
      if (session.kind !== "personal") return refuse(400, "personal_session_required");
      session.revoked = JSON.parse(options.body).reason === "replaced" ? "replaced" : "signed_out";
      return Response.json({ revoked: 1 });
    }
    const session = sessions.get(id);
    // A personal session is no organisation session: the organisation routes do not know it.
    if (!session || session.revoked || session.sub !== claims.sub || session.kind === "personal") return refuse(401, "session_revoked");
    if (pathname === "/v1/browser-sessions/current/revocations") {
      session.revoked = JSON.parse(options.body).reason;
      return Response.json({ revoked: 1 });
    }
  }
  return { sessions, handle };
}
