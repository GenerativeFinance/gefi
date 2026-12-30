// #1517: what a change of one person's access ends, shown first and then done, over HTTP on PostgreSQL with real reports and runs.
// It runs through the application role without BYPASSRLS. Synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approvedRun, id, INTERNAL, openApp, ORG, OTHER, PROJECT, provision, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_ACCESS_CHANGE_DATABASE_URL, reports = `/v1/projects/${PROJECT}/reports`, figures = ["opening", "receipts", "payments", "closing", "lowest"];
const refused = (status: number, error: string) => ({ status, body: { error } });

describe.skipIf(!url)("changing one person's access on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, call: Call, elsewhere: Call, run: Awaited<ReturnType<typeof approvedRun>>;
  let released: string, waiting: string, copyId: string, scheduleId: string;
  const trial = (person: Person, change: object, api = call) => api(person, "POST", "/v1/access-changes/trials", change);
  const change = (person: Person, what: object, planSha256: string, key?: string) => call(person, "POST", "/v1/access-changes", { change: what, planSha256 }, key);
  const request = () => ({ audience: "board", runId: run.runId, cashReviewId: run.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" });
  /** Everything a trial must leave as it was. */
  const stored = async () => (await admin`select (select md5(string_agg(m::text, '|' order by id)) from memberships m) as members, (select md5(string_agg(g::text, '|' order by id)) from domain_project_grants g) as grants,
    (select md5(coalesce(string_agg(s::text, '|' order by id), '')) from browser_sessions s) as sessions, (select count(*)::int from audit_events) as events, (select count(*)::int from domain_access_change_receipts) as receipts`)[0];

  beforeAll(async () => {
    if (!url) return;
    admin = postgres(url, { max: 2, onnotice: () => {} });
    const setup = postgres(url, { max: 1, onnotice: () => {} });
    await migrate(drizzle(setup), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setup.end();
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url);
    const opened = await openApp(repository);
    call = opened.call; elsewhere = (await openApp(repository, { tenant: OTHER })).call;
    await provision(admin, repository, opened.producer);
    await admin`update memberships set role = 'admin' where user_id = ${id("audit")}`;
    run = await approvedRun(call, "base", "change-base");
    const made = (await call("finance", "POST", reports, request())).body; released = made.reportId;
    for (const person of ["chair", "risk"] as const) expect((await call(person, "POST", `${reports}/${released}/decisions`, { kind: "decide", subjectDigest: made.subjectDigest, decision: "approve", rationale: "Agrees", conditions: [] })).status).toBe(200);
    const copy = (await call("finance", "POST", `${reports}/${released}/copies`, { recipientId: id("board"), purpose: "board-meeting", expiresAt: "2098-01-01T00:00:00Z", allowedFigureIds: figures, minimumContributors: 5 })).body.copies.at(-1);
    copyId = copy.copyId;
    expect((await call("risk", "POST", `${reports}/${released}/copies/${copyId}/decisions`, { copyDigest: copy.copyDigest, decision: "approve", rationale: "Right figures" })).status).toBe(200);
    waiting = (await call("finance", "POST", reports, request())).body.reportId;
    const reader = (person: Person) => ({ recipientId: id(person), purpose: "board-meeting", allowedFigureIds: figures, minimumContributors: 5, validDays: 30 });
    const schedule = await call("finance", "POST", `/v1/projects/${PROJECT}/report-schedules`, { audience: "board", reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks", firstPeriod: new Date().toISOString().slice(0, 7),
      timeZone: "America/New_York", localTime: "17:00", calendarId: "us-fictional", holidays: [], skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: 24, paused: false, recipients: [reader("board"), reader("bank")] });
    expect(schedule.status).toBe(201); scheduleId = schedule.body.scheduleId;
    await admin`insert into browser_sessions(id, organization_id, user_id, identity_subject, sign_in_digest, created_at, expires_at)
      select ${randomUUID()}, ${ORG}, id, identity_subject, ${"d".repeat(64)}, date_trunc('milliseconds', now()), date_trunc('milliseconds', now()) + interval '30 minutes' from users where id = ${id("chair")}`;
  }, 120_000);
  afterAll(async () => { await repository?.close(); await admin?.end(); });

  it("shows what a removal would end, and changes nothing", async () => {
    const before = await stored(), chair = await trial("finance", { kind: "removal", userId: id("chair") });
    expect(chair).toMatchObject({ status: 200, body: { sessionsEnded: 1, plan: { role: { before: "reviewer", after: null }, projectsWithoutAdministrator: [],
      ends: { reportCopies: [], schedules: [{ scheduleId, projectId: PROJECT, as: ["reviewer"] }], waiting: [{ kind: "report", id: waiting, projectId: PROJECT }],
        approvals: [{ kind: "cash_run", id: run.runId, projectId: PROJECT }, { kind: "report", id: released, projectId: PROJECT }] } } } });
    expect((await trial("finance", { kind: "removal", userId: id("risk") })).body.plan.ends.approvals.map((row: { kind: string }) => row.kind)).toEqual(["cash_run", "report", "report_copy"]);
    expect(chair.body.plan.ends.projects.map((row: { projectId: string }) => row.projectId)).toEqual([PROJECT, INTERNAL].sort());
    const board = await trial("audit", { kind: "removal", userId: id("board") });
    expect(board.body.plan.ends).toEqual({ projects: [], reportCopies: [{ copyId, reportId: released, projectId: PROJECT }], schedules: [{ scheduleId, projectId: PROJECT, as: ["recipient"] }], approvals: [], waiting: [], jobs: [], sending: [] });
    expect((await trial("finance", { kind: "removal", userId: id("chair") })).body.planSha256).toBe(chair.body.planSha256);
    expect(await stored()).toEqual(before);
    expect((await call("chair", "GET", `${reports}/${waiting}`)).status).toBe(200);
  });

  it("shows each person their own open decisions, by what they may decide now", async () => {
    const before = await stored(), open = async (person: Person) => (await call(person, "GET", "/v1/open-work"));
    const mine = { status: 200, body: { decisions: [{ kind: "report", id: waiting, projectId: PROJECT, reportId: waiting }], unfinished: [] } };
    expect(await open("chair")).toEqual(mine);
    expect(await open("risk")).toEqual(mine);
    // Somebody who decides nothing gets an empty list, also when they ask for another person.
    for (const person of ["finance", "board", "reader"] as const) expect(await open(person), person).toEqual({ status: 200, body: { decisions: [], unfinished: [] } });
    expect((await call("board", "GET", `/v1/open-work?userId=${id("chair")}`)).body).toEqual({ decisions: [], unfinished: [] });
    expect((await elsewhere("chair", "GET", "/v1/open-work")).status).toBe(403);
    // Without the grant the decision is no longer theirs, and it is back when the grant is.
    const grant = admin`select permissions from domain_project_grants where project_id = ${PROJECT} and user_id = ${id("chair")}`, [{ permissions }] = await grant as unknown as [{ permissions: string[] }];
    await admin`update domain_project_grants set permissions = ${["models:read"]} where project_id = ${PROJECT} and user_id = ${id("chair")}`;
    expect((await open("chair")).body).toEqual({ decisions: [], unfinished: [] });
    await admin`update domain_project_grants set permissions = ${permissions}, expires_at = now() - interval '1 minute' where project_id = ${PROJECT} and user_id = ${id("chair")}`;
    expect((await open("chair")).body).toEqual({ decisions: [], unfinished: [] });
    await admin`update domain_project_grants set expires_at = null where project_id = ${PROJECT} and user_id = ${id("chair")}`;
    expect(await open("chair")).toEqual(mine);
    expect(await stored()).toEqual(before);
  });

  it("gives a report that was sent back to its author, until they revise it or lose the right to", async () => {
    const mine = async () => (await call("finance", "GET", "/v1/open-work")).body.unfinished, made = (await call("finance", "POST", reports, request())).body;
    const decide = (decision: string, subjectDigest: string) => call("risk", "POST", `${reports}/${made.reportId}/decisions`, { kind: "decide", subjectDigest, decision, rationale: "Checked", conditions: [] });
    expect(await mine()).toEqual([]);
    expect((await decide("request_changes", made.subjectDigest)).status).toBe(200);
    expect(await mine()).toEqual([{ kind: "report", id: made.reportId, projectId: PROJECT, reason: "sent_back" }]);
    expect((await call("risk", "GET", "/v1/open-work")).body.unfinished).toEqual([]);
    // Without the permission to prepare a report it is not theirs to finish.
    const [{ permissions }] = await admin`select permissions from domain_project_grants where project_id = ${PROJECT} and user_id = ${id("finance")}` as unknown as [{ permissions: string[] }];
    const grant = (next: string[]) => admin`update domain_project_grants set permissions = ${next} where project_id = ${PROJECT} and user_id = ${id("finance")}`;
    await grant(permissions.filter(permission => permission !== "evidence:write")); expect(await mine()).toEqual([]); await grant(permissions);
    expect(await mine()).toHaveLength(1);
    // The reviewer changes their mind, asks again, and the author takes the report back.
    expect((await decide("approve", made.subjectDigest)).status).toBe(200); expect(await mine()).toEqual([]);
    expect((await decide("reject", made.subjectDigest)).status).toBe(200); expect(await mine()).toHaveLength(1);
    expect((await call("finance", "POST", `${reports}/${made.reportId}/withdrawal`, { reason: "Not needed" })).status).toBeLessThan(300);
    expect(await mine()).toEqual([]);
  });

  it("makes the confirmed change once, keeps the receipt, and closes everything it named", async () => {
    const opening = () => call("board", "POST", `/v1/report-copies/${copyId}/openings`, { purpose: "board-meeting" });
    expect((await opening()).body.outcome).toBe("served");
    for (const person of ["board", "chair"] as const) {
      const what = { kind: "removal", userId: id(person) }, { body: { plan, planSha256 } } = await trial("finance", what), key = `remove-${person}`;
      const answers = await Promise.all(Array.from({ length: 4 }, () => change("finance", what, planSha256, key)));
      expect(answers.map(row => row.body.error).filter(Boolean), person).toEqual([]);
      expect(answers.map(row => row.status).sort()).toEqual([200, 200, 200, 201]);
      expect(answers[0]!.body).toMatchObject({ plan, planSha256, by: id("finance"), sessionsEnded: person === "chair" ? 1 : 0 });
      expect(new Set(answers.map(row => row.body.receiptId)).size).toBe(1);
      expect(await change("finance", { ...what, userId: id("bank") }, planSha256, key)).toEqual(refused(409, "idempotency_conflict"));
    }
    expect(await opening()).toEqual(refused(403, "membership_required"));
    // The plan named the report and the run among the approvals that end. Nobody can use them until somebody else approves.
    expect((await call("reader", "GET", `${reports}/${released}`)).body).toMatchObject({ status: "not_released" });
    expect((await call("reader", "GET", `/v1/financial/cash-runs/${run.runId}/reviews`)).body.reviews[0].status).not.toBe("approved");
    for (const path of [`${reports}/${released}`, `${reports}/${released}/files`, `/v1/projects/${PROJECT}/report-schedules`, `/v1/projects/${PROJECT}/jobs`, `/v1/financial/cash-runs/${run.runId}`, "/v1/report-copies"]) {
      expect(await call("chair", "GET", path), path).toEqual(refused(403, "membership_required"));
    }
    // The history still says who decided and who read.
    expect((await call("reader", "GET", `${reports}/${released}`)).body.review.decisions.map((row: { reviewerId: string }) => row.reviewerId)).toContain(id("chair"));
    expect((await call("reader", "GET", `${reports}/${released}`)).body.copies[0]).toMatchObject({ recipientId: id("board") });
    const events = await admin`select kind, payload from audit_events where subject_id = ${id("chair")} and kind in ('member.removed', 'access_change.recorded') order by sequence`;
    expect(events.map(row => row.kind)).toEqual(["member.removed", "access_change.recorded"]);
    expect((await call("audit", "GET", "/v1/access-changes")).body.items.map((row: { receiptId: string }) => row.receiptId)).toContain(events[1]!.payload.receiptId);
  });

  it("ends one project and leaves the rest when only a grant is revoked", async () => {
    const what = { kind: "grant_revocation", userId: id("risk"), projectId: INTERNAL }, { body: { plan, planSha256 } } = await trial("finance", what);
    expect(plan).toMatchObject({ role: { before: "analyst", after: "analyst" }, ends: { projects: [{ projectId: INTERNAL, manages: false }], schedules: [], approvals: [], waiting: [] } });
    expect((await change("finance", what, planSha256)).status).toBe(201);
    expect((await call("risk", "GET", `/v1/projects/${INTERNAL}/reports`)).status).not.toBe(200);
    expect((await call("risk", "GET", `${reports}/${waiting}`)).status).toBe(200);
  });

  it("asks again when the access changed after the trial", async () => {
    const what = { kind: "removal", userId: id("reader") }, { body: { planSha256 } } = await trial("finance", what);
    await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, 'elsewhere', ${id("reader")}, ${["runs:read"]})`;
    const before = await stored();
    expect(await change("finance", what, planSha256)).toEqual(refused(409, "access_changed_since_trial"));
    expect(await stored()).toEqual(before);
    expect((await change("finance", what, (await trial("finance", what)).body.planSha256)).status).toBe(201);
  });

  it("names the projects a person no longer manages after a role change", async () => {
    const what = { kind: "role", userId: id("audit"), role: "viewer" }, { body } = await trial("finance", what);
    expect(body.plan).toMatchObject({ role: { before: "admin", after: "viewer" }, projectsWithoutAdministrator: [] });
    expect(body.plan.ends.projects).toHaveLength(2);
    expect(body.plan.ends.projects.every((row: { manages: boolean }) => row.manages)).toBe(true);
    expect((await change("finance", what, body.planSha256)).status).toBe(201);
    expect(await trial("audit", what)).toEqual(refused(403, "permission_denied"));
    expect(await trial("finance", what)).toEqual(refused(409, "nothing_to_change"));
    expect((await call("audit", "GET", `${reports}/${waiting}`)).status).toBe(200);
  });

  it("refuses the last owner, a stronger role, a stranger and an incomplete request", async () => {
    const before = await stored();
    for (const what of [{ kind: "removal", userId: id("finance") }, { kind: "role", userId: id("finance"), role: "admin" }]) {
      expect(await trial("finance", what)).toEqual(refused(409, "last_owner_required"));
      expect(await change("finance", what, "a".repeat(64))).toEqual(refused(409, "last_owner_required"));
    }
    expect(await trial("finance", { kind: "grant_revocation", userId: id("finance"), projectId: PROJECT })).toEqual(refused(409, "last_project_administrator"));
    for (const what of [{ kind: "removal", userId: id("outsider") }, { kind: "removal", userId: randomUUID() }, { kind: "removal", userId: id("board") }, { kind: "grant_revocation", userId: id("risk"), projectId: "elsewhere" }]) {
      expect(await trial("finance", what)).toEqual(refused(404, "not_found"));
    }
    expect(await trial("outsider", { kind: "removal", userId: id("risk") }, elsewhere)).toEqual(refused(404, "not_found"));
    expect((await elsewhere("outsider", "GET", "/v1/access-changes")).body).toEqual({ items: [] });
    expect(await trial("risk", { kind: "removal", userId: id("bank") })).toEqual(refused(403, "permission_denied"));
    for (const bad of [{}, { kind: "removal" }, { kind: "role", userId: id("risk"), role: "root" }, { kind: "removal", userId: id("risk"), projectId: PROJECT }]) expect(await trial("finance", bad)).toEqual(refused(400, "validation_failed"));
    expect(await change("finance", { kind: "removal", userId: id("risk") }, "short")).toEqual(refused(400, "validation_failed"));
    expect(await change("finance", { kind: "removal", userId: id("risk") }, "a".repeat(64), "not a key")).toEqual(refused(400, "invalid_idempotency_key"));
    // An admin cannot touch an owner.
    await admin`update memberships set role = 'admin' where user_id = ${id("risk")}`;
    expect(await trial("risk", { kind: "removal", userId: id("finance") })).toEqual(refused(403, "role_exceeds_actor"));
    await admin`update memberships set role = 'analyst' where user_id = ${id("risk")}`;
    expect(await stored()).toEqual(before);
  });

  it("is held to the same rules by the database, and a receipt cannot be changed", async () => {
    const add = (actor: Person, person: Person, kind: string) => admin`insert into domain_access_change_receipts(id, organization_id, user_id, kind, actor_id, plan, plan_sha256, sessions_ended, idempotency_key, input_hash, created_at)
      values (${randomUUID()}, ${ORG}, ${id(person)}, ${kind}, ${id(actor)}, '{}', ${"a".repeat(64)}, 0, ${randomUUID()}, ${"b".repeat(64)}, now())`;
    await expect(add("risk", "bank", "role")).rejects.toThrow("only an owner or admin");
    await expect(add("outsider", "bank", "role")).rejects.toThrow("only an owner or admin");
    await expect(add("finance", "bank", "removal")).rejects.toThrow("a change that was made");
    await expect(admin`update domain_access_change_receipts set plan = '{}'`).rejects.toThrow("append-only");
    await expect(admin`delete from domain_access_change_receipts`).rejects.toThrow("append-only");
    process.env.PGUSER = "gefi"; // The verifier must see every row.
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });
});
