// #1513: one synthetic institution's case from authorized data to a funding decision and its reversal, on stored records. Real runs of the
// pinned cash producer, the real funding-gap calculation, the HTTP routes for every step, and the application role without BYPASSRLS.
// scripts/test-institutional-reports.sh runs the cases in order, then restores the database and runs institutional-journey-restore.test.ts.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as send } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approvedRun, fundingOver, id, INTERNAL, openApp, ORG, PROJECT, provision, withdrawLedger, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_JOURNEY_DATABASE_URL, FAR = "2098-01-01T00:00:00Z";
const reports = `/v1/projects/${PROJECT}/reports`, sha = (text: string) => createHash("sha256").update(text).digest("hex");
type Run = Awaited<ReturnType<typeof approvedRun>>;
type Period = { startDate: string; openingMinor: string; inflowsMinor: string; outflowsMinor: string };

/** The real Python calculation over the first 13 weeks from February. GeFi stores no dated 13-week run yet, so the dates inside each
 * month are the test's assumption: payments on the 5th, receipts on the 25th. The amounts are the approved run's own. */
function fundingGap(run: Run, projectId: string, periods: Period[]) {
  const source = { projectId, entityId: projectId, scenarioId: "base", cutoff: "2026-01-05", currency: "USD", minorDigits: 2, runId: run.runId, artifactSha256: run.sha256 };
  const months = periods.slice(1, 4), next = (month: Period) => periods[periods.indexOf(month) + 1]!.startDate;
  const event = (month: Period, kind: "payment" | "receipt", day: string) => ({ id: `${kind}-${month.startDate.slice(0, 7)}`, date: `${month.startDate.slice(0, 7)}-${day}`, order: 1, kind, state: kind === "payment" ? "due" : "scheduled",
    restriction: "unrestricted", instrument: "operating", amountMinor: kind === "payment" ? month.outflowsMinor : month.inflowsMinor, sourceRef: "approved-run" });
  const config = { datedSource: source, monthlySource: source, start: "2026-02-01", openingSpendableMinor: months[0]!.openingMinor, reserveMinor: "900000",
    events: months.flatMap(m => [event(m, "payment", "05"), event(m, "receipt", "25")]).filter(e => e.amountMinor !== "0"),
    monthlySlices: [...months.map(m => ({ start: m.startDate, endExclusive: next(m), receiptsMinor: m.inflowsMinor, paymentsMinor: m.outflowsMinor })), { start: "2026-05-01", endExclusive: "2026-05-03", receiptsMinor: "0", paymentsMinor: "0" }] };
  return JSON.parse(execFileSync(process.env.TEST_REPORT_PYTHON!, ["-c", "import json,sys;from gefi_quant.project_funding_gap import project_funding_gap as f;print(json.dumps(f(json.load(sys.stdin))))"],
    { cwd: fileURLToPath(new URL("../../../services/quant-engine", import.meta.url)), input: JSON.stringify(config), encoding: "utf8" }));
}

