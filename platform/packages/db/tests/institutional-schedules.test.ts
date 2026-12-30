// #1554: recurring reports over HTTP on PostgreSQL, from real cash runs, through the application role without BYPASSRLS. Synthetic data
// only. The clock is the real one, so the periods are worked out from today. Month ends, holidays and clock changes are covered with
// fixed dates in packages/schemas/src/domain/report-schedules.test.ts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { occurrenceFor } from "../../schemas/src/domain/report-schedules.js";
import { approvedRun, id, openApp, ORG, PROJECT, provision, withdrawLedger, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_SCHEDULE_DATABASE_URL, schedules = `/v1/projects/${PROJECT}/report-schedules`, reports = `/v1/projects/${PROJECT}/reports`;
const shift = (period: string, months: number) => { const [y, m] = period.split("-").map(Number) as [number, number]; return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7); };

describe.skipIf(!url)("scheduled institutional reports on PostgreSQL", () => {
  let admin: postgres.Sql, app: postgres.Sql, repository: Repository, second: Repository, call: Call, elsewhere: Call;
  let base: Awaited<ReturnType<typeof approvedRun>>, downside: typeof base, old: typeof base, latest: string;
  const reader = (person: Person) => ({ recipientId: id(person), purpose: "board-meeting", allowedFigureIds: ["opening", "receipts", "payments", "closing", "lowest"], minimumContributors: 5, validDays: 30 });
  const terms = (change: object = {}) => ({ audience: "board", reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks", firstPeriod: shift(latest, -2), timeZone: "America/New_York", localTime: "17:00", calendarId: "us-fictional", holidays: [],
    skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: 24 * 36_500, paused: false, recipients: [reader("board"), reader("bank")], ...change });
  const create = async (change: object = {}) => { const made = await call("finance", "POST", schedules, terms(change)); expect(made).toMatchObject({ status: 201, body: { version: 1 } }); return made.body.scheduleId as string; };
  const issue = (scheduleId: string, change: object = {}, key?: string, api = call) => api("finance", "POST", `${schedules}/${scheduleId}/periods`, { period: latest, runId: base.runId, cashReviewId: base.cashReviewId, backfill: false, ...change }, key);
  const period = (body: { periods: { period: string }[] }, name = latest) => body.periods.find(p => p.period === name) as never as Record<string, unknown> & { reportId: string; deliveries: { recipientId: string; copyId: string; state: string }[] };
  const read = async (scheduleId: string) => (await call("reader", "GET", schedules)).body.schedules.find((s: { scheduleId: string }) => s.scheduleId === scheduleId);
  const copies = (scheduleId: string) => call("finance", "POST", `${schedules}/${scheduleId}/periods/${latest}/copies`);
  async function release(reportId: string) {
    const { subjectDigest } = (await call("reader", "GET", `${reports}/${reportId}`)).body;
    for (const person of ["chair", "risk"] as const) expect((await call(person, "POST", `${reports}/${reportId}/decisions`, { kind: "decide", subjectDigest, decision: "approve", rationale: "Agrees", conditions: [] })).status).toBe(200);
  }
  async function approveCopy(reportId: string, copyId: string) {
    const { copyDigest } = (await call("reader", "GET", `${reports}/${reportId}`)).body.copies.find((c: { copyId: string }) => c.copyId === copyId);
    expect((await call("chair", "POST", `${reports}/${reportId}/copies/${copyId}/decisions`, { copyDigest, decision: "approve", rationale: "Right figures" })).status).toBe(200);
  }
  const open = async (person: Person, copyId: string) => (await call(person, "POST", `/v1/report-copies/${copyId}/openings`, { purpose: "board-meeting" })).body.outcome;
  const states = async (scheduleId: string) => period(await read(scheduleId)).deliveries.map(d => d.state);

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); second = postgresRepository(url!); app = postgres(url!, { max: 1, onnotice: () => {} });
    const opened = await openApp(repository);
    call = opened.call; elsewhere = (await openApp(second)).call;
    await provision(admin, repository, opened.producer);
    // The most recent month whose report is due now.
    const rule = { id: "s", revision: 1, definitionDigest: "a".repeat(64), cadence: "month_end_business_day", timeZone: "America/New_York", localTime: "17:00", calendarId: "c", holidays: [], skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: 1, maximumAttempts: 1, usageCap: 1, approvalRequired: true, recipientIds: ["x"], paused: false };
    latest = new Date().toISOString().slice(0, 7);
    while (Date.parse((await occurrenceFor(rule, latest)).dueAt!) > Date.now()) latest = shift(latest, -1);
    const start = `${shift(latest, -3)}-01`;
    base = await approvedRun(call, "base", "sched-base", true, PROJECT, start); downside = await approvedRun(call, "downside", "sched-downside", true, PROJECT, start);
    old = await approvedRun(call, "base", "sched-old", true, PROJECT, `${shift(latest, -12)}-01`);
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), second?.close(), app?.end(), admin?.end()]); });

  it("issues one report for a period, however many processes ask", async () => {
    const scheduleId = await create();
    expect((await call("reader", "POST", schedules, terms())).status).toBe(403);
    expect((await call("outsider", "GET", schedules)).status).not.toBe(200);
    expect((await read(scheduleId)).periods.map((p: { state: string }) => p.state).slice(-3)).toEqual(["due", "missed", "missed"]);
    const asked = await Promise.all([issue(scheduleId, {}, "same"), issue(scheduleId, {}, "same", elsewhere), issue(scheduleId, {}, "other", elsewhere)]);
    expect(asked.map(a => a.status)).toEqual([201, 201, 201]);
    expect(new Set(asked.map(a => period(a.body).reportId)).size).toBe(1);
    expect(period(asked[0]!.body)).toMatchObject({ state: "issued", scheduleVersion: 1, report: { revision: 1, status: "not_released" }, deliveries: [{ state: "not_prepared" }, { state: "not_prepared" }] });
    const [stored] = await admin`select count(*) filter (where kind = 'occurrence')::int as periods, (select count(*)::int from domain_report_records where kind = 'issue') as issues from domain_report_records where report_id = ${scheduleId}`;
    expect(stored).toEqual({ periods: 1, issues: 1 });
    expect((await issue(scheduleId, { runId: downside.runId, cashReviewId: downside.cashReviewId }, "same")).body).toEqual({ error: "idempotency_conflict" });
  });

  it("refuses a period that is early, missed, paused, stale or not covered by the run", async () => {
    const scheduleId = await create(), why = async (change: object, target = scheduleId) => (await issue(target, change)).body.error;
    const stored = async () => (await admin`select count(*)::int as n from domain_report_records where kind = 'issue'`)[0]!.n, before = await stored();
    expect(await why({ period: shift(latest, 1) })).toBe("report_schedule_not_due");
    expect(await why({ period: shift(latest, -3) })).toBe("report_schedule_not_started");
    expect(await why({ period: shift(latest, -1) })).toBe("report_schedule_backfill_required");
    expect(await why({ runId: old.runId, cashReviewId: old.cashReviewId })).toBe("report_run_outside_period");
    expect(await why({}, await create({ paused: true }))).toBe("report_schedule_paused");
    expect(await why({}, await create({ maximumSnapshotAgeHours: 1 }))).toBe("report_schedule_snapshot_stale");
    // A refusal leaves nothing behind, not even the report it had started.
    expect(await stored()).toBe(before);
    const late = await issue(scheduleId, { period: shift(latest, -1), backfill: true });
    expect(period(late.body, shift(latest, -1))).toMatchObject({ state: "issued", notes: ["late", "backfill"] });
    expect((await call("finance", "POST", schedules, terms({ reviewerIds: [id("chair"), id("reader")] }))).body).toEqual({ error: "independent_current_reviewers_required" });
    expect((await call("finance", "POST", schedules, terms({ recipients: [reader("outsider")] }))).body).toEqual({ error: "report_recipient_not_a_member" });
    expect((await call("finance", "POST", schedules, terms({ timeZone: "Mars/Base" }))).status).toBe(400);
  });

  it("keeps generation, approval, availability and retrieval apart for each reader", async () => {
    const scheduleId = await create(), { reportId } = period((await issue(scheduleId)).body);
    expect((await copies(scheduleId)).body).toEqual({ error: "report_pending" });
    await release(reportId);
    // A reader whose figures would give away a withheld one gets no copy, and the preparer learns which figure it is.
    const telling = await create({ recipients: [{ ...reader("board"), allowedFigureIds: ["closing"] }] }), told = period((await issue(telling)).body);
    await release(told.reportId);
    expect((await copies(telling)).body.refused).toEqual([{ recipientId: id("board"), reason: "report_withheld_value_derivable", figureIds: ["lowest"] }]);
    // One reader has left the organization. That stops their copy only, and nobody else learns of it.
    await admin`delete from memberships where user_id = ${id("bank")}`;
    const prepared = await copies(scheduleId);
    expect(prepared.body.refused).toEqual([{ recipientId: id("bank"), reason: "report_recipient_not_a_member", figureIds: [] }]);
    await admin`insert into memberships(organization_id, user_id, role) values (${ORG}, ${id("bank")}, 'viewer')`;
    expect(await states(scheduleId)).toEqual(["awaiting_copy_approval", "not_prepared"]);
    expect((await copies(scheduleId)).body.refused).toEqual([]);
    const [first, other] = period((await copies(scheduleId)).body).deliveries;
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body.copies).toHaveLength(2);
    await approveCopy(reportId, first!.copyId); await approveCopy(reportId, other!.copyId);
    expect(await states(scheduleId)).toEqual(["available", "available"]);
    expect(await open("board", first!.copyId)).toBe("served");
    expect(await states(scheduleId)).toEqual(["retrieved", "available"]);
    await call("finance", "POST", `${reports}/${reportId}/copies/${other!.copyId}/revocation`, { reason: "Left the board" });
    expect(await open("bank", other!.copyId)).toBe("revoked");
    expect(await states(scheduleId)).toEqual(["retrieved", "revoked"]);
    expect(JSON.stringify((await call("board", "GET", "/v1/report-copies")).body)).not.toContain(id("bank"));
  });

  it("keeps issued periods when the schedule changes", async () => {
    const scheduleId = await create(), { reportId } = period((await issue(scheduleId)).body);
    const change = (body: object) => call("finance", "POST", `${schedules}/${scheduleId}/versions`, { terms: terms(body), reason: "Board asked for it" });
    expect((await change({})).body).toEqual({ error: "report_schedule_unchanged" });
    expect((await change({ audience: "risk" })).body).toEqual({ error: "report_audience_changed" });
    const changed = await change({ localTime: "09:00", recipients: [reader("bank")] });
    expect(changed.body).toMatchObject({ version: 2, versions: [{ version: 1, reason: null }, { version: 2, reason: "Board asked for it" }] });
    expect(period(changed.body)).toMatchObject({ reportId, scheduleVersion: 1, deliveries: [{ recipientId: id("board") }, { recipientId: id("bank") }] });
    // The new version does not issue the same month again.
    expect(period((await issue(scheduleId, { runId: downside.runId, cashReviewId: downside.cashReviewId })).body).reportId).toBe(reportId);
    expect(period((await issue(scheduleId, { period: shift(latest, -1), backfill: true })).body, shift(latest, -1))).toMatchObject({ scheduleVersion: 2, deliveries: [{ recipientId: id("bank") }] });
  });

  it("stops the copies of a reader who is taken off the schedule", async () => {
    const scheduleId = await create(), { reportId } = period((await issue(scheduleId)).body), change = (body: object, key?: string) => call("finance", "POST", `${schedules}/${scheduleId}/versions`, { terms: terms(body), reason: "Left the board" }, key);
    await release(reportId);
    const [first, other] = period((await copies(scheduleId)).body).deliveries;
    await approveCopy(reportId, first!.copyId); await approveCopy(reportId, other!.copyId);
    expect(await open("board", first!.copyId)).toBe("served");
    const removal = [await change({ recipients: [reader("bank")] }, "take-off"), await change({ recipients: [reader("bank")] }, "take-off")];
    expect(removal.map(r => [r.status, r.body.version])).toEqual([[201, 2], [201, 2]]);
    expect([await open("board", first!.copyId), await open("bank", other!.copyId)]).toEqual(["revoked", "served"]);
    expect(await states(scheduleId)).toEqual(["revoked", "retrieved"]);
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body.copies[0]).toMatchObject({ openings: 1, notice: { state: "waiting" } });
    // Nor are they given a new copy of a month issued while they were still on it.
    const fresh = await create(), made = period((await issue(fresh)).body); await release(made.reportId);
    await call("finance", "POST", `${schedules}/${fresh}/versions`, { terms: terms({ recipients: [reader("bank")] }), reason: "Left the board" });
    expect((await copies(fresh)).body.refused).toEqual([]);
    expect(await states(fresh)).toEqual(["recipient_removed", "awaiting_copy_approval"]);
  });

  it("refuses holidays that fill a month, and lists schedules whose report was deleted", async () => {
    const [y, m] = shift(latest, 2).split("-").map(Number) as [number, number], holidays = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => new Date(Date.UTC(y, m - 1, i + 1)).toISOString().slice(0, 10));
    expect((await call("finance", "POST", schedules, terms({ holidays }))).body).toEqual({ error: "report_schedule_no_business_day" });
    const scheduleId = await create();
    expect((await call("finance", "POST", `${schedules}/${scheduleId}/versions`, { terms: terms({ holidays }), reason: "Closed" })).body).toEqual({ error: "report_schedule_no_business_day" });
    const { reportId } = period((await issue(scheduleId)).body);
    await admin.begin(async sql => { await sql`set local role gefi_operator`; await sql`update domain_report_records set record = null where report_id = ${reportId}`; });
    expect(period(await read(scheduleId))).toMatchObject({ state: "issued", reportId, report: null, deliveries: [] });
  });

  it("stops a period on a recorded error and delivers the corrected version again", async () => {
    const scheduleId = await create({ recipients: [reader("board")] }), { reportId } = period((await issue(scheduleId)).body);
    await release(reportId);
    const { copyId } = period((await copies(scheduleId)).body).deliveries[0]!;
    await approveCopy(reportId, copyId); expect(await open("board", copyId)).toBe("served");
    const impact = `/v1/projects/${PROJECT}/run-impacts/${base.runId}`;
    await call("risk", "POST", `${impact}/holds`, { cause: "source_error", materiality: "material", reason: "Overstated" });
    expect((await copies(scheduleId)).body).toEqual({ error: "report_source_held" });
    expect(await open("board", copyId)).toBe("report_unavailable");
    expect((await issue(await create())).body).toEqual({ error: "report_source_held" });
    await call("finance", "POST", `${reports}/${reportId}/revisions`, { report: { audience: "board", runId: downside.runId, cashReviewId: downside.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" }, reason: "Receipts corrected" });
    await release(reportId);
    expect(await states(scheduleId)).toEqual(["superseded"]);
    const again = period((await copies(scheduleId)).body);
    expect(again).toMatchObject({ reportId, report: { revision: 2, status: "released" }, deliveries: [{ state: "awaiting_copy_approval" }] });
    expect(again.deliveries[0]!.copyId).not.toBe(copyId);
    await call("chair", "POST", `${impact}/releases`, { reason: "Test case only" });
  });

  it("refuses a direct writer who issues a period twice or names another report", async () => {
    const scheduleId = await create(); await issue(scheduleId);
    const [last] = await admin`select * from domain_report_records where report_id = ${scheduleId} order by sequence desc limit 1`;
    const write = (change: Record<string, unknown>) => app.begin(async sql => {
      await sql`select set_config('gefi.organization_id', ${ORG}, true)`;
      const { period: outcome, reportId, ...rest } = { period: shift(latest, -1), reportId: (last!.record as { reportId: string }).reportId, ...change } as Record<string, unknown> & { period: string; reportId: string };
      await sql`insert into domain_report_records ${sql({ ...last!, id: crypto.randomUUID(), sequence: last!.sequence + 1, previous_digest: last!.record_digest, idempotency_key: crypto.randomUUID(), outcome, record: sql.json({ period: outcome, reportId }), ...rest } as Record<string, unknown>)}`;
      throw new Error("accepted");
    }).catch(error => (error as { code?: string }).code ?? (error as Error).message);
    expect(await write({})).toBe("accepted");
    expect(await write({ period: latest })).toBe("23505");
    expect(await write({ reportId: scheduleId })).toBe("23514");
    expect(await write({ subject_digest: "0".repeat(64) })).toBe("23514");
    expect(await write({ previous_digest: "0".repeat(64) })).toBe("23505");
    expect(await write({ report_id: "schedule-new", sequence: 1, previous_digest: null })).toBe("23514");
    expect(await write({ kind: "issue", outcome: null })).toBe("23514");
  });

  it("sweeps a due period only when exactly one approved run covers it, once however many sweepers ask", async () => {
    const scheduleId = await create(), sweep = (key: string, api = call) => api("finance", "POST", `${schedules}/${scheduleId}/due-periods`, undefined, key);
    const outcome = (body: { sweep: { period: string }[] }) => body.sweep.find(s => s.period === latest) as never as { outcome: string; reportId?: string; candidates?: { runId: string }[] };
    const stored = async () => (await admin`select count(*)::int as n from domain_report_records where report_id = ${scheduleId} and kind = 'occurrence'`)[0]!.n;
    // Two approved scenarios cover the month. Choosing one is a person's call, and missed months are never swept.
    const first = await sweep("sweep-1");
    expect(first.status).toBe(200);
    expect(first.body.sweep.map((s: { period: string }) => s.period)).toEqual([latest]);
    expect(outcome(first.body).outcome).toBe("several_approved_runs");
    expect(outcome(first.body).candidates!.map(c => c.runId)).toEqual(expect.arrayContaining([base.runId, downside.runId]));
    expect(outcome(first.body).candidates!.map(c => c.runId)).not.toContain(old.runId);
    expect(await stored()).toBe(0);
    expect((await call("reader", "POST", `${schedules}/${scheduleId}/due-periods`)).status).toBe(403);
    expect((await call("outsider", "POST", `${schedules}/${scheduleId}/due-periods`)).status).not.toBe(200);
    // A recorded error on one scenario leaves one candidate. Three sweeps from two processes, two with the same key, issue it once.
    const impact = `/v1/projects/${PROJECT}/run-impacts/${downside.runId}`;
    expect((await call("risk", "POST", `${impact}/holds`, { cause: "source_error", materiality: "material", reason: "Synthetic sweep case" })).status).toBe(200);
    try {
      const asked = await Promise.all([sweep("sweep-2"), sweep("sweep-2", elsewhere), sweep("sweep-3", elsewhere)]);
      expect(asked.map(a => a.status)).toEqual([200, 200, 200]);
      // A sweep that starts after another one finished finds nothing due, so its list is empty. Every answer still names the one report.
      const issued = asked.flatMap(a => a.body.sweep as { period: string; outcome: string; reportId?: string }[]);
      expect(issued.filter(i => i.outcome === "issued").length).toBeGreaterThanOrEqual(1);
      expect(issued.every(i => i.period === latest && (i.outcome === "issued" || i.outcome === "already_issued"))).toBe(true);
      expect(asked.map(a => period(a.body).state)).toEqual(["issued", "issued", "issued"]);
      expect(new Set([...issued, ...asked.map(a => period(a.body))].map(i => i.reportId)).size).toBe(1);
      expect(await stored()).toBe(1);
      const listed = period(await read(scheduleId));
      expect(listed).toMatchObject({ state: "issued", reportId: issued[0]!.reportId, report: { revision: 1, status: "not_released" } });
      expect((await call("reader", "GET", `${reports}/${listed.reportId}`)).body.source.runId).toBe(base.runId);
      // A retry after a lost answer writes nothing. The period is no longer due, and the list says what was issued.
      const retried = await sweep("sweep-2");
      expect(retried.body.sweep).toEqual([]);
      expect(period(retried.body)).toMatchObject({ state: "issued", reportId: listed.reportId });
      expect(await stored()).toBe(1);
    } finally {
      expect((await call("chair", "POST", `${impact}/releases`, { reason: "Test case only" })).status).toBe(200);
    }
  });

  it("stops the remaining copies when the data provider withdraws before delivery", async () => {
    const scheduleId = await create(), { reportId } = period((await issue(scheduleId)).body);
    await release(reportId);
    const { copyId } = period((await copies(scheduleId)).body).deliveries[0]!;
    await approveCopy(reportId, copyId);
    await withdrawLedger(repository);
    expect(await open("board", copyId)).toBe("report_unavailable");
    expect(await states(scheduleId)).toEqual(["report_unavailable", "report_unavailable"]);
    expect((await copies(scheduleId)).body).toEqual({ error: "report_source_rights_lapsed" });
    expect((await issue(scheduleId, { period: shift(latest, -1), backfill: true })).body).toEqual({ error: "report_source_rights_lapsed" });
  });
});
