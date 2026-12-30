// Every request that shows a figure of one cash result, before, during and after each way its permission can end (#1537, #1551, #1553, #1558, #1571).
// Real runs of the pinned cash producer, over HTTP, on PostgreSQL through the application role without BYPASSRLS. Synthetic data only.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { journey, scenarioInputs } from "./cash-journey-fixture.js";
import { approvedRun, fundingOver, id, openApp, ORG, PROJECT, provision, withdrawLedger, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_WITHHELD_DATABASE_URL, FAR = "2098-01-01T00:00:00Z", root = `/v1/projects/${PROJECT}`, reports = `${root}/reports`, funding = `${root}/funding`, application = `${funding}/applications/grant-1`;
type Request = readonly [Person, "GET" | "POST", string, unknown?];
type Answer = { status: number; shows: string[]; text: string };

describe.skipIf(!url)("every request that shows a figure of one result", () => {
  let admin: postgres.Sql, repository: Repository, app: Awaited<ReturnType<typeof openApp>>["app"], call: Call, requests: Record<string, Request>, figures: string[], before: Record<string, Answer>;
  const ask = async () => {
    const answers: Record<string, Answer> = {};
    for (const [name, [person, method, path, body]] of Object.entries(requests)) {
      const got = await app.request(path, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "Idempotency-Key": crypto.randomUUID() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), text = await got.text();
      answers[name] = { status: got.status, shows: figures.filter(figure => new RegExp(`(?<![\\d.,])${figure.replaceAll(".", "\\.")}(?!\\d)`).test(text)), text };
    }
    return answers;
  };

  beforeAll(async () => {
    if (!url) return;
    admin = postgres(url, { max: 2, onnotice: () => {} });
    const first = postgres(url, { max: 1, onnotice: () => {} });
    await migrate(drizzle(first), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) }); await first.end();
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url);
    const opened = await openApp(repository); ({ app, call } = opened);
    await provision(admin, repository, opened.producer);

    // One approved result, and everything that restates it: a released report, a recipient's copy, a replay, a funding need and an approved application.
    const run = await approvedRun(call, "base", "withheld"), runPath = `/v1/financial/cash-runs/${run.runId}`;
    const report = (await call("finance", "POST", reports, { audience: "board", runId: run.runId, cashReviewId: run.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" })).body, reportPath = `${reports}/${report.reportId}`;
    for (const person of ["chair", "risk"] as const) await call(person, "POST", `${reportPath}/decisions`, { kind: "decide", subjectDigest: report.subjectDigest, decision: "approve", rationale: "Agrees", conditions: [] });
    const copy = (await call("finance", "POST", `${reportPath}/copies`, { recipientId: id("board"), purpose: "board-meeting", expiresAt: FAR, allowedFigureIds: ["opening", "receipts", "payments", "closing", "lowest"], minimumContributors: 5 })).body.copies.at(-1);
    await call("chair", "POST", `${reportPath}/copies/${copy.copyId}/decisions`, { copyDigest: copy.copyDigest, decision: "approve", rationale: "Right figures" });
    const made = (await call("finance", "POST", `${funding}/gaps`, { datedRunId: run.runId, planRunId: run.runId, entityId: PROJECT, cutoff: "2026-01-05", start: "2026-02-01", reserveMinor: "900000", restrictedOpeningMinor: "0", restrictedOpeningSource: "fictional", datedReceipts: [], planReceipts: [], contributions: [] })).body;
    const minor = made.gap.base.minimumTimelyContributionMinor as string, source = made.gap.calculationSha256 as string;
    const prepared = await fundingOver(call, "finance").prepare(PROJECT, "grant-1", { fundingGap: made.gap, application: { id: "grant-1", projectId: PROJECT, applicantId: "applicant", preparedBy: id("finance"), audienceId: "fictional-funder", notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: source,
      requested: { currency: "USD", minor }, matchMinor: "0", budget: [{ id: "b1", label: "Pilot", minor, funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: "2097-09-01" }], claims: [{ id: "c1", text: "The reserve falls short", sourceDigest: source, ownerId: "finance", disclosure: "permitted", generated: false, reviewed: true }], attachments: [], requiredAttachmentIds: [] } });
    await fundingOver(call, "finance").checkNotice(PROJECT, "grant-1", "notice", { notice: { id: "call-1", revision: "r1", state: "open", deadline: FAR, currency: "USD", ceilingMinor: "5000000" }, sourceDigest: createHash("sha256").update("fictional").digest("hex") });
    await fundingOver(call, "chair").review(PROJECT, "grant-1", "approve", { packageDigest: prepared.packageDigest, decision: "approve", reason: "Reconciled", conditions: [], dissent: [] });
    // People write amounts into questions, so these are held back with the figures.
    const about = `${root}/questions`, wrote = `Is ${minor} right?`;
    for (const path of [`${about}/cash-results/${run.runId}`, `${about}/funding-applications/grant-1`]) await call("chair", "POST", path, { kind: "open", target: null, question: wrote, material: false, assigneeId: id("finance"), role: "preparer", dueAt: FAR });
    await call("finance", "POST", `${funding}/gaps/${made.id}/comparisons`, { options: [{ instrument: "grant", id: "grant", entityId: PROJECT, currency: "USD", source: "fictional", amountMinor: minor, expectedOn: "2026-02-01", settlementDays: 0, fees: [], awarded: true, restricted: false }] });
    await call("finance", "POST", `${runPath}/replays`, { mode: "exact_replay" });
    const [{ stored }] = await admin`select id as stored from domain_cash_replays where original_run_id = ${run.runId}` as unknown as [{ stored: string }], { receipt } = (await call("finance", "GET", runPath)).body;
    requests = {
      "the run": ["finance", "GET", runPath], "the list of runs": ["finance", "GET", `/v1/financial/cash-runs?projectId=${PROJECT}`], "the result": ["finance", "GET", `${runPath}/artifact`], "the result, for a reader": ["reader", "GET", `${runPath}/artifact`],
      "the explanation": ["finance", "GET", `${runPath}/explanations/first-shortfall`], "the historical view": ["finance", "GET", `${runPath}/historical`], "a new replay": ["finance", "POST", `${runPath}/replays`, { mode: "exact_replay" }], "a stored replay": ["finance", "GET", `${runPath}/replays/${stored}`],
      "the run's reviews": ["chair", "GET", `${runPath}/reviews`], "one review": ["chair", "GET", `${runPath}/reviews/${run.cashReviewId}`], "the reviewed export": ["finance", "GET", `${runPath}/reviews/${run.cashReviewId}/export`],
      "the same calculation again": ["finance", "POST", "/v1/financial/cash-runs", { modelId: journey.model, modelVersion: 1, scenarioId: journey.scenarios.base.id, projectId: PROJECT, proofRequired: false, input: scenarioInputs.base }],
      "the report": ["reader", "GET", reportPath], "the report, for its reviewer": ["chair", "GET", reportPath], "the list of reports": ["reader", "GET", reports], "the report's files": ["reader", "GET", `${reportPath}/files`],
      "the copy, for the project": ["finance", "GET", `${reportPath}/copies/${copy.copyId}`], "the copy, for its reader": ["board", "POST", `/v1/report-copies/${copy.copyId}/openings`, { purpose: "board-meeting" }], "the reader's list of copies": ["board", "GET", "/v1/report-copies"],
      "what the run affects": ["risk", "GET", `${root}/run-impacts/${run.runId}`],
      "the generic run": ["finance", "GET", `${root}/runs/${receipt.runId}`], "the generic attempt": ["finance", "GET", `${root}/attempts/${receipt.attemptId}`], "the generic receipt": ["finance", "GET", `${root}/receipts/${receipt.id}`],
      "the generic result": ["finance", "GET", `${root}/receipts/${receipt.id}/artifact`], "the generic warnings": ["finance", "GET", `${root}/receipts/${receipt.id}/warnings`],
      "the funding need": ["reader", "GET", `${funding}/gaps/${made.id}`], "the list of funding needs": ["reader", "GET", `${funding}/gaps`], "the shortlist": ["reader", "GET", `${funding}/shortlist`],
      "the application": ["reader", "GET", application], "the application to work on": ["finance", "GET", `${application}/working-copy`], "the application to review": ["chair", "GET", `${application}/review-copy`], "the application's history": ["finance", "GET", `${application}/audit`], "the application's export": ["finance", "POST", `${application}/exports`],
      "the ways to close the need": ["reader", "GET", `${funding}/gaps/${made.id}/comparisons`],
      "the questions about the result": ["reader", "GET", `${about}/cash-results/${run.runId}`], "the questions about the application": ["chair", "GET", `${about}/funding-applications/grant-1`], "the list of questions": ["finance", "GET", "/v1/questions"],
      "the audit log": ["finance", "GET", "/v1/audit"],
    };
    // Every amount the calculation produced, as stored and as shown, except the ones that people entered above.
    const amounts = new Set<string>(), walk = (value: unknown, key = ""): void => { if (typeof value === "string" && /Minor$/.test(key) && /^-?\d{4,}$/.test(value)) amounts.add(value.replace("-", "")); else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, Array.isArray(value) ? key : k); };
    walk((await call("finance", "GET", `${runPath}/artifact`)).body); walk(made.gap);
    for (const entered of ["900000", "5000000"]) amounts.delete(entered);
    figures = [...amounts].flatMap(value => { const major = value.slice(0, -2), cents = value.slice(-2); return [value, `${major}.${cents}`, `${major.replace(/\B(?=(\d{3})+$)/g, ",")}.${cents}`]; });
    before = await ask();
  }, 180_000);
  afterAll(async () => { vi.useRealTimers(); await repository?.close(); await admin?.end(); });

  /** What `/data/setup` says about the ledger behind the result, beside what using it does (#1537). */
  async function agrees(answers: Record<string, Answer>, calculate: true | string[], outside: true | string[]) {
    const { files } = (await call("finance", "GET", `${root}/dataset-setup/datasets/ledger/uses`)).body, said = Object.fromEntries(files[0].uses.map((row: { purpose: string; allowed: boolean; reasons: string[] }) => [row.purpose, row.allowed || row.reasons]));
    expect(said).toMatchObject({ calculate, send_outside: outside });
    for (const name of ["the result", "the same calculation again", "the report", "the funding need"]) expect([name, answers[name]!.shows.length > 0]).toEqual([name, calculate === true]);
    for (const name of ["the copy, for its reader", "the application's export"]) expect([name, answers[name]!.shows.length > 0]).toEqual([name, outside === true]);
  }
  /** Try every request again while `end` holds, put things back, and check that they answer as before. */
  async function during(end: () => Promise<unknown>, lift: () => Promise<unknown>) {
    await end();
    const answers = await ask();
    await lift();
    const again = await ask();
    for (const name of Object.keys(requests)) expect([name, again[name]!.status, again[name]!.shows]).toEqual([name, before[name]!.status, before[name]!.shows]);
    return answers;
  }
  const change = (sql: string) => admin.unsafe(sql), showing = (answers: Record<string, Answer>) => Object.keys(answers).filter(name => answers[name]!.shows.length);
  /** Nothing may show a figure, whoever asks, and the service refuses or explains: it does not fail. */
  function withheld(answers: Record<string, Answer>) {
    expect(showing(answers)).toEqual([]);
    expect(Object.entries(answers).filter(([, answer]) => ![200, 403, 409].includes(answer.status)).map(([name, answer]) => `${name}: ${answer.status}`)).toEqual([]);
  }

  it("answers every request while the permission holds, and names the ones that show a figure", async () => {
    await agrees(before, true, true);
    expect(figures.length).toBeGreaterThan(30);
    expect(Object.entries(before).filter(([, answer]) => answer.status !== 200).map(([name]) => name)).toEqual([]);
    expect(showing(before)).toEqual(["the run", "the result", "the result, for a reader", "the explanation", "one review", "the reviewed export", "the same calculation again", "the report", "the report, for its reviewer", "the report's files",
      "the copy, for the project", "the copy, for its reader", "the generic result", "the funding need", "the application to work on", "the application to review", "the application's export", "the ways to close the need", "the questions about the result", "the questions about the application"]);
  });

  it("withholds every figure while the model is recalled", async () => {
    withheld(await during(() => change(`update domain_cash_policies set revoked_at = now() where project_id = '${PROJECT}'`), () => change(`update domain_cash_policies set revoked_at = null where project_id = '${PROJECT}'`)));
  }, 60_000);

  it("withholds every figure once the permission has expired", async () => {
    let expired: unknown;
    withheld(await during(async () => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2099-01-02T00:00:00Z") }), async () => { expired = (await call("finance", "GET", `${root}/dataset-setup/datasets/ledger/uses`)).body.files[0].uses; vi.useRealTimers(); }));
    expect(expired).toMatchObject([{ purpose: "calculate", allowed: false, reasons: ["terms_expired"] }, {}, { purpose: "send_outside", allowed: false, reasons: ["terms_expired"] }, { allowed: false }]);
  }, 60_000);

  async function lost(end: string, lift: string) {
    const people = `where project_id = '${PROJECT}' and user_id in ('${id("finance")}', '${id("reader")}')`, answers = await during(() => change(`update domain_project_grants set ${end} ${people}`), () => change(`update domain_project_grants set ${lift} ${people}`));
    for (const [name, [person, , path]] of Object.entries(requests)) {
      if (path === "/v1/audit") continue; // An owner reads the institution's log without a grant on the project. It shows no figure.
      if (path === "/v1/questions") { expect(JSON.parse(answers[name]!.text)).toEqual({ unread: 0, items: [] }); continue; }
      if (person === "finance" || person === "reader") expect([name, [403, 404].includes(answers[name]!.status), answers[name]!.shows]).toEqual([name, true, []]);
      else expect([name, answers[name]!.shows]).toEqual([name, before[name]!.shows]);
    }
  }
  it("answers a person whose access was revoked with nothing, and the others as before", () => lost("revoked_at = now()", "revoked_at = null"), 60_000);
  it("answers a person whose access has expired with nothing, and the others as before", () => lost("expires_at = now() - interval '1 second'", "expires_at = null"), 60_000);

  it("stops everything that leaves the project, or that rests on the review, when a reviewer leaves", async () => {
    const grant = `where project_id = '${PROJECT}' and user_id = '${id("chair")}'`, answers = await during(() => change(`update domain_project_grants set revoked_at = now() ${grant}`), () => change(`update domain_project_grants set revoked_at = null ${grant}`));
    // The right to the data still holds, so people inside the project go on reading the result and an unreleased report.
    expect(showing(before).filter(name => !answers[name]!.shows.length)).toEqual(["one review", "the reviewed export", "the report, for its reviewer", "the copy, for its reader", "the funding need", "the application to review", "the application's export", "the ways to close the need", "the questions about the application"]);
    expect(JSON.parse(answers["the report"]!.text)).toMatchObject({ status: "not_released", blocked: expect.arrayContaining(["source_approval_lapsed"]) });
  }, 60_000);

  // Last, because nothing brings these figures back.
  it("withholds every figure for good when the provider withdraws the data", async () => {
    await withdrawLedger(repository);
    const answers = await ask();
    withheld(answers); await agrees(answers, ["terms_ended"], ["terms_ended"]);
  }, 60_000);
});
