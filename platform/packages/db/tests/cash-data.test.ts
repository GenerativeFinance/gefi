// #1536, #1537: which accepted files a cash model may calculate with, over HTTP on PostgreSQL with real files, runs and reports. It runs
// through the application role without BYPASSRLS. Synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { journey } from "./cash-journey-fixture.js";
import { dataset, grantFor, ledger, policy, profile, sha } from "./dataset-uploads-fixture.js";
import { approvedRun, id, INTERNAL, openApp, ORG, OTHER, provision, subject, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_CASH_DATA_DATABASE_URL, root = `/v1/projects/${INTERNAL}`, data = `${root}/cash-data`, uploads = `${root}/dataset-uploads`, reports = `${root}/reports`;
const refused = (status: number, error: string) => ({ status, body: { error } }), { base, downside } = journey.scenarios;
const month = (offset: number, date = 1) => { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, date)).toISOString().slice(0, 10); };

describe.skipIf(!url)("files a cash model may use on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, call: Call, elsewhere: Call, first: string, second: string, december: Awaited<ReturnType<typeof approvedRun>>, report: string;
  const asked = (snapshotIds: string[], more: object = {}) => ({ modelId: journey.model, modelVersion: 1, scenarioIds: [base.id, downside.id], currency: "USD", snapshotIds, reason: "Month-end plan", ...more });
  const ask = (person: Person, snapshotIds: string[], more: object = {}, key?: string) => call(person, "POST", `${data}/requests`, asked(snapshotIds, more), key);
  const read = async (person: Person = "finance") => (await call(person, "GET", data)).body;
  const decide = (person: Person, request: { id: string; subjectDigest: string }, decision = "approve", key?: string) => call(person, "POST", `${data}/requests/${request.id}/decisions`, { decision, subjectDigest: request.subjectDigest, reason: "Checked the file" }, key);
  const scenario = (view: any, scenarioId: string) => view.models.flatMap((model: any) => model.scenarios).find((row: any) => row.id === scenarioId); // eslint-disable-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
  /** One accepted file of the institution, sent by one person and accepted by another. */
  async function accepted(note: string, sender: Person = "finance") {
    const bytes = ledger(note, [`E1,invoice,${month(-1, 2)},Acme NOTE,INV-1,USD,"1,200.00",`, `E2,receipt,${month(-1, 10)},Acme NOTE,INV-1,USD,"1,200.00",`, `E3,disbursement,${month(-1, 28)},Fictional Rent,,USD,"1,500.00",`]);
    const upload = `${uploads}/${(await call(sender, "POST", uploads, grantFor(bytes, { datasetId: "cash-ledger" }))).body.id}`;
    await call(sender, "POST", `${upload}/parts/1`, bytes); await call(sender, "POST", `${upload}/completion`, {});
    await call(sender, "POST", `${upload}/checks`, { profile, control: { rows: 3, currencies: { USD: { openingCash: "1030000", openingReceivable: "0", closingCash: "1000000", closingReceivable: "0" } } } });
    const done = await call("risk", "POST", `${upload}/reviews`, { decision: "admit", sha256: sha(bytes), reason: "Agrees with the bank" });
    expect(done.body).toMatchObject({ state: "admitted", snapshot: { use: "permitted" } });
    return done.body.snapshot.id as string;
  }
  const policies = () => admin`select id, scenario_id, snapshot_ids, revoked_at from domain_cash_policies where project_id = ${INTERNAL} order by created_at`;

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
    // No operator has allowed anything for this model: every permission below comes from two people.
    await admin`delete from domain_cash_policies where project_id = ${INTERNAL}`;
    await admin`update domain_project_grants set permissions = permissions || '{datasets:read}' where project_id = ${INTERNAL} and user_id in (${id("risk")}, ${id("chair")}, ${id("reader")})`;
    const scope = { tenantId: ORG, projectId: INTERNAL }, datasets = createProvisionedDatasetRepository(repository, { organizationId: ORG, subject: subject("finance") });
    await datasets.register(dataset(ORG, { id: "cash-ledger", scope, providerId: "fixture", name: "Our cash ledger" }));
    await datasets.policy(policy(1, { id: "cash-ledger-1", datasetId: "cash-ledger", scope, providerId: "fixture" }));
    first = await accepted("First");
  }, 120_000);
  afterAll(async () => { await repository?.close(); await admin?.end(); });

  it("calculates nothing until a second person has allowed the file, and one person cannot do both", async () => {
    await expect(approvedRun(call, "base", "too-early", false, INTERNAL, month(1))).rejects.toThrow("cash_use_not_authorized");
    const before = await read();
    expect(before).toMatchObject({ may: { ask: true, decide: false, end: true, calculate: true }, requests: [], models: [{ id: journey.model, version: 1 }] });
    expect(scenario(before, base.id)).toMatchObject({ policy: null, assumptions: { monthlyReceiptsMinor: "120000", monthlyPaymentsMinor: "150000", growthPpm: 0, collectionDelayDays: 0 } });
    expect(before.files.find((file: { snapshotId: string }) => file.snapshotId === first)).toMatchObject({ datasetName: "Our cash ledger", sentBy: id("finance"), currencies: ["USD"], usable: true });
    const made = await ask("finance", [first], {}, "ask-1");
    expect(made).toMatchObject({ status: 201, body: { requests: [{ status: "waiting", requestedBy: id("finance"), snapshotIds: [first], refusal: "cash_data_review_permission_required" }] } });
    expect((await ask("finance", [first], {}, "ask-1")).body.requests).toHaveLength(1); // The same key asks once.
    expect(await ask("finance", [first], { reason: "Other" }, "ask-1")).toEqual(refused(409, "idempotency_conflict"));
    expect(await ask("finance", [first])).toEqual(refused(409, "cash_data_request_waiting"));
    // Even with the reviewer's permission, the person who asked and sent the file does not decide.
    await admin`update domain_project_grants set permissions = permissions || '{results:review}' where project_id = ${INTERNAL} and user_id = ${id("finance")}`;
    const [request] = (await read()).requests;
    expect(request.refusal).toBe("cash_data_own_request");
    expect(await decide("finance", request)).toEqual(refused(403, "cash_data_own_request"));
    expect(await decide("reader", request)).toEqual(refused(403, "cash_data_review_permission_required"));
    expect(await policies()).toHaveLength(0);
    await expect(approvedRun(call, "base", "still-early", false, INTERNAL, month(1))).rejects.toThrow("cash_use_not_authorized");
    // The approval answers what the page showed, once.
    expect(await decide("risk", { ...request, subjectDigest: "0".repeat(64) })).toEqual(refused(409, "cash_data_changed"));
    const allowed = await decide("risk", request, "approve", "allow-1");
    expect(allowed).toMatchObject({ status: 201, body: { requests: [{ status: "approved", decision: { by: id("risk"), reason: "Checked the file" } }] } });
    expect(scenario(allowed.body, downside.id).policy).toMatchObject({ status: "in_force", snapshotIds: [first], currency: "USD", minorDigits: 2, results: 0 });
    expect((await decide("risk", request, "approve", "allow-1")).status).toBe(201);
    expect(await decide("chair", request)).toEqual(refused(409, "cash_data_request_decided"));
    expect(await policies()).toHaveLength(2);
    december = await approvedRun(call, "base", "december", true, INTERNAL, month(1));
    await approvedRun(call, "downside", "challenger", true, INTERNAL, month(1));
  });

  it("keeps last month's report released when next month's file replaces the file, and calculates on the new one", async () => {
    const made = (await call("finance", "POST", reports, { audience: "board", runId: december.runId, cashReviewId: december.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" })).body;
    report = `${reports}/${made.reportId}`;
    for (const person of ["chair", "risk"] as const) await call(person, "POST", `${report}/decisions`, { kind: "decide", subjectDigest: made.subjectDigest, decision: "approve", rationale: "Agrees", conditions: [] });
    const released = (await call("reader", "GET", report)).body;
    expect(released).toMatchObject({ status: "released", blocked: [] });
    second = await accepted("Second");
    await ask("finance", [second]);
    expect((await decide("risk", (await read("risk")).requests[0])).status).toBe(201);
    expect(scenario(await read(), base.id).policy).toMatchObject({ snapshotIds: [second], results: 1, readableResults: 1 });
    expect((await call("reader", "GET", report)).body).toMatchObject({ status: "released", blocked: [] });
    expect((await call("audit", "GET", `/v1/financial/cash-runs/${december.runId}/artifact`)).status).toBe(200);
    const january = await approvedRun(call, "base", "january", true, INTERNAL, month(1)), used = async (runId: string) => (await call("finance", "GET", `/v1/financial/cash-runs/${runId}`)).body.manifest.body.datasets.map((row: { snapshotId: string }) => row.snapshotId);
    expect([await used(december.runId), await used(january.runId)]).toEqual([[first], [second]]);
    // Withdrawing the older file reaches only what was made with it.
    expect((await call("finance", "POST", `${uploads}/${first.slice(7)}/withdrawal`, { reason: "Sent in error" })).body.state).toBe("withdrawn");
    expect((await call("reader", "GET", report)).body).toMatchObject({ status: "not_released", blocked: expect.arrayContaining(["source_rights_lapsed"]) });
    expect((await call("finance", "GET", `/v1/financial/cash-runs/${december.runId}/artifact`)).status).toBe(403);
    expect((await call("finance", "GET", `/v1/financial/cash-runs/${january.runId}/artifact`)).status).toBe(200);
    expect(await ask("finance", [first])).toEqual(refused(409, "cash_data_file_not_permitted"));
  });

  it("ends the use at once, withholds every result, and does not bring back what ended when files are allowed again", async () => {
    const policy = scenario(await read(), base.id).policy, january = (await admin`select id from domain_cash_runs where idempotency_key = 'january'`)[0]!.id as string, figures = () => call("finance", "GET", `/v1/financial/cash-runs/${january}/artifact`);
    expect(await call("reader", "POST", `${data}/policies/${policy.id}/end`, { reason: "No" })).toEqual(refused(403, "cash_data_end_permission_required"));
    const ended = await call("risk", "POST", `${data}/policies/${policy.id}/end`, { reason: "The model is under review" });
    expect(scenario(ended.body, base.id).policy).toMatchObject({ status: "ended", readableResults: 0 });
    expect(ended.body.ended).toMatchObject([{ policyId: policy.id, scenarioId: base.id, by: id("risk"), reason: "The model is under review" }]);
    expect(scenario(ended.body, downside.id).policy.status).toBe("in_force");
    expect((await figures()).status).toBe(403);
    await expect(approvedRun(call, "base", "after-end", false, INTERNAL, month(1))).rejects.toThrow("cash_use_not_authorized");
    expect(await call("finance", "POST", `${data}/policies/${policy.id}/end`, { reason: "Again" })).toEqual(refused(409, "cash_data_already_ended"));
    const third = await accepted("Third");
    await ask("finance", [third], { scenarioIds: [base.id] });
    expect((await decide("chair", (await read("chair")).requests[0])).status).toBe(201);
    expect(scenario(await read(), base.id).policy).toMatchObject({ id: policy.id, status: "in_force", snapshotIds: [third], readableResults: 0 });
    expect((await figures()).status).toBe(403);
  });

  it("refuses a request that no longer holds: a withdrawn file, a lapsed request, a requester who lost access, a wrong currency", async () => {
    const fourth = await accepted("Fourth");
    expect(await ask("finance", [fourth], { currency: "EUR" })).toEqual(refused(409, "cash_data_currency_not_in_file"));
    expect(await ask("finance", [randomUUID()])).toEqual(refused(409, "cash_data_file_unknown"));
    expect(await ask("finance", [fourth], { scenarioIds: [randomUUID()] })).toEqual(refused(409, "cash_data_scenario_unknown"));
    expect(await ask("finance", [fourth], { modelVersion: 2 })).toEqual(refused(409, "cash_data_model_changed"));
    expect(await ask("finance", [fourth], { extra: true })).toEqual(refused(400, "invalid_cash_data_request"));
    expect(await ask("chair", [fourth])).toEqual(refused(403, "cash_data_ask_permission_required"));
    await ask("finance", [fourth]);
    const [shown] = (await read("risk")).requests;
    await admin`update domain_project_grants set revoked_at = now() where project_id = ${INTERNAL} and user_id = ${id("finance")}`;
    expect(await decide("risk", shown)).toEqual(refused(409, "cash_data_requester_not_permitted"));
    await admin`update domain_project_grants set revoked_at = null where project_id = ${INTERNAL} and user_id = ${id("finance")}`;
    await call("finance", "POST", `${uploads}/${fourth.slice(7)}/withdrawal`, { reason: "Wrong month" });
    expect(await decide("risk", shown)).toEqual(refused(409, "cash_data_changed"));
    const [now] = (await read("risk")).requests;
    expect(await decide("risk", now)).toEqual(refused(409, "cash_data_file_not_permitted"));
    expect((await decide("risk", now, "decline")).body.requests[0]).toMatchObject({ status: "declined" });
    const fifth = await accepted("Fifth"); await ask("finance", [fifth]);
    const [old] = (await read("risk")).requests;
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_cash_data_changes set created_at = created_at - interval '8 days' where change_id = ${old.id}`; });
    expect((await read("risk")).requests.find((row: { id: string }) => row.id === old.id)).toMatchObject({ status: "lapsed", subjectDigest: null });
    expect(await decide("risk", old)).toEqual(refused(409, "cash_data_request_lapsed"));
  });

  it("lets only somebody other than the file's sender decide, whoever asked", async () => {
    await admin`update domain_project_grants set permissions = permissions || '{datasets:write}' where project_id = ${INTERNAL} and user_id = ${id("chair")}`;
    await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${ORG}, ${INTERNAL}, ${id("chair")}, 'fixture')`;
    const theirs = await accepted("Chair", "chair"); await ask("finance", [theirs], { scenarioIds: [downside.id] });
    const [request] = (await read("chair")).requests;
    expect(request.refusal).toBe("cash_data_own_file");
    expect(await decide("chair", request)).toEqual(refused(403, "cash_data_own_file"));
    const run = await approvedRun(call, "downside", "before-replacement", true, INTERNAL, month(1)), figures = async () => (await call("finance", "GET", `/v1/financial/cash-runs/${run.runId}/artifact`)).status;
    expect((await decide("risk", request)).status).toBe(201);
    expect(await figures()).toBe(200); // Its file was only replaced.
    const { policy } = scenario(await read(), downside.id);
    await call("risk", "POST", `${data}/policies/${policy.id}/end`, { reason: "Stop" });
    expect(await figures()).toBe(403);
    await ask("finance", [theirs], { scenarioIds: [downside.id] });
    expect((await decide("risk", (await read("risk")).requests[0])).status).toBe(201);
    expect(await figures()).toBe(403); // Allowing files again starts a new history.
  });

  it("tells nobody outside the project, or in another institution, that anything is here", async () => {
    for (const person of ["board", "outsider"] as const) expect((await call(person, "GET", data)).body).toEqual({ error: person === "board" ? "not_found" : "membership_required" });
    expect((await elsewhere("outsider", "GET", data)).status).toBe(404);
    const [{ id: policyId }] = await policies() as unknown as [{ id: string }];
    expect((await elsewhere("outsider", "POST", `${data}/policies/${policyId}/end`, { reason: "Not ours" })).status).toBe(404);
  });

  it("is held to the same rules by the database, keeps its history, and names every step without its words", async () => {
    const [request] = await admin`select change_id from domain_cash_data_changes where kind = 'requested' order by created_at desc limit 1`;
    const add = (person: Person, kind: string, change: string = randomUUID(), record: object = { reason: "Direct" }) => admin`insert into domain_cash_data_changes(id, organization_id, project_id, change_id, kind, actor_id, record, idempotency_key, input_hash, created_at)
      values (${randomUUID()}, ${ORG}, ${INTERNAL}, ${change}, ${kind}, ${id(person)}, ${admin.json(record as never)}, ${randomUUID()}, ${"a".repeat(64)}, now())`;
    await expect(add("chair", "requested")).rejects.toThrow("may not take this step");
    await expect(add("reader", "ended")).rejects.toThrow("may not take this step");
    await expect(add("risk", "approved")).rejects.toThrow("answers a request");
    const open = randomUUID(); await add("finance", "requested", open);
    await expect(add("finance", "approved", open)).rejects.toThrow("nobody decides their own request");
    await expect(add("risk", "approved", request!.change_id as string)).rejects.toThrow("duplicate key");
    await expect(add("finance", "requested", randomUUID(), { reason: "" })).rejects.toThrow("domain_cash_data_change_shape");
    await expect(admin`update domain_cash_data_changes set kind = 'declined'`).rejects.toThrow("append-only");
    await expect(admin`delete from domain_cash_data_changes`).rejects.toThrow("append-only");
    // An ordinary request may still not write a policy.
    await expect(repository.transaction(ORG, async state => { state.cashPolicies[0]!.revokedAt = null; state.cashPolicies[0]!.currency = "CAD"; })).rejects.toThrow("project_authority_requires_operator_repository");
    await expect(repository.administerCashData!(ORG, async state => { state.projectGrants[0]!.permissions = ["runs:read"]; })).rejects.toThrow("project_authority_requires_operator_repository");
    const events = await admin`select kind, payload from audit_events where organization_id = ${ORG} and subject_type = 'cash_data' order by sequence`;
    expect(new Set(events.map(row => row.kind))).toEqual(new Set(["cash_data.requested", "cash_data.approved", "cash_data.declined", "cash_data.ended"]));
    expect(JSON.stringify(events)).not.toMatch(/Month-end plan|Checked the file|under review/);
    process.env.PGUSER = "gefi"; // The verifier must see every row.
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });
});
