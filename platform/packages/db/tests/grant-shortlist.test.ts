// #1569: a project's private grant shortlist over HTTP on PostgreSQL, beside a gap from the pinned cash producer. Every funder, call, person and amount is fictional.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assessCall, GrantCall, GrantProfile } from "../../schemas/src/domain/grant-shortlist.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approvedRun, id, INTERNAL, openApp, ORG, OTHER, PROJECT, provision, withdrawLedger, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_GRANT_DATABASE_URL, funding = `/v1/projects/${PROJECT}/funding`, grants = `${funding}/grants`;
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const facts = { place: "CH", legalForm: "company", sector: "energy", role: "lead", startsOn: "2027-06-01", currency: "USD", minorDigits: 2, budgetMinor: "400000", matchingMinor: "100000" };
const notice = (callId: string, change: object = {}) => ({ id: callId, revision: "r1", title: `Call ${callId}`, programme: "Pilots", instrument: "grant", funderId: "fictional-fund", status: "open", opensAt: "2026-01-01T00:00:00Z", deadline: days(60),
  places: ["CH"], legalForms: ["company"], sectors: "any", roles: "any", start: "any", currency: "USD", minorDigits: 2, minimumMinor: "50000", maximumMinor: "300000", matchingBps: 2500, paidOn: "2026-02-01", clauses: { matching: "Applicants pay a quarter." }, sourceSha256: "a".repeat(64), ...change });
const decision = (callId: string, change: object = {}) => ({ callId, after: 0, callVersion: 1, profileVersion: 1, ownerId: id("audit"), decision: "considering", note: "Fits the pilot.", question: null, dueOn: null, gapId: null, ...change });

