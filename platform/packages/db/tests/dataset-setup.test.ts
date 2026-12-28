// #1536, #1537: an institution sets up its own dataset over HTTP on PostgreSQL, and its file goes from there to a calculated result with
// nothing written by an operator. It runs through the application role without BYPASSRLS. Synthetic data only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatasetSetup } from "../../../apps/api/src/dataset-setup.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { journey } from "./cash-journey-fixture.js";
import { grantFor, ledger, profile, sha } from "./dataset-uploads-fixture.js";
import { approvedRun, id, INTERNAL, openApp, ORG, OTHER, PROJECT, provision, provisionOther, subject, type Call, type Person } from "./institutional-reports-fixture.js";

const url = process.env.TEST_DATASET_SETUP_DATABASE_URL, root = `/v1/projects/${INTERNAL}`, setup = `${root}/dataset-setup`, uploads = `${root}/dataset-uploads`;
const refused = (status: number, error: string) => ({ status, body: { error } }), later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const terms = (change: object = {}) => ({ permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"], expiresAt: "2028-12-31T00:00:00.000Z", whenItEnds: "quarantine", ...change });
const month = (offset: number, date = 1) => { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, date)).toISOString().slice(0, 10); };

describe.skipIf(!url)("an institution's own dataset on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, call: Call, elsewhere: Call, datasetId: string, snapshot: string, run: Awaited<ReturnType<typeof approvedRun>>;
  const sender = (person: Person, who: Person, may = true, until: string | null = null) => call(person, "POST", `${setup}/senders`, { userId: id(who), may, until });
  const create = (person: Person, change: object = {}, key?: string) => call(person, "POST", `${setup}/datasets`, { name: "Cash ledger", kind: "ledger", terms: terms(), ...change }, key);
  const change = (person: Person, afterVersion: number, next: object | null, key?: string) => call(person, "POST", `${setup}/datasets/${datasetId}/terms`, { afterVersion, terms: next }, key);
  const own = (view: any) => view.datasets.find((row: any) => row.id === datasetId); // eslint-disable-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
  const allow = async (file: string) => {
    const asked = await call("finance", "POST", `${root}/cash-data/requests`, { modelId: journey.model, modelVersion: 1, scenarioIds: [journey.scenarios.base.id], currency: "USD", snapshotIds: [file], reason: "Plan" }), [request] = asked.body.requests;
    return call("risk", "POST", `${root}/cash-data/requests/${request.id}/decisions`, { decision: "approve", subjectDigest: request.subjectDigest, reason: "Checked" });
  };
  /** The page's answer for one file: what is allowed, and what stops the rest. */
  const answered = async (file = snapshot) => Object.fromEntries((await call("reader", "GET", `${setup}/datasets/${datasetId}/uses`)).body.files.find((row: any) => row.snapshotId === file).uses.map((row: any) => [row.purpose, row.allowed || row.reasons])); // eslint-disable-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
  const NO_AI = ["no_term_for_ai", "no_ai_service_approved"];
  const figures = async (runId: string) => (await call("finance", "GET", `/v1/financial/cash-runs/${runId}/artifact`)).status;

  beforeAll(async () => {
    if (!url) return;
    admin = postgres(url, { max: 2, onnotice: () => {} });
    const first = postgres(url, { max: 1, onnotice: () => {} });
    await migrate(drizzle(first), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await first.end();
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url);
    const opened = await openApp(repository);
    call = opened.call; elsewhere = (await openApp(repository, { tenant: OTHER })).call;
    await provision(admin, repository, opened.producer); await provisionOther(admin, repository, opened.producer);
    // Nothing that an operator prepared for files or cash policies is left in this project. Only the other provider's dataset is.
    await admin`delete from domain_cash_policies where project_id = ${INTERNAL}`;
    await admin`delete from domain_dataset_provider_grants where organization_id = ${ORG}`;
    await admin`update domain_project_grants set permissions = permissions || '{datasets:read}' where project_id = ${INTERNAL} and user_id in (${id("risk")}, ${id("reader")})`;
  }, 120_000);
  afterAll(async () => { await repository?.close(); await admin?.end(); });

  it("lets the project's manager say who may send files, and nobody else", async () => {
    const before = (await call("finance", "GET", setup)).body;
    expect(before).toMatchObject({ senders: [], may: { manage: true, create: false }, allowed: { permittedUses: ["derived_artifact", "evaluation"], permittedOutputs: ["derived_artifact", "aggregate_metrics", "commitment"] } });
    expect(before.people).toEqual([expect.objectContaining({ userId: id("finance") })]);
    expect(before.datasets).toMatchObject([{ own: false, kind: null, mayChange: false }]);
    expect(await create("finance")).toEqual(refused(403, "dataset_setup_sender_required")); // Managing the project is not enough.
    expect((await call("reader", "GET", setup)).body).toMatchObject({ people: null, may: { manage: false, create: false } });
    expect(await sender("risk", "risk")).toEqual(refused(403, "dataset_setup_manager_required"));
    expect(await sender("finance", "risk")).toEqual(refused(409, "dataset_setup_sender_needs_write"));
    expect(await sender("finance", "finance", true, "2020-01-01T00:00:00Z")).toEqual(refused(409, "dataset_setup_expiry_invalid"));
    expect((await sender("finance", "finance")).body).toMatchObject({ senders: [{ userId: id("finance"), until: null, effective: true }], may: { create: true } });
    await sender("finance", "finance"); // Saying it again changes nothing.
    expect(await admin`select kind from audit_events where organization_id = ${ORG} and subject_type = 'dataset_setup'`).toHaveLength(1);
  });

  it("creates a dataset once, with terms no wider than the source allows", async () => {
    for (const [change, error] of [[{ permittedUses: ["marketplace_redistribution"] }, "dataset_setup_exceeds_source"], [{ permittedOutputs: ["raw_records"] }, "dataset_setup_exceeds_source"], [{ expiresAt: "2020-01-01T00:00:00Z" }, "dataset_setup_expiry_invalid"],
      [{ expiresAt: later(3_000) }, "dataset_setup_expiry_invalid"]] as const) expect(await create("finance", { terms: terms(change) })).toEqual(refused(409, error));
    expect(await create("finance", { terms: terms({ permittedUses: [] }) })).toEqual(refused(400, "invalid_dataset_setup_request"));
    const made = await create("finance", {}, "ledger-1");
    expect(made.status).toBe(201);
    datasetId = made.body.datasets.find((row: { own: boolean }) => row.own).id;
    expect(own(made.body)).toMatchObject({ name: "Cash ledger", kind: "ledger", terms: { version: 1, status: "in_force", permittedUses: ["derived_artifact"] }, versions: 1, files: 0, mayChange: true });
    expect((await create("finance", {}, "ledger-1")).body.datasets).toHaveLength(2);
    expect(await create("finance", { name: "Other" }, "ledger-1")).toEqual(refused(409, "idempotency_conflict"));
    expect(await create("finance", { terms: terms({ whenItEnds: "require_review" }) }, "ledger-1")).toEqual(refused(409, "idempotency_conflict"));
    expect(await create("finance", { name: "cash LEDGER" })).toEqual(refused(409, "dataset_setup_name_taken"));
    // The other provider's dataset is not changed here, whoever asks.
    const [theirs] = made.body.datasets.filter((row: { own: boolean }) => !row.own);
    expect(await call("finance", "POST", `${setup}/datasets/${theirs.id}/terms`, { afterVersion: theirs.terms.version, terms: null })).toEqual(refused(403, "dataset_setup_other_provider"));
  });

  it("carries a file from that dataset to a calculated result without an operator", async () => {
    const bytes = ledger("Setup", [`E1,disbursement,${month(-1, 28)},Acme NOTE,,USD,300.00,`]);
    const granted = await call("finance", "POST", uploads, grantFor(bytes, { datasetId })), upload = `${uploads}/${granted.body.id}`;
    expect(granted.status).toBe(201);
    await call("finance", "POST", `${upload}/parts/1`, bytes); await call("finance", "POST", `${upload}/completion`, {});
    await call("finance", "POST", `${upload}/checks`, { profile, control: { rows: 1, currencies: { USD: { openingCash: "1030000", openingReceivable: "0", closingCash: "1000000", closingReceivable: "0" } } } });
    const done = await call("risk", "POST", `${upload}/reviews`, { decision: "admit", sha256: sha(bytes), reason: "Agrees" });
    expect(done.body).toMatchObject({ state: "admitted", snapshot: { use: "permitted" } });
    snapshot = done.body.snapshot.id;
    expect((await allow(snapshot)).status).toBe(201);
    run = await approvedRun(call, "base", "own-dataset", true, INTERNAL, month(1));
    expect(await figures(run.runId)).toBe(200);
    expect(own((await call("finance", "GET", setup)).body)).toMatchObject({ files: 1 });
    // What the page says about this file is what each attempt does. The source lets nobody pass these figures on, so new terms would not help.
    expect(await answered()).toEqual({ calculate: true, test_models: ["not_in_terms"], send_outside: ["source_forbids"], ai_service: NO_AI });
    const report = (await call("finance", "POST", `${root}/reports`, { audience: "board", runId: run.runId, cashReviewId: run.cashReviewId, reviewerIds: [id("chair"), id("risk")], approvalsRequired: 2, dissent: "blocks" })).body, path = `${root}/reports/${report.reportId}`;
    for (const person of ["chair", "risk"] as const) await call(person, "POST", `${path}/decisions`, { kind: "decide", subjectDigest: report.subjectDigest, decision: "approve", rationale: "Agrees", conditions: [] });
    expect(await call("finance", "POST", `${path}/copies`, { recipientId: id("board"), purpose: "board-meeting", expiresAt: "2028-01-01T00:00:00Z", allowedFigureIds: ["closing"], minimumContributors: 5 })).toEqual(refused(409, "report_redistribution_not_permitted"));
  });

  it("withholds earlier results as soon as the terms change, and stops new files when they end", async () => {
    expect(await change("finance", 1, terms())).toEqual(refused(409, "dataset_setup_same_terms"));
    expect(await change("risk", 1, null)).toEqual(refused(403, "dataset_setup_sender_required"));
    const next = await change("finance", 1, terms({ expiresAt: "2028-06-30T00:00:00.000Z" }), "shorter");
    expect(own(next.body)).toMatchObject({ terms: { version: 2, status: "in_force", expiresAt: "2028-06-30T00:00:00.000Z" }, versions: 2 });
    expect((await change("finance", 1, terms({ expiresAt: "2028-06-30T00:00:00.000Z" }), "shorter")).status).toBe(201);
    expect(await change("finance", 1, terms({ expiresAt: "2028-05-30T00:00:00.000Z" }))).toEqual(refused(409, "dataset_setup_terms_changed"));
    expect(await figures(run.runId)).toBe(403); // A result names the exact terms it was made under.
    const again = await approvedRun(call, "base", "under-new-terms", true, INTERNAL, month(1));
    expect(await figures(again.runId)).toBe(200);
    const ended = await change("finance", 2, null);
    expect(own(ended.body).terms).toMatchObject({ version: 3, status: "ended" });
    expect(await change("finance", 3, null)).toEqual(refused(409, "dataset_setup_already_ended"));
    expect(await figures(again.runId)).toBe(403);
    expect(await answered()).toEqual({ calculate: ["terms_ended"], test_models: ["terms_ended", "not_in_terms"], send_outside: ["terms_ended", "source_forbids"], ai_service: NO_AI });
    expect((await call("finance", "POST", uploads, grantFor(ledger("After"), { datasetId }))).status).toBe(409);
    // New terms allow new work. They do not bring back a result made before the end.
    expect((await change("finance", 3, terms())).status).toBe(201);
    expect(await figures(again.runId)).toBe(403);
    expect((await call("finance", "POST", uploads, grantFor(ledger("After"), { datasetId }))).status).toBe(201);
  });

  it("stops a person from sending as soon as they are no longer named, or may no longer write", async () => {
    await admin`update domain_project_grants set permissions = permissions || '{datasets:write}' where project_id = ${INTERNAL} and user_id = ${id("risk")}`;
    const next = (note: string) => call("risk", "POST", uploads, grantFor(ledger(note), { datasetId }));
    expect((await next("One")).status).not.toBe(201);
    await sender("finance", "risk"); expect((await next("Two")).status).toBe(201);
    await sender("finance", "risk", false); expect((await next("Three")).status).not.toBe(201);
    await sender("finance", "risk", true, later(1)); expect((await next("Four")).status).toBe(201);
    const tomorrow = createDatasetSetup(repository, { organizationId: ORG, subject: subject("finance") }, { now: () => new Date(Date.now() + 2 * 86_400_000) });
    expect((await tomorrow.read(INTERNAL)).senders.map(row => row.userId)).toEqual([id("finance")]);
    await admin`update domain_project_grants set permissions = array_remove(permissions, 'datasets:write') where project_id = ${INTERNAL} and user_id = ${id("risk")}`;
    expect((await call("finance", "GET", setup)).body.senders).toEqual(expect.arrayContaining([expect.objectContaining({ userId: id("risk"), effective: false })]));
    expect((await next("Five")).status).not.toBe(201);
  });

  it("ends the right to send with the access it rests on, and does not bring it back", async () => {
    const grant = `${root}/grants/${id("risk")}`, sends = async () => (await call("risk", "POST", uploads, grantFor(ledger("Again"), { datasetId }))).status === 201;
    const named = async () => (await call("finance", "GET", setup)).body.senders.map((row: { userId: string }) => row.userId).includes(id("risk"));
    const read = ["datasets:read"], write = [...read, "datasets:write"];
    const give = async (list: string[], expiresAt: string | null = null) => expect((await call("finance", "PUT", grant, { permissions: list, expiresAt })).status).toBeLessThan(300);
    const name = async () => { expect((await sender("finance", "risk")).status).toBe(200); expect([await named(), await sends()]).toEqual([true, true]); };
    const back = async () => { await give(write); expect([await named(), await sends()]).toEqual([false, false]); };
    await give(write); await name();
    // The permission is taken out of the grant.
    await give(read); await back(); await name();
    // The access ends. The trial says so first and ends nothing.
    const what = { kind: "grant_revocation", userId: id("risk"), projectId: INTERNAL }, trial = await call("finance", "POST", "/v1/access-changes/trials", what);
    expect(trial.body.plan.ends.sending).toEqual([{ projectId: INTERNAL, providerId: "own-data" }]);
    expect([await named(), await sends()]).toEqual([true, true]);
    expect((await call("finance", "POST", "/v1/access-changes", { change: what, planSha256: trial.body.planSha256 })).status).toBe(201);
    await back(); await name();
    // The access runs out by itself, and somebody gives it again later.
    await admin`update domain_dataset_provider_grants set created_at = now() - interval '2 hours' where user_id = ${id("risk")}`;
    await admin`update domain_project_grants set expires_at = now() - interval '1 hour' where project_id = ${INTERNAL} and user_id = ${id("risk")}`;
    expect(await sends()).toBe(false); await back(); await name();
    // Another change of the grant leaves the right alone, and so does what happens to somebody else.
    await give(write, later(30)); expect(await sends()).toBe(true);
    expect((await call("finance", "GET", setup)).body.senders.map((row: { userId: string }) => row.userId)).toContain(id("finance"));
    // The person leaves the organization. Coming back brings no right to send, also not one an operator had recorded for another provider.
    await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${ORG}, ${INTERNAL}, ${id("risk")}, 'fixture')`;
    expect((await call("finance", "POST", `/v1/members/${id("risk")}/removal`)).status).toBe(200);
    const left = await admin`select provider_id from domain_dataset_provider_grants where organization_id = ${ORG} and user_id = ${id("risk")} and revoked_at is null`;
    expect(left).toHaveLength(0);
    await admin`update memberships set removed_at = null, role = 'analyst' where organization_id = ${ORG} and user_id = ${id("risk")}`;
    await back();
    const ended = await admin`select payload from audit_events where organization_id = ${ORG} and kind = 'dataset_setup.sender_ended' and payload->>'because' = 'access_ended' order by sequence`;
    expect(ended.map(row => [row.payload.userId, row.payload.providerId])).toEqual([...Array(4).fill([id("risk"), "own-data"]), [id("risk"), "fixture"]]);
    // Administering access can end such a right and nothing else.
    for (const alter of [{ revokedAt: null }, { expiresAt: null, revokedAt: new Date(), projectId: PROJECT }]) await expect(repository.administer!(ORG, async state => {
      Object.assign(state.datasetProviderGrants.find(row => row.userId === id("risk"))!, alter);
    })).rejects.toThrow("project_authority_requires_operator_repository");
  });

  it("follows new terms and a withdrawn file at once when it says what may be done", async () => {
    const latest = () => call("finance", "GET", setup).then(answer => own(answer.body).terms.version as number);
    const wider = terms({ permittedUses: ["derived_artifact", "evaluation"], permittedOutputs: ["derived_artifact", "aggregate_metrics"] });
    await sender("finance", "finance");
    expect((await change("finance", await latest(), wider)).status).toBe(201);
    expect(await answered()).toEqual({ calculate: true, test_models: true, send_outside: ["source_forbids"], ai_service: NO_AI });
    const upload = `${uploads}/${snapshot.replace("upload-", "")}`;
    expect((await call("finance", "POST", `${upload}/withdrawal`, { reason: "Wrong month" })).status).toBeLessThan(300);
    expect(await answered()).toMatchObject({ calculate: ["file_withdrawn"], test_models: ["file_withdrawn"], ai_service: NO_AI });
    // Nothing was recorded by asking, and nobody outside learns that the dataset exists.
    const uses = `${setup}/datasets/${datasetId}/uses`;
    expect(await call("board", "GET", uses)).toEqual(refused(404, "not_found")); expect((await elsewhere("finance", "GET", uses)).status).toBe(404);
    expect(await call("finance", "GET", `${setup}/datasets/unknown/uses`)).toEqual(refused(404, "not_found"));
  });

  it("answers nobody outside the project, writes nothing in another institution, and names every step", async () => {
    expect(await call("board", "GET", setup)).toEqual(refused(404, "not_found"));
    // The same person manages a project in both institutions. Each one shows only its own.
    const theirs = await elsewhere("finance", "GET", `/v1/projects/${PROJECT}/dataset-setup`);
    expect([theirs.status, theirs.body.datasets.filter((row: { own: boolean }) => row.own), theirs.body.senders]).toEqual([200, [], []]);
    expect((await elsewhere("finance", "GET", setup)).status).toBe(404);
    expect((await elsewhere("finance", "POST", `/v1/projects/${PROJECT}/dataset-setup/datasets/${datasetId}/terms`, { afterVersion: 4, terms: null })).status).toBe(404);
    await expect(repository.transaction(ORG, async state => { state.datasetProviderGrants[0]!.revokedAt = new Date(); })).rejects.toThrow("project_authority_requires_operator_repository");
    await expect(repository.administerDataSenders!(ORG, async state => { state.cashPolicies[0]!.revokedAt = new Date(); })).rejects.toThrow("project_authority_requires_operator_repository");
    const kinds = (await admin`select distinct kind from audit_events where organization_id = ${ORG} and subject_type = 'dataset_setup' order by kind`).map(row => row.kind);
    expect(kinds).toEqual(["dataset_setup.created", "dataset_setup.sender_allowed", "dataset_setup.sender_ended", "dataset_setup.terms_changed", "dataset_setup.terms_ended"]);
    process.env.PGUSER = "gefi"; // The verifier must see every row.
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });
});
