// #2262: the disabled assistant gate joined with the token ledger, on PostgreSQL through the restricted roles. Prices, evidence and
// answers are invented, and the provider is a function in this file: nothing outside is called.
//   TEST_ASSISTANCE_METERING_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CLAIM_CASES } from "../../../apps/api/src/generative/assistance-cases.fixture.js";
import { PROMPT_DIGEST, releaseStatus, type AssistanceEvent, type InferenceApproval } from "../../../apps/api/src/generative/inference-gate.js";
import { CallFailed, meteredAssist, operationKeyOf, type MeteredDependencies } from "../../../apps/api/src/generative/metered-assistance.js";
import { createTokenAllowance } from "../../../apps/api/src/token-allowance.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";

const url = process.env.TEST_ASSISTANCE_METERING_DATABASE_URL;
const ORG = "22620000-0000-4000-8000-000000000001", OTHER = "22620000-0000-4000-8000-000000000002", PROJECT = "assistance", MONTH = "2027-01", MODEL = "@cf/synthetic/test-model";
const people = { analyst: "github|22620011", colleague: "github|22620012", reviewer: "github|22620013", stranger: "github|22620014" };
type Person = keyof typeof people;
const userId = (who: Person) => `22620000-0000-4000-8000-0000000000${people[who].slice(-2)}`;
const good = CLAIM_CASES[0]!, suite = { digest: "a".repeat(64), caseIds: ["one"] };
const release = releaseStatus({ modelId: MODEL, promptDigest: PROMPT_DIGEST, suiteDigest: suite.digest, outcomes: [{ caseId: "one", passed: true }] }, suite, MODEL);
// 1,000 tokens cost at most 2,000 millionths, and one request of two attempts 4,000.
const quote = { revision: "invented-1", inputMicrosPerMillion: 500_000, outputMicrosPerMillion: 2_000_000 };
const approval = { id: "synthetic-approval", provider: "workers-ai", modelId: MODEL, gatewayId: "gw", licence: { id: "synthetic-licence", reviewedBy: "legal", reviewedOn: "2026-12-01" }, jurisdictions: ["CA"], dataClasses: ["synthetic"],
  purposes: ["explain"], retention: { logContent: false, cache: false }, costCapMicros: 1_000_000, expiresAt: "2027-06-30T00:00:00Z", releaseEvidence: release.enabled ? release.evidence : "" } as InferenceApproval;
const usage = { inputTokens: 300, outputTokens: 100 }, USED = 400, COST = 350;