describe.skipIf(!url)("private grant shortlist on PostgreSQL", () => {
  let admin: postgres.Sql, direct: postgres.Sql, repository: Repository, call: Call, gapId: string;
  const save = (path: "facts" | "calls" | "decisions" | "searches", body: unknown, person: Person = "finance", key?: string) => call(person, "POST", `${grants}/${path}`, body, key);
  const read = async (person: Person = "finance") => (await call(person, "GET", grants)).body;
  const entry = async (callId: string) => (await read()).entries.find((row: { callId: string }) => row.callId === callId);

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
    direct = postgres(url!, { max: 1, onnotice: () => {} });
    const opened = await openApp(repository);
    ({ call } = opened);
    await provision(admin, repository, opened.producer);
    const run = await approvedRun(call, "base", "grant-base");
    const gap = await call("finance", "POST", `${funding}/gaps`, { datedRunId: run.runId, planRunId: run.runId, entityId: "company", cutoff: "2026-01-05", start: "2026-02-01", reserveMinor: "900000", restrictedOpeningMinor: "0", restrictedOpeningSource: "bank-letter", datedReceipts: [], planReceipts: [], contributions: [] });
    expect(gap.status).toBe(201); gapId = gap.body.id;
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), direct?.end(), admin?.end()]); });

  it("compares the calls a person read with the project's own facts, by deadline", async () => {
    expect((await save("calls", notice("late", { deadline: days(90) }))).body).toMatchObject({ profile: null, calls: [{ assessment: null }] });
    expect((await save("decisions", decision("late"))).body).toEqual({ error: "grant_facts_missing" });
    expect((await save("facts", { after: 0, facts })).status).toBe(201);
    expect((await save("facts", { after: 0, facts: { ...facts, place: "FR" } })).body).toEqual({ error: "grant_record_changed" });
    await save("calls", notice("abroad", { places: ["US"], deadline: days(30) }));
    await save("calls", notice("silent", { matchingBps: null }));
    await save("calls", notice("shut", { status: "closed", deadline: days(-1) }));
    const { calls } = await read("reader");
    expect(calls.map((row: any) => [row.call.id, row.assessment.state, row.assessment.outcome])).toEqual([["shut", "closed", "unknown"], ["abroad", "open", "unmet"], ["silent", "open", "unknown"], ["late", "open", "met"]]);
    expect(calls[3].assessment.conditions.at(-1)).toEqual({ id: "matching", outcome: "met", reason: "enough", clause: "Applicants pay a quarter." });
    expect((await save("calls", notice("real", { funderId: "horizon-europe" }))).body).toEqual({ error: "funding_funder_not_synthetic" });
  });

  it("agrees with the Python reference on the four conditions they share", () => {
    let seed = 1569; const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n, pick = <T>(items: readonly T[]) => items[next(items.length)]!;
    const cases = Array.from({ length: 400 }, () => ({ geography: pick([["US"], ["US", "CH"], ["FR"], null]), types: pick([["company"], ["charity"], null]), currency: pick(["USD", "USD", "USD", "EUR", null]), digits: pick([2, 2, 2, 0]), bps: pick([null, 0, 2500, 3333, 10_000]),
      place: pick(["US", "CH", null]), form: pick(["company", "company", null]), budget: pick(["0", "100000", "99999", null]), own: pick(["0", "24999", "25000", "33330", "100000", "100001", null]) }));
    const program = `import json,sys
from datetime import timedelta
from grant_eligibility_reference import NoticeRef, Profile, assess_eligibility
from grant_notice_reference import Catalog, apply_refresh
base=json.load(open("fixtures/grant-notices/grants-gov.synthetic.json"))["notice"]; at="2026-10-08T10:00:00Z"; out=[]
for c in json.load(sys.stdin):
    row={**base,"geography":c["geography"],"applicantTypes":c["types"],"matchingBps":c["bps"],"award":{**base["award"],"currency":c["currency"],"minorDigits":None if c["currency"] is None else c["digits"],"minimumMinor":None,"maximumMinor":None}}
    a=assess_eligibility(apply_refresh(Catalog(),"grants_gov",at,[[row]],complete=True),NoticeRef("grants_gov",row["id"],row["revision"]),Profile("p","r",c["place"],c["form"],"USD",2,c["budget"],c["own"]),at,maximum_age=timedelta(hours=24))
    out.append([a.source_state,a.outcome]+[x.outcome for x in a.conditions])
print(json.dumps(out))`;
    const reference = JSON.parse(execFileSync(process.env.TEST_REPORT_PYTHON!, ["-c", program], { cwd: fileURLToPath(new URL("../../../evaluation", import.meta.url)), input: JSON.stringify(cases), encoding: "utf8" })) as string[][];
    const now = new Date(), ours = cases.map(c => {
      const result = assessCall(GrantCall.parse(notice("x", { places: c.geography, legalForms: c.types, currency: c.currency, minorDigits: c.currency === null ? null : c.digits, minimumMinor: null, maximumMinor: null, matchingBps: c.bps })), now,
        GrantProfile.parse({ ...facts, place: c.place, legalForm: c.form, budgetMinor: c.budget, matchingMinor: c.own }), now), of = (key: string) => result.conditions.find(row => row.id === key)!.outcome;
      return ["current_open_notice", result.outcome, of("place"), of("legalForm"), of("currency"), of("matching")];
    });
    expect(ours).toEqual(reference);
    expect(new Set(ours.map(row => row[1]))).toEqual(new Set(["met", "unmet", "unknown"]));
  });

  it("lets a person prepare only for an open call without an unmet condition", async () => {
    const refusal = async (body: object) => (await save("decisions", body)).body.error;
    expect(await refusal(decision("abroad", { decision: "prepare" }))).toBe("grant_condition_unmet");
    expect(await refusal(decision("shut", { decision: "prepare" }))).toBe("grant_call_not_open");
    expect(await refusal(decision("silent", { decision: "prepare" }))).toBe("grant_question_required");
    expect(await refusal(decision("nowhere"))).toBe("not_found");
    expect(await refusal(decision("silent", { ownerId: id("reader") }))).toBe("grant_owner_not_in_project");
    expect(await refusal(decision("silent", { gapId: crypto.randomUUID() }))).toBe("grant_gap_unknown");
    expect((await read()).entries).toEqual([]);
    const made = await save("decisions", decision("silent", { decision: "prepare", question: "How much do we have to pay?", dueOn: "2027-02-01", gapId }), "finance", "silent-1");
    expect(made).toMatchObject({ status: 201, body: { entries: [{ callId: "silent", version: 1, ownerActive: true, outdated: false, changed: { call: [], project: [] } }] } });
    // The same request again is the same entry. The key cannot carry another one.
    expect((await save("decisions", decision("silent", { decision: "prepare", question: "How much do we have to pay?", dueOn: "2027-02-01", gapId }), "finance", "silent-1")).body.entries).toHaveLength(1);
    expect((await entry("silent")).version).toBe(1);
    expect((await save("decisions", decision("late"), "finance", "silent-1")).body).toEqual({ error: "idempotency_conflict" });
  });

  it("marks a decision as outdated when the notice or the project's facts change", async () => {
    await save("decisions", decision("late", { decision: "prepare" }));
    // The same terms under the same revision only say that somebody looked again.
    expect((await save("calls", notice("late", { deadline: (await read()).calls.at(-1).call.deadline }))).body.calls.at(-1)).toMatchObject({ version: 2 });
    expect(await entry("late")).toMatchObject({ outdated: false });
    const { deadline } = (await read()).calls.at(-1).call;
    expect((await save("calls", notice("late", { deadline, matchingBps: 5000 }))).body).toEqual({ error: "grant_revision_needed" });
    await save("calls", notice("late", { revision: "r2", deadline, matchingBps: 5000 }));
    expect(await entry("late")).toMatchObject({ version: 1, outdated: true, assessedThen: { revision: "r1", outcome: "met" }, changed: { call: ["matchingBps", "revision"], project: [] }, conditionsChanged: [{ id: "matching", then: "met", now: "unmet" }] });
    expect((await save("calls", notice("late", { deadline }))).body).toEqual({ error: "grant_revision_replaced" });
    expect((await save("decisions", decision("late", { after: 1, callVersion: 3, decision: "prepare" }))).body).toEqual({ error: "grant_condition_unmet" });
    // The search looks at calls only, so new facts change no result of it.
    const found = (body: any) => body.searches.map((row: any) => row.found), search = { name: "Swiss pilots", place: "CH", programme: "Pilots", instrument: null, closesBefore: days(61).slice(0, 10) };
    const before = found((await save("searches", { search, remove: false })).body);
    expect(before).toEqual([["shut", "silent"]]);
    const changed = (await save("facts", { after: 1, facts: { ...facts, place: "FR", matchingMinor: "300000" } })).body;
    expect(found(changed)).toEqual(before);
    expect(changed.entries.find((row: any) => row.callId === "silent")).toMatchObject({ outdated: true, changed: { call: [], project: ["matchingMinor", "place"] }, conditionsChanged: [{ id: "place", then: "met", now: "unmet" }] });
    await save("facts", { after: 2, facts });
    expect(await entry("silent")).toMatchObject({ outdated: false });
    expect((await save("decisions", decision("late", { after: 1, callVersion: 3, profileVersion: 3, decision: "dropped", note: "Too much of our own money." }), "audit")).body.entries.at(-1)).toMatchObject({ version: 2, decision: "dropped", by: id("audit") });
    // Nobody decides on an older entry, an older notice or older facts than the ones on record.
    for (const stale of [{ after: 1 }, { callVersion: 2 }, { profileVersion: 2 }]) expect((await save("decisions", decision("late", { after: 2, callVersion: 3, profileVersion: 3, ...stale }))).body, JSON.stringify(stale)).toEqual({ error: "grant_record_changed" });
    expect((await save("searches", { search, remove: true })).body.searches).toEqual([]);
    expect((await save("searches", { search, remove: true })).status).toBe(404);
  });

  it("keeps the list from other projects and institutions, and refuses writes that skip the service", async () => {
    for (const person of ["board", "outsider"] as const) {
      expect((await call(person, "GET", grants)).status, person).toBeGreaterThanOrEqual(403);
      expect((await save("facts", { after: 3, facts }, person)).status, person).toBeGreaterThanOrEqual(403);
    }
    expect((await read("reader"))).toMatchObject({ may: { write: false }, people: null });
    expect((await save("decisions", decision("silent", { after: 1 }), "reader")).status).toBe(404);
    expect((await call("finance", "GET", `/v1/projects/${INTERNAL}/funding/grants`)).body).toMatchObject({ profile: null, calls: [], entries: [] });
    expect((await call("finance", "GET", `/v1/projects/${INTERNAL}/funding/grants/comparisons/${gapId}`)).status).toBe(404);
    const [row] = await admin`select * from domain_grant_records where kind = 'entry' and subject_id = 'silent'`;
    const insert = (change: { record?: object } & Record<string, unknown>) => admin.begin(async tx => { await tx`insert into domain_grant_records ${tx({ ...row, id: crypto.randomUUID(), sequence: 2, idempotency_key: crypto.randomUUID(), ...change, record: JSON.stringify(change.record ?? row!.record) } as never)}`; throw new Error("accepted"); });
    await expect(insert({})).rejects.toThrow("accepted");
    await expect(insert({ sequence: 3 })).rejects.toThrow("a new version follows the last one");
    await expect(insert({ actor_id: id("reader") })).rejects.toThrow("may not change the shortlist");
    await expect(insert({ record: { ...row!.record, ownerId: id("reader") } })).rejects.toThrow("the person responsible has to work in this project");
    await expect(insert({ record: { ...row!.record, callVersion: 9 } })).rejects.toThrow("names a stored call");
    await expect(insert({ record: { ...row!.record, gapId: crypto.randomUUID() } })).rejects.toThrow("names a funding gap of its project");
    await expect(insert({ kind: "call", record: { funderId: "horizon-europe" } })).rejects.toThrow("domain_grant_record_shape");
    await expect(admin`update domain_grant_records set subject_id = 'other'`).rejects.toThrow("append-only");
    await expect(admin`delete from domain_grant_records`).rejects.toThrow("append-only");
    // The application role sees the rows of the institution it works for, and no others.
    const seen = (organization: string) => direct.begin(async tx => { await tx`select set_config('gefi.organization_id', ${organization}, true)`; return (await tx`select count(*)::int as n from domain_grant_records`)[0]!.n; });
    expect(await seen(ORG)).toBeGreaterThan(0); expect(await seen(OTHER)).toBe(0);
    const events = (await admin`select subject_id, payload::text as payload from audit_events where kind like 'grant_shortlist.%'`);
    expect(events.length).toBeGreaterThan(8); expect(events.every(event => event.subject_id === PROJECT && !/Too much|matchingMinor|pay\?/.test(event.payload))).toBe(true);
  });

  it("sets each call beside the stored gap, until the data behind the gap may not be used", async () => {
    await save("calls", notice("tardy", { paidOn: "2026-06-01", deadline: days(70) })); await save("calls", notice("euro", { currency: "EUR", deadline: days(71) }));
    const { body } = await call("reader", "GET", `${grants}/comparisons/${gapId}`), of = (callId: string) => body.calls.find((row: any) => row.callId === callId).fit;
    expect(body).toMatchObject({ gapId, currency: "USD", minorDigits: 2 });
    expect(of("silent")).toEqual({ fit: "known", needMinor: "140000", firstBreachOn: "2026-02-28", timing: "before_breach", leftWithSmallestMinor: "90000", leftWithLargestMinor: "0" });
    expect(of("euro")).toEqual({ fit: "unknown", reason: "other_currency" });
    expect(of("tardy")).toMatchObject({ leftWithLargestMinor: "140000", timing: "after_breach" });
    await save("calls", notice("same-day", { paidOn: "2026-02-28", deadline: days(72) }));
    expect((await call("finance", "GET", `${grants}/comparisons/${gapId}`)).body.calls.find((row: any) => row.callId === "same-day").fit).toMatchObject({ timing: "after_breach", leftWithSmallestMinor: "140000" });
    await withdrawLedger(repository);
    const gone = await call("finance", "GET", `${grants}/comparisons/${gapId}`);
    expect(gone.status).toBeGreaterThanOrEqual(400); expect(JSON.stringify(gone.body)).not.toMatch(/140000|90000/);
    // The list itself holds no figure of the gap, so it stays.
    expect(JSON.stringify(await read())).not.toMatch(/140000|needMinor/);
  });

  it("stops when a stored version was altered", async () => {
    await admin.begin(async tx => { await tx`set local session_replication_role = replica`; await tx`update domain_grant_records set record = jsonb_set(record, '{note}', '"Other"') where kind = 'entry' and subject_id = 'silent'`; });
    expect(await call("finance", "GET", grants)).toMatchObject({ status: 503, body: { error: "grant_history_changed" } });
  });
});
