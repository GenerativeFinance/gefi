// #1551-#1553, #1556: stored institutional reports over HTTP on PostgreSQL, from real runs of the pinned cash producer, through the
// application role without BYPASSRLS. Synthetic data only. scripts/test-institutional-reports.sh runs this file, then dumps the database,
// restores it into a new one and runs institutional-reports-restore.test.ts there.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approvedCashDigests } from "../../../apps/api/src/funding-records.js";
import { filesResponse } from "../../../apps/web/src/lib/m8/report-files.js";
import { copyResponse, inboxResponse, openedResponse, questionsResponse, reportResponse, reportsResponse } from "../../../apps/web/src/lib/m8/institutional-reports.js";
import { verifyPackage } from "../../schemas/src/domain/reviewed-reports.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approvedRun, id, INTERNAL, openApp, ORG, OTHER, PROJECT, provision, withdrawLedger, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_REPORT_DATABASE_URL;
const reports = `/v1/projects/${PROJECT}/reports`;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
type Run = Awaited<ReturnType<typeof approvedRun>>;

describe.skipIf(!url)("institutional reports on PostgreSQL", () => {
  let admin: postgres.Sql, app: postgres.Sql, repository: Repository, second: Repository, call: Call, elsewhere: Call, base: Run, downside: Run;
  const request = (run: Run, change: object = {}) => ({ audience: "board", runId: run.runId, cashReviewId: run.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks", ...change });
  const approve = (subjectDigest: string, change: object = {}) => ({ kind: "decide", subjectDigest, decision: "approve", rationale: "Figures agree with the run", conditions: [], ...change });
  const create = async (run: Run, change: object = {}) => { const made = await call("finance", "POST", reports, request(run, change)); expect(made).toMatchObject({ status: 201 }); return made.body; };
  const decide = (person: Person, reportId: string, body: object) => call(person, "POST", `${reports}/${reportId}/decisions`, body);
  async function released(run: Run, change: object = {}) {
    const report = await create(run, change);
    for (const person of ["chair", "risk"] as const) expect((await decide(person, report.reportId, approve(report.subjectDigest))).status).toBe(200);
    return report;
  }
  const copyRequest = (change: object = {}) => ({ recipientId: id("board"), purpose: "board-meeting", expiresAt: "2098-01-01T00:00:00Z", allowedFigureIds: ["opening", "receipts", "payments", "closing", "lowest"], minimumContributors: 5, ...change });
  async function shared(reportId: string, change: object = {}) {
    const made = await call("finance", "POST", `${reports}/${reportId}/copies`, copyRequest(change));
    expect(made.status).toBe(201);
    const copy = made.body.copies.at(-1);
    expect((await call("chair", "POST", `${reports}/${reportId}/copies/${copy.copyId}/decisions`, { copyDigest: copy.copyDigest, decision: "approve", rationale: "Right figures for this reader" })).status).toBe(200);
    return copy as { copyId: string; copyDigest: string };
  }
  const open = (person: Person, copyId: string, key?: string, purpose = "board-meeting", api = call) => api(person, "POST", `/v1/report-copies/${copyId}/openings`, { purpose }, key);
  const read = async (reportId: string, person: Person = "reader") => (await call(person, "GET", `${reports}/${reportId}`)).body;

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    // Two pools stand for two API processes. Both connect as the application role.
    repository = postgresRepository(url!); second = postgresRepository(url!); app = postgres(url!, { max: 1, onnotice: () => {} });
    const opened = await openApp(repository);
    call = opened.call; elsewhere = (await openApp(second)).call;
    await provision(admin, repository, opened.producer);
    base = await approvedRun(call, "base", "run-base"); downside = await approvedRun(call, "downside", "run-downside");
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), second?.close(), app?.end(), admin?.end()]); });

  it("runs as an application role that cannot bypass row-level security", async () => {
    expect(await app`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it("releases a report only after the panel approves, with every figure taken from the stored run", async () => {
    const report = await create(base, { audience: "investment_committee" }), path = `${reports}/${report.reportId}`;
    expect(report).toMatchObject({ status: "not_released", blocked: ["report_pending"], revision: 1, source: { artifactSha256: base.sha256 }, review: { outstanding: [id("chair"), id("risk")].sort() } });
    const artifact = (await call("reader", "GET", `/v1/financial/cash-runs/${base.runId}/artifact`)).body, periods = artifact.result.periods;
    expect(report.projection.definition.cutoff).toBe("2026-01-05T00:00:00Z");
    const row = (section: number, figureId: string) => report.projection.sections[section].rows.find((r: { figureId: string }) => r.figureId === figureId);
    expect(row(0, "opening").minor).toBe(periods[0].openingMinor);
    expect(row(0, "closing")).toMatchObject({ minor: periods.at(-1).closingMinor, runDigest: base.sha256 });
    expect(report.projection.sections[2].rows.map((r: { minor: string }) => r.minor)).toEqual(periods.map((p: { closingMinor: string }) => p.closingMinor));
    const lowest = periods.map((p: { closingMinor: string }) => BigInt(p.closingMinor)).reduce((a: bigint, b: bigint) => a < b ? a : b);
    expect(row(1, "headroom").minor).toBe((lowest - BigInt(artifact.input.thresholdMinor)).toString());
    expect((await decide("finance", report.reportId, approve(report.subjectDigest))).status).toBe(404);
    expect(await decide("audit", report.reportId, approve(report.subjectDigest))).toEqual({ status: 403, body: { error: "assigned_independent_reviewer_required" } });
    expect(await decide("chair", report.reportId, approve(sha("another")))).toEqual({ status: 409, body: { error: "report_stale_revision" } });
    expect((await decide("chair", report.reportId, approve(report.subjectDigest))).body).toMatchObject({ status: "not_released", blocked: ["report_pending"] });
    expect(await call("finance", "POST", `${path}/copies`, copyRequest())).toEqual({ status: 409, body: { error: "report_pending" } });
    expect((await decide("risk", report.reportId, approve(report.subjectDigest))).body).toMatchObject({ status: "released", blocked: [] });
    const { files, manifestDigest } = (await call("reader", "GET", `${path}/files`)).body;
    const bytes = files.map((f: { path: string; text: string }) => ({ path: f.path, bytes: new TextEncoder().encode(f.text) }));
    expect(await verifyPackage(bytes, { manifestDigest, audience: "investment_committee" })).toEqual([]);
  });

  it("keeps dissent, conditions and a changed decision with the report", async () => {
    const report = await create(base, { reviewerIds: [id("chair"), id("risk"), id("audit")], dissent: "recorded" }), amount = { currency: "USD", minor: "50000" };
    await decide("audit", report.reportId, approve(report.subjectDigest, { decision: "reject", rationale: "Receipts look optimistic" }));
    await decide("chair", report.reportId, approve(report.subjectDigest));
    const conditional = await decide("risk", report.reportId, approve(report.subjectDigest, { decision: "approve_with_conditions", rationale: "Needs the deposit first", conditions: [{ id: "deposit", statement: "Deposit received", dueAt: "2098-01-01T00:00:00Z", amount }] }));
    expect(conditional.body).toMatchObject({ status: "not_released", blocked: ["report_conditions_open"], review: { conditions: [{ id: "deposit", state: "open", statement: "Deposit received", amount }], dissent: [{ reviewerId: id("audit"), rationale: "Receipts look optimistic" }] } });
    const evidence = { kind: "evidence_for_condition", rationale: "Statement read", conditionId: "deposit", occurredAt: "2026-06-01T00:00:00Z", evidenceDigest: sha("statement") };
    expect((await decide("risk", report.reportId, { ...evidence, amount: { ...amount, minor: "40000" } })).body.blocked).toEqual(["report_reassessment_required"]);
    // The right amount afterwards does not undo that. The reviewer who set the condition decides again, and it needs new evidence.
    expect((await decide("risk", report.reportId, { ...evidence, amount })).body.blocked).toEqual(["report_reassessment_required"]);
    const again = approve(report.subjectDigest, { decision: "approve_with_conditions", rationale: "The first statement was a draft", conditions: [{ id: "deposit", statement: "Deposit received", dueAt: "2098-01-01T00:00:00Z", amount }] });
    expect((await decide("risk", report.reportId, again)).body.blocked).toEqual(["report_conditions_open"]);
    const met = await decide("risk", report.reportId, { ...evidence, amount });
    expect(met.body).toMatchObject({ status: "released", review: { dissent: [{ reviewerId: id("audit"), decision: "reject" }] } });
    expect((await decide("chair", report.reportId, { kind: "retract", rationale: "I missed a payment" })).body).toMatchObject({ status: "not_released", blocked: ["report_pending"] });
    expect((await decide("chair", report.reportId, approve(report.subjectDigest, { decision: "request_changes", rationale: "Explain June" }))).body.review.dissent).toHaveLength(2);
    expect((await read(report.reportId)).review.decisions.map((d: { decision: string }) => d.decision)).toEqual(["reject", "approve", "approve_with_conditions", "approve_with_conditions", "request_changes"]);
  });

  it("refuses a report from an unapproved run, another project's run, a small panel or the preparer's own review", async () => {
    const pending = await approvedRun(call, "upside", "run-upside", false), post = (body: object, person: Person = "finance") => call(person, "POST", reports, body);
    expect(await post(request(pending))).toEqual({ status: 409, body: { error: "report_source_approval_lapsed" } });
    expect(await post(request({ ...base, cashReviewId: downside.cashReviewId }))).toEqual({ status: 409, body: { error: "report_source_unavailable" } });
    expect(await post(request(base, { reviewerIds: [id("chair")], approvalsRequired: 1 }))).toMatchObject({ status: 400 });
    expect(await post(request(base, { reviewerIds: [id("chair"), id("finance")] }))).toEqual({ status: 403, body: { error: "independent_current_reviewers_required" } });
    expect(await post(request(base, { reviewerIds: [id("chair"), id("reader")] }))).toEqual({ status: 403, body: { error: "independent_current_reviewers_required" } });
    // A preparer who may review results still cannot sit on the panel for their own report.
    expect(await post(request(base, { reviewerIds: [id("chair"), id("audit")] }), "audit")).toEqual({ status: 403, body: { error: "independent_current_reviewers_required" } });
    expect(await post({ ...request(base), figures: [{ id: "closing", minor: "1" }] })).toMatchObject({ status: 400 });
    expect((await post(request(base), "reader")).status).toBe(403);
    expect((await call("finance", "POST", "/v1/projects/elsewhere/reports", request(base))).status).toBe(404);
  });

  it("gives one named reader only the approved figures, and tells nobody else that the copy exists", async () => {
    const { reportId } = await released(base), path = `${reports}/${reportId}/copies`;
    // Opening cash and the totals give the withheld balances away.
    expect(await call("finance", "POST", path, copyRequest({ allowedFigureIds: ["opening", "receipts", "payments"] }))).toEqual({ status: 409, body: { error: "report_withheld_value_derivable", figureIds: ["closing", "lowest"] } });
    // Cash falls every month here, so the closing balance is also the lowest one. The preparer is told, and decides.
    expect((await call("finance", "POST", path, copyRequest({ allowedFigureIds: ["closing"] }))).body.figureIds).toEqual(["lowest"]);
    expect(await call("finance", "POST", path, copyRequest({ recipientId: id("outsider") }))).toEqual({ status: 403, body: { error: "report_recipient_not_a_member" } });
    const made = await call("finance", "POST", path, copyRequest({ allowedFigureIds: ["closing", "lowest"] })), copy = made.body.copies[0];
    expect(copy).toMatchObject({ state: "awaiting_copy_approval", withheld: 5 });
    expect((await call("board", "GET", "/v1/report-copies")).body.copies).toEqual([]);
    expect((await open("board", copy.copyId)).status).toBe(404);
    const decision = { copyDigest: copy.copyDigest, decision: "approve", rationale: "Closing and lowest cash only" };
    expect((await call("audit", "POST", `${path}/${copy.copyId}/decisions`, decision)).status).toBe(403);
    expect((await call("chair", "POST", `${path}/${copy.copyId}/decisions`, { ...decision, copyDigest: sha("x") })).body).toEqual({ error: "report_copy_changed" });
    expect((await call("chair", "POST", `${path}/${copy.copyId}/decisions`, decision)).body.copies[0]).toMatchObject({ state: "available", openings: 0 });
    // A panel reviewer who is also the reader cannot approve their own copy.
    const own = (await call("finance", "POST", path, copyRequest({ recipientId: id("chair") }))).body.copies.at(-1);
    expect(await call("chair", "POST", `${path}/${own.copyId}/decisions`, { ...decision, copyDigest: own.copyDigest })).toEqual({ status: 403, body: { error: "assigned_independent_reviewer_required" } });
    // The reader has no project access, before or after.
    expect((await call("board", "GET", `${reports}/${reportId}`)).status).toBe(404);
    expect((await call("board", "GET", "/v1/report-copies")).body.copies.filter((c: { copyId: string }) => c.copyId === copy.copyId)).toMatchObject([{ state: "available", opened: false }]);
    const opened = await open("board", copy.copyId), everything = JSON.stringify(opened.body);
    expect(opened).toMatchObject({ status: 200, body: { outcome: "served" } });
    // The project can tell the reader which files are the right ones.
    expect((await call("reader", "GET", `${path}/${copy.copyId}`)).body.manifestDigest).toBe(sha(opened.body.files.find((file: { path: string }) => file.path === "manifest.json").text));
    for (const label of ["Opening cash", "Total receipts", "Headroom", "Less: cash threshold"]) expect(everything).not.toContain(label);
    expect(everything).toContain("Closing cash");
    expect((await open("bank", copy.copyId)).body).toEqual({ error: "report_copy_not_found" });
    expect((await open("board", copy.copyId, undefined, "resale")).body).toEqual({ copyId: copy.copyId, outcome: "purpose_mismatch", files: null, error: "purpose_mismatch" });
    expect((await read(reportId)).copies[0]).toMatchObject({ openings: 1, refusedOpenings: 1 });
    expect((await admin`select count(*)::int n from audit_events where kind = 'report.copy.refused' and actor_id = ${id("bank")}`)[0]!.n).toBe(1);
    // The audit feed follows project access and never repeats an amount.
    const feed = async (person: Person) => (await call(person, "GET", "/v1/audit")).body.events ?? (await call(person, "GET", "/v1/audit")).body;
    expect(JSON.stringify(await feed("board"))).not.toContain(reportId);
    expect(JSON.stringify(await feed("reader"))).toContain(reportId);
    expect(JSON.stringify(await admin`select payload from audit_events where subject_type = 'institutional_report'`)).not.toMatch(/[Cc]ash|minor/);
  });

  it("lets a project use a calculation internally without letting its report leave the project", async () => {
    const path = `/v1/projects/${INTERNAL}/reports`, run = await approvedRun(call, "base", "run-internal", true, INTERNAL), made = await call("finance", "POST", path, request(run));
    expect(made.status).toBe(201);
    for (const person of ["chair", "risk"] as const) await call(person, "POST", `${path}/${made.body.reportId}/decisions`, approve(made.body.subjectDigest));
    expect((await call("reader", "GET", `${path}/${made.body.reportId}`)).body).toMatchObject({ status: "released", blocked: [] });
    expect((await call("reader", "GET", `${path}/${made.body.reportId}/files`)).status).toBe(200);
    expect(await call("finance", "POST", `${path}/${made.body.reportId}/copies`, copyRequest())).toEqual({ status: 409, body: { error: "report_redistribution_not_permitted" } });
  });

  /** Everything stored and served by one copy request, or why it was refused. */
  const offer = async (reportId: string, allowedFigureIds: string[], change: object = {}) => call("finance", "POST", `${reports}/${reportId}/copies`, copyRequest({ allowedFigureIds, recipientId: id("reader"), ...change }));

  it("does not let two copies give away together what one may not", async () => {
    const run = await approvedRun(call, "base", "run-two-copies"), { reportId } = await released(run), refused = { status: 409, body: { error: "report_withheld_value_derivable", figureIds: ["payments"] } };
    expect(await offer(reportId, ["opening", "receipts", "closing", "lowest"])).toEqual(refused);
    const first = (await offer(reportId, ["opening", "receipts"])).body.copies.at(-1);
    expect(await offer(reportId, ["closing", "lowest"])).toEqual(refused);
    // Another report from the same run is no way round it, and another reader is not affected.
    const { reportId: other } = await released(run, { audience: "risk" });
    expect((await offer(other, ["closing", "lowest"])).body.figureIds).toContain("payments");
    expect((await offer(reportId, ["closing", "lowest"], { recipientId: id("bank") })).status).toBe(201);
    // Revoking an unopened copy frees its figures. Revoking an opened one does not.
    const revoke = (copyId: string) => call("finance", "POST", `${reports}/${reportId}/copies/${copyId}/revocation`, { reason: "Other figures" });
    await revoke(first.copyId);
    const second = (await offer(reportId, ["closing", "lowest"])).body.copies.at(-1);
    await call("chair", "POST", `${reports}/${reportId}/copies/${second.copyId}/decisions`, { copyDigest: second.copyDigest, decision: "approve", rationale: "Right figures" });
    expect((await open("reader", second.copyId)).status).toBe(200);
    await revoke(second.copyId);
    expect(await offer(reportId, ["opening", "receipts"])).toEqual(refused);
  });

  const access = (person: Person, on: boolean) => admin`update domain_project_grants set revoked_at = case when ${on}::boolean then null else now() end where user_id = ${id(person)} and project_id = ${PROJECT}`;

  it("lets dissent that was taken back stay back when its author loses access", async () => {
    const three = { reviewerIds: [id("chair"), id("risk"), id("audit")] }, rejects = (report: { subjectDigest: string }) => approve(report.subjectDigest, { decision: "reject", rationale: "Receipts look optimistic" });
    const retracted = await create(base, three), replaced = await create(base, { ...three, dissent: "recorded" }), standing = await create(base, three);
    for (const report of [retracted, replaced, standing]) { await decide("audit", report.reportId, rejects(report)); for (const person of ["chair", "risk"] as const) await decide(person, report.reportId, approve(report.subjectDigest)); }
    await decide("audit", retracted.reportId, { kind: "retract", rationale: "I misread the file" });
    await decide("audit", replaced.reportId, approve(replaced.subjectDigest));
    await access("audit", false);
    for (const report of [retracted, replaced]) expect(await read(report.reportId)).toMatchObject({ status: "released", review: { dissent: [], approvals: [id("chair"), id("risk")].sort() } });
    expect((await read(standing.reportId)).blocked).toEqual(["report_rejected"]);
    await access("audit", true);
  });

  it("tells a reader again when something else happens after they confirmed a notice", async () => {
    const run = await approvedRun(call, "base", "run-second-notice"), { reportId } = await released(run), copy = await shared(reportId), impact = `/v1/projects/${PROJECT}/run-impacts/${run.runId}`;
    const confirm = (key?: string) => call("board", "POST", `/v1/report-copies/${copy.copyId}/acknowledgment`, undefined, key), notice = async () => (await read(reportId)).copies[0].notice?.state ?? null;
    const hold = { cause: "source_error", materiality: "material", reason: "Checking the receipts" };
    await open("board", copy.copyId);
    await call("audit", "POST", `${impact}/holds`, hold);
    expect((await confirm("first-notice")).body.noticeWaiting).toBe(false);
    expect(await notice()).toBe("acknowledged");
    await call("chair", "POST", `${impact}/releases`, { reason: "The receipts are right" });
    expect(await notice()).toBeNull();
    // The same error recorded again is a new event, although the reader has not opened the copy since.
    await call("audit", "POST", `${impact}/holds`, hold);
    expect(await notice()).toBe("waiting");
    expect((await confirm()).body.noticeWaiting).toBe(false);
    await call("chair", "POST", `${impact}/releases`, { reason: "Right again" });
    expect((await open("board", copy.copyId)).status).toBe(200);
    await call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(downside), reason: "Really wrong" });
    expect(await notice()).toBe("waiting");
    expect((await call("board", "GET", "/v1/report-copies")).body.copies.find((c: { copyId: string }) => c.copyId === copy.copyId)).toMatchObject({ state: "superseded", noticeWaiting: true });
    // Sending the first confirmation again confirms nothing new.
    expect((await confirm("first-notice")).body.noticeWaiting).toBe(true);
    expect((await confirm()).body.noticeWaiting).toBe(false);
    expect((await confirm()).body).toEqual({ error: "report_no_notice_waiting" });
    // A later version is not a new event for this copy: its reader knows it was replaced.
    await call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(base), reason: "Back to the first run" });
    expect(await notice()).toBe("acknowledged");
  });

  it("lets only a person whose role reviews results record or clear an error", async () => {
    const run = await approvedRun(call, "base", "run-role"), impact = `/v1/projects/${PROJECT}/run-impacts/${run.runId}`, hold = { cause: "source_error", materiality: "material", reason: "Wrong unit" };
    expect((await call("risk", "POST", `${impact}/holds`, hold)).status).toBe(200);
    await admin`update memberships set role = 'viewer' where user_id = ${id("audit")}`;
    for (const [path, body] of [["releases", { reason: "Fine" }], ["holds", hold]] as const) expect(await call("audit", "POST", `${impact}/${path}`, body)).toEqual({ status: 403, body: { error: "reviewer_role_required" } });
    await admin`update memberships set role = 'analyst' where user_id = ${id("audit")}`;
    expect((await call("audit", "POST", `${impact}/releases`, { reason: "Fine" })).body.held).toBe(false);
  });

  it("answers about a copy as if it did not exist until it is approved, and to anyone but its reader", async () => {
    const { reportId } = await released(base), unknown = { status: 404, body: { error: "report_copy_not_found" } }, confirm = (person: Person, copyId: string) => call(person, "POST", `/v1/report-copies/${copyId}/acknowledgment`);
    const waiting = (await call("finance", "POST", `${reports}/${reportId}/copies`, copyRequest())).body.copies.at(-1).copyId;
    expect([await confirm("board", waiting), await open("board", waiting)]).toEqual([unknown, unknown]);
    const { copyId } = await shared(reportId);
    await admin.begin(async sql => { await sql`set local role gefi_operator`; await sql`update domain_report_records set record = null where report_id = ${reportId} and kind = 'issue'`; });
    expect([await open("bank", copyId), await confirm("bank", copyId)]).toEqual([unknown, unknown]);
    expect(await open("board", copyId)).toEqual({ status: 410, body: { error: "report_content_deleted" } });
    // One deleted report does not close the lists it was in.
    expect((await call("board", "GET", "/v1/report-copies")).status).toBe(200);
    const listed = await call("reader", "GET", reports);
    expect(listed.status).toBe(200);
    expect(listed.body.reports.map((r: { reportId: string }) => r.reportId)).not.toContain(reportId);
  });

  it("gives the same figures to a new panel, and refuses a revision that changes nothing", async () => {
    const { reportId } = await released(base), revise = (change: object) => call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(base, change), reason: "A reviewer left" });
    expect((await revise({ reviewerIds: [id("risk"), id("chair")] })).body).toEqual({ error: "report_unchanged" });
    const moved = await revise({ reviewerIds: [id("chair"), id("audit")] });
    expect(moved.body).toMatchObject({ revision: 2, blocked: ["report_pending"], revisions: [{}, { changes: [] }] });
    for (const person of ["chair", "audit"] as const) await decide(person, reportId, approve(moved.body.subjectDigest));
    expect((await read(reportId)).status).toBe("released");
  });

  it("stops a copy that was rejected, expired or approved by somebody who left, and stops the run's author from reviewing", async () => {
    const { reportId } = await released(base, { reviewerIds: [id("chair"), id("risk"), id("audit")], dissent: "recorded" }), path = `${reports}/${reportId}/copies`;
    const made = async (change: object = {}) => (await call("finance", "POST", path, copyRequest(change))).body.copies.at(-1) as { copyId: string; copyDigest: string };
    const judge = (person: Person, copy: { copyId: string; copyDigest: string }, decision = "approve") => call(person, "POST", `${path}/${copy.copyId}/decisions`, { copyDigest: copy.copyDigest, decision, rationale: "Read" });
    const refused = await made(); await judge("chair", refused); await judge("risk", refused, "reject");
    expect((await open("board", refused.copyId)).body).toMatchObject({ outcome: "copy_rejected", files: null });
    const left = await made(); await judge("audit", left);
    expect((await open("board", left.copyId)).status).toBe(200);
    await access("audit", false);
    expect((await open("board", left.copyId)).body.outcome).toBe("awaiting_copy_approval");
    await access("audit", true);
    const short = await made({ expiresAt: new Date(Date.now() + 1500).toISOString() }); await judge("chair", short);
    expect((await open("board", short.copyId, "before-expiry")).status).toBe(200);
    await new Promise(resolve => setTimeout(resolve, 1600));
    expect((await open("board", short.copyId, "before-expiry")).body).toMatchObject({ outcome: "expired", files: null });
    expect((await open("board", short.copyId)).body).toMatchObject({ outcome: "expired", files: null });
    // The person who made the run cannot sit on the panel, even when somebody else prepares the report.
    await admin`update domain_project_grants set permissions = array_append(permissions, 'results:review') where user_id = ${id("finance")} and project_id = ${PROJECT}`;
    expect((await call("audit", "POST", reports, request(base, { reviewerIds: [id("chair"), id("finance")] }))).body).toEqual({ error: "independent_current_reviewers_required" });
    await admin`update domain_project_grants set permissions = array_remove(permissions, 'results:review') where user_id = ${id("finance")} and project_id = ${PROJECT}`;
    // A member of another project of the organization reads neither the report nor its files through it.
    for (const file of ["", "/files"]) expect(await call("reader", "GET", `/v1/projects/${INTERNAL}/reports/${reportId}${file}`)).toEqual({ status: 404, body: { error: "report_not_found" } });
  });

  it("answers in the shapes the web page reads", async () => {
    const { reportId } = await released(base, { dissent: "recorded" }), copy = await shared(reportId), get = async (person: Person, path: string) => (await call(person, "GET", path)).body;
    const opened = (await open("board", copy.copyId)).body;
    await call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(downside, { dissent: "recorded" }), reason: "Corrected" });
    await decide("risk", reportId, approve((await read(reportId)).subjectDigest, { decision: "approve_with_conditions", conditions: [{ id: "c", statement: "Paid", dueAt: "2098-01-01T00:00:00Z", amount: { currency: "USD", minor: "1" } }] }));
    await call("chair", "POST", `${reports}/${reportId}/questions`, { kind: "open", figureId: "closing", question: "Why?", material: false, assigneeId: id("finance"), role: "preparer", dueAt: "2098-01-01T00:00:00Z" });
    for (const [schema, body] of [[reportResponse, await read(reportId)], [reportsResponse, await get("reader", reports)], [inboxResponse, await get("board", "/v1/report-copies")], [openedResponse, opened], [questionsResponse, await get("finance", "/v1/report-questions")],
      [filesResponse, await get("reader", `${reports}/${reportId}/files`)], [copyResponse, await get("reader", `${reports}/${reportId}/copies/${copy.copyId}`)]] as const) expect(schema.safeParse(body).error?.issues ?? []).toEqual([]);
  });

  it("records one opening for a retried request across two processes, and refuses a reused key", async () => {
    const { reportId } = await released(base), copy = await shared(reportId), key = "one-opening";
    const both = await Promise.all([open("board", copy.copyId, key), open("board", copy.copyId, key, undefined, elsewhere)]);
    expect(both.map(r => r.status).sort()).toEqual([200, 200]);
    expect((await read(reportId)).copies[0].openings).toBe(1);
    // It counts once, and the audit log still shows that the file was handed over twice.
    expect((await admin`select kind from audit_events where subject_id = ${reportId} and kind in ('report.opening.recorded', 'report.copy.served_again') order by kind`).map(row => row.kind)).toEqual(["report.copy.served_again", "report.opening.recorded"]);
    // A key belongs to one person: somebody else's use of the same key is a request of its own.
    const theirs = await shared(reportId, { recipientId: id("bank") });
    expect((await open("bank", theirs.copyId, key)).status).toBe(200);
    expect((await read(reportId)).copies.map((c: { openings: number }) => c.openings)).toEqual([1, 1]);
    expect(await open("board", copy.copyId, key, "other-purpose")).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    const again = "same-report", first = await call("finance", "POST", reports, request(base), again), repeat = await elsewhere("finance", "POST", reports, request(base), again);
    expect(repeat.body.reportId).toBe(first.body.reportId);
    expect((await call("finance", "POST", reports, request(downside), again)).body).toEqual({ error: "idempotency_conflict" });
    expect((await call("finance", "POST", reports, request(base), "")).status).toBe(400);
    // The retry comes after a revocation: the first answer is not repeated.
    await call("finance", "POST", `${reports}/${reportId}/copies/${copy.copyId}/revocation`, { reason: "Sent to the wrong person" });
    expect((await open("board", copy.copyId, key)).body).toMatchObject({ outcome: "revoked", files: null });
  });

  it("stops at download time for a lapsed reviewer, a former member, a revoked copy and a withdrawn report", async () => {
    const { reportId } = await released(base), copy = await shared(reportId), outcome = async () => (await open("board", copy.copyId)).body.outcome;
    expect(await outcome()).toBe("served");
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${id("risk")} and project_id = ${PROJECT}`;
    expect(await outcome()).toBe("report_unavailable");
    expect((await read(reportId)).blocked).toEqual(["report_pending", "source_approval_lapsed"].sort());
    await admin`update domain_project_grants set revoked_at = null where user_id = ${id("risk")} and project_id = ${PROJECT}`;
    await admin`delete from memberships where user_id = ${id("board")}`;
    expect((await open("board", copy.copyId)).status).toBe(403);
    expect((await read(reportId)).copies[0].state).toBe("recipient_not_a_member");
    await admin`insert into memberships(organization_id, user_id, role) values (${ORG}, ${id("board")}, 'viewer')`;
    expect(await outcome()).toBe("served");
    expect((await call("finance", "POST", `${reports}/${reportId}/copies/${copy.copyId}/revocation`, { reason: "Superseded by a call" })).body.copies[0]).toMatchObject({ state: "revoked", notice: { state: "waiting" } });
    expect(await outcome()).toBe("revoked");
    const other = await shared(reportId, { recipientId: id("bank") });
    expect((await call("finance", "POST", `${reports}/${reportId}/withdrawal`, { reason: "Wrong period" })).body).toMatchObject({ status: "not_released", withdrawal: { reason: "Wrong period" } });
    expect((await open("bank", other.copyId)).body.outcome).toBe("report_unavailable");
    expect((await decide("chair", reportId, approve((await read(reportId)).subjectDigest))).body).toEqual({ error: "report_withdrawn" });
  });

  it("holds everything that uses a wrong run, then corrects it with exact differences and a read notice", async () => {
    const wrong = await approvedRun(call, "base", "run-with-an-error"), report = await released(wrong), { reportId } = report, copy = await shared(reportId), control = await released(downside);
    expect((await open("board", copy.copyId)).status).toBe(200);
    const approved = () => repository.transaction(ORG, async state => approvedCashDigests(state, ORG, PROJECT));
    expect(await approved()).toContain(wrong.sha256);
    const impact = `/v1/projects/${PROJECT}/run-impacts/${wrong.runId}`, error = { cause: "source_error", materiality: "material", reason: "Receipts were entered in thousands" };
    expect((await call("reader", "POST", `${impact}/holds`, error)).status).toBe(404);
    expect((await call("audit", "POST", `${impact}/holds`, error)).body).toMatchObject({ held: true, reports: [{ reportId, status: "not_released", copies: [{ openings: 1, notice: { state: "waiting" } }] }] });
    expect((await open("board", copy.copyId)).body.outcome).toBe("report_unavailable");
    expect(await approved()).not.toContain(wrong.sha256);
    expect(await read(control.reportId)).toMatchObject({ status: "released" });
    expect((await call("finance", "POST", reports, request(wrong))).body).toEqual({ error: "report_source_held" });
    expect((await call("audit", "POST", `${impact}/releases`, { reason: "Checked again" })).body).toEqual({ error: "independent_release_required" });
    const revise = (run: Run) => call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(run), reason: "Receipts corrected" });
    const revised = await revise(downside);
    expect(revised).toMatchObject({ status: 201, body: { revision: 2, status: "not_released", blocked: ["report_pending"] } });
    const [first, next] = revised.body.revisions, before = report.projection.sections[0].rows, after = revised.body.projection.sections[0].rows;
    expect([first.reason, next.reason]).toEqual([null, "Receipts corrected"]);
    expect(next.changes.find((c: { figureId: string }) => c.figureId === "closing")).toEqual({ figureId: "closing", label: "Closing cash", currency: "USD", originalMinor: before[3].minor, revisedMinor: after[3].minor });
    expect(next.changes.some((c: { figureId: string }) => c.figureId === "opening")).toBe(false);
    expect((await decide("chair", reportId, approve(first.subjectDigest))).body).toEqual({ error: "report_stale_revision" });
    expect((await open("board", copy.copyId)).body.outcome).toBe("superseded");
    expect((await call("board", "GET", "/v1/report-copies")).body.copies.find((c: { copyId: string }) => c.copyId === copy.copyId)).toMatchObject({ state: "superseded", noticeWaiting: true });
    expect((await call("bank", "POST", `/v1/report-copies/${copy.copyId}/acknowledgment`)).status).toBe(404);
    expect((await call("board", "POST", `/v1/report-copies/${copy.copyId}/acknowledgment`)).body).toMatchObject({ noticeWaiting: false });
    expect((await read(reportId)).copies[0].notice).toMatchObject({ state: "acknowledged" });
  });

  it("stops a report while an important question is open, and asks it again of a corrected version", async () => {
    const report = await create(base), { reportId } = report, dueAt = "2098-01-01T00:00:00Z";
    const say = (person: Person, body: object, key?: string) => call(person, "POST", `${reports}/${reportId}/questions`, body, key);
    const ask = { kind: "open", figureId: "receipts", question: "Is the June receipt signed?", material: true, assigneeId: id("finance"), role: "preparer", dueAt };
    expect((await say("reader", ask)).status).toBe(403);
    expect((await say("chair", { ...ask, assigneeId: id("board") })).body).toEqual({ error: "report_assignee_not_permitted" });
    expect((await say("chair", { ...ask, figureId: "payroll" })).body).toEqual({ error: "report_figure_unknown" });
    const asked = await say("chair", ask, "one-question");
    expect((await say("chair", ask, "one-question")).body.questions).toHaveLength(1);
    const { threadId } = asked.body.questions[0], inboxOf = async (person: Person) => (await call(person, "GET", "/v1/report-questions")).body.items.filter((i: { reportId: string }) => i.reportId === reportId);
    expect(await inboxOf("finance")).toEqual([{ threadId, reportId, projectId: PROJECT, dueAt, ownerId: id("finance"), role: "preparer", evidence: "missing", overdue: false }]);
    expect(JSON.stringify(await inboxOf("finance"))).not.toContain("June");
    expect((await decide("risk", reportId, approve(report.subjectDigest))).body).toEqual({ error: "report_question_open" });
    expect((await say("risk", { kind: "comment", threadId, revision: 1, body: "I read the contract", mentions: [id("board")] })).body).toEqual({ error: "report_mention_not_permitted" });
    expect((await say("risk", { kind: "comment", threadId, revision: 1, body: "I read the contract", mentions: [id("chair")] })).status).toBe(200);
    expect((await say("finance", { kind: "comment", threadId, revision: 1, body: "Late", mentions: [] })).body).toEqual({ error: "report_edit_conflict" });
    const answer = { kind: "resolve", threadId, rationale: "Signed copy read", evidenceSha256: sha("contract") };
    expect((await say("chair", { ...answer, revision: 2 })).body).toEqual({ error: "report_question_not_yours" });
    // Losing project access empties the list without saying what was in it, and the question can move to somebody else.
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${id("finance")} and project_id = ${PROJECT}`;
    expect(await inboxOf("finance")).toEqual([]);
    expect((await read(reportId)).questions[0].blocks).toBe("assignee_left");
    await admin`update domain_project_grants set revoked_at = null where user_id = ${id("finance")} and project_id = ${PROJECT}`;
    expect((await say("finance", { ...answer, revision: 2 })).body).toMatchObject({ questions: [{ state: "resolved", blocks: null }], blocked: ["report_pending"] });
    // A comment or an answer is not an approval, and a new version asks the question again.
    const revised = await call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(downside), reason: "Receipts corrected" });
    expect(revised.body).toMatchObject({ blocked: ["report_pending", "report_question_open"], questions: [{ blocks: "asked_of_older_revision", comments: [{ artifactRevision: 1 }] }] });
    await say("chair", { kind: "carry_forward", threadId, revision: 3 });
    await say("finance", { kind: "reassign", threadId, revision: 4, assigneeId: id("audit"), reason: "Audit holds the file" });
    expect((await inboxOf("audit")).length).toBe(1);
    expect((await say("audit", { ...answer, revision: 5 })).body).toMatchObject({ questions: [{ state: "resolved", askedOfRevision: 2 }] });
    for (const person of ["chair", "risk"] as const) await decide(person, reportId, approve(revised.body.subjectDigest));
    expect((await read(reportId)).status).toBe("released");
  });

  it("refuses a direct writer who skips the rules, edits history or reaches another organization", async () => {
    const { reportId } = await released(base), copy = await shared(reportId);
    const [last] = await admin`select * from domain_report_records where report_id = ${reportId} order by sequence desc limit 1`;
    const write = (change: Record<string, unknown>, as = ORG) => app.begin(async sql => {
      await sql`select set_config('gefi.organization_id', ${as}, true)`;
      const row = { ...last!, id: crypto.randomUUID(), sequence: last!.sequence + 1, previous_digest: last!.record_digest, idempotency_key: crypto.randomUUID(), record: sql.json({ reason: "direct" }), copy_id: null, outcome: null, subject_digest: null, ...change } as Record<string, unknown>;
      await sql`insert into domain_report_records ${sql(row)}`;
      throw new Error("accepted");
    }).catch(error => (error as { code?: string }).code ?? (error as Error).message);
    const opening = { kind: "opening", copy_id: copy.copyId, subject_digest: copy.copyDigest, outcome: "served", actor_id: id("board") };
    expect(await write(opening)).toBe("accepted");
    expect(await write({ ...opening, actor_id: id("bank") })).toBe("23514");
    expect(await write({ ...opening, created_at: new Date("2099-01-01") })).toBe("23514");
    // People outside the panel decide nothing, and a backdated opening does not get past the expiry.
    expect(await write({ kind: "review", subject_digest: (await read(reportId)).subjectDigest, actor_id: id("bank") })).toBe("23514");
    expect(await write({ kind: "copy_review", copy_id: copy.copyId, subject_digest: copy.copyDigest, outcome: "approve", actor_id: id("bank") })).toBe("23514");
    const spent = await shared(reportId, { recipientId: id("bank"), expiresAt: new Date(Date.now() + 1200).toISOString() }), turned = await shared(reportId, { recipientId: id("reader") });
    await call("chair", "POST", `${reports}/${reportId}/copies/${turned.copyId}/decisions`, { copyDigest: turned.copyDigest, decision: "reject", rationale: "On reflection, no" });
    const latest = async () => { Object.assign(last!, (await admin`select * from domain_report_records where report_id = ${reportId} order by sequence desc limit 1`)[0]); };
    await latest();
    await new Promise(resolve => setTimeout(resolve, 1300));
    expect(await write({ ...opening, copy_id: spent.copyId, subject_digest: spent.copyDigest, actor_id: id("bank"), created_at: new Date("2026-01-01") })).toBe("23514");
    expect(await write({ ...opening, copy_id: turned.copyId, subject_digest: turned.copyDigest, actor_id: id("reader") })).toBe("23514");
    const own = await approvedRun(call, "base", "run-direct"), held = await released(own), kept = await shared(held.reportId), impact = `/v1/projects/${PROJECT}/run-impacts/${own.runId}`;
    const direct = async () => { const [end] = await admin`select * from domain_report_records where report_id = ${held.reportId} order by sequence desc limit 1`; return write({ ...opening, report_id: held.reportId, sequence: end!.sequence + 1, previous_digest: end!.record_digest, copy_id: kept.copyId, subject_digest: kept.copyDigest }); };
    expect(await direct()).toBe("accepted");
    await call("audit", "POST", `${impact}/holds`, { cause: "source_error", materiality: "material", reason: "Wrong unit" });
    expect(await direct()).toBe("23514");
    await call("chair", "POST", `${impact}/releases`, { reason: "Checked" });
    expect(await direct()).toBe("accepted");
    expect(await write({ ...opening, subject_digest: sha("other") })).toBe("23514");
    expect(await write({ kind: "review", subject_digest: (await read(reportId)).subjectDigest, actor_id: id("finance") })).toBe("23514");
    await call("chair", "POST", `${reports}/${reportId}/questions`, { kind: "open", figureId: null, question: "Why?", material: false, assigneeId: id("finance"), role: "preparer", dueAt: "2098-01-01T00:00:00Z" });
    Object.assign(last!, (await admin`select * from domain_report_records where report_id = ${reportId} order by sequence desc limit 1`)[0]);
    const settle = { kind: "question", record: admin.json({ kind: "resolve", threadId: (last!.record as { threadId: string }).threadId }) };
    expect(await write({ ...settle, actor_id: id("chair") })).toBe("23514");
    expect(await write({ ...settle, actor_id: id("finance") })).toBe("accepted");
    expect(await write({ kind: "review", subject_digest: sha("old"), actor_id: id("chair") })).toBe("23514");
    expect(await write({ kind: "copy_review", copy_id: copy.copyId, subject_digest: copy.copyDigest, outcome: "approve", actor_id: id("board") })).toBe("23514");
    expect(await write({ kind: "withdrawal", sequence: last!.sequence + 2 })).toBe("23505");
    expect(await write({ kind: "withdrawal", previous_digest: sha("fork") })).toBe("23505");
    expect(await write({ kind: "withdrawal", project_id: "elsewhere" })).toBe("23514");
    expect(await write({ kind: "release", subject_digest: base.sha256 })).toBe("23514");
    expect(await write({ kind: "review", report_id: "fresh", sequence: 1, previous_digest: null, subject_digest: sha("x") })).toBe("23514");
    expect(["23514", "42501"]).toContain(await write({ kind: "withdrawal" }, OTHER));
    const asApplication = (work: (sql: postgres.TransactionSql) => Promise<unknown>, organization = ORG) => app.begin(async sql => { await sql`select set_config('gefi.organization_id', ${organization}, true)`; return work(sql); }).catch(error => (error as { code?: string }).code);
    expect(["55000", "42501"]).toContain(await asApplication(sql => sql`update domain_report_records set record = null where report_id = ${reportId}`));
    expect(["55000", "42501"]).toContain(await asApplication(sql => sql`delete from domain_report_records where report_id = ${reportId}`));
    expect(await asApplication(sql => sql`select id from domain_report_records`, OTHER)).toEqual([]);
  }, 15_000); // Two real calculations and a deliberate wait take close to the default of five seconds.

  it("stops when a stored figure was changed behind its back", async () => {
    const { reportId } = await released(base), copy = await shared(reportId);
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_report_records set record = jsonb_set(record, '{figures,0,minor}', '"1"') where report_id = ${reportId} and kind = 'issue'`; });
    expect(await call("reader", "GET", `${reports}/${reportId}`)).toEqual({ status: 503, body: { error: "report_history_changed" } });
    expect((await open("board", copy.copyId)).status).toBe(503);
    // Leave the other reports readable.
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`delete from domain_report_records where report_id = ${reportId}`; });
  });

  it("stops when a recorded error was edited to look like a release", async () => {
    const run = await approvedRun(call, "base", "run-forged"), { reportId } = await released(run), impact = `/v1/projects/${PROJECT}/run-impacts/${run.runId}`, changed = { status: 503, body: { error: "report_history_changed" } };
    await call("audit", "POST", `${impact}/holds`, { cause: "source_error", materiality: "material", reason: "Wrong unit" });
    const as = (kind: string) => admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_report_records set kind = ${kind} where report_id = ${`run-${run.runId}`}`; });
    await as("release");
    expect([await call("reader", "GET", impact), await call("reader", "GET", `${reports}/${reportId}`), await call("chair", "POST", `${impact}/releases`, { reason: "x" })]).toEqual([changed, changed, changed]);
    await as("hold");
    expect(await read(reportId)).toMatchObject({ blocked: ["source_held"] });
  });

  it("stops every delivery when the data provider withdraws its permission, and hands the result to the restore test", async () => {
    const { reportId } = await released(base), copy = await shared(reportId);
    expect((await open("board", copy.copyId)).body.outcome).toBe("served");
    const files = `${reports}/${reportId}/files`, recall = (on: boolean) => admin`update domain_cash_policies set revoked_at = case when ${on} then now() end where organization_id = ${ORG} and project_id = ${PROJECT}`;
    expect((await call("reader", "GET", files)).status).toBe(200);
    await recall(true); expect(await call("reader", "GET", files)).toEqual({ status: 409, body: { error: "report_source_rights_lapsed" } });
    await recall(false); expect((await call("reader", "GET", files)).status).toBe(200);
    await withdrawLedger(repository);
    expect(await call("reader", "GET", files)).toEqual({ status: 409, body: { error: "report_source_rights_lapsed" } }); // The files restate every figure.
    expect((await open("board", copy.copyId)).body).toMatchObject({ outcome: "report_unavailable", files: null });
    const after = await read(reportId, "chair");
    expect(after).toMatchObject({ status: "not_released", blocked: ["source_rights_lapsed"] });
    expect((await call("finance", "POST", reports, request(base))).body).toEqual({ error: "report_source_rights_lapsed" });
    if (process.env.TEST_REPORT_HANDOFF) writeFileSync(process.env.TEST_REPORT_HANDOFF, JSON.stringify({ reportId, copyId: copy.copyId, report: after }));
  });
});
