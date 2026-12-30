// #1575: stored review of suggestions on PostgreSQL, through the restricted application role. Invented documents; no model runs.
//   scripts/test-assisted-records.sh sets TEST_ASSISTED_RECORDS_DATABASE_URL and TEST_ASSISTED_RECORDS_RESTART.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { base } from "../../../apps/api/src/generative/assistance-cases.fixture";
import { createAssistedRecords } from "../../../apps/api/src/generative/assisted-records";
import type { Origin } from "../../../apps/api/src/generative/assisted-review";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client";

const url = process.env.TEST_ASSISTED_RECORDS_DATABASE_URL;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const A = "15750000-0000-4000-8000-00000000000a", B = "15750000-0000-4000-8000-00000000000b";
const user = (n: number) => `15750000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const ANA = 1, CHO = 2, BEN = 3, READER = 4, OTHER_TENANT = 5;
const model: Origin = { kind: "model", modelId: "@cf/synthetic/model", promptDigest: "a".repeat(64) }, person: Origin = { kind: "person" };
const INVOICE = "Invoice 17\nDue 2026-03-31\nTotal EUR 1.234,56\n";
const document = async () => ({ permitted: true, text: INVOICE });
const span = (text: string) => ({ start: INVOICE.indexOf(text), end: INVOICE.indexOf(text) + text.length, text });
const due = { field: "due_date", ...span("2026-03-31"), reading: { kind: "date", format: "YYYY-MM-DD", value: "2026-03-31" } };
const total = { field: "total", ...span("EUR 1.234,56"), reading: { kind: "money", currency: "EUR", minorDigits: 2, decimalMark: ",", amountMinor: "123456" } };
const yes = { accept: true, confirmed: false }, no = { accept: false, confirmed: false };
const paragraph = { text: "Cash was {{bank/cash}} at the end of the period.", cites: [{ sourceId: "bank", factId: "cash" }] };
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const approved = async () => base();
const changed = async () => { const [bank] = base(); return [{ ...bank!, fingerprint: "rev2-bank", payload: { ...bank!.payload, facts: bank!.payload.facts.map(fact => fact.id === "cash" ? { ...fact, value: "1.00" } : fact) } }]; };

if (url) describe("stored review of suggestions", () => {
  let admin: postgres.Sql, clients: TenantClient[] = [], pinned: boolean[] = [];
  const appUrl = () => { const target = new URL(url); target.username = "gefi_app"; return target.toString(); };
  const as = (n: number | string) => {
    const client = postgresTenantClient(appUrl()); clients.push(client);
    return createAssistedRecords(client, { organizationId: n === OTHER_TENANT ? B : A, subject: typeof n === "string" ? n : `assisted|${n}` });
  };
  const open = () => { admin = postgres(url, { max: 1, onnotice: () => {} }); };
  const reason = async (work: Promise<unknown>) => { try { await work; return "ok"; } catch (error) { return (error as any).reason ?? (error as any).code ?? String(error); } };
  const digestOf = async (record: string, revision: number) => (await as(READER).history("p1", record)).revisions[revision - 1]!.contentSha256;
  const approve = async (n: number | string, record: string, revision: number, sources = approved) => as(n).approve("p1", record, { revision, contentSha256: await digestOf(record, revision) }, sources);
  const raw = async (work: (sql: postgres.TransactionSql) => Promise<unknown>, organization = A) => {
    const sql = postgres(appUrl(), { max: 1, onnotice: () => {} });
    try { return await sql.begin(async tx => { await tx`select set_config('gefi.organization_id', ${organization}, true)`; return work(tx); }); } finally { await sql.end(); }
  };

  /** An approval written straight to the table, naming the stored digest unless another is given. */
  const approval = async (record: string, n: number, reviewer: number, digest?: string) => { const named = digest ?? await digestOf(record, n); return reason(raw(sql => sql`insert into domain_assisted_approvals(organization_id, project_id, record_id, revision, content_sha256, reviewer_id) values (${A}, 'p1', ${record}, ${n}, ${named}, ${user(reviewer)})`)); };

  beforeAll(async () => {
    open();
    await migrate(drizzle(admin), { migrationsFolder: at("../drizzle") });
    // Read before the role script pins every function, so this is what the migration alone set.
    pinned = (await admin<{ pinned: boolean }[]>`select coalesce(proconfig @> array['search_path=pg_catalog, public, pg_temp'], false) as pinned from pg_proc where proname like 'gefi_assisted_%'`).map(row => row.pinned);
    await admin.unsafe(readFileSync(at("../scripts/setup-database-roles.sql"), "utf8"));
    await admin`insert into organizations(id, name, slug) values (${A}, 'Synthetic A', 'assisted-a'), (${B}, 'Synthetic B', 'assisted-b')`;
    await admin`insert into domain_projects(id, organization_id) values ('p1', ${A}), ('p2', ${A}), ('p1', ${B})`;
    const all = ["evidence:read", "evidence:write", "results:review"];
    for (const [n, org, permissions] of [[ANA, A, all], [CHO, A, all], [BEN, A, ["evidence:read", "results:review"]], [READER, A, ["evidence:read"]], [OTHER_TENANT, B, all]] as const) {
      await admin`insert into users(id, email, display_name, identity_subject) values (${user(n)}, ${`a${n}@example.test`}, ${`Synthetic ${n}`}, ${`assisted|${n}`})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${user(n)}, 'analyst')`;
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, 'p1', ${user(n)}, ${permissions as unknown as string[]})`;
    }
  }, 120_000);
  afterEach(async () => { await Promise.all(clients.splice(0).map(client => client.close())); });
  afterAll(async () => { await admin?.end(); });

  it("every accepted field is a stored revision with its suggestion and its person; a rejected one is only a decision", async () => {
    expect(await as(ANA).decide("p1", "invoice", 0, due, model, no, document)).toMatchObject({ revision: 0 });
    await as(ANA).decide("p1", "invoice", 0, due, model, yes, document);
    expect(await as(CHO).decide("p1", "invoice", 1, total, person, yes, document)).toMatchObject({ revision: 2, parent: 1, fields: { due_date: { value: "2026-03-31", origin: model }, total: { value: "123456", origin: person } } });
    const history = await as(READER).history("p1", "invoice");
    expect(history.revisions).toMatchObject([{ revision: 1, actorId: user(ANA), origin: model }, { revision: 2, actorId: user(CHO), origin: person }]);
    expect(history.events.map(event => [event.outcome, event.revision, event.actorId, event.origin])).toEqual([["rejected", 0, user(ANA), model], ["accepted", 1, user(ANA), model], ["accepted", 2, user(CHO), person]]);
    expect(JSON.stringify(history.events)).not.toMatch(/2026-03-31|1\.234|Invoice/);
  }, 60_000);

  it("two people accepting from one revision get one new revision and a conflict", async () => {
    const both = await Promise.all([as(ANA).decide("p1", "race", 0, due, model, yes, document), as(CHO).decide("p1", "race", 0, total, model, yes, document)].map(reason));
    expect(both.sort()).toEqual(["ok", "revision_changed"]);
    expect((await as(READER).history("p1", "race")).revisions).toHaveLength(1);
  }, 60_000);

  it("a model can neither accept nor approve, and an editor cannot approve their own paragraph", async () => {
    // The model's own name is not a user, so it has no way in, whatever it is called in the request.
    for (const subject of [model.modelId, "assistant"]) {
      expect(await reason(as(subject).save("p1", "memo", 0, paragraph, model, approved))).toBe("not_found");
      expect(await reason(as(subject).decide("p1", "memo-in", 0, due, model, yes, document))).toBe("not_found");
    }
    await as(ANA).save("p1", "memo", 0, paragraph, model, approved);
    expect(await reason(approve(model.modelId, "memo", 1, approved))).toBe("not_found");
    expect(await reason(approve(ANA, "memo", 1, approved))).toBe("second_reviewer_required");
    expect(await reason(as(ANA).export("p1", "memo", 1, "release", approved))).toBe("second_reviewer_required");
    await approve(BEN, "memo", 1, approved);
    expect(await reason(approve(BEN, "memo", 1, approved))).toBe("already_approved");
    expect(await as(ANA).export("p1", "memo", 1, "release", approved)).toMatchObject({ watermark: null, text: "Cash was 1250000.00 USD at the end of the period." });
    // A person's edit of the model's text is a new revision without an approval, and the first editor stays an editor.
    await as(CHO).save("p1", "memo", 1, { ...paragraph, text: "Closing cash was {{bank/cash}}." }, person, approved);
    expect(await reason(as(CHO).export("p1", "memo", 2, "release", approved))).toBe("second_reviewer_required");
    for (const n of [ANA, CHO]) expect(await reason(approve(n, "memo", 2, approved))).toBe("second_reviewer_required");
    expect(await reason(approve(BEN, "memo", 1, approved))).toBe("revision_changed");
    const { revisions, events } = await as(READER).history("p1", "memo");
    expect(revisions.map(row => [row.origin.kind, row.reviewerId])).toEqual([["model", user(BEN)], ["person", null]]);
    expect(events.map(event => event.outcome)).toEqual(["saved", "approved", "released", "saved"]);
  }, 60_000);

  it("content saved again in another record still cannot be approved by the person who wrote it", async () => {
    await as(ANA).save("p1", "original", 0, paragraph, model, approved);
    await as(CHO).save("p1", "copy", 0, paragraph, person, approved);
    expect(await digestOf("copy", 1)).toBe(await digestOf("original", 1));
    expect(await reason(approve(ANA, "copy", 1, approved))).toBe("second_reviewer_required");
    expect(await approval("copy", 1, ANA)).toBe("23514");
    expect(await reason(approve(BEN, "copy", 1, approved))).toBe("ok");
  }, 60_000);

  it("an approval names the digest that was read, and new text, another figure or another source needs a new one", async () => {
    const twin = async () => [...base(), { ...base()[0]!, sourceId: "ledger", fingerprint: "rev1-ledger" }];
    await as(ANA).save("p1", "bound", 0, paragraph, model, twin);
    const { contentSha256 } = await as(BEN).export("p1", "bound", 1, "draft", twin);
    expect(contentSha256).toBe(await digestOf("bound", 1));
    expect(await reason(as(BEN).approve("p1", "bound", { revision: 1, contentSha256: "b".repeat(64) }, twin))).toBe("revision_changed");
    await as(BEN).approve("p1", "bound", { revision: 1, contentSha256 }, twin);
    const digests = new Set([contentSha256]);
    for (const [revision, change] of [[1, { text: "Closing cash was {{bank/cash}}." }], [2, { text: "Cash was {{bank/minimum}} at the end of the period.", cites: [{ sourceId: "bank", factId: "minimum" }] }],
      [3, { text: "Cash was {{ledger/cash}} at the end of the period.", cites: [{ sourceId: "ledger", factId: "cash" }] }]] as const) {
      await as(ANA).save("p1", "bound", revision, { ...paragraph, ...change }, model, twin);
      expect(await reason(as(ANA).export("p1", "bound", revision + 1, "release", twin))).toBe("second_reviewer_required");
      expect(await reason(as(BEN).approve("p1", "bound", { revision: revision + 1, contentSha256 }, twin))).toBe("revision_changed");
      digests.add(await digestOf("bound", revision + 1));
      await approve(BEN, "bound", revision + 1, twin);
    }
    expect(digests.size).toBe(4);
    // A source that says something else under the same fingerprint is a changed source: sign, scale, unit, currency, basis and date.
    await as(ANA).save("p1", "figure", 0, paragraph, model, approved);
    const said = (fact: object, period = {}) => async () => base().map(row => ({ ...row, payload: { ...row.payload, period: { ...row.payload.period, ...period }, facts: row.payload.facts.map(item => item.id === "cash" ? { ...item, ...fact } : item) } }));
    const altered = [said({ value: "-1250000.00" }), said({ value: "1250.00" }), said({ unit: "kUSD" }), said({ currency: "EUR" }), said({ basis: "forecast" }), said({}, { end: "2026-06-30" })];
    for (const sources of altered) expect(await reason(approve(BEN, "figure", 1, sources))).toBe("source_changed");
    await approve(BEN, "figure", 1, approved);
    for (const sources of altered) expect(await reason(as(ANA).export("p1", "figure", 1, "release", sources))).toBe("source_changed");
  }, 60_000);

  it("a revoked grant, a removed member and a withdrawn source stop new approvals", async () => {
    await as(ANA).save("p1", "revoked", 0, paragraph, model, approved);
    const both = async () => [await reason(approve(BEN, "revoked", 1, approved)), await approval("revoked", 1, BEN)];
    const grant = (change: object) => admin`update domain_project_grants set ${admin(change)} where organization_id = ${A} and user_id = ${user(BEN)}`;
    for (const change of [{ revoked_at: "2026-01-01T00:00:00Z" }, { expires_at: "2026-01-01T00:00:00Z" }, { permissions: ["evidence:read"] }]) {
      await grant(change);
      expect(await both(), JSON.stringify(change)).toEqual(["not_found", "23514"]);
      await grant({ revoked_at: null, expires_at: null, permissions: ["evidence:read", "results:review"] });
    }
    await admin`update memberships set role = 'removed', removed_at = now() where user_id = ${user(BEN)}`;
    expect(await both()).toEqual(["not_found", "23514"]);
    await admin`update memberships set role = 'analyst', removed_at = null where user_id = ${user(BEN)}`;
    await grant({ revoked_at: null });
    expect(await reason(approve(BEN, "revoked", 1, async () => []))).toBe("citation_not_found");
    expect((await as(READER).history("p1", "revoked")).events.map(event => event.outcome)).toEqual(["saved"]);
    await approve(BEN, "revoked", 1, approved);
    expect(await reason(as(ANA).export("p1", "revoked", 1, "release", async () => []))).toBe("citation_not_found");
  }, 60_000);

  it("changed or missing evidence stops the step and stores nothing", async () => {
    await as(ANA).save("p1", "stale", 0, paragraph, model, approved);
    expect(await reason(approve(BEN, "stale", 1, changed))).toBe("source_changed");
    await approve(BEN, "stale", 1, approved);
    expect(await reason(as(ANA).export("p1", "stale", 1, "release", changed))).toBe("source_changed");
    expect(await reason(as(ANA).save("p1", "stale", 1, paragraph, model, async () => []))).toBe("citation_not_found");
    expect(await reason(as(ANA).save("p1", "stale", 1, { ...paragraph, text: "Cash was 5 and {{bank/cash}}." }, model, approved))).toBe("uncited_figure");
    expect(await reason(as(ANA).save("p1", "stale", 1, paragraph, { ...model, promptDigest: "x" }, approved))).toBe("origin_invalid");
    expect(await reason(as(ANA).decide("p1", "stale", 1, due, model, yes, document))).toBe("record_of_another_kind");
    const { revisions, events } = await as(READER).history("p1", "stale");
    expect([revisions.length, events.map(event => event.outcome)]).toEqual([1, ["saved", "approved"]]);
  }, 60_000);

  it("a missing permission, another project and another tenant are refused alike", async () => {
    await as(ANA).save("p1", "scoped", 0, paragraph, person, approved);
    for (const n of [READER, BEN]) expect(await reason(as(n).save("p1", "scoped", 1, paragraph, person, approved))).toBe("not_found");
    expect(await reason(approve(READER, "scoped", 1, approved))).toBe("not_found");
    expect(await reason(as(READER).export("p1", "scoped", 1, "release", approved))).toBe("not_found");
    expect(await reason(as(ANA).history("p2", "scoped"))).toBe("not_found");
    expect(await reason(as(OTHER_TENANT).history("p1", "scoped"))).toBe("not_found");
    // The tables themselves show another tenant nothing and take nothing from it.
    for (const table of ["domain_assisted_revisions", "domain_assisted_approvals", "domain_assisted_events"]) {
      expect((await admin.unsafe(`select 1 from ${table} where organization_id = '${A}'`)).length, table).toBeGreaterThan(0);
      expect(await raw(async sql => (await sql.unsafe(`select 1 from ${table} where organization_id = '${A}'`)).length, B), table).toBe(0);
    }
    expect(await reason(raw(sql => sql`insert into domain_assisted_revisions ${sql({ organization_id: A, project_id: "p1", record_id: "intruder", revision: 1, kind: "paragraph", content: "{}", content_sha256: sha256("{}"), origin_kind: "person", actor_id: user(OTHER_TENANT) })}`, B))).toBe("42501");
  }, 60_000);

  it("the database refuses an editor's approval, a gap, a missing model version and any rewrite", async () => {
    await as(ANA).save("p1", "direct", 0, paragraph, model, approved);
    const revision = (n: number, change = {}) => reason(raw(sql => sql`insert into domain_assisted_revisions ${sql({ organization_id: A, project_id: "p1", record_id: "direct", revision: n, kind: "paragraph", content: "{}", content_sha256: sha256("{}"), origin_kind: "person", actor_id: user(CHO), ...change })}`));
    for (const [n, change] of [[1, {}], [3, {}], [2, { kind: "inputs" }], [2, { origin_kind: "model" }], [2, { origin_kind: "model", model_id: "m" }], [2, { model_id: "m" }]] as const) expect(await revision(n, change), JSON.stringify([n, change])).toBe("23514");
    expect(await revision(2, { actor_id: user(99) })).toBe("23503");
    expect(await approval("direct", 1, ANA)).toBe("23514");
    expect(await revision(2)).toBe("ok");
    expect(await approval("direct", 1, BEN)).toBe("23514");
    for (const n of [ANA, CHO]) expect(await approval("direct", 2, n)).toBe("23514");
    expect(await approval("direct", 2, BEN)).toBe("ok");
    for (const table of ["domain_assisted_revisions", "domain_assisted_approvals", "domain_assisted_events"]) for (const statement of [`update ${table} set record_id = 'y'`, `delete from ${table}`, `truncate ${table} cascade`]) {
      expect(await reason(raw(sql => sql.unsafe(statement))), statement).toMatch(/^(23514|42501)$/);
      expect(await reason(admin.unsafe(statement)), statement).toBe("23514");
    }
  }, 60_000);

  it("the database refuses a false digest, an ungranted reviewer and an event nothing supports", async () => {
    await as(ANA).save("p1", "forged", 0, paragraph, model, approved);
    const row = { organization_id: A, project_id: "p1", record_id: "forged" };
    expect(await reason(raw(sql => sql`insert into domain_assisted_revisions ${sql({ ...row, revision: 2, kind: "paragraph", content: "{}", content_sha256: "a".repeat(64), origin_kind: "person", actor_id: user(CHO) })}`))).toBe("23514");
    expect(await approval("forged", 1, READER)).toBe("23514");
    expect(await approval("forged", 1, BEN, "a".repeat(64))).toBe("23503");
    const event = (outcome: string, actor: number, change = {}) => reason(raw(sql => sql`insert into domain_assisted_events ${sql({ ...row, step: "paragraph", outcome, revision: 1, actor_id: user(actor), origin: "{}", evidence: "[]", ...change })}`));
    // Nobody approved it, someone else saved it, there is no such revision or record, or the step is not one of this kind.
    for (const [outcome, actor, change] of [["approved", BEN, {}], ["released", ANA, {}], ["saved", CHO, {}], ["exported_as_draft", ANA, { revision: 2 }], ["exported_as_draft", ANA, { record_id: "none", revision: 0 }],
      ["rejected", ANA, { step: "field" }], ["accepted", ANA, {}]] as const) expect(await event(outcome, actor, change), JSON.stringify([outcome, change])).toBe("23514");
    expect(await approval("forged", 1, BEN)).toBe("ok");
    expect(await event("approved", CHO)).toBe("23514");
    expect(await event("approved", BEN)).toBe("ok");
    expect(await event("released", ANA)).toBe("ok");
    await as(CHO).save("p1", "forged", 1, { ...paragraph, text: "Closing cash was {{bank/cash}}." }, person, approved);
    expect(await event("released", ANA)).toBe("23514");
  }, 60_000);

  it("the triggers read the real tables, whatever temporary tables a session makes", async () => {
    expect(pinned).toEqual([true, true, true, true]);
    await as(ANA).save("p1", "shadow", 0, paragraph, model, approved);
    const digest = await digestOf("shadow", 1), database = new URL(url).pathname.slice(1);
    const shadowed = () => reason(raw(async sql => {
      await sql.unsafe("create temp table domain_assisted_revisions on commit drop as select * from public.domain_assisted_revisions with no data");
      await sql`insert into public.domain_assisted_approvals(organization_id, project_id, record_id, revision, content_sha256, reviewer_id) values (${A}, 'p1', 'shadow', 1, ${digest}, ${user(ANA)})`;
    }));
    expect(await shadowed()).toBe("42501");
    await admin.unsafe(`grant temporary on database "${database}" to gefi_app`);
    try { expect(await shadowed()).toBe("23514"); } finally { await admin.unsafe(`revoke temporary on database "${database}" from gefi_app`); }
  }, 60_000);

  it("a leaving organisation accepts and releases nothing new after its cutoff, and can still reject, review and draft", async () => {
    await as(ANA).decide("p1", "leaving-inputs", 0, due, model, yes, document);
    await as(ANA).save("p1", "leaving", 0, paragraph, model, approved);
    const frozen = async (work: Promise<unknown>) => { try { await work; return "ok"; } catch (error) { return `${(error as any).code} ${(error as any).message}`; } };
    await admin`update organizations set frozen_at = now() where id = ${A}`;
    try {
      const before = await as(READER).history("p1", "leaving-inputs");
      expect(await frozen(as(ANA).decide("p1", "leaving-inputs", 1, total, model, { accept: true, confirmed: true }, document))).toBe("GF001 organization_frozen");
      expect(await as(READER).history("p1", "leaving-inputs")).toEqual(before);
      expect(await frozen(as(ANA).decide("p1", "leaving-inputs", 1, total, model, no, document))).toBe("ok");
      expect(await frozen(as(CHO).save("p1", "leaving", 1, { ...paragraph, text: "Closing cash was {{bank/cash}}." }, person, approved))).toBe("GF001 organization_frozen");
      expect(await frozen(approve(BEN, "leaving", 1))).toBe("ok");
      expect(await frozen(as(ANA).export("p1", "leaving", 1, "draft", approved))).toBe("ok");
      expect(await frozen(as(ANA).export("p1", "leaving", 1, "release", approved))).toBe("GF001 organization_frozen");
    } finally { await admin`update organizations set frozen_at = null where id = ${A}`; }
    expect(await frozen(as(ANA).export("p1", "leaving", 1, "release", approved))).toBe("ok");
  }, 60_000);

  it("history survives a crashed server, and altered content is refused", async () => {
    await as(ANA).save("p1", "crash", 0, paragraph, model, approved);
    await approve(BEN, "crash", 1, approved);
    const before = await as(READER).history("p1", "crash");
    execFileSync(process.env.TEST_ASSISTED_RECORDS_RESTART!, { stdio: "pipe" });
    await admin.end({ timeout: 1 }).catch(() => {});
    clients = []; open();
    expect(await as(READER).history("p1", "crash")).toEqual(before);
    expect(await reason(as(ANA).export("p1", "crash", 1, "release", approved))).toBe("ok");
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_assisted_revisions set content = replace(content, 'Cash was', 'Cash is') where record_id = 'crash'`; });
    expect(await reason(as(READER).history("p1", "crash"))).toBe("record_altered");
  }, 60_000);
});

// Collected with or without a database, so a run without one is not an empty file.
describe("stored review of suggestions", () => { it("uses an invented invoice", () => { expect(INVOICE.slice(due.start, due.end)).toBe(due.text); }); });
