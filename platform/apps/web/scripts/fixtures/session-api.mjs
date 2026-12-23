// A fake owner API for the web session tests (#1273): the three session routes and the per-request session check, with
// the codes `apps/api/src/browser-sessions.ts` returns. packages/db/tests/browser-sessions.test.ts tests the real ones.
import { randomUUID } from "node:crypto";

export function sessionApi() {
  const sessions = new Map();
  const digests = new Set();
  /** Answers a session route or refusal; undefined when the request may go on to another route. */
  function handle(url, options) {
    const { pathname } = new URL(url);
    const token = options.headers.get("authorization")?.slice("Bearer ".length);
    if (!token) return Response.json({ error: "unauthorized" }, { status: 401 });
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
    if (pathname === "/v1/browser-sessions") {
      if (digests.has(claims.nonce)) return Response.json({ error: "sign_in_already_used" }, { status: 409 });
      digests.add(claims.nonce);
      const id = randomUUID();
      sessions.set(id, { sub: claims.sub, revoked: null });
      return Response.json({ id, expiresAt: new Date(Math.min(Date.now() + 3600_000, claims.exp * 1000)).toISOString() }, { status: 201 });
    }
    const id = options.headers.get("x-gefi-session");
    if (id === null) return Response.json({ error: "session_required" }, { status: 401 });
    const session = sessions.get(id);
    if (!session || session.revoked || session.sub !== claims.sub) return Response.json({ error: "session_revoked" }, { status: 401 });
    if (pathname === "/v1/browser-sessions/current/revocations") {
      session.revoked = JSON.parse(options.body).reason;
      return Response.json({ revoked: 1 });
    }
  }
  return { sessions, handle };
}
