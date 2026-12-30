// #1273: server-side browser sessions through the real API and PostgreSQL. Synthetic identities; the verifier is a
// stand-in for the private binding, which has already checked the token's signature when the API reads its claims.
//   TEST_BROWSER_SESSION_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { acknowledgeSessionNotice, revokeUserSessions } from "../../../apps/api/src/browser-sessions";
import { createApp } from "../../../apps/api/src/index";
import { PILOT_NOTICE_VERSION, createsRun } from "../../../apps/api/src/pilot-notice";
import { postgresRepository } from "../src/repository";

const url = process.env.TEST_BROWSER_SESSION_DATABASE_URL;
const restoreUrl = process.env.RESTORE_BROWSER_SESSION_DATABASE_URL;
const ORG = "12730000-0000-4000-8000-00000000000a", OTHER = "12730000-0000-4000-8000-00000000000b";
const user = (n: number) => `12730000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const OWNER = 1, ANALYST = 2, MEMBER = 3, DISABLED = 4, OUTSIDER = 5;

const token = (n: number, claims: Record<string, unknown> = {}) => ["e30", Buffer.from(JSON.stringify({
  sub: String(n), nonce: randomUUID(), exp: Math.floor(Date.now() / 1000) + 3600, ...claims })).toString("base64url"), "sig"].join(".");
const security = {
  mode: "authenticated" as const, identityEnvironment: "dev", audience: "canonical:test",
  verifyIdentity: async (request: Request) => {
    const bearer = request.headers.get("authorization")!.slice(7), now = Math.floor(Date.now() / 1000);
    const github = bearer.startsWith("gho_");
    return { active: true, credential_type: "user", claims: { iss: github ? "https://github.com" : "https://accounts.google.com",
      sub: github ? `github|${bearer.slice(4)}` : `google|${JSON.parse(Buffer.from(bearer.split(".")[1]!, "base64url").toString()).sub}`,
      aud: "canonical:test", iat: now - 1, exp: now + 60 } };
  },
};

let sql: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, app: ReturnType<typeof createApp>;
async function call(method: string, path: string, bearer: string, session?: string, body?: unknown) {
  const response = await app.request(path, { method, headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json",
    ...(session === undefined ? {} : { "x-gefi-session": session }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
const me = (bearer: string, session?: string) => call("GET", "/v1/auth/me", bearer, session);
async function open(n: number, claims?: Record<string, unknown>) {
  const bearer = token(n, claims);
  const created = await call("POST", "/v1/browser-sessions", bearer);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.id as string;
  expect((await me(bearer, id)).status).toBe(200);
  return { bearer, id, expiresAt: Date.parse(created.body.expiresAt as string) };
}
const REVOKED = { status: 401, body: { error: "session_revoked" } };
const row = async (id: string) => (await sql`select * from browser_sessions where id = ${id}`)[0]!;
const audited = async (id: string) => (await sql`select kind, payload->>'reason' as reason, actor_id from audit_events where subject_id = ${id} order by created_at, kind`)
  .map(event => [event.kind, event.reason, event.actor_id]);

describe.skipIf(!url || !!restoreUrl)("browser sessions against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => {} });
    await sql.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values(${ORG},'A','a'),(${OTHER},'B','b')`;
    for (const n of [OWNER, ANALYST, MEMBER, DISABLED, OUTSIDER])
      await sql`insert into users(id,email,display_name,identity_subject) values(${user(n)},${`u${n}@example.test`},'Synthetic',${`google|${n}`})`;
    await sql`insert into users(id,email,display_name,identity_subject) values(${user(9)},'cli@example.test','Synthetic','github|9')`;
    await sql`insert into memberships(organization_id,user_id,role) values(${ORG},${user(OWNER)},'owner'),(${ORG},${user(ANALYST)},'analyst'),
      (${ORG},${user(MEMBER)},'analyst'),(${ORG},${user(DISABLED)},'viewer'),(${OTHER},${user(OUTSIDER)},'owner'),(${ORG},${user(9)},'analyst')`;
    repo = postgresRepository(url!);
    app = createApp(repo, ORG, security);
  });
  afterAll(async () => { await repo?.close(); await sql?.end(); });

  it("refuses an identity token without a session id on every route but the two that come before a session", async () => {
    // Hono lists a route once for each of its handlers, so a route with a size limit appears twice. One request for each is enough.
    const routes = [...new Map((app as unknown as { routes: { method: string; path: string }[] }).routes
      .filter(route => route.method !== "ALL" && route.path.startsWith("/v1/") && route.path !== "/v1/billing/webhook").map(route => [`${route.method} ${route.path}`, route])).values()];
    expect(routes.length).toBeGreaterThan(50);
    for (const { method, path } of routes) {
      if (path === "/v1/browser-sessions") continue;
      // #1276: its caller is not a member yet, so they cannot have a session. It answers nothing without an invitation.
      if (path === "/v1/invitations/acceptances") {
        expect(await call(method, path, token(OWNER), undefined, { token: "A".repeat(43) })).toEqual({ status: 404, body: { error: "not_found" } });
        continue;
      }
      const concrete = path.replace(/\/:view\?$/, "").replace(/\/:datasetId\?$/, "").replace(/:[A-Za-z]+/g, () => randomUUID());
      expect(await call(method, concrete, token(OWNER), undefined, method === "GET" ? undefined : {}), `${method} ${path}`)
        .toEqual({ status: 401, body: { error: "session_required" } });
    }
    // Command-line GitHub callers have no browser session and keep their access.
    expect((await me("gho_9")).status).toBe(200);
    expect(await call("POST", "/v1/browser-sessions", "gho_9")).toEqual({ status: 400, body: { error: "identity_token_required" } });
  }, 30_000); // It grows with the number of routes.

  it("opens a session of at most an hour that never outlives the token, and stores no bearer", async () => {
    const long = await open(ANALYST, { exp: Math.floor(Date.now() / 1000) + 7200 });
    expect(long.expiresAt).toBeLessThanOrEqual(Date.now() + 3600_000);
    const exp = Math.floor(Date.now() / 1000) + 90;
    expect((await open(ANALYST, { exp })).expiresAt).toBe(exp * 1000);
    const nonce = randomUUID(), { id, bearer } = await open(ANALYST, { nonce });
    const stored = await row(id);
    expect(stored).toMatchObject({ organization_id: ORG, user_id: user(ANALYST), identity_subject: `google|${ANALYST}`, revoked_at: null,
      sign_in_digest: createHash("sha256").update(nonce).digest("hex") });
    expect(JSON.stringify(stored)).not.toContain(bearer.split(".")[1]);
    expect(await audited(id)).toEqual([["browser_session.created", null, user(ANALYST)]]);
  });

  it("opens one session per sign-in, also after that session has expired or been revoked", async () => {
    const { bearer, id } = await open(ANALYST);
    expect(await call("POST", "/v1/browser-sessions", bearer)).toEqual({ status: 409, body: { error: "sign_in_already_used" } });
    await call("POST", "/v1/browser-sessions/current/revocations", bearer, id);
    expect((await call("POST", "/v1/browser-sessions", bearer)).status).toBe(409);
    const nonce = randomUUID();
    await sql`insert into browser_sessions(id,organization_id,user_id,identity_subject,sign_in_digest,created_at,expires_at) values
      (${randomUUID()},${ORG},${user(ANALYST)},${`google|${ANALYST}`},${createHash("sha256").update(nonce).digest("hex")},now() - interval '2 hours',now() - interval '1 hour')`;
    expect((await call("POST", "/v1/browser-sessions", token(ANALYST, { nonce }))).status).toBe(409);
  });

  it("refuses an unknown, malformed, expired, other-organisation or other-user session id", async () => {
    const mine = await open(ANALYST), theirs = await open(MEMBER);
    const [expired, foreign] = [randomUUID(), randomUUID()];
    await sql`insert into browser_sessions(id,organization_id,user_id,identity_subject,sign_in_digest,created_at,expires_at) values
      (${expired},${ORG},${user(ANALYST)},${`google|${ANALYST}`},${"1".repeat(64)},now() - interval '61 minutes',now() - interval '1 minute'),
      (${foreign},${OTHER},${user(ANALYST)},${`google|${ANALYST}`},${"2".repeat(64)},now(),now() + interval '30 minutes')`;
    for (const id of [randomUUID(), "not-an-id", "", expired, foreign, theirs.id]) expect(await me(mine.bearer, id), id).toEqual(REVOKED);
    expect(await me(token(MEMBER), mine.id)).toEqual(REVOKED);
    expect((await me(mine.bearer, mine.id)).status).toBe(200);
  });

  it("sign-out ends that session only, for every copy of it", async () => {
    const a = await open(ANALYST), b = await open(ANALYST);
    expect(await call("POST", "/v1/browser-sessions/current/revocations", a.bearer, a.id, {})).toEqual({ status: 200, body: { revoked: 1 } });
    expect(await me(a.bearer, a.id)).toEqual(REVOKED);
    expect((await me(b.bearer, b.id)).status).toBe(200);
    expect(await row(a.id)).toMatchObject({ revoked_reason: "signed_out", revoked_by: user(ANALYST) });
    expect(await audited(a.id)).toEqual([["browser_session.created", null, user(ANALYST)], ["browser_session.revoked", "signed_out", user(ANALYST)]]);
    await call("POST", "/v1/browser-sessions/current/revocations", b.bearer, b.id, { reason: "replaced" });
    expect((await row(b.id)).revoked_reason).toBe("replaced");
  });

  it("an owner ends another member's sessions; other roles and unknown users are refused", async () => {
    const owner = await open(OWNER), first = await open(MEMBER), second = await open(MEMBER), analyst = await open(ANALYST);
    const path = `/v1/users/${user(MEMBER)}/browser-sessions/revocations`;
    expect(await call("POST", path, analyst.bearer, analyst.id)).toEqual({ status: 403, body: { error: "permission_denied" } });
    expect((await me(first.bearer, first.id)).status).toBe(200);
    expect((await call("POST", `/v1/users/${user(OUTSIDER)}/browser-sessions/revocations`, owner.bearer, owner.id)).status).toBe(404);
    const ended = await call("POST", path, owner.bearer, owner.id);
    expect(ended.status).toBe(200);
    expect(ended.body.revoked).toBeGreaterThanOrEqual(2);
    for (const session of [first, second]) expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    expect((await audited(first.id)).at(-1)).toEqual(["browser_session.revoked", "administrator", user(OWNER)]);
    expect((await me(owner.bearer, owner.id)).status).toBe(200);
  });

  it("an administrator ends a member's sessions but not an owner's; an owner ends another owner's", async () => {
    const role = (n: number, value: string) => sql`update memberships set role = ${value} where organization_id = ${ORG} and user_id = ${user(n)}`;
    const path = (n: number) => `/v1/users/${user(n)}/browser-sessions/revocations`;
    await role(ANALYST, "admin");
    try {
      const owner = await open(OWNER), admin = await open(ANALYST), member = await open(MEMBER);
      expect(await call("POST", path(OWNER), admin.bearer, admin.id)).toEqual({ status: 403, body: { error: "role_exceeds_actor" } });
      expect((await me(owner.bearer, owner.id)).status).toBe(200);
      expect((await audited(owner.id)).map(event => event[0])).toEqual(["browser_session.created"]);
      expect((await call("POST", path(MEMBER), admin.bearer, admin.id)).status).toBe(200);
      expect(await me(member.bearer, member.id)).toEqual(REVOKED);
      await role(ANALYST, "owner");
      expect((await call("POST", path(OWNER), admin.bearer, admin.id)).status).toBe(200);
      expect(await me(owner.bearer, owner.id)).toEqual(REVOKED);
    } finally { await role(ANALYST, "analyst"); }
  });

  it("removing a membership ends its sessions for good; without a session the answer stays membership_required", async () => {
    const session = await open(MEMBER);
    await sql`delete from memberships where organization_id = ${ORG} and user_id = ${user(MEMBER)}`;
    expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    expect(await row(session.id)).toMatchObject({ revoked_reason: "membership_removed" });
    expect(await call("POST", "/v1/browser-sessions", token(MEMBER))).toEqual({ status: 403, body: { error: "membership_required" } });
    expect(await me("gho_77")).toEqual({ status: 403, body: { error: "membership_required" } });
    await sql`insert into memberships(organization_id,user_id,role) values(${ORG},${user(MEMBER)},'analyst')`;
    expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    expect((await open(MEMBER)).id).not.toBe(session.id);
  });

  it("disabling a user ends their sessions for good", async () => {
    const session = await open(DISABLED);
    await sql`update users set disabled_at = now() where id = ${user(DISABLED)}`;
    expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    await sql`update users set disabled_at = null where id = ${user(DISABLED)}`;
    expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    expect((await row(session.id)).revoked_reason).toBe("user_disabled");
  });

  it("refuses a session whose user is no longer linked to that identity", async () => {
    const session = await open(DISABLED);
    await sql`update users set identity_subject = null where id = ${user(DISABLED)}`;
    expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    await sql`update users set identity_subject = ${`google|${DISABLED}`} where id = ${user(DISABLED)}`;
  });

  it("exports revocation for the membership transaction (#1276) and a set-once notice acknowledgement (#1293)", async () => {
    const session = await open(MEMBER);
    await repo.transaction(ORG, async store => acknowledgeSessionNotice(store, session.id, "notice-1"));
    await repo.transaction(ORG, async store => acknowledgeSessionNotice(store, session.id, "notice-2"));
    expect(await row(session.id)).toMatchObject({ notice_version: "notice-1", notice_acknowledged_at: expect.anything() });
    const target = { organizationId: ORG, userId: user(MEMBER) };
    expect(await repo.transaction(ORG, async store => revokeUserSessions(store, target, "membership_removed", user(OWNER)))).toBeGreaterThan(0);
    expect(await repo.transaction(ORG, async store => revokeUserSessions(store, target, "membership_removed", user(OWNER)))).toBe(0);
    expect(await me(session.bearer, session.id)).toEqual(REVOKED);
    expect((await audited(session.id)).at(-1)).toEqual(["browser_session.revoked", "membership_removed", user(OWNER)]);
    await expect(repo.transaction(ORG, async store => acknowledgeSessionNotice(store, session.id, "late"))).rejects.toThrow("session_revoked");
  });

  describe("in staging (#1293)", () => {
    const accept = (session: { bearer: string; id: string }, noticeVersion = PILOT_NOTICE_VERSION) =>
      call("POST", "/v1/browser-sessions/current/acknowledgements", session.bearer, session.id, { noticeVersion });
    const NOT_ACKNOWLEDGED = { status: 403, body: { error: "pilot_notice_not_acknowledged" } };
    let other: typeof app;
    beforeAll(() => {
      other = app;
      app = createApp(repo, ORG, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, "staging");
    });
    afterAll(() => { app = other; });
    // My workspace (#1256) opens no organisation session. This deployment does not offer it, so its save is refused before
    // the notice is asked about. Where it is offered, each save must carry the notice (apps/api/src/personal/workspace.test.ts).
    const refusal = (route: string) => route === "POST /v1/personal/runs" ? { status: 403, body: { error: "personal_workspace_not_offered" } } : NOT_ACKNOWLEDGED;
    const runs = () => (app as unknown as { routes: { method: string; path: string }[] }).routes.filter(route => route.method !== "ALL" && createsRun(route.method, route.path))
      .map(route => `${route.method} ${route.path}`);
    // A refused tool call leaves its usual rejection record; nothing else may appear.
    const written = async () => (await sql`select (select count(*) from calculations) + (select count(*) from domain_run_attempts) + (select count(*) from domain_cash_runs)
      + (select count(*) from audit_events where kind not like 'browser_session.%' and kind <> 'ai.request.rejected') as n`)[0]!.n;

    it("refuses every run-creating route until this session accepts the notice, and writes nothing", async () => {
      expect(runs()).toEqual(expect.arrayContaining(["POST /v1/models/:modelId/calculations", "POST /v1/models/:modelId/validations", "POST /v1/financial/cash-runs",
        "POST /v1/ai/tools/project_cash", "POST /v1/financial/cash-runs/:id/replays", "POST /v1/projects/:projectId/model-registry/:versionId/runs",
        "POST /v1/generative/attempts", "POST /v1/federation/rounds", "POST /v1/federation/rounds/:roundId/aggregate",
        "POST /v1/projects/:projectId/backtests/previews", "POST /v1/projects/:projectId/backtests/comparisons"]));
      const session = await open(OWNER), before = await written();
      for (const route of runs()) {
        const [method, path] = route.split(" ") as [string, string];
        expect(await call(method, path.replace(/:[a-zA-Z]+/g, "x"), session.bearer, session.id, {}), route).toEqual(refusal(route));
      }
      expect(await written()).toBe(before);
      // Reading stays open, and one session's acknowledgement does not cover another session of the same user.
      expect((await call("GET", "/v1/models", session.bearer, session.id)).status).toBe(200);
      const second = await open(OWNER);
      expect((await accept(second)).status).toBe(201);
      expect(await call("POST", "/v1/financial/cash-runs", session.bearer, session.id, {})).toEqual(NOT_ACKNOWLEDGED);
      for (const route of runs()) {
        const [method, path] = route.split(" ") as [string, string];
        expect((await call(method, path.replace(/:[a-zA-Z]+/g, "x"), second.bearer, second.id, {})).body.error, route).not.toBe("pilot_notice_not_acknowledged");
      }
    });

    it("refuses a direct token without a session, whoever holds it", async () => {
      expect(await call("POST", "/v1/financial/cash-runs", "gho_9", undefined, {})).toEqual(NOT_ACKNOWLEDGED);
      expect((await call("POST", "/v1/browser-sessions/current/acknowledgements", "gho_9", undefined, { noticeVersion: PILOT_NOTICE_VERSION })).body.error).toBe("session_required");
      expect(await call("POST", "/v1/financial/cash-runs", token(OWNER), undefined, {})).toEqual({ status: 401, body: { error: "session_required" } });
    });

    it("records the accepted version once, with one audit event, and shows it to the session's own holder", async () => {
      const session = await open(ANALYST), notice = { required: true, version: PILOT_NOTICE_VERSION };
      const read = () => call("GET", "/v1/browser-sessions/current", session.bearer, session.id);
      expect(await read()).toMatchObject({ status: 200, body: { notice: { ...notice, acknowledgedVersion: null, acknowledgedAt: null } } });
      expect(await accept(session, "pilot-notice-0")).toEqual({ status: 409, body: { error: "pilot_notice_version_changed" } });
      expect((await call("POST", "/v1/browser-sessions/current/acknowledgements", session.bearer, session.id, { noticeVersion: PILOT_NOTICE_VERSION, extra: 1 })).status).toBe(400);
      expect((await row(session.id)).notice_version).toBeNull();
      const first = await accept(session), again = await accept(session);
      expect([first.status, again.status, again.body]).toEqual([201, 200, first.body]);
      expect((await read()).body).toEqual(first.body);
      expect((await audited(session.id)).map(event => event[0])).toEqual(["browser_session.created", "browser_session.notice_acknowledged"]);
    });

    it("asks for a new sign-in when the session accepted an earlier text", async () => {
      const session = await open(ANALYST);
      await repo.transaction(ORG, async store => acknowledgeSessionNotice(store, session.id, "pilot-notice-0"));
      expect(await accept(session)).toEqual({ status: 409, body: { error: "pilot_notice_sign_in_again" } });
      expect(await call("POST", "/v1/financial/cash-runs", session.bearer, session.id, {})).toEqual(NOT_ACKNOWLEDGED);
    });

    it("leaves other modes as they were", async () => {
      const staging = app; app = other;
      try {
        const session = await open(ANALYST);
        expect((await call("POST", "/v1/financial/cash-runs", session.bearer, session.id, {})).body.error).not.toBe("pilot_notice_not_acknowledged");
        expect((await call("GET", "/v1/browser-sessions/current", session.bearer, session.id)).body).toMatchObject({ notice: { required: false } });
      } finally { app = staging; }
    });
  });

  it("the database refuses a longer lifetime, an undone revocation, a moved identity, a second notice and deletion", async () => {
    const { id } = await open(ANALYST);
    const refused = (work: Promise<unknown>, message: string) => expect(work).rejects.toThrow(message);
    await refused(sql`update browser_sessions set expires_at = expires_at + interval '1 second' where id = ${id}`, "identity is immutable");
    await refused(sql`update browser_sessions set user_id = ${user(OWNER)} where id = ${id}`, "identity is immutable");
    await refused(sql`update browser_sessions set revoked_at = now() where id = ${id}`, "browser_sessions_revocation");
    await sql`update browser_sessions set revoked_at = now(), revoked_reason = 'administrator', notice_version = 'n', notice_acknowledged_at = now() where id = ${id}`;
    await refused(sql`update browser_sessions set revoked_at = null, revoked_reason = null where id = ${id}`, "revocation is final");
    await refused(sql`update browser_sessions set notice_version = 'm' where id = ${id}`, "notice is final");
    await refused(sql`delete from browser_sessions where id = ${id}`, "not deleted");
    await refused(sql`insert into browser_sessions(id,organization_id,user_id,identity_subject,sign_in_digest,created_at,expires_at) values
      (${randomUUID()},${ORG},${user(ANALYST)},'google|2',${"3".repeat(64)},now(),now() + interval '3601 seconds')`, "browser_sessions_lifetime");
  });

  it("leaves one open and one revoked session for the restore phase", async () => {
    for (const [nonce, revoke] of [["restore-open", false], ["restore-revoked", true]] as const) {
      const { bearer, id } = await open(ANALYST, { nonce });
      if (revoke) await call("POST", "/v1/browser-sessions/current/revocations", bearer, id, {});
    }
  });
});

