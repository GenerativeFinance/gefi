// #1555: the stored control register on PostgreSQL, through the application role without BYPASSRLS. Synthetic data only.
// scripts/test-control-records.sh runs this file, restarts the server and runs control-records-restart.test.ts on what it left.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { controlsAs, ORG, OTHER, personId, PROJECT, provision, SECOND, type Person } from "./control-records-fixture.js";

const url = process.env.TEST_CONTROL_DATABASE_URL, hash = (c: string) => c.repeat(64);
const outcome = (value: Promise<unknown>) => value.then(() => "accepted", error => (error as { code?: string }).code === "42501" ? "row_level_security" : (error as Error).message);
const obligation = (change: object = {}) => ({ id: "model-risk", entityId: "bank-a", activity: "model-use", region: "CA", framework: "fictional-model-policy", version: "v1", effectiveFrom: "2027-01-01",
  reference: "https://example.invalid/policy", applicability: "in_scope", rationale: "Models inform credit decisions", nextReviewOn: "2027-12-31", ...change });
const definition = (change: object = {}) => ({ id: "challenge", obligationIds: ["model-risk"], ownerId: personId("owner"), procedure: "Independent challenge", population: "All material models", dueOn: "2027-03-31", requiredEvidence: ["challenge-report", "limits"], ...change });
const evidence = (id: string, change: object = {}) => ({ id, version: "v1", sha256: hash("a"), collectedOn: "2027-01-15", validUntil: "2027-07-01", ...change });
const passed = { result: "passed", sampled: 5, exceptions: 0, case: null }, failed = { result: "failed", sampled: 5, exceptions: 1, case: { materiality: "high", dueOn: "2027-03-15" } };

