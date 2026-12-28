// #1513: one synthetic institution's case from authorized data to a funding decision and its reversal, on stored records. Real runs of the
// pinned cash producer, the real funding-gap calculation, the HTTP routes for every step, and the application role without BYPASSRLS.
// scripts/test-institutional-reports.sh runs the cases in order, then restores the database and runs institutional-journey-restore.test.ts.
import { spawn } from "node:child_process";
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
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { verifyExport } from "../../schemas/src/domain/audit-export.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { createRequestQuota } from "../../../apps/api/src/request-quota.js";
import { journey, scenarioInputs } from "./cash-journey-fixture.js";
import { dataset, grantFor, ledger, policy, profile, sha as digestOf } from "./dataset-uploads-fixture.js";
import { approvedRun, fundingOver, id, INTERNAL, openApp, ORG, OTHER, OTHER_MODEL, PROJECT, provision, provisionOther, subject, withdrawLedger, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_JOURNEY_DATABASE_URL, FAR = "2098-01-01T00:00:00Z";
const reports = `/v1/projects/${PROJECT}/reports`, sha = (text: string) => createHash("sha256").update(text).digest("hex");
type Run = Awaited<ReturnType<typeof approvedRun>>;
type Period = { startDate: string; openingMinor: string; inflowsMinor: string; outflowsMinor: string };

describe.skipIf(!url)("one institution's case on stored records", () => {
  let admin: postgres.Sql, repository: Repository, second: Repository, call: Call, elsewhere: Call, base: Run, corrected: Run;
  let reportId: string, copyId: string, firstPackage: string, secondPackage: string, need: string, otherCall: Call, otherReport: string, otherRows: Record<string, string>;
  const funding = (person: Person, api: Call = call) => fundingOver(api, person);
  const open = (person: Person = "board", key?: string, api = call) => api(person, "POST", `/v1/report-copies/${copyId}/openings`, { purpose: "board-meeting" }, key);
  const request = (run: Run) => ({ audience: "board", runId: run.runId, cashReviewId: run.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" });
  const decide = (person: Person, subjectDigest: string) => call(person, "POST", `${reports}/${reportId}/decisions`, { kind: "decide", subjectDigest, decision: "approve", rationale: "Agrees with the run", conditions: [] });
  const periodsOf = async (run: Run, projectId = PROJECT): Promise<Period[]> => { const got = await call("finance", "GET", `/v1/financial/cash-runs/${run.runId}/artifact`); expect([projectId, got.status]).toEqual([projectId, 200]); return got.body.result.periods; };
  async function prepare(run: Run, applicationId: string, projectId = PROJECT, cutoff = "2026-01-05", start = "2026-02-01") {
    // The first 13 weeks from February, calculated by the API from the approved run itself. The run is its own monthly plan here.
    const made = await call("finance", "POST", `/v1/projects/${projectId}/funding/gaps`, { datedRunId: run.runId, planRunId: run.runId, entityId: projectId, cutoff, start, reserveMinor: "900000",
      restrictedOpeningMinor: "0", restrictedOpeningSource: "fictional-bank-letter", datedReceipts: [], planReceipts: [], contributions: [] });
    expect(made).toMatchObject({ status: 201, body: { planIsIndependent: false } });
    const { gap } = made.body, minor = gap.base.minimumTimelyContributionMinor as string;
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

  /** A fingerprint of every row in one institution, table by table. */
  async function rowsIn(organizationId: string) {
    const tables = await admin`select c.table_name as name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'organization_id' and t.table_type = 'BASE TABLE' order by 1`;
    const found: Record<string, string> = {};
    for (const { name } of tables) {
      const [{ n, seen }] = await admin`select count(*)::int as n, md5(coalesce(string_agg(r::text, '|' order by r::text), '')) as seen from ${admin(name)} r where organization_id = ${organizationId}` as unknown as [{ n: number; seen: string }];
      if (n) found[name] = `${n} ${seen}`;
    }
    return found;
  }

  beforeAll(async () => {
    admin = postgres(url!, { max: 3, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); second = postgresRepository(url!);
    const opened = await openApp(repository);
    call = opened.call; elsewhere = (await openApp(second)).call;
    await provision(admin, repository, opened.producer);
    await provisionOther(admin, repository, opened.producer);
    otherCall = (await openApp(repository, { tenant: OTHER })).call;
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

  it("gives a second institution, where the same people work, a report of its own", async () => {
    const run = await approvedRun(otherCall, "base", "other-base", true, PROJECT, undefined, OTHER_MODEL);
    const made = (await otherCall("finance", "POST", reports, request(run))).body;
    for (const person of ["chair", "risk"] as const) await otherCall(person, "POST", `${reports}/${made.reportId}/decisions`, { kind: "decide", subjectDigest: made.subjectDigest, decision: "approve", rationale: "Agrees with the run", conditions: [] });
    otherReport = made.reportId;
    expect((await otherCall("chair", "GET", `${reports}/${otherReport}`)).body.status).toBe("released");
    // Neither institution can reach the other's report, whoever asks.
    expect((await call("chair", "GET", `${reports}/${otherReport}`)).status).toBe(404);
    expect((await otherCall("chair", "GET", `${reports}/${reportId}`)).status).toBe(404);
    otherRows = await rowsIn(OTHER);
    expect(otherRows).toMatchObject({ domain_cash_runs: expect.stringMatching(/^1 /), domain_report_records: expect.stringMatching(/^3 /) });
  });

  it("carries the same run into a funding application that a second person approves", async () => {
    const first = await prepare(base, "grant-1");
    ({ minor: need, packageDigest: firstPackage } = first);
    // February opens at 9,700.00 and three months of 1,500.00 leave before each 1,200.00 arrives. The lowest point is 7,600.00 on 30 April.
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

  it("takes the institution's own ledger file through quarantine into a reviewed report, and lets no copy leave", async () => {
    const root = `/v1/projects/${INTERNAL}`, uploads = `${root}/dataset-uploads`, provider = "fixture", scope = { tenantId: ORG, projectId: INTERNAL };
    // The production register, not the test one: a member's own file may be calculated on, and nothing made from it may be passed on (#1257).
    const datasets = createProvisionedDatasetRepository(repository, { organizationId: ORG, subject: subject("finance") });
    await datasets.register(dataset(ORG, { id: "cash-ledger", scope, providerId: provider }));
    const terms = (version: number, change: object = {}) => datasets.policy(policy(version, { id: `cash-ledger-${version}`, datasetId: "cash-ledger", scope, providerId: provider, ...change }));
    await terms(1);
    await admin`update domain_project_grants set permissions = permissions || '{datasets:read}' where project_id = ${INTERNAL} and user_id = ${id("risk")}`;
    // The file becomes available here today, so the run and the funding need may only look forward from tomorrow.
    const day = (time: number) => new Date(time).toISOString().slice(0, 10), now = new Date(), month = (offset: number, date = 1) => day(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, date));
    const bytes = ledger("Own", [`E1,invoice,${month(-1, 2)},Acme NOTE,INV-1,USD,"1,200.00",`, `E2,receipt,${month(-1, 10)},Acme NOTE,INV-1,USD,"1,200.00",`, `E3,disbursement,${month(-1, 28)},Fictional Rent,,USD,"1,500.00",`]);
    const granted = await call("finance", "POST", uploads, grantFor(bytes, { datasetId: "cash-ledger" })), upload = `${uploads}/${granted.body.id}`;
    expect(granted.status).toBe(201);
    const policyFor = (snapshot: string) => admin`update domain_cash_policies set snapshot_ids = ARRAY[${snapshot}] where project_id = ${INTERNAL}`;
    expect((await call("finance", "POST", `${upload}/parts/1`, bytes)).status).toBe(201);
    expect((await call("finance", "POST", `${upload}/completion`, {})).body.state).toBe("queued");
    // 10,300.00 less a net 300.00 leaves the 10,000.00 the run opens with. The test compares the two: no service does yet.
    const control = { rows: 3, currencies: { USD: { openingCash: "1030000", openingReceivable: "0", closingCash: scenarioInputs.base!.openingCashMinor, closingReceivable: "0" } } };
    expect((await call("finance", "POST", `${upload}/checks`, { profile, control })).body).toMatchObject({ state: "reconciled", check: { exceptions: [], refused: null } });
    const snapshot = `upload-${granted.body.id}`, decision = { decision: "admit", sha256: digestOf(bytes), reason: "Agrees with the bank statement" };
    await expect(policyFor(snapshot)).rejects.toThrow("cash policy does not match"); // Still in quarantine, so there is no snapshot to calculate on.
    expect((await call("finance", "POST", `${upload}/reviews`, decision)).status).not.toBeLessThan(400); // Not by the person who sent it.
    expect((await call("risk", "POST", `${upload}/reviews`, decision)).body).toMatchObject({ state: "admitted", snapshot: { id: snapshot, use: "permitted" } });
    await policyFor(snapshot);
    const run = await approvedRun(call, "base", "own-file-base", true, INTERNAL, month(1));
    const [{ datasets: used }] = await admin`select m.manifest->'body'->'datasets' as datasets from domain_cash_runs r join domain_run_manifests m on m.id = r.manifest_id where r.id = ${run.runId}` as unknown as [{ datasets: object[] }];
    expect(used).toEqual([expect.objectContaining({ datasetId: "cash-ledger", snapshotId: snapshot })]);
    const made = (await call("finance", "POST", `${root}/reports`, request(run))).body, report = `${root}/reports/${made.reportId}`;
    for (const person of ["chair", "risk"] as const) await call(person, "POST", `${report}/decisions`, { kind: "decide", subjectDigest: made.subjectDigest, decision: "approve", rationale: "Agrees with the run", conditions: [] });
    expect((await call("reader", "GET", report)).body).toMatchObject({ status: "released", source: { artifactSha256: run.sha256 } });
    expect((await call("finance", "POST", `${report}/copies`, { recipientId: id("board"), purpose: "board-meeting", expiresAt: FAR, allowedFigureIds: ["opening"], minimumContributors: 5 })).body).toEqual({ error: "report_redistribution_not_permitted" });
    const { packageDigest } = await prepare(run, "own-file-grant", INTERNAL, day(now.getTime() + 86_400_000), month(2));
    await checkNotice("own-file-notice", {}, "own-file-grant", INTERNAL);
    await approvePackage(packageDigest, "own-file-approval", "own-file-grant", INTERNAL);
    expect(await exporting("own-file-export", "own-file-grant", INTERNAL)).toEqual([`gap_source_not_shareable:${run.runId}`]);
    // Wider terms than the register allows do not help: the next file is refused before a byte arrives.
    await terms(2, { permittedUses: ["derived_artifact", "marketplace_redistribution"], permittedOutputs: ["derived_artifact", "aggregate_metrics"] });
    expect((await call("finance", "POST", uploads, grantFor(ledger("Next"), { datasetId: "cash-ledger" }))).body).toEqual({ error: "dataset_policy_exceeds_source" });
    await terms(3);
    // Withdrawing the file stops the result, the report and the rows made from it.
    expect((await call("finance", "POST", `${upload}/withdrawal`, { reason: "Sent in error" })).body.state).toBe("withdrawn");
    expect((await call("reader", "GET", report)).body).toMatchObject({ status: "not_released", blocked: expect.arrayContaining(["source_rights_lapsed"]) });
    expect((await call("finance", "GET", `/v1/financial/cash-runs/${run.runId}/artifact`)).status).not.toBe(200);
    expect((await call("finance", "GET", `${upload}/rows`)).status).not.toBe(200);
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

  const calculate = (api: Call, key: string) => api("finance", "POST", "/v1/financial/cash-runs", { modelId: journey.model, modelVersion: 1, scenarioId: journey.scenarios.downside.id, projectId: PROJECT, proofRequired: false, input: scenarioInputs.downside }, key);

  it("keeps a failed calculation as a failure that nothing can be built on", async () => {
    const broken = (await openApp(repository, { produce: async () => ({ reason: "cash_producer_execution_failed", exitCode: 1 }) })).call;
    const failed = await calculate(broken, "failed-run");
    expect(failed).toMatchObject({ status: 422, body: { wire: { status: "failed", reason: "cash_producer_execution_failed" }, receipt: null, artifact: null } });
    // The same request does not quietly become a success once the service works again. A new request does the work.
    expect(await calculate(call, "failed-run")).toMatchObject({ status: 422, body: { runId: failed.body.runId } });
    const review = await call("finance", "POST", `/v1/financial/cash-runs/${failed.body.runId}/reviews`, { reviewerIds: [id("chair"), id("risk")], reason: "Synthetic review" });
    expect(review.status).not.toBe(201);
    expect((await call("finance", "GET", `/v1/financial/cash-runs/${failed.body.runId}/artifact`)).status).toBe(404);
    expect((await calculate(call, "after-failure")).status).toBe(200);
  });

  it("refuses work over the request limit and records none of it", async () => {
    let time = Date.now();
    const quota = createRequestQuota({ principal: { burst: 1, perMinute: 1 }, institution: { burst: 100, perMinute: 100 } }, () => time), limited = (await openApp(repository, { quota })).call;
    expect((await calculate(limited, "within-limit")).status).toBe(200);
    const before = await rowsIn(ORG);
    expect(await calculate(limited, "over-limit")).toEqual({ status: 429, body: { error: "too_many_requests" } });
    expect(await rowsIn(ORG)).toEqual(before);
    expect((await limited("finance", "GET", `${reports}/${reportId}`)).body.status).toBe("released"); // Reading still works.
    time += 60_000;
    expect((await calculate(limited, "over-limit")).status).toBe(200);
  });

  it("stops everything made with a recalled model, and brings the same report back when the recall is lifted", async () => {
    const { packageDigest } = await prepare(corrected, "grant-3"), seen = (await call("reader", "GET", `${reports}/${reportId}`)).body;
    await checkNotice("recall-notice", {}, "grant-3"); await approvePackage(packageDigest, "recall-approval", "grant-3");
    const recall = (on: boolean) => admin`update domain_cash_policies set revoked_at = case when ${on} then now() end where organization_id = ${ORG} and project_id = ${PROJECT} and model_id = ${journey.model}`;
    await recall(true);
    expect(await calculate(call, "recalled-run")).toMatchObject({ status: 403, body: { error: "cash_use_not_authorized" } });
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body.status).toBe("not_released");
    expect(await exporting("while-recalled", "grant-3")).toEqual([`gap_source_not_current:${corrected.runId}`]);
    expect((await call("finance", "GET", `/v1/financial/cash-runs/${corrected.runId}/artifact`)).status).toBe(403);
    await recall(false);
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body).toEqual(seen);
    expect(await exporting("recall-lifted", "grant-3")).toMatchObject({ exported: true, packageDigest });
  });

  it("switches calculation off without losing a record, and back on to the same report", async () => {
    const seen = (await call("reader", "GET", `${reports}/${reportId}`)).body, before = await rowsIn(ORG), off = (await openApp(repository, { cashOff: true })).call;
    expect((await calculate(off, "switched-off")).status).toBe(503);
    expect(await off("reader", "GET", `${reports}/${reportId}`)).toEqual({ status: 503, body: { error: "report_service_unavailable" } });
    expect((await off("finance", "GET", `/v1/projects/${INTERNAL}/dataset-uploads`)).status).toBe(200); // Other modules go on.
    expect(await rowsIn(ORG)).toEqual(before);
    expect((await call("reader", "GET", `${reports}/${reportId}`)).body).toEqual(seen);
  });

  it("gives an auditor the record of the case without a name or an amount, and stops when the grant is revoked", async () => {
    const grant = { auditorId: id("audit"), policyRevision: "policy-1", from: new Date(Date.now() - 86_400_000).toISOString(), until: new Date(Date.now() + 30 * 86_400_000).toISOString(), pageLimit: 100, reason: "Synthetic annual review" };
    const types = (await admin`select distinct subject_type from audit_events where organization_id = ${ORG} and subject_id in (${reportId}, 'grant-1')`).map(row => row.subject_type as string);
    const { id: grantId } = (await call("finance", "POST", "/v1/audit-exports/grants", { ...grant, subjectTypes: types })).body;
    const made = await call("audit", "POST", "/v1/audit-exports", { grantId, filter: { from: null, until: null, actorRoles: null, kinds: null, subjectTypes: null, results: null } }), rows: { kind: string }[] = [];
    expect(made.status).toBe(201);
    for (let after: number | null = 0; after !== null;) { const page = await call("audit", "POST", `/v1/audit-exports/${made.body.id}/pages`, { after, limit: 100 }); expect(page.status).toBe(200); rows.push(...page.body.rows); after = page.body.next; }
    expect(await verifyExport(made.body.manifest, rows, made.body.manifestDigest)).toEqual({ ok: true, problems: [], coverage: "authorized_subset" });
    const stored = await admin`select kind from audit_events where organization_id = ${ORG} and subject_type in ${admin(types)}`;
    expect(rows.map(row => row.kind).sort()).toEqual(stored.map(row => row.kind as string).sort());
    for (const hidden of [reportId, id("chair"), "overstated"]) expect(JSON.stringify(rows)).not.toContain(hidden);
    // A digest can hold these six digits by chance, so the amount is looked for outside the digests.
    expect(JSON.stringify(rows).replace(/\b[0-9a-f]{64}\b/g, "")).not.toContain("140000");
    await call("finance", "POST", `/v1/audit-exports/grants/${grantId}/revocation`, { reason: "Review finished" });
    expect((await call("audit", "POST", `/v1/audit-exports/${made.body.id}/pages`, { after: 0, limit: 100 })).status).not.toBe(200);
  });

  it("stops new deliveries when the data provider withdraws, keeps the history, and hands it to the restore test", async () => {
    const other = await prepare(corrected, "grant-2");
    await checkNotice("second-notice", {}, "grant-2"); await approvePackage(other.packageDigest, "grant-2-approval", "grant-2");
    const application = `/v1/projects/${PROJECT}/funding/applications/grant-2`, before = (await call("finance", "GET", `${application}/working-copy`)).body;
    expect(before).toMatchObject({ withheld: false, currency: "USD", minorDigits: 2 });
    await withdrawLedger(repository);
    // The amounts go from every page that restates them. What was agreed with the funder, and who decided what, stays.
    for (const [person, copy] of [["finance", "working-copy"], ["chair", "review-copy"]] as const) {
      const { body } = await call(person, "GET", `${application}/${copy}`);
      expect(body).toMatchObject({ withheld: true, packageDigest: before.packageDigest, notice: before.notice });
      expect(JSON.stringify(body)).not.toMatch(/fundingGap|"application"|"preview"|Minor":"(?!5000000)/);
    }
    const shown = (await call("chair", "GET", `${reports}/${reportId}`)).body;
    expect(shown.projection.sections.flatMap((section: { rows: object[] }) => section.rows)).toEqual(expect.arrayContaining([expect.objectContaining({ minor: null, omission: "The permission to use this data has ended" })]));
    expect(JSON.stringify([shown.projection, shown.revisions])).not.toMatch(/Minor":"|"minor":"/);
    expect(shown.revisions.at(-1)).toMatchObject({ changes: [], changesWithheld: true });
    expect((await call("chair", "GET", `${reports}/${reportId}/copies/${copyId}`)).body).toEqual({ error: "report_source_rights_lapsed" });
    // An approval that lapsed as well does not hide that the permission ended.
    const reviewer = (on: boolean) => admin`update domain_project_grants set revoked_at = case when ${on}::boolean then null else now() end where organization_id = ${ORG} and project_id = ${PROJECT} and user_id = ${id("chair")}`;
    await reviewer(false);
    expect((await call("finance", "GET", `${reports}/${reportId}`)).body.blocked).toEqual(expect.arrayContaining(["source_approval_lapsed", "source_rights_lapsed"]));
    await reviewer(true);
    expect(await exporting("after-withdrawal", "grant-2")).toEqual([`gap_source_not_current:${corrected.runId}`, `gap_source_not_shareable:${corrected.runId}`]);
    const report = (await call("chair", "GET", `${reports}/${reportId}`)).body;
    expect(report).toMatchObject({ status: "not_released", blocked: ["source_rights_lapsed"] });
    expect((await call("finance", "POST", "/v1/financial/cash-runs", {}, "after")).status).not.toBe(200);
    // None of this case changed a row of the second institution, and its report still stands.
    expect(await rowsIn(OTHER)).toEqual(otherRows);
    expect((await otherCall("chair", "GET", `${reports}/${otherReport}`)).body.status).toBe("released");
    // Everything that happened stays on record, and no audit event repeats an amount or a reason.
    const events = await admin`select kind, payload::text as payload from audit_events where organization_id = ${ORG} and subject_id in (${reportId}, 'grant-1') order by created_at`;
    for (const kind of ["report.issue.recorded", "report.review.recorded", "report.opening.recorded", "funding.package.recorded", "funding.review.recorded", "funding.export.recorded", "funding.submission.recorded", "funding.obligation.recorded"]) expect(events.map(event => event.kind)).toContain(kind);
    expect(events.map(event => event.payload).join()).not.toMatch(/140000|overstated|corrected|FICTIONAL/);
    if (process.env.TEST_JOURNEY_HANDOFF) writeFileSync(process.env.TEST_JOURNEY_HANDOFF, JSON.stringify({ reportId, copyId, runId: corrected.runId, report, trail: await funding("finance").auditTrail(PROJECT, "grant-1"), application: await funding("finance").inspect(PROJECT, "grant-1"), auditEvents: events.length }));
  });
});
