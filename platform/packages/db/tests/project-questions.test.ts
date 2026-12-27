// #1558: questions about a cash result and a funding application over HTTP on PostgreSQL, through the application role without BYPASSRLS.
// Real runs of the pinned cash producer. Every person, funder and amount is fictional.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approvedRun, fundingOver, id, openApp, ORG, OTHER, PROJECT, provision, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_QUESTION_DATABASE_URL, FAR = "2098-01-01T00:00:00Z", root = `/v1/projects/${PROJECT}`, evidenceSha256 = "e".repeat(64);

describe.skipIf(!url)("questions about results and applications on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, call: Call, run: Awaited<ReturnType<typeof approvedRun>>, gap: { calculationSha256: string; base: { minimumTimelyContributionMinor: string } };
  const cash = () => `${root}/questions/cash-results/${run.runId}`, pilot = `${root}/questions/funding-applications/pilot`;
  const ask = (change: object = {}) => ({ kind: "open", target: null, question: "Is this right?", material: true, assigneeId: id("finance"), role: "preparer", dueAt: FAR, ...change });
  const say = (person: Person, path: string, body: object, key?: string) => call(person, "POST", path, body, key), read = (person: Person, path: string) => call(person, "GET", path);
  const inbox = async (person: Person) => (await read(person, "/v1/questions")).body.items.map((item: { subjectType: string; threadId: string }) => `${item.subjectType} ${item.threadId}`);
  const prepare = (minor: string, key: string) => fundingOver(call, "finance").prepare(PROJECT, key, { fundingGap: gap, application: { id: "pilot", projectId: PROJECT, applicantId: "applicant", preparedBy: id("finance"), audienceId: "fictional-funder", notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: gap.calculationSha256,
    requested: { currency: "USD", minor }, matchMinor: "0", budget: [{ id: "b1", label: "Pilot", minor, funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: "2097-09-01" }], claims: [], attachments: [], requiredAttachmentIds: [] } });
  const approve = (person: Person, packageDigest: string, key: string) => fundingOver(call, person).review(PROJECT, "pilot", key, { packageDigest, decision: "approve", reason: "Reconciled", conditions: [], dissent: [] });
  const grants = (person: Person, revoked: boolean) => admin`update domain_project_grants set revoked_at = ${revoked ? new Date() : null} where user_id = ${id(person)} and project_id = ${PROJECT}`;

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    const first = postgres(url!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(first), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) }); await first.end();
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
    const opened = await openApp(repository); ({ call } = opened);
    await provision(admin, repository, opened.producer);
    run = await approvedRun(call, "base", "asked", false);
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), admin?.end()]); });

  it("keeps an approval of a cash result back until somebody else answers the question about an assumption", async () => {
    const decide = (person: Person, decision = "approve") => call(person, "POST", `/v1/financial/cash-runs/${run.runId}/reviews/${run.cashReviewId}/decisions`, { decision, reason: "Recomputed" });
    const reserve = ask({ target: { type: "assumption", id: "threshold" }, question: "Why is the threshold this low?" }), asked = await say("chair", cash(), reserve, "once");
    expect(asked).toMatchObject({ status: 201, body: { subjectType: "cash_result", revision: 1, sha256: run.sha256, mayAsk: true, questions: [{ threadId: "question-1", state: "open", blocks: "unresolved", askedBy: id("chair"), target: { label: "Cash threshold" } }] } });
    // The value is the one the run was calculated from.
    const { input } = (await read("finance", `/v1/financial/cash-runs/${run.runId}/artifact`)).body;
    expect(asked.body.questions[0].target.now).toEqual({ minor: input.thresholdMinor, currency: "USD", minorDigits: 2 });
    // A repeated request is the same question. The key cannot carry another one.
    expect((await say("chair", cash(), reserve, "once")).body).toEqual(asked.body);
    expect((await say("chair", cash(), ask(), "once")).body).toEqual({ error: "idempotency_conflict" });
    expect((await decide("risk")).body).toEqual({ error: "cash_question_open" });
    // A comment does not answer it, nobody settles their own question, and an old page is told so.
    expect((await say("finance", cash(), { kind: "comment", threadId: "question-1", revision: 1, body: "The board set it.", mentions: [id("risk")] })).body.questions[0]).toMatchObject({ state: "open", blocks: "unresolved", revision: 2 });
    const answer = { kind: "resolve", threadId: "question-1", rationale: "Set by the board", evidenceSha256 };
    expect((await say("chair", cash(), { ...answer, revision: 2 })).body).toEqual({ error: "question_not_yours" });
    expect((await say("finance", cash(), { ...answer, revision: 1 })).body).toEqual({ error: "question_edit_conflict" });
    expect((await decide("risk")).body).toEqual({ error: "cash_question_open" });
    expect((await say("finance", cash(), { ...answer, revision: 2 })).body.questions[0]).toMatchObject({ state: "resolved", blocks: null, evidenceSha256 });
    // The answer is not an approval. Each reviewer still decides.
    expect((await read("chair", `/v1/financial/cash-runs/${run.runId}/reviews/${run.cashReviewId}`)).body.effectiveStatus).toBe("pending");
    expect((await decide("risk")).status).toBe(200);
    expect((await decide("chair")).body.effectiveStatus).toBe("approved");
    // One that is not important stops nothing, and a later one leaves the approval that was given.
    expect((await say("audit", cash(), ask({ material: false }))).body.questions.at(-1).blocks).toBeNull();
    expect((await read("chair", `/v1/financial/cash-runs/${run.runId}/reviews/${run.cashReviewId}`)).body.effectiveStatus).toBe("approved");
  });

  it("stops an application until a question is answered, and asks it again of a corrected version with both amounts", async () => {
    gap = (await call("finance", "POST", `${root}/funding/gaps`, { datedRunId: run.runId, planRunId: run.runId, entityId: PROJECT, cutoff: "2026-01-05", start: "2026-02-01", reserveMinor: "900000", restrictedOpeningMinor: "0", restrictedOpeningSource: "fictional", datedReceipts: [], planReceipts: [], contributions: [] })).body.gap;
    const minor = gap.base.minimumTimelyContributionMinor, first = await prepare(minor, "one");
    await fundingOver(call, "finance").checkNotice(PROJECT, "pilot", "notice", { notice: { id: "call-1", revision: "r1", state: "open", deadline: FAR, currency: "USD", ceilingMinor: "5000000" }, sourceDigest: createHash("sha256").update("fictional").digest("hex") });
    await say("chair", pilot, ask({ target: { type: "metric", id: "requested" }, question: "Is the margin included?" }));
    await expect(approve("risk", first.packageDigest, "early")).rejects.toThrow("funding_question_open");
    expect((await fundingOver(call, "finance").inspect(PROJECT, "pilot")).reasons).toContain("question_open");
    const answer = { kind: "resolve", threadId: "question-1", rationale: "Yes", evidenceSha256 };
    await say("finance", pilot, { ...answer, revision: 1 });
    await approve("risk", first.packageDigest, "now");
    expect(await fundingOver(call, "finance").inspect(PROJECT, "pilot")).toMatchObject({ stage: "approved", reasons: [] });
    // A question after the approval stops the file as well.
    const late = await say("audit", pilot, ask({ question: "One more" }));
    expect((await fundingOver(call, "finance").exportPackage(PROJECT, "pilot", "stopped")).reasons).toEqual(["question_open"]);
    await say("finance", pilot, { ...answer, threadId: late.body.questions.find((q: { state: string }) => q.state === "open").threadId, revision: 1 });
    // The corrected version has another amount. The answered question comes back, with the amount then and now.
    const higher = String(BigInt(minor) + 100n), second = await prepare(higher, "two"), again = (await read("chair", pilot)).body.questions[0];
    expect(again).toMatchObject({ state: "resolved", blocks: "asked_of_older_revision", askedOfRevision: 1, target: { asked: { minor }, now: { minor: higher } } });
    await expect(approve("risk", second.packageDigest, "older")).rejects.toThrow("funding_question_open");
    expect((await say("chair", pilot, { kind: "carry_forward", threadId: "question-1", revision: again.revision })).body.questions[0]).toMatchObject({ state: "open", blocks: "unresolved", askedOfRevision: 2, evidenceSha256: null });
  });

  it("lists open questions by due date without their text, and drops them when the person or the data loses access", async () => {
    await say("chair", cash(), ask({ dueAt: "2097-01-01T00:00:00Z", question: "Sooner, 900000" }));
    const listed = await read("finance", "/v1/questions");
    expect(listed.body.items.map((item: { dueAt: string }) => item.dueAt)).toEqual([...listed.body.items.map((item: { dueAt: string }) => item.dueAt)].sort());
    expect(listed.body.items[0]).toEqual({ threadId: "question-5", dueAt: "2097-01-01T00:00:00Z", ownerId: id("finance"), role: "preparer", evidence: "missing", overdue: false, projectId: PROJECT, subjectType: "cash_result", subjectId: run.runId });
    expect(JSON.stringify(listed.body)).not.toContain("900000");
    expect(await inbox("chair")).toEqual([]);
    const all = await inbox("finance"); expect(all).toContain("funding_application question-1");
    // Without access there is nothing: no list, no count, and the same answer as for an object that does not exist.
    await grants("finance", true);
    expect((await read("finance", "/v1/questions")).body).toEqual({ unread: 0, items: [] });
    expect(await read("finance", pilot)).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect((await read("chair", pilot)).body.questions[0].blocks).toBe("assignee_left");
    // Somebody else takes over, and the record keeps both people.
    const moved = await say("chair", pilot, { kind: "reassign", threadId: "question-1", revision: (await read("chair", pilot)).body.questions[0].revision, assigneeId: id("audit"), reason: "Left the project" });
    expect(moved.body.questions[0]).toMatchObject({ assigneeId: id("audit"), blocks: "unresolved" });
    expect(await inbox("audit")).toContain("funding_application question-1");
    await grants("finance", false);
    expect(await inbox("finance")).not.toContain("funding_application question-1");
    // While the model is recalled the amounts may not be shown, and people quote amounts in their questions.
    await admin`update domain_cash_policies set revoked_at = now() where project_id = ${PROJECT}`;
    for (const path of [pilot, cash()]) {
      const held = (await read("chair", path)).body;
      expect(held).toMatchObject({ withheld: true, mayAsk: false, figures: [] });
      for (const question of held.questions) { expect(question.question).toBeNull(); expect(question.target?.asked ?? null).toBeNull(); expect(question.target?.now ?? null).toBeNull(); expect(question.comments.every((c: { body: unknown }) => c.body === null)).toBe(true); }
      expect((await say("chair", path, ask())).body).toEqual({ error: "question_withheld" });
    }
    expect((await read("finance", "/v1/questions")).body.unread).toBe(0);
    await admin`update domain_cash_policies set revoked_at = null where project_id = ${PROJECT}`;
    expect(await inbox("audit")).toContain("funding_application question-1");
  });

  it("answers only people with a part in the project, and takes only questions that can be answered", async () => {
    // A reader sees questions about a result they can read. What is in an application they cannot see.
    expect((await read("reader", cash())).body).toMatchObject({ mayAsk: false, withheld: false });
    expect((await say("reader", cash(), ask())).body).toEqual({ error: "question_role_required" });
    expect((await read("reader", pilot)).status).toBe(404);
    for (const person of ["board", "outsider"] as const) for (const path of [cash(), pilot]) expect([403, 404], `${person} ${path}`).toContain((await read(person, path)).status);
    expect((await read("chair", `${root}/questions/funding-applications/none`)).status).toBe(404);
    expect((await read("chair", `${root}/questions/cash-results/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await read("chair", `${root}/questions/reports/pilot`)).body).toEqual({ error: "invalid_question" });
    for (const [change, error] of [[{ assigneeId: id("reader") }, "question_assignee_not_permitted"], [{ assigneeId: id("board") }, "question_assignee_not_permitted"], [{ dueAt: "2020-01-01T00:00:00Z" }, "question_due_in_past"],
      [{ target: { type: "metric", id: "invented" } }, "question_figure_unknown"], [{ question: " " }, "invalid_question"]] as const) expect((await say("chair", cash(), ask(change))).body, error).toEqual({ error });
    expect((await say("chair", cash(), { kind: "comment", threadId: "question-1", revision: 3, body: "x", mentions: [id("board")] })).body).toEqual({ error: "question_mention_not_permitted" });
    expect((await call("chair", "POST", cash(), ask(), "not a key")).body).toEqual({ error: "idempotency_key_required" });
    // A dropped application takes no more questions and leaves the list of the person who was asked.
    await fundingOver(call, "finance").withdraw(PROJECT, "pilot", "drop", { reason: "No longer needed" });
    expect((await say("chair", pilot, ask())).body).toEqual({ error: "question_subject_closed" });
    expect(await inbox("audit")).toEqual([]);
  });

  it("keeps the record: a changed row stops the approval, and nobody rewrites, skips or forges a step", async () => {
    const [last] = await admin`select * from domain_project_questions where subject_id = ${run.runId} order by sequence desc limit 1`;
    const step = (change: object) => admin`insert into domain_project_questions ${admin({ ...last, id: crypto.randomUUID(), sequence: last!.sequence + 1, previous_digest: last!.record_digest, record: admin.json(last!.record), idempotency_key: crypto.randomUUID(), ...change } as never)}`;
    await expect(step({ sequence: last!.sequence + 2 })).rejects.toThrow("follows the last one");
    await expect(step({ previous_digest: "f".repeat(64) })).rejects.toThrow("follows the last one");
    await expect(step({ actor_id: id("risk") })).rejects.toThrow("names its own author");
    await expect(step({ actor_id: id("reader"), record: admin.json({ ...last!.record, actorId: id("reader") }) })).rejects.toThrow("may not take part");
    await expect(step({ subject_id: crypto.randomUUID(), sequence: 1, previous_digest: null })).rejects.toThrow("stored object of its project");
    await expect(step({ record: admin.json({ kind: "resolve", threadId: last!.record.threadId, actorId: last!.actor_id }) })).rejects.toThrow("their own question");
    await expect(admin`update domain_project_questions set record = null where id = ${last!.id}`).rejects.toThrow("append-only");
    await expect(admin`delete from domain_project_questions where id = ${last!.id}`).rejects.toThrow("append-only");
    const other = await admin.begin(async tx => { await tx.unsafe(`set local role ${DATABASE_ROLES.application}`); await tx`select set_config('gefi.organization_id', ${OTHER}, true)`; return (await tx`select count(*)::int as n from domain_project_questions`)[0]!.n; });
    expect(other).toBe(0);
    const audited = await admin`select kind, payload from audit_events where organization_id = ${ORG} and subject_type = 'project_questions'`;
    expect(audited.length).toBe((await admin`select count(*)::int as n from domain_project_questions`)[0]!.n);
    expect(JSON.stringify(audited)).not.toContain("threshold this low");
    const flip = (value: string) => admin.begin(async tx => { await tx`set local session_replication_role = replica`; await tx`update domain_project_questions set record = jsonb_set(record, '{question}', ${JSON.stringify(value)}::text::jsonb) where id = ${last!.id}`; });
    await flip("Something else");
    expect(await read("chair", cash())).toMatchObject({ status: 503, body: { error: "question_history_changed" } });
    await flip(last!.record.question);
    expect((await read("chair", cash())).status).toBe(200);
  });
});