describe.skipIf(!url)("one institution's case on stored records", () => {
  let admin: postgres.Sql, repository: Repository, second: Repository, call: Call, elsewhere: Call, base: Run, corrected: Run;
  let reportId: string, copyId: string, firstPackage: string, secondPackage: string, need: string;
  const funding = (person: Person, api: Call = call) => fundingOver(api, person);
  const open = (person: Person = "board", key?: string, api = call) => api(person, "POST", `/v1/report-copies/${copyId}/openings`, { purpose: "board-meeting" }, key);
  const request = (run: Run) => ({ audience: "board", runId: run.runId, cashReviewId: run.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" });
  const decide = (person: Person, subjectDigest: string) => call(person, "POST", `${reports}/${reportId}/decisions`, { kind: "decide", subjectDigest, decision: "approve", rationale: "Agrees with the run", conditions: [] });
  const periodsOf = async (run: Run, projectId = PROJECT): Promise<Period[]> => { const got = await call("finance", "GET", `/v1/financial/cash-runs/${run.runId}/artifact`); expect([projectId, got.status]).toEqual([projectId, 200]); return got.body.result.periods; };
  async function prepare(run: Run, applicationId: string, projectId = PROJECT) {
    const gap = fundingGap(run, projectId, await periodsOf(run, projectId)), minor = gap.base.minimumTimelyContributionMinor as string;
    const view = await funding("finance").prepare(projectId, `${applicationId}-${run.runId}`, { fundingGap: gap, application: { id: applicationId, projectId, applicantId: "applicant", preparedBy: id("finance"), audienceId: "fictional-funder",
      notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: gap.calculationSha256, requested: { currency: "USD", minor }, matchMinor: "0", budget: [{ id: "b1", label: "Pilot", minor, funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: "2097-09-01" }],
      claims: [{ id: "c1", text: "The reserve falls short in February 2026", sourceDigest: gap.calculationSha256, ownerId: "finance", disclosure: "permitted", generated: false, reviewed: true }], attachments: [], requiredAttachmentIds: [] } });
    return { minor, packageDigest: view.packageDigest };
  }
  const checkNotice = (key: string, change: object = {}, applicationId = "grant-1", projectId = PROJECT) => funding("finance").checkNotice(projectId, applicationId, key,
    { notice: { id: "call-1", revision: "r1", state: "open", deadline: FAR, currency: "USD", ceilingMinor: "5000000", ...change }, sourceDigest: sha("fictional notice") });
  const approvePackage = (packageDigest: string, key: string, applicationId = "grant-1", projectId = PROJECT) => funding("chair").review(projectId, applicationId, key, { packageDigest, decision: "approve", reason: "Reconciled", conditions: [], dissent: [] });
  const exporting = async (key: string, applicationId = "grant-1", projectId = PROJECT) => { const got = await funding("finance").exportPackage(projectId, applicationId, key); return got.exported ? got : got.reasons; };
  const count = async (kind: string, subjectId: string) => (await admin`select count(*)::int as n from audit_events where organization_id = ${ORG} and kind = ${kind} and subject_id = ${subjectId}`)[0]!.n as number;

  beforeAll(async () => {
    admin = postgres(url!, { max: 3, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); second = postgresRepository(url!);
    const opened = await openApp(repository);
    call = opened.call; elsewhere = (await openApp(second)).call;
    await provision(admin, repository, opened.producer);
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), second?.close(), admin?.end()]); });

  it("calculates on authorized data, and a report waits for its reviewers", async () => {
    base = await approvedRun(call, "base", "journey-base");
    const made = await call("finance", "POST", reports, request(base), "journey-report");
    expect(made).toMatchObject({ status: 201, body: { status: "not_released", source: { artifactSha256: base.sha256 } } });
    ({ reportId } = made.body);
    for (const person of ["chair", "risk"] as const) expect((await decide(person, made.body.subjectDigest)).status).toBe(200);
    const copy = (await call("finance", "POST", `${reports}/${reportId}/copies`, { recipientId: id("board"), purpose: "board-meeting", expiresAt: FAR, allowedFigureIds: ["opening", "receipts", "payments", "closing", "lowest"], minimumContributors: 5 })).body.copies.at(-1);
    copyId = copy.copyId;
    expect(await open()).toEqual({ status: 404, body: { error: "report_copy_not_found" } });
    await call("chair", "POST", `${reports}/${reportId}/copies/${copyId}/decisions`, { copyDigest: copy.copyDigest, decision: "approve", rationale: "Right figures" });
    expect((await open()).body.outcome).toBe("served");
  });

  it("carries the same run into a funding application that a second person approves", async () => {
    const first = await prepare(base, "grant-1");
    ({ minor: need, packageDigest: firstPackage } = first);
    // February opens at 9,700.00 and three months of 1,500.00 leave before each 1,200.00 arrives. The lowest point is 7,600.00 on 5 April.
    expect(need).toBe("140000");
    await checkNotice("notice-open");
    expect(await exporting("too-early")).toEqual(["not_approved"]);
    await expect(funding("finance").review(PROJECT, "grant-1", "self", { packageDigest: firstPackage, decision: "approve", reason: "Mine", conditions: [], dissent: [] })).rejects.toThrow("not_found");
    await approvePackage(firstPackage, "grant-approval");
    expect((await funding("finance").inspect(PROJECT, "grant-1")).stage).toBe("approved");
  });

  it("does not let permission to calculate become permission to send a result out", async () => {
    const run = await approvedRun(call, "base", "internal-base", true, INTERNAL), { packageDigest } = await prepare(run, "internal-grant", INTERNAL);
    await checkNotice("internal-notice", {}, "internal-grant", INTERNAL);
    await approvePackage(packageDigest, "internal-approval", "internal-grant", INTERNAL);
    expect(await exporting("internal-export", "internal-grant", INTERNAL)).toEqual([`gap_source_not_shareable:${run.runId}`]);
  });

  it("stops the application when the call closes, its deadline passes or a reviewer leaves", async () => {
    await checkNotice("notice-withdrawn", { state: "withdrawn" });
    expect(await exporting("while-withdrawn")).toEqual(["notice_not_open", "notice_not_reviewed"]);
    await checkNotice("notice-earlier", { deadline: "2026-01-20T12:00:00Z" });
    expect(await exporting("after-deadline")).toEqual(["deadline_passed", "notice_not_reviewed"]);
    await checkNotice("notice-again");
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${id("chair")} and project_id = ${PROJECT}`;
    // One lost reviewer affects the run, the report, the reader's copy and the application together.
    expect(await exporting("reviewer-gone")).toEqual([`gap_source_not_current:${base.runId}`, "reviewer_grant_inactive"]);
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body.status).toBe("not_released");
    expect((await open()).body).toMatchObject({ outcome: "report_unavailable", files: null });
    await admin`update domain_project_grants set revoked_at = null where user_id = ${id("chair")} and project_id = ${PROJECT}`;
    expect((await open()).body.outcome).toBe("served");
  });

  it("records an opening once when the server dies before it answers and the request is sent again", async () => {
    const before = await count("report.opening.recorded", reportId), folder = mkdtempSync(join(tmpdir(), "gefi-journey-")), socketPath = join(folder, "api.sock");
    const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
    const server = spawn(process.execPath, ["--import", createRequire(file("../../../apps/api/package.json")).resolve("tsx"), file("institutional-journey-server.mts"), socketPath], { stdio: ["ignore", "pipe", "inherit"] });
    try {
      await new Promise<void>((resolve, reject) => { server.stdout.once("data", () => resolve()); server.once("exit", code => reject(new Error(`server_exit_${code}`))); });
      // Hold the audit table, so the request stops inside its transaction, then kill the server.
      let release = () => {}; const held = new Promise<void>(resolve => { release = resolve; });
      let ready = () => {}; const locked = new Promise<void>(resolve => { ready = resolve; });
      const blocker = admin.begin(async sql => { await sql`lock table audit_events in access exclusive mode`; ready(); await held; });
      await locked;
      const interrupted = new Promise<string>(resolve => { const sent = send({ socketPath, method: "POST", path: `/v1/report-copies/${copyId}/openings`, headers: { authorization: "Bearer gho_board", "content-type": "application/json", "Idempotency-Key": "opening-interrupted" } }, () => resolve("answered"));
        sent.on("error", () => resolve("cut off")); sent.end(JSON.stringify({ purpose: "board-meeting" })); });
      let waiting = 0;
      for (let i = 0; i < 200 && !waiting; i++) {
        waiting = (await admin`select 1 from pg_stat_activity where usename = ${DATABASE_ROLES.application} and wait_event_type = 'Lock'`).length;
        if (!waiting) await new Promise(resolve => setTimeout(resolve, 50));
      }
      expect(waiting).toBe(1);
      server.kill("SIGKILL");
      expect(await interrupted).toBe("cut off");
      release(); await blocker;
    } finally { server.kill("SIGKILL"); rmSync(folder, { recursive: true, force: true }); }
    // The reader tries again, twice at once, through two servers that are still up.
    const retried = await Promise.all([open("board", "opening-interrupted"), open("board", "opening-interrupted", elsewhere)]);
    expect(retried.map(response => response.body.outcome)).toEqual(["served", "served"]);
    expect(await count("report.opening.recorded", reportId)).toBe(before + 1);
  }, 30_000);

  it("stops the report, the copy and the application on one recorded error, and carries the correction through", async () => {
    const impact = `/v1/projects/${PROJECT}/run-impacts/${base.runId}`;
    const held = await call("risk", "POST", `${impact}/holds`, { cause: "source_error", materiality: "material", reason: "Receipts were overstated" });
    expect(held.body).toMatchObject({ held: true, reports: [{ reportId }], fundingApplicationIds: ["grant-1"] });
    expect((await open()).body).toMatchObject({ outcome: "report_unavailable", files: null });
    expect(await exporting("while-held")).toEqual([`gap_source_not_current:${base.runId}`]);
    corrected = await approvedRun(call, "downside", "journey-corrected");
    const revised = await call("finance", "POST", `${reports}/${reportId}/revisions`, { report: request(corrected), reason: "Receipts corrected" });
    expect(revised.body).toMatchObject({ revision: 2, status: "not_released", source: { artifactSha256: corrected.sha256 } });
    expect((await open()).body.outcome).toBe("superseded");
    for (const person of ["chair", "risk"] as const) await decide(person, revised.body.subjectDigest);
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body.status).toBe("released");
    // The application needs its own new calculation and approval. The old approval does not move across.
    const second = await prepare(corrected, "grant-1");
    secondPackage = second.packageDigest;
    expect(BigInt(second.minor)).toBeGreaterThan(BigInt(need));
    expect(await exporting("old-approval")).toEqual(["not_approved"]);
    await expect(approvePackage(firstPackage, "stale-approval")).rejects.toThrow("funding_package_changed");
    await approvePackage(secondPackage, "second-approval");
  });

  it("exports once for a person to submit, and records what the funder said without changing cash", async () => {
    const [first, again] = await Promise.all([funding("finance").exportPackage(PROJECT, "grant-1", "the-export"), funding("finance", elsewhere).exportPackage(PROJECT, "grant-1", "the-export")]);
    expect(first).toMatchObject({ exported: true, packageDigest: secondPackage });
    expect(again).toEqual(first);
    expect(await count("funding.export.recorded", "grant-1")).toBe(1);
    const external = { externalReference: "FICTIONAL-1", evidenceDigest: sha("receipt"), occurredAt: new Date().toISOString(), sourceTimeZone: "America/New_York" };
    await funding("finance").recordSubmission(PROJECT, "grant-1", "stated", { id: "stated", kind: "submission_stated", submissionId: "s1", packageDigest: secondPackage, noticeRevision: "r1", replaces: null, ...external });
    await funding("audit").recordSubmission(PROJECT, "grant-1", "checked", { id: "checked", kind: "acknowledgment_checked", submissionId: "s1", packageDigest: secondPackage, matches: true, discrepancy: null, ...external });
    await funding("finance").recordSubmission(PROJECT, "grant-1", "award", { id: "award", kind: "award_recorded", submissionId: "s1", ...external, amount: { currency: "USD", minor: need }, restrictions: ["Pilot only"], outstandingConditions: [], acceptedTermsDigest: sha("terms") });
    const obligation = { id: "o1", submissionId: "s1", termsDigest: sha("terms"), clause: "Report on the pilot", kind: "milestone", milestoneId: "m1", dueOn: "2097-09-01", timeZone: "UTC", ownerId: id("finance"), reviewerId: id("chair"), requiredEvidence: ["milestone-report"] };
    await funding("finance").setObligations(PROJECT, "grant-1", "obligations", { obligations: [obligation] });
    await funding("finance").recordObligation(PROJECT, "grant-1", "evidence", { id: "e1", kind: "evidence", obligationId: "o1", evidenceId: "milestone-report", sha256: sha("milestone"), occurredOn: new Date().toISOString().slice(0, 10) });
    expect(await funding("chair").recordObligation(PROJECT, "grant-1", "accepted", { id: "e2", kind: "review", obligationId: "o1", decision: "accept", reason: "Read" }))
      .toMatchObject({ stage: "awarded", obligations: [{ obligationId: "o1", state: "met" }], cashAvailableChangeMinor: "0" });
    expect((await call("finance", "GET", `/v1/financial/cash-runs/${corrected.runId}/artifact`)).body.result.periods.at(-1)).toEqual((await periodsOf(corrected)).at(-1));
  });

  it("stops new deliveries when the data provider withdraws, keeps the history, and hands it to the restore test", async () => {
    const other = await prepare(corrected, "grant-2");
    await checkNotice("second-notice", {}, "grant-2"); await approvePackage(other.packageDigest, "grant-2-approval", "grant-2");
    await withdrawLedger(repository);
    expect(await exporting("after-withdrawal", "grant-2")).toEqual([`gap_source_not_current:${corrected.runId}`, `gap_source_not_shareable:${corrected.runId}`]);
    const report = (await call("chair", "GET", `${reports}/${reportId}`)).body;
    expect(report).toMatchObject({ status: "not_released", blocked: ["source_rights_lapsed"] });
    expect((await call("finance", "POST", "/v1/financial/cash-runs", {}, "after")).status).not.toBe(200);
    // Everything that happened stays on record, and no audit event repeats an amount or a reason.
    const events = await admin`select kind, payload::text as payload from audit_events where organization_id = ${ORG} and subject_id in (${reportId}, 'grant-1') order by created_at`;
    for (const kind of ["report.issue.recorded", "report.review.recorded", "report.opening.recorded", "funding.package.recorded", "funding.review.recorded", "funding.export.recorded", "funding.submission.recorded", "funding.obligation.recorded"]) expect(events.map(event => event.kind)).toContain(kind);
    expect(events.map(event => event.payload).join()).not.toMatch(/140000|overstated|corrected|FICTIONAL/);
    if (process.env.TEST_JOURNEY_HANDOFF) writeFileSync(process.env.TEST_JOURNEY_HANDOFF, JSON.stringify({ reportId, copyId, runId: corrected.runId, report, trail: await funding("finance").auditTrail(PROJECT, "grant-1"), application: await funding("finance").inspect(PROJECT, "grant-1"), auditEvents: events.length }));
  });
});