describe.skipIf(!url)("control records on PostgreSQL", () => {
  let admin: postgres.Sql, app: postgres.Sql, repository: Repository, other: Repository, keys = 0;
  const as = (person: Person, day = "2027-02-01", org = ORG, repo = repository) => controlsAs(repo, person, day, org), key = () => `k${++keys}`;
  /** Rebuild an empty project, so each case reads only its own register. */
  async function fresh() { await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`delete from domain_control_records where project_id = ${PROJECT}`; }); }
  async function base(project = PROJECT) {
    await as("tester").recordObligation(project, key(), obligation());
    await as("clerk").defineControl(project, key(), definition());
    for (const id of ["challenge-report", "limits"]) await as("owner").addEvidence(project, "challenge", key(), evidence(id));
  }
  const status = async (day = "2027-02-01") => { const { matrix } = await as("clerk", day).inspect(PROJECT); return matrix.map(row => [row.obligationId, row.status, ...row.controls.flatMap(c => [c.state, ...c.gaps])]); };

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); other = postgresRepository(url!); app = postgres(url!, { max: 1, onnotice: () => {} });
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), other?.close(), app?.end(), admin?.end()]); });

  it("keeps unknown, excluded and in-scope obligations apart and leaves partial evidence unresolved", async () => {
    const unknown = { applicability: "unknown", rationale: null, nextReviewOn: null };
    await as("clerk").recordObligation(PROJECT, key(), obligation({ id: "third-party", entityId: "bank-b", framework: "fictional-continuity", ...unknown }));
    expect(await status()).toEqual([["third-party", "applicability_open"]]);
    // Deciding applicability takes a reviewer. It is recorded under their name, whatever the request says.
    expect(await outcome(as("clerk").recordObligation(PROJECT, key(), obligation()))).toBe("not_found");
    await as("tester").recordObligation(PROJECT, key(), obligation({ id: "third-party", entityId: "bank-b", framework: "fictional-continuity" }));
    await as("tester").recordObligation(PROJECT, key(), obligation({ id: "retail", applicability: "excluded", rationale: "No retail clients" }));
    expect(await outcome(as("tester").defineControl(PROJECT, key(), definition()))).toBe("not_found");
    expect(await outcome(as("clerk").defineControl(PROJECT, key(), definition()))).toBe("control_obligation_unknown");
    // A continuity review with one of two pieces of evidence, and no test yet.
    const continuity = { id: "continuity", obligationIds: ["third-party"], requiredEvidence: ["plan", "drill"], procedure: "Third-party continuity review" };
    await as("clerk").defineControl(PROJECT, key(), definition(continuity));
    await as("owner").addEvidence(PROJECT, "continuity", key(), evidence("plan"));
    await base();
    await as("tester").recordTest(PROJECT, "challenge", key(), passed);
    expect(await status()).toEqual([["third-party", "gap", "unresolved", "evidence_missing:drill", "test_not_done"], ["retail", "excluded"], ["model-risk", "evidence_complete", "supported"]]);
    expect(await status("2027-07-01")).toEqual([["third-party", "gap", "unresolved", "evidence_expired:plan", "evidence_missing:drill", "test_overdue"], ["retail", "excluded"],
      ["model-risk", "gap", "unresolved", "evidence_expired:challenge-report", "evidence_expired:limits"]]);
    const view = await as("clerk").inspect(PROJECT);
    expect(view.decisions.filter(d => d.obligationId === "third-party")).toMatchObject([{ applicability: "unknown", decidedBy: personId("clerk") }, { applicability: "in_scope", decidedBy: personId("tester") }]);
    expect(await outcome(as("clerk").defineControl(PROJECT, key(), definition({ id: "x", ownerId: personId("auditor") })))).toBe("control_owner_not_permitted");
    expect(await outcome(as("owner").addEvidence(PROJECT, "challenge", key(), evidence("limits", { version: "v2", collectedOn: "2027-02-02" })))).toBe("control_evidence_in_future");
    expect(await outcome(as("owner").addEvidence(PROJECT, "challenge", key(), evidence("photo")))).toBe("control_evidence_not_requested");
    expect(await outcome(as("owner").addEvidence(PROJECT, "challenge", key(), evidence("limits")))).toBe("control_evidence_version_exists");
    // Withdrawn evidence takes the test that relied on it with it.
    await as("owner").withdrawEvidence(PROJECT, "challenge", key(), { id: "limits", version: "v1", reason: "Wrong period" });
    expect((await status())[2]).toEqual(["model-risk", "gap", "unresolved", "evidence_missing:limits", "test_not_done"]);
  });

  it("turns a failed test into a case that closes only after an independent retest", async () => {
    await fresh(); await base();
    const step = (person: Person, day: string, body: object) => as(person, day).advanceCase(PROJECT, "challenge", key(), body);
    expect(await outcome(as("owner").recordTest(PROJECT, "challenge", key(), failed))).toBe("control_independence_required");
    expect(() => as("tester").recordTest(PROJECT, "challenge", key(), { ...failed, case: null })).toThrow(/opens a case/);
    const opened = await as("tester").recordTest(PROJECT, "challenge", key(), failed);
    expect(opened.cases).toMatchObject([{ controlId: "challenge", state: "open", materiality: "high", ownerId: personId("owner"), dueOn: "2027-03-15", overdue: false }]);
    expect(await outcome(as("tester").recordTest(PROJECT, "challenge", key(), passed))).toBe("control_case_open");
    expect(await outcome(step("clerk", "2027-02-02", { kind: "contain", interimLimit: "No new use" }))).toBe("owner_required");
    await step("owner", "2027-02-02", { kind: "contain", interimLimit: "No new use" });
    // An exception has a reason, an approver who never owned the control, and an end.
    expect(await outcome(as("owner", "2027-02-02").approveException(PROJECT, "challenge", key(), { reason: "x", expiresOn: "2027-03-01" }))).toBe("control_independence_required");
    expect((await as("head", "2027-02-02").approveException(PROJECT, "challenge", key(), { reason: "Replacement due", expiresOn: "2027-03-01" })).acceptedExceptions).toEqual([{ controlId: "challenge", reason: "Replacement due", approverId: personId("head"), expiresOn: "2027-03-01" }]);
    expect((await status("2027-02-28"))[0]).toEqual(["model-risk", "gap", "excepted", "test_failed"]);
    expect((await status("2027-03-01"))[0]).toEqual(["model-risk", "gap", "failed", "exception_expired", "test_failed"]);
    // The control changes hands. The new owner takes over the case, and the earlier owner still cannot judge it.
    await as("clerk", "2027-02-03").defineControl(PROJECT, key(), definition({ ownerId: personId("successor") }));
    expect((await as("clerk", "2027-02-03").inspect(PROJECT)).cases).toMatchObject([{ state: "open", ownerId: personId("successor") }]);
    await step("successor", "2027-02-04", { kind: "contain", interimLimit: "No new use" });
    await step("successor", "2027-02-05", { kind: "remediate", evidenceSha256: hash("b") });
    for (const person of ["owner", "successor"] as const) expect(await outcome(step(person, "2027-02-06", { kind: "retest", result: "passed" }))).toBe("control_independence_required");
    expect((await step("tester", "2027-02-06", { kind: "retest", result: "failed" })).cases[0]!.state).toBe("contained");
    expect(await outcome(step("head", "2027-02-06", { kind: "close", rationale: "Enough" }))).toBe("not_allowed_from_contained");
    expect((await as("clerk", "2027-03-16").inspect(PROJECT)).cases[0]).toMatchObject({ overdue: true });
    await step("successor", "2027-02-07", { kind: "remediate", evidenceSha256: hash("c") });
    await step("tester", "2027-02-08", { kind: "retest", result: "passed" });
    expect((await step("head", "2027-02-09", { kind: "close", rationale: "Retest passed" })).cases[0]!.state).toBe("closed");
    // Closing the case is not a passed test of the changed control.
    expect((await status("2027-02-09"))[0]).toEqual(["model-risk", "gap", "unresolved", "test_not_done"]);
    await as("tester", "2027-02-10").recordTest(PROJECT, "challenge", key(), passed);
    expect((await status("2027-02-10"))[0]).toEqual(["model-risk", "evidence_complete", "supported"]);
  });

  it("reopens the case and the test when the policy changes, and still shows the earlier days", async () => {
    // Continues with the closed case above.
    expect(await outcome(as("head", "2027-02-11").recordObligation(PROJECT, key(), obligation({ reference: "https://example.invalid/new" })))).toBe("control_obligation_needs_new_version");
    expect(await outcome(as("head", "2027-02-11").recordObligation(PROJECT, key(), obligation({ version: "v2", entityId: "bank-b" })))).toBe("control_obligation_moved");
    // The same policy reviewed again changes nothing that was tested.
    await as("head", "2027-02-11").recordObligation(PROJECT, key(), obligation({ nextReviewOn: "2028-01-31" }));
    expect((await status("2027-02-11"))[0]).toEqual(["model-risk", "evidence_complete", "supported"]);
    const revised = await as("head", "2027-02-12").recordObligation(PROJECT, key(), obligation({ version: "v2", nextReviewOn: "2028-01-31" }));
    expect(revised.matrix[0]).toMatchObject({ version: "v2", status: "gap", controls: [{ gaps: ["test_not_done"] }] });
    expect(revised.cases[0]).toMatchObject({ state: "open" });
    expect(revised.cases[0]!.events.map(e => e.kind)).toEqual(["contain", "policy_revised", "contain", "remediate", "retest", "remediate", "retest", "close", "policy_revised"]);
    const before = await as("head", "2027-02-12").inspect(PROJECT, "2027-02-10");
    expect(before).toMatchObject({ asOf: "2027-02-10", matrix: [{ version: "v1", status: "evidence_complete" }], cases: [{ state: "closed" }], decisions: [{ version: "v1" }] });
    expect(revised.decisions.map(d => d.version)).toEqual(["v1", "v1", "v2"]);
    expect(await outcome(as("head", "2027-02-12").inspect(PROJECT, "2027-02-13"))).toBe("control_date_in_future");
  });

  it("shows a restricted auditor only the granted entities and stops when the grant ends", async () => {
    await fresh(); await base();
    await as("tester").recordObligation(PROJECT, key(), obligation({ id: "third-party", entityId: "bank-b" }));
    await as("clerk").defineControl(PROJECT, key(), definition({ id: "continuity", obligationIds: ["third-party"] }));
    await as("tester").recordTest(PROJECT, "continuity", key(), failed);
    const auditor = personId("auditor"), read = (day = "2027-02-01", asOf?: string) => as("auditor", day).inspect(PROJECT, asOf);
    expect(await outcome(read())).toBe("not_found");
    expect(await outcome(as("clerk").grantScope(PROJECT, auditor, key(), { entityIds: ["bank-a"] }))).toBe("not_found");
    expect(await outcome(as("head").grantScope(PROJECT, personId("head"), key(), { entityIds: ["bank-a"] }))).toBe("control_independence_required");
    expect(await outcome(as("head").grantScope(PROJECT, personId("outsider"), key(), { entityIds: ["bank-a"] }))).toBe("control_reader_not_permitted");
    expect(await outcome(as("head").grantScope(PROJECT, auditor, key(), { entityIds: ["bank-c"] }))).toBe("control_entity_unknown");
    await as("head").grantScope(PROJECT, auditor, key(), { entityIds: ["bank-a"] });
    const seen = await read();
    expect(seen.matrix.map(row => row.obligationId)).toEqual(["model-risk"]);
    expect(seen.evidence.map(e => e.id)).toEqual(["challenge-report", "limits"]);
    expect(JSON.stringify(seen)).not.toMatch(/bank-b|third-party|continuity|case-/);
    expect(JSON.stringify(seen.matrix)).not.toMatch(/certif|compliant/i);
    expect(await outcome(as("auditor").auditTrail(PROJECT))).toBe("not_found");
    expect(await outcome(as("reader").inspect(PROJECT))).toBe("not_found");
    await as("head", "2027-02-02").grantScope(PROJECT, auditor, key(), { entityIds: [] });
    // Neither today nor a day when the grant was still active.
    expect([await outcome(read("2027-02-02")), await outcome(read("2027-02-03", "2027-02-01"))]).toEqual(["not_found", "not_found"]);
    expect([await outcome(as("outsider").inspect(PROJECT)), await outcome(as("head", "2027-02-01", OTHER).auditTrail(PROJECT))]).toEqual(["not_found", "accepted"]);
    expect((await as("head", "2027-02-01", OTHER).inspect(PROJECT)).matrix).toEqual([]);
  });

  it("asks a person for evidence by a day, takes the answer from the file, and waits again when it is taken back", async () => {
    await fresh(); await as("tester").recordObligation(PROJECT, key(), obligation()); await as("clerk").defineControl(PROJECT, key(), definition());
    const ask = (person: Person, change: object = {}, day = "2027-02-01") => as(person, day).requestEvidence(PROJECT, "challenge", key(), { evidenceId: "limits", assigneeId: personId("owner"), dueOn: "2027-02-10", note: "The limits of this year", ...change });
    const requests = async (day: string, asOf?: string) => (await as("clerk", day).inspect(PROJECT, asOf)).requests.map(row => [row.id, row.state, row.answer?.version ?? null]);
    for (const [change, reason] of [[{ assigneeId: personId("tester") }, "control_assignee_not_permitted"], [{ assigneeId: personId("outsider") }, "control_assignee_not_permitted"], [{ evidenceId: "photo" }, "control_evidence_not_requested"], [{ dueOn: "2027-01-31" }, "control_due_in_past"]] as const) expect(await outcome(ask("tester", change))).toBe(reason);
    for (const person of ["auditor", "outsider"] as const) expect(await outcome(ask(person))).toBe("not_found");
    const [asked] = (await ask("tester")).requests; expect(asked).toMatchObject({ controlId: "challenge", state: "open", assigneeId: personId("owner"), askedBy: personId("tester"), assigneeMayAnswer: true });
    expect(await outcome(ask("clerk"))).toBe("control_request_open");
    // Evidence that has already run out answers nothing. Neither does other evidence.
    await as("owner", "2027-02-02").addEvidence(PROJECT, "challenge", key(), evidence("limits", { validUntil: "2027-02-02" })); await as("owner", "2027-02-02").addEvidence(PROJECT, "challenge", key(), evidence("challenge-report"));
    expect([await requests("2027-02-10"), await requests("2027-02-11")]).toEqual([[[asked!.id, "open", null]], [[asked!.id, "overdue", null]]]);
    await as("clerk", "2027-02-12").addEvidence(PROJECT, "challenge", key(), evidence("limits", { version: "v2" }));
    expect((await as("clerk", "2027-02-12").inspect(PROJECT)).requests[0]).toMatchObject({ state: "answered_late", answer: { version: "v2", by: personId("clerk"), on: "2027-02-12" } });
    await as("owner", "2027-02-13").withdrawEvidence(PROJECT, "challenge", key(), { id: "limits", version: "v2", reason: "Wrong year" });
    expect(await requests("2027-02-13")).toEqual([[asked!.id, "overdue", null]]);
    // The index keeps what was taken back, and an earlier day still shows what stood then.
    expect((await as("clerk", "2027-02-13").inspect(PROJECT)).evidence.map(row => [row.id, row.version, row.takenBack?.reason ?? null])).toEqual([["challenge-report", "v1", null], ["limits", "v1", null], ["limits", "v2", "Wrong year"]]);
    expect(await requests("2027-02-13", "2027-02-12")).toEqual([[asked!.id, "answered_late", "v2"]]);
    // It is asked of someone else. A person who lost their access is named as unable to answer.
    const withdraw = (person: Person, requestId: string) => as(person, "2027-02-13").withdrawRequest(PROJECT, "challenge", key(), { requestId, reason: "Another person has it" });
    expect(await outcome(withdraw("auditor", asked!.id))).toBe("not_found"); await withdraw("tester", asked!.id); expect(await outcome(withdraw("tester", asked!.id))).toBe("control_request_not_open");
    const second = (await ask("clerk", { assigneeId: personId("successor"), dueOn: "2027-02-20" }, "2027-02-13")).requests[1]!;
    await admin`update domain_project_grants set revoked_at = '2027-02-13T13:00:00Z' where organization_id = ${ORG} and project_id = ${PROJECT} and user_id = ${personId("successor")}`;
    expect((await as("clerk", "2027-02-14").inspect(PROJECT)).requests[1]).toMatchObject({ state: "open", assigneeMayAnswer: false });
    await admin`update domain_project_grants set revoked_at = null where organization_id = ${ORG} and project_id = ${PROJECT} and user_id = ${personId("successor")}`;
    // The control no longer needs it, so nobody waits.
    await as("clerk", "2027-02-14").defineControl(PROJECT, key(), definition({ requiredEvidence: ["challenge-report"] }));
    expect(await requests("2027-02-14")).toEqual([[asked!.id, "withdrawn", null], [second.id, "not_needed", null]]);
  });

  it("gives each reader a file of exactly what they may see, and records that it was made", async () => {
    await fresh(); await base(); await as("tester").recordObligation(PROJECT, key(), obligation({ id: "third-party", entityId: "bank-b" }));
    await as("clerk").defineControl(PROJECT, key(), definition({ id: "continuity", obligationIds: ["third-party"] }));
    await as("owner").addEvidence(PROJECT, "continuity", key(), evidence("challenge-report", { version: "hidden" }));
    await as("tester").requestEvidence(PROJECT, "continuity", key(), { evidenceId: "limits", assigneeId: personId("owner"), dueOn: "2027-02-10", note: "Plan" });
    await as("head").grantScope(PROJECT, personId("auditor"), key(), { entityIds: ["bank-a"] });
    const file = async (person: Person, day = "2027-02-01", asOf: string | null = null) => { const made = await as(person, day).makeFile(PROJECT, { asOf }); expect(createHash("sha256").update(made.bytes).digest("hex")).toBe(made.sha256); return { ...made, content: JSON.parse(made.bytes) }; };
    const whole = await file("clerk"), part = await file("auditor");
    expect(whole.content).toMatchObject({ part: "whole_register", madeFor: personId("clerk"), requests: [{ controlId: "continuity", state: "open" }] }); expect(whole.content.matrix).toHaveLength(2); expect(whole.content.evidence).toHaveLength(3);
    expect(part.content).toMatchObject({ part: "granted_entities", madeFor: personId("auditor"), requests: [] }); expect(part.content.evidence).toHaveLength(2);
    expect(part.bytes).not.toMatch(/bank-b|third-party|continuity|hidden/); for (const { content } of [whole, part]) { expect(content.limitations.join(" ")).toMatch(/not a certification/); for (const field of ["people", "readers", "may"]) expect(content).not.toHaveProperty(field); }
    expect((await file("clerk", "2027-02-02", "2027-01-31")).content.matrix).toEqual([]);
    expect(await outcome(as("clerk").makeFile(PROJECT, { asOf: "2027-02-02" }))).toBe("control_date_in_future");
    const [event] = await admin`select payload from audit_events where kind = 'control.file.made' and actor_id = ${personId("auditor")}`; expect(event!.payload).toEqual({ projectId: PROJECT, asOf: "2027-02-01", sha256: part.sha256 });
    await as("head", "2027-02-02").grantScope(PROJECT, personId("auditor"), key(), { entityIds: [] });
    expect([await outcome(as("auditor", "2027-02-02").makeFile(PROJECT, { asOf: null })), await outcome(as("auditor", "2027-02-02").makeFile(PROJECT, { asOf: "2027-02-01" })), await outcome(as("outsider").makeFile(PROJECT, { asOf: null }))]).toEqual(["not_found", "not_found", "not_found"]);
  });

  it("writes a retried request once across two processes and refuses a reused key", async () => {
    await fresh(); await base();
    const send = (repo: Repository, day = "2027-02-01", sampled = 5) => as("tester", day, ORG, repo).recordTest(PROJECT, "challenge", "one-test", { ...failed, sampled });
    const [first, second] = await Promise.all([send(repository), send(other)]);
    expect(first).toEqual(second); expect(first.cases).toHaveLength(1);
    expect(await outcome(send(other, "2027-02-01", 6))).toBe("idempotency_conflict");
    // Two different people testing at the same moment cannot open two cases.
    await fresh(); await base();
    const race = await Promise.all([outcome(as("tester").recordTest(PROJECT, "challenge", key(), failed)), outcome(as("head", "2027-02-01", ORG, other).recordTest(PROJECT, "challenge", key(), failed))]);
    expect(race.sort()).toEqual(["accepted", "control_case_open"]);
    const [events] = await admin`select count(*)::int as n from audit_events where kind = 'control.test.recorded' and subject_id = ${PROJECT} and organization_id = ${ORG} and (payload->>'sequence')::int = 5`;
    expect(events!.n).toBeGreaterThan(0);
  });

  it("refuses a direct writer who skips the rules, edits history or reaches another organization", async () => {
    await fresh(); await base();
    const [last] = await admin`select * from domain_control_records where project_id = ${PROJECT} and organization_id = ${ORG} order by sequence desc limit 1`;
    const insert = (change: object, tenant = ORG) => outcome(app.begin(async sql => {
      await sql`select set_config('gefi.organization_id', ${tenant}, true)`;
      await sql`insert into domain_control_records ${sql({ id: crypto.randomUUID(), organization_id: ORG, project_id: PROJECT, sequence: last!.sequence + 1, kind: "test", subject_id: "challenge", outcome: "passed", actor_id: personId("tester"), record: sql.json({}),
        record_digest: hash("1"), previous_digest: last!.record_digest, idempotency_key: crypto.randomUUID(), input_hash: hash("2"), created_at: new Date(), ...change })}`;
      throw new Error("allowed");
    }));
    expect(await insert({})).toBe("allowed");
    for (const change of [{}, { kind: "exception", outcome: null }, { kind: "case_step", outcome: "retest" }, { kind: "case_step", outcome: "close" }]) expect(await insert({ ...change, actor_id: personId("owner") })).toBe("a control needs a person who never owned it");
    expect(await insert({ subject_id: "never-defined" })).toBe("a control record names a defined control");
    expect(await insert({ sequence: last!.sequence + 2 })).toBe("control history is sequential");
    expect(await insert({ previous_digest: hash("0") })).toBe("control history is sequential");
    expect(await insert({ kind: "grant", outcome: "granted", subject_id: personId("tester") })).toBe("nobody grants access to themselves");
    expect(await insert({ kind: "certificate" })).toContain("domain_control_record_shape");
    expect(await insert({ outcome: "waived" })).toContain("domain_control_record_shape");
    const asked = { evidenceId: "limits", assigneeId: personId("owner"), dueOn: "2027-02-10", note: "x" }, request = (outcome: string, record: Record<string, string>) => insert({ kind: "request", outcome, record: app.json(record) });
    expect(await request("asked", asked)).toBe("allowed"); expect(await request("asked", { ...asked, evidenceId: "photo" })).toBe("a request names evidence that the control needs");
    expect(await request("asked", { ...asked, assigneeId: crypto.randomUUID() })).toBe("a request names a current member"); expect(await request("withdrawn", { requestId: "request-1", reason: "x" })).toBe("only a recorded request is withdrawn"); expect(await request("answered", asked)).toContain("domain_control_record_shape");
    expect(await insert({}, OTHER)).not.toBe("allowed");
    for (const change of ["update domain_control_records set outcome = 'x'", "update domain_control_records set record = null", "delete from domain_control_records"])
      expect(await outcome(app.begin(async sql => { await sql`select set_config('gefi.organization_id', ${ORG}, true)`; await sql.unsafe(change); }))).not.toBe("accepted");
    // A row whose digest does not match what the service would compute stops every read.
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_control_records set record = jsonb_set(record, '{validUntil}', '"2099-01-01"') where id = ${last!.id}`; });
    expect(await outcome(as("clerk").inspect(PROJECT))).toBe("control_history_changed");
    await fresh();
  });

  it("lets only the operator role delete content, and keeps every digest", async () => {
    await base(SECOND);
    const trail = await as("clerk").auditTrail(SECOND);
    const operator = (statement: string) => outcome(admin.begin(async sql => { await sql.unsafe(`set local role ${DATABASE_ROLES.operator}`); await sql`select set_config('gefi.organization_id', ${ORG}, true)`; await sql.unsafe(`${statement} ${statement.startsWith("delete") ? "" : `where project_id = '${SECOND}'`}`); }));
    expect(await operator("update domain_control_records set record = null, outcome = null")).toBe("control history is append-only");
    expect(await operator("delete from domain_control_records")).not.toBe("accepted");
    expect(await operator("update domain_control_records set record = null")).toBe("accepted");
    expect(await outcome(as("clerk").inspect(SECOND))).toBe("control_content_deleted");
    const deleted = trail.map(row => ({ ...row, contentKept: false }));
    expect(await as("clerk").auditTrail(SECOND)).toEqual(deleted);
    await base(); await as("tester").recordTest(PROJECT, "challenge", key(), failed);
    if (process.env.TEST_CONTROL_HANDOFF) writeFileSync(process.env.TEST_CONTROL_HANDOFF, JSON.stringify({ register: await as("clerk").inspect(PROJECT), deleted }));
  });
});