describe.skipIf(!restoreUrl)("browser sessions after pg_restore", () => {
  beforeAll(() => {
    sql = postgres(restoreUrl!, { max: 1, onnotice: () => {} });
    repo = postgresRepository(restoreUrl!);
    app = createApp(repo, ORG, security);
  });
  afterAll(async () => { await repo?.close(); await sql?.end(); });
  const restored = async (nonce: string) => (await sql`select * from browser_sessions where sign_in_digest = ${createHash("sha256").update(nonce).digest("hex")}`)[0]!;

  it("keeps an open session open, a revoked one revoked and the sign-in used", async () => {
    expect((await me(token(ANALYST), (await restored("restore-open")).id)).status).toBe(200);
    expect(await me(token(ANALYST), (await restored("restore-revoked")).id)).toEqual(REVOKED);
    expect((await call("POST", "/v1/browser-sessions", token(ANALYST, { nonce: "restore-revoked" }))).status).toBe(409);
  });

  it("keeps the guard, the forced policy and revocation on membership removal", async () => {
    const { id } = await restored("restore-open");
    await expect(sql`delete from browser_sessions where id = ${id}`).rejects.toThrow("not deleted");
    expect((await sql`select relforcerowsecurity as forced from pg_class where relname = 'browser_sessions'`)[0]!.forced).toBe(true);
    await sql`delete from memberships where organization_id = ${ORG} and user_id = ${user(ANALYST)}`;
    expect(await me(token(ANALYST), id)).toEqual(REVOKED);
  });
});