describe.skipIf(!url)("metered assistance on PostgreSQL", () => {
  let sql: postgres.Sql, repo: Repository, clock: number, calls: number, events: AssistanceEvent[];
  const as = (role: string) => { const target = new URL(url!); target.username = role; target.password = "fixture-only"; return target.toString(); };
  const ledgerOf = (organizationId = ORG, repository = repo) => createTokenAllowance(repository, organizationId, { now: () => clock });
  const plan = (tokensPerMonth: number) => ledgerOf().setPlan({ fromMonth: MONTH, tokensPerMonth, reference: "synthetic-agreement" });
  type Call = MeteredDependencies["call"];
  type Options = { key?: string; question?: string; who?: Person; call?: Call; repository?: Repository; organizationId?: string; use?: Partial<MeteredDependencies>; metering?: object; cap?: number };
  const answer: Call = async () => ({ value: structuredClone(good.reply), usage });
  const ask = ({ key = "request-1", question = "Why?", who = "analyst", call = answer, repository = repo, organizationId = ORG, use = {}, metering = {}, cap }: Options = {}) => {
    let tick = 0;
    return meteredAssist({ operation: "explain_result", input: { sourceIds: ["bank"], question }, projectId: PROJECT, dataClass: "synthetic", jurisdiction: "CA" },
      { requestKey: key, run: { runId: "run-1", modelVersion: "runway-1.0.0" }, attempts: 2, tokensPerAttempt: 1_000, quote, timeoutMs: 5_000, ...metering },
      { approvals: [cap === undefined ? approval : { ...approval, costCapMicros: cap }], release: () => release, now: () => new Date(clock), record: event => events.push(event), retrieve: async () => structuredClone(good.sources),
        access: async () => ({ admission: { subjectId: people[who], tenantId: organizationId, projectIds: [PROJECT], permissions: ["evidence:read"] }, clientConsent: true, accessRevision: "r1" }),
        ledger: ledgerOf(organizationId, repository), organizationId, subject: people[who], clock: () => ++tick * 10, call: async (...args) => { calls++; return call(...args); }, ...use }, 0);
  };
  const state = async () => { const [tokens, assistance] = [await ledgerOf().report(MONTH), await ledgerOf().assistance(MONTH)]; return { left: tokens.remainingTokens, used: tokens.usedTokens, unsettled: tokens.unsettled.length, cost: assistance.costMicros, held: assistance.heldMicros, attempts: assistance.attempts, unknown: assistance.unknownAttempts }; };
  const settlements = async () => (await sql`select 1 from audit_events where kind = 'tokens.used'`).length;
  const grant = (who: Person, permissions: string[]) => sql`update domain_project_grants set permissions = ${permissions} where user_id = ${userId(who)}`;
  const until = async (done: () => Promise<boolean>) => { for (let i = 0; i < 100 && !await done(); i++) await new Promise(resolve => setTimeout(resolve, 20)); };

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    for (const org of [ORG, OTHER]) {
      await sql`insert into organizations(id, name, slug) values (${org}, ${org}, ${org})`;
      await sql`insert into domain_projects(organization_id, id) values (${org}, ${PROJECT})`;
    }
    for (const [who, org] of [["analyst", ORG], ["colleague", ORG], ["reviewer", ORG], ["stranger", OTHER]] as const) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${userId(who)}, ${who + "@example.test"}, 'Synthetic', ${people[who]})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${org}, ${userId(who)}, ${who === "reviewer" ? "admin" : "analyst"})`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, ${PROJECT}, ${userId(who)}, ${[]})`;
    }
    await sql.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    for (const role of [DATABASE_ROLES.application, DATABASE_ROLES.operator]) await sql.unsafe(`alter role ${role} password 'fixture-only'`);
    repo = postgresRepository(as(DATABASE_ROLES.application));
  }, 60_000);
  beforeEach(async () => {
    clock = Date.parse("2027-01-10T12:00:00Z"); calls = 0; events = [];
    for (const who of ["analyst", "colleague", "stranger"] as const) await grant(who, ["evidence:read"]);
    await grant("reviewer", ["evidence:read", "results:review"]);
    // A fresh chain for each test. Only the superuser can do this.
    await sql.unsafe("alter table audit_events disable trigger user"); await sql`delete from audit_events`; await sql.unsafe("alter table audit_events enable trigger user");
  });
  afterAll(async () => { await repo?.close(); await sql?.end(); });

  it("does no paid work while assistance is off or no price is known, and keeps the manual path", async () => {
    await plan(10_000);
    const before = await sql`select count(*)::int as n from audit_events`;
    expect(await ask({ use: { approvals: undefined } })).toMatchObject({ status: "blocked", reason: "no_approval", manualPath: "available", settlement: "none", attempts: 0 });
    expect(await ask({ metering: { quote: null } })).toMatchObject({ status: "blocked", reason: "cost_unknown", settlement: "none" });
    expect(await ask({ use: { release: () => ({ enabled: false, reason: "case_failed" }) } })).toMatchObject({ reason: "release_evidence_missing" });
    expect([calls, await sql`select count(*)::int as n from audit_events`]).toEqual([0, before]);
    expect(await ledgerOf().assistance(MONTH)).toMatchObject({ requests: 0, costMicros: 0, tokensPerAccepted: null, costMicrosPerAccepted: null, inference: { count: 0, medianMs: null } });
  });

  it("holds every attempt before the call and settles once with what was used", async () => {
    await plan(10_000);
    let during: Awaited<ReturnType<typeof state>> | undefined;
    const result = await ask({ call: async (...args) => { during = await state(); return answer(...args); } });
    expect(result).toMatchObject({ status: "supported", attempts: 1, settlement: "settled", review: "required", watermark: "DRAFT" });
    // The ledger answered while the call was running, so no lock was held.
    expect(during).toEqual({ left: 8_000, used: 0, unsettled: 1, cost: 0, held: 4_000, attempts: 1, unknown: 1 });
    expect(await state()).toEqual({ left: 10_000 - USED, used: USED, unsettled: 0, cost: COST, held: 0, attempts: 1, unknown: 0 });
    // A duplicate completion adds nothing, and another figure is refused.
    await ledgerOf().end(result.operationKey, 1, { outcome: "answered", usage }); await ledgerOf().close(result.operationKey);
    await expect(ledgerOf().end(result.operationKey, 1, { outcome: "answered", usage: { ...usage, outputTokens: 1 } })).rejects.toThrow("usage_conflict");
    await expect(ledgerOf().begin(people.analyst, result.operationKey)).rejects.toThrow("operation_closed");
    expect([await settlements(), (await state()).used]).toEqual([1, USED]);
  });

  it("lets concurrent requests near a cap take only what is there, in tokens and in cost", async () => {
    const second = postgresRepository(as(DATABASE_ROLES.application));
    try {
      const pair = (options: Options) => Promise.all([ask({ ...options, key: "left" }), ask({ ...options, key: "right", who: "colleague", repository: second })]);
      const hold: Call = async (...args) => { await new Promise(resolve => setTimeout(resolve, 300)); return answer(...args); };
      await plan(3_000);
      expect((await pair({ call: hold })).map(row => row.reason).sort()).toEqual(expect.arrayContaining([null, "tokens_exhausted"]));
      await plan(100_000);
      expect((await pair({ call: hold, cap: 7_999, question: "Again?" })).map(row => row.reason)).toEqual(expect.arrayContaining(["operation_conflict"]));
      const cost = await Promise.all([ask({ call: hold, cap: 7_999, key: "third" }), ask({ call: hold, cap: 7_999, key: "fourth", who: "colleague", repository: second })]);
      expect(cost.map(row => row.reason)).toEqual(expect.arrayContaining([null, "cost_cap_reached"]));
      expect(await ledgerOf().report(MONTH)).toMatchObject({ beyondReservedTokens: 0, unsettled: [] });
    } finally { await second.close(); }
  }, 30_000);

  it("never calls twice for one request, and refuses its key for anything else", async () => {
    await plan(10_000);
    const results = await Promise.all([ask(), ask(), ask()]);
    expect(results.map(row => row.reason).sort()).toEqual([null, "request_already_used", "request_already_used"].sort());
    expect([(await ask()).reason, calls, await settlements()]).toEqual(["request_already_used", 1, 1]);
    // Every part of the request is bound to its key.
    const changed: Record<string, Options> = {
      question: { question: "Why not?" }, run: { metering: { run: { runId: "run-2", modelVersion: "runway-1.0.0" } } }, version: { metering: { run: { runId: "run-1", modelVersion: "runway-1.0.1" } } },
      tokens: { metering: { tokensPerAttempt: 999 } }, attempts: { metering: { attempts: 1 } }, quote: { metering: { quote: { ...quote, revision: "invented-2" } } },
      evidence: { use: { retrieve: async () => { const sources = structuredClone(good.sources); sources[0]!.payload.limitations = ["Another limitation."]; return sources; } } },
    };
    for (const [name, options] of Object.entries(changed)) expect([name, (await ask(options)).reason]).toEqual([name, "operation_conflict"]);
    expect(calls).toBe(1);
    // The same key of another person is another request.
    expect(operationKeyOf(ORG, people.colleague, "request-1")).not.toBe(operationKeyOf(ORG, people.analyst, "request-1"));
    expect((await ask({ who: "colleague" })).status).toBe("supported");
  });

  it("gives everything back when the provider was not called", async () => {
    await plan(10_000);
    const base = ledgerOf(), result = await ask({ use: { ledger: { ...base, reserve: async (subject: string, operation: unknown) => { const done = await base.reserve(subject, operation); await grant("analyst", ["runs:read"]); return done; } } } });
    expect(result).toMatchObject({ status: "blocked", reason: "not_found", attempts: 0, settlement: "released" });
    expect([calls, await state()]).toEqual([0, { left: 10_000, used: 0, unsettled: 0, cost: 0, held: 0, attempts: 0, unknown: 0 }]);
    expect(events.at(-1)).toMatchObject({ reason: "not_found", costMicros: 0 });
    // The first attempt decides: a person without the permission cannot reserve either.
    expect(await ask({ key: "request-2" })).toMatchObject({ reason: "not_found", settlement: "none" });
  });

  it("retries inside the same hold and counts the failed attempt", async () => {
    await plan(10_000);
    const reported: Call = async (...args) => { if (calls === 1) throw new CallFailed("provider_error", { inputTokens: 300, outputTokens: 0 }); return answer(...args); };
    expect(await ask({ call: reported })).toMatchObject({ status: "supported", attempts: 2, settlement: "settled" });
    expect(await state()).toEqual({ left: 10_000 - USED - 300, used: USED + 300, unsettled: 0, cost: COST + 150, held: 0, attempts: 2, unknown: 0 });
    // Two attempts at most, whatever the provider does.
    calls = 0;
    expect(await ask({ key: "request-2", call: async () => { throw new CallFailed("provider_error", { inputTokens: 1, outputTokens: 0 }); } })).toMatchObject({ status: "blocked", reason: "inference_failed", attempts: 2, settlement: "settled" });
    expect([calls, await settlements()]).toEqual([2, 2]);
  });

  it("keeps an unknown charge until the provider's record is known", async () => {
    await plan(10_000);
    const lost: Call = async (...args) => { if (calls === 1) throw new Error("connection lost"); return answer(...args); };
    const result = await ask({ call: lost });
    expect(result).toMatchObject({ status: "supported", attempts: 2, settlement: "unsettled" });
    expect(await state()).toEqual({ left: 8_000, used: 0, unsettled: 1, cost: COST, held: 4_000 - COST, attempts: 2, unknown: 1 });
    expect((await ledgerOf().assistance(MONTH)).tokensPerAccepted).toBeNull();
    // No other total can be written over the attempts, and nothing can be released.
    await expect(ledgerOf().settle(result.operationKey, { inputTokens: 0, outputTokens: 0 })).rejects.toThrow("attempts_decide");
    await expect(ledgerOf().release(result.operationKey)).rejects.toThrow("attempt_started");
    // The operator states it from the provider's record, in the next month. It counts in the month of the request.
    clock = Date.parse("2027-02-02T00:00:00Z");
    const api = fileURLToPath(new URL("../../../apps/api", import.meta.url));
    const cli = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>(resolve => execFile(`${api}/node_modules/.bin/tsx`, ["src/token-allowance-cli.ts", ORG, ...args],
      { cwd: api, env: { ...process.env, TOKEN_ALLOWANCE_DATABASE_URL: as(DATABASE_ROLES.operator) } }, (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err })));
    expect(await cli("attempt", result.operationKey, "1", "250", "0")).toMatchObject({ code: 0, err: "" });
    expect(await cli("attempt", result.operationKey, "1", "251", "0")).toMatchObject({ code: 1, err: "usage_conflict\n" });
    expect(JSON.parse((await cli("assistance", MONTH)).out)).toMatchObject({ attempts: 2, unknownAttempts: 0, tokens: USED + 250 });
    expect(await state()).toMatchObject({ left: 10_000 - USED - 250, used: USED + 250, unsettled: 0, held: 0 });
    expect([(await ledgerOf().report("2027-02")).usedTokens, await settlements()]).toEqual([0, 1]);
  }, 30_000);

  it("holds a timed-out call and takes the late report without its text", async () => {
    await plan(10_000);
    let aborted = false, reply = () => {};
    const slow: Call = (_, __, ___, signal) => new Promise(resolve => { signal.addEventListener("abort", () => { aborted = true; }); reply = () => resolve({ value: structuredClone(good.reply), usage }); });
    const result = await ask({ call: slow, metering: { attempts: 1, timeoutMs: 50 } });
    expect(result).toMatchObject({ status: "blocked", reason: "inference_failed", attempts: 1, settlement: "unsettled" });
    expect(result).not.toHaveProperty("statements");
    expect([aborted, await state()]).toEqual([true, { left: 9_000, used: 0, unsettled: 1, cost: 0, held: 2_000, attempts: 1, unknown: 1 }]);
    reply();
    await until(async () => (await state()).unsettled === 0);
    expect([await state(), await settlements(), (await ask({ metering: { attempts: 1 } })).reason, calls]).toEqual([{ left: 10_000 - USED, used: USED, unsettled: 0, cost: COST, held: 0, attempts: 1, unknown: 0 }, 1, "request_already_used", 1]);
  });

  it("counts use beyond the hold, begins no further attempt and shows no negative balance", async () => {
    await plan(2_500);
    const over: Call = async () => { throw new CallFailed("provider_error", { inputTokens: 1_500, outputTokens: 1_500 }); };
    expect(await ask({ call: over })).toMatchObject({ attempts: 1, settlement: "settled" });
    expect(await ledgerOf().report(MONTH)).toMatchObject({ remainingTokens: 0, usedTokens: 3_000, beyondReservedTokens: 1_000 });
    expect((await ask({ key: "request-2" })).reason).toBe("tokens_exhausted");
    // Also while another attempt is still unknown: it is counted against the month at once.
    await ledgerOf().addCredit({ creditId: "pack", tokens: 5_000, expiresAt: null, reference: "synthetic-invoice" });
    const mixed: Call = async () => { if (calls === 2) throw new Error("lost"); throw new CallFailed("provider_error", { inputTokens: 900, outputTokens: 1_600 }); };
    calls = 1;
    const open = await ask({ key: "request-3", call: mixed, metering: { attempts: 3 } });
    expect(open).toMatchObject({ attempts: 2, settlement: "unsettled" });
    await plan(10_000);
    expect(await ledgerOf().report(MONTH)).toMatchObject({ remainingTokens: 10_000 - 3_000 - 500, credits: [{ remainingTokens: 2_000 }] });
    expect(await ledgerOf().assistance(MONTH)).toMatchObject({ beyondReservedTokens: 1_500, unknownAttempts: 1 });
  });

  it("does not call again after a restart, and closes what a stopped process left", async () => {
    await plan(10_000);
    // The process stops during the call: the attempt is recorded, its end is not.
    const stopped = postgresRepository(as(DATABASE_ROLES.application));
    void ask({ repository: stopped, call: () => new Promise(() => undefined), metering: { timeoutMs: 600_000 } });
    await until(async () => calls === 1);
    await stopped.close();
    const restarted = postgresRepository(as(DATABASE_ROLES.application));
    try {
      expect(await ask({ repository: restarted })).toMatchObject({ status: "blocked", reason: "request_already_used", settlement: "none" });
      expect([calls, await state()]).toEqual([1, { left: 8_000, used: 0, unsettled: 1, cost: 0, held: 4_000, attempts: 1, unknown: 1 }]);
      const key = operationKeyOf(ORG, people.analyst, "request-1"), ledger = ledgerOf(ORG, restarted);
      expect(await ledger.close(key)).toBe("unsettled");
      await ledger.end(key, 1, { outcome: "reconciled", usage });
      expect([await ledger.close(key), await ledger.close(key), await settlements()]).toEqual(["settled", "settled", 1]);
    } finally { await restarted.close(); }
  });

  it("withholds the text after access is lost, and still counts the use", async () => {
    await plan(10_000);
    let revision = "r1";
    const access = async () => ({ admission: { subjectId: people.analyst, tenantId: ORG, projectIds: [PROJECT], permissions: ["evidence:read"] }, clientConsent: true, accessRevision: revision });
    const result = await ask({ use: { access }, call: async (...args) => { revision = "r2"; return answer(...args); } });
    expect(result).toMatchObject({ status: "blocked", reason: "access_changed", settlement: "settled" });
    expect(result).not.toHaveProperty("statements");
    expect(await state()).toMatchObject({ used: USED, cost: COST, unsettled: 0 });
    // Between two attempts the ledger reads the permission itself.
    calls = 0;
    expect(await ask({ key: "request-2", call: async () => { await grant("analyst", ["runs:read"]); throw new CallFailed("provider_error", usage); } })).toMatchObject({ status: "blocked", attempts: 1, settlement: "settled" });
    expect([calls, (await state()).used]).toEqual([1, 2 * USED]);
  });

  it("counts a request that crosses the month in the month in which it began", async () => {
    await plan(1_000_000); await ledgerOf().setPlan({ fromMonth: "2027-02", tokensPerMonth: 500, reference: "synthetic-agreement" });
    clock = Date.parse("2027-01-31T23:59:59Z");
    expect(await ask({ call: async (...args) => { clock = Date.parse("2027-02-01T00:00:01Z"); return answer(...args); } })).toMatchObject({ settlement: "settled" });
    expect([(await ledgerOf().report(MONTH)).usedTokens, (await ledgerOf().report("2027-02")).usedTokens, (await ledgerOf().report("2027-02")).remainingTokens]).toEqual([USED, 0, 500]);
  });

  it("reports stage times, and cost per accepted answer with the failed work in it", async () => {
    await plan(100_000);
    const first = await ask({ key: "accepted" }), second = await ask({ key: "rejected" });
    await ask({ key: "unsupported", call: async () => ({ value: { status: "abstained", reason: "evidence_missing" }, usage }) });
    await ask({ key: "failed", metering: { attempts: 1 }, call: async () => { throw new CallFailed("provider_error", usage); } });
    clock += 60_000;
    await expect(ledgerOf().review(people.analyst, first.operationKey, true)).rejects.toThrow("not_found");
    await grant("analyst", ["evidence:read", "results:review"]);
    await expect(ledgerOf().review(people.analyst, first.operationKey, true)).rejects.toThrow("own_request");
    await expect(ledgerOf().review(people.reviewer, operationKeyOf(ORG, people.analyst, "failed"), true)).rejects.toThrow("nothing_to_review");
    await ledgerOf().review(people.reviewer, first.operationKey, true); await ledgerOf().review(people.reviewer, first.operationKey, true);
    await expect(ledgerOf().review(people.reviewer, first.operationKey, false)).rejects.toThrow("review_conflict");
    await ledgerOf().review(people.reviewer, second.operationKey, false);
    const report = await ledgerOf().assistance(MONTH), tokens = await ledgerOf().report(MONTH);
    expect(report).toMatchObject({ requests: 4, attempts: 4, unknownAttempts: 0, supported: 2, accepted: 1, tokens: 4 * USED, tokensPerAccepted: 4 * USED, costMicros: 4 * COST, costMicrosPerAccepted: 4 * COST,
      queue: { count: 4, medianMs: 10 }, review: { count: 2, medianMs: 60_000, maxMs: 60_000 } });
    for (const stage of [report.preparation, report.inference]) { expect(stage.count).toBe(4); expect(stage.medianMs).toBeGreaterThan(0); }
    // The receipts of the attempts, the settled total and the ledger agree.
    expect(report.receipts.reduce((sum, row) => sum + row.usage!.inputTokens + row.usage!.outputTokens, 0)).toBe(tokens.usedTokens);
    expect(report.receipts.reduce((sum, row) => sum + row.costMicros!, 0)).toBe(report.costMicros);
    const kept = JSON.stringify([await sql`select payload::text from audit_events where kind like 'tokens.%'`, events, report]);
    for (const text of ["Why?", ...good.sources.flatMap(source => source.payload.facts.map(fact => fact.value!).filter(value => value && value.length > 3))]) expect(kept).not.toContain(text);
  });

  it("keeps institutions apart and leaves a whole audit chain", async () => {
    await plan(10_000);
    const ours = await ask();
    expect((await ask({ organizationId: OTHER, who: "stranger" })).reason).toBe("allowance_not_set");
    await expect(ledgerOf(OTHER).end(ours.operationKey, 1, { outcome: "answered", usage })).rejects.toThrow("operation_unknown");
    expect(await ledgerOf(OTHER).assistance(MONTH)).toMatchObject({ requests: 0, receipts: [] });
    expect(await verifyAuditChains(url!)).toMatchObject({ ok: true });
  });
});
