// #1542: saved model definitions on PostgreSQL, used through the restricted application role. Synthetic definitions.
//   scripts/test-model-definitions.sh sets TEST_DEFINITIONS_DATABASE_URL and TEST_DEFINITIONS_RESTART.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { definitionFixture } from "../../schemas/src/domain/model-definition-body.fixture";
import { createModelDefinitions } from "../../../apps/api/src/model-definition-versions";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client";

const url = process.env.TEST_DEFINITIONS_DATABASE_URL;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const A = "15420000-0000-4000-8000-00000000000a", B = "15420000-0000-4000-8000-00000000000b";
const user = (n: number) => `15420000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const AUTHOR = 1, SECOND = 2, REVIEWER = 3, READER = 4, OTHER_TENANT = 5;
// The same file is read by test_venture_sensitivity.py, so both languages hold to one request and one digest.
const venture = JSON.parse(readFileSync(at("../../../services/quant-engine/tests/approved-venture-request.json"), "utf8"));
const edited = (edit: (body: any) => void) => { const body = definitionFixture(); edit(body); return body; };
const taxed = (rate: string) => edited(b => { b.inputs[3].maximum = rate; });

if (url) describe("saved model definitions on PostgreSQL", () => {
  let admin: postgres.Sql, clients: TenantClient[] = [];
  const appUrl = () => { const target = new URL(url); target.username = "gefi_app"; return target.toString(); };
  const as = (n: number, organizationId = n === OTHER_TENANT ? B : A) => {
    const client = postgresTenantClient(appUrl()); clients.push(client);
    return createModelDefinitions(client, { organizationId, subject: `definitions|${n}` });
  };
  const open = () => { admin = postgres(url, { max: 1, onnotice: () => {} }); };
  const failure = async (work: Promise<unknown>) => { try { await work; return { code: "ok" }; } catch (error) { const { code, detail } = error as any; return { code: code ?? String(error), detail }; } };
  const code = async (work: Promise<unknown>) => (await failure(work)).code;
  const save = (n: number, id: string, body: unknown, from: number | null, changeReason = "Synthetic change", derivedFrom = from, project = "p1") =>
    as(n).save(project, id, { body, changeReason, headVersion: from, derivedFrom });
  const approve = (n: number, id: string, version: number) => as(n).review("p1", id, version, { decision: "approved", reason: "Checked" });
  const raw = async (work: (sql: postgres.TransactionSql) => Promise<unknown>) => {
    const sql = postgres(appUrl(), { max: 1, onnotice: () => {} });
    try { return await sql.begin(async tx => { await tx`select set_config('gefi.organization_id', ${A}, true)`; return work(tx); }); } finally { await sql.end(); }
  };

  beforeAll(async () => {
    open();
    await migrate(drizzle(admin), { migrationsFolder: at("../drizzle") });
    await admin.unsafe(readFileSync(at("../scripts/setup-database-roles.sql"), "utf8"));
    await admin`insert into organizations(id, name, slug) values (${A}, 'Synthetic A', 'definitions-a'), (${B}, 'Synthetic B', 'definitions-b')`;
    for (const n of [AUTHOR, SECOND, REVIEWER, READER, OTHER_TENANT]) {
      await admin`insert into users(id, email, display_name, identity_subject) values (${user(n)}, ${`d${n}@example.test`}, ${`Synthetic ${n}`}, ${`definitions|${n}`})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${n === OTHER_TENANT ? B : A}, ${user(n)}, 'analyst')`;
    }
    await admin`insert into domain_projects(id, organization_id) values ('p1', ${A}), ('p2', ${A}), ('p1', ${B})`;
    const all = ["models:read", "models:write", "results:review"];
    for (const [org, project, n, permissions] of [[A, "p1", AUTHOR, all], [A, "p2", AUTHOR, all], [A, "p1", SECOND, all], [A, "p1", REVIEWER, ["models:read", "results:review"]],
      [A, "p1", READER, ["models:read"]], [B, "p1", OTHER_TENANT, all]] as const)
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, ${project}, ${user(n)}, ${permissions as string[]})`;
  }, 120_000);
  afterAll(async () => { await Promise.all(clients.map(client => client.close())); await admin?.end(); });

  it("two editors saving from one version get one new version and a conflict that says what changed", async () => {
    await save(AUTHOR, "race", definitionFixture(), null);
    const saves = [{ n: AUTHOR, body: taxed("0.4") }, { n: SECOND, body: taxed("0.5") }];
    const raced = await Promise.all(saves.map(({ n, body }) => failure(save(n, "race", body, 1, `Edit by ${n}`))));
    expect(raced.map(result => result.code).sort()).toEqual(["ok", "version_conflict"]);
    const won = raced.findIndex(result => result.code === "ok");
    expect(raced[1 - won]!.detail).toEqual({ headVersion: 2, editorId: user(saves[won]!.n), changeReason: `Edit by ${saves[won]!.n}`,
      changedMeanwhile: [{ path: "inputs.tax", kind: "changed", material: true }] });
    // The winner's own request, delivered again, is the same version and not a conflict.
    expect(await save(saves[won]!.n, "race", saves[won]!.body, 1, `Edit by ${saves[won]!.n}`)).toMatchObject({ version: 2, delivery: "repeated" });
    expect((await as(READER).history("p1", "race")).versions).toHaveLength(2);
  }, 60_000);

  it("an approval covers its content, ends with a material change and returns with the approved content", async () => {
    await save(AUTHOR, "approved", definitionFixture(), null);
    expect((await as(READER).read("p1", "approved", 1)).approval).toEqual({ status: "draft" });
    expect(await code(approve(AUTHOR, "approved", 1))).toBe("independent_reviewer_required");
    await approve(REVIEWER, "approved", 1);
    await save(AUTHOR, "approved", edited(b => { b.notes = ["Clearer."]; }), 1);
    expect((await as(READER).read("p1", "approved", 2)).approval).toMatchObject({ status: "approved", onVersion: 1 });
    await save(AUTHOR, "approved", taxed("0.9"), 2);
    const changed = await as(READER).read("p1", "approved", 3);
    expect(changed).toMatchObject({ approval: { status: "draft" }, isHead: true, derivedFrom: 2 });
    expect(changed.changes).toContainEqual({ path: "inputs.tax", kind: "changed", material: true });
    // Editing an earlier version makes a new draft on top; the earlier one is untouched.
    await save(SECOND, "approved", edited(b => { b.name = "Another name"; }), 3, "Start again from the first", 1);
    expect(await as(READER).read("p1", "approved", 4)).toMatchObject({ parentVersion: 3, derivedFrom: 1, approval: { status: "draft" }, changes: [{ path: "name", kind: "changed", material: true }] });
    await save(AUTHOR, "approved", definitionFixture(), 4, "Back to the first", 1);
    expect((await as(READER).read("p1", "approved", 5)).approval.status).toBe("approved");
    await as(REVIEWER).review("p1", "approved", 5, { decision: "withdrawn", reason: "Assumption no longer holds" });
    expect((await as(READER).history("p1", "approved")).versions.map(row => row.approval)).toEqual(["withdrawn", "withdrawn", "draft", "draft", "withdrawn"]);
  }, 60_000);

  it("an approved version hands a pinned calculation exactly the input it names, and nothing once that changes", async () => {
    const { body, request } = structuredClone(venture), { dependencyId, modelVersion, input } = request;
    const ask = (version: number, change = {}, n = READER, project = "p1") => failure(as(n).approvedInput(project, "venture", version, { dependencyId, modelVersion, input, ...change }));
    await save(AUTHOR, "venture", body, null);
    expect(await ask(1)).toEqual({ code: "definition_not_approved", detail: { status: "draft" } });
    await approve(REVIEWER, "venture", 1);
    await save(AUTHOR, "venture", { ...body, notes: ["Clearer."] }, 1);
    expect(await as(READER).approvedInput("p1", "venture", 2, { dependencyId, modelVersion, input: Object.fromEntries(Object.entries(input).reverse()) })).toEqual(request);
    expect((await ask(2, { input: { ...input, exitNetDebtMinor: "1" } })).code).toBe("input_not_approved");
    expect(await ask(2, { modelVersion: "vc-valuation-2.0.0" })).toEqual({ code: "model_version_not_approved", detail: { approved: "vc-valuation-1.0.0" } });
    expect((await ask(2, { dependencyId: "engine" })).code).toBe("input_not_pinned");
    for (const change of [{ input: [] }, { extra: 1 }]) expect((await ask(2, change)).code).toBe("request_invalid");
    expect((await ask(9)).code).toBe("not_found");
    expect((await ask(2, {}, READER, "p2")).code).toBe("not_found");
    expect((await ask(2, {}, OTHER_TENANT)).code).toBe("not_found");
    // Pinning another input is a material change: that version is a draft, and the approved one still answers.
    await save(AUTHOR, "venture", { ...body, dependencies: [{ ...body.dependencies[0], sha256: "b".repeat(64) }] }, 2);
    expect(await ask(3)).toEqual({ code: "definition_not_approved", detail: { status: "draft" } });
    expect((await ask(1)).code).toBe("ok");
    await as(REVIEWER).review("p1", "venture", 2, { decision: "withdrawn", reason: "Multiple no longer supported" });
    for (const version of [1, 2]) expect(await ask(version)).toEqual({ code: "definition_not_approved", detail: { status: "withdrawn" } });
  }, 60_000);

  it("an unsound definition, a missing permission, another project and another tenant are refused", async () => {
    await save(AUTHOR, "guarded", definitionFixture(), null);
    expect(await failure(save(AUTHOR, "guarded", edited(b => { b.inputs[1].unit.currency = "EUR"; }), 1))).toEqual({ code: "definition_invalid", detail: [": mixes units: profit"] });
    expect(await code(save(AUTHOR, "guarded", edited(b => { b.formulas[0].script = "x"; }), 1))).toBe("definition_invalid");
    expect(await code(save(AUTHOR, "guarded", definitionFixture(), 1))).toBe("nothing_changed");
    expect(await code(save(AUTHOR, "guarded", taxed("0.4"), 1, " "))).toBe("request_invalid");
    expect(await code(save(AUTHOR, "guarded", taxed("0.4"), null))).toBe("version_conflict");
    expect(await code(save(AUTHOR, "absent", taxed("0.4"), 1))).toBe("not_found");
    for (const n of [READER, REVIEWER]) expect(await code(save(n, "guarded", taxed("0.4"), 1)), String(n)).toBe("not_found");
    expect(await code(approve(READER, "guarded", 1))).toBe("not_found");
    expect(await code(as(AUTHOR).read("p2", "guarded", 1))).toBe("not_found");
    expect(await code(as(OTHER_TENANT).read("p1", "guarded", 1))).toBe("not_found");
    expect(await code(as(OTHER_TENANT).history("p1", "guarded"))).toBe("not_found");
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${user(READER)}`;
    expect(await code(as(READER).read("p1", "guarded", 1))).toBe("not_found");
    await admin`update domain_project_grants set revoked_at = null where user_id = ${user(READER)}`;
  }, 60_000);

  it("the database itself refuses rewrites, gaps, forks and an author's own approval", async () => {
    await save(AUTHOR, "direct", definitionFixture(), null);
    await save(SECOND, "direct", taxed("0.4"), 1);
    const digest = "c".repeat(64);
    const insert = (version: number, parent: number | null, from: number | null) => code(raw(sql => sql`insert into domain_model_definition_versions(organization_id, project_id, definition_id,
      version, parent_version, derived_from, body, body_sha256, material_sha256, change_reason, editor_id) values (${A}, 'p1', 'direct', ${version}, ${parent}, ${from}, '{}', ${digest}, ${digest}, 'x', ${user(AUTHOR)})`));
    expect(await insert(2, 1, 1)).toBe("23505");
    for (const [version, parent, from] of [[4, 3, 1], [3, 1, 1], [3, 2, 3], [3, null, null], [3, 2, null]] as const) expect(await insert(version, parent, from), `${version}`).toMatch(/^235(03|14)$/);
    const review = (version: number, n: number) => code(raw(sql => sql`insert into domain_model_definition_reviews(organization_id, project_id, definition_id, version, decision, reason, reviewer_id)
      values (${A}, 'p1', 'direct', ${version}, 'approved', 'x', ${user(n)})`));
    expect(await review(1, AUTHOR)).toBe("23514");
    expect(await review(1, SECOND)).toBe("ok");
    // Saving an editor's own content under someone else's version number does not make it reviewable by that editor.
    await save(AUTHOR, "direct", taxed("0.4"), 2, "Same content, new name in history", 1);
    expect(await review(3, SECOND)).toBe("23514");
    for (const statement of ["update domain_model_definition_versions set change_reason = 'y'", "delete from domain_model_definition_versions",
      "update domain_model_definition_reviews set reason = 'y'", "delete from domain_model_definition_reviews"]) {
      expect(await code(raw(sql => sql.unsafe(statement))), statement).toMatch(/^(23514|42501)$/);
      expect(await code(admin.unsafe(statement)), statement).toBe("23514");
    }
  }, 60_000);

  it("versions, approvals and conflicts survive a crashed server", async () => {
    await save(AUTHOR, "crash", definitionFixture(), null);
    await approve(SECOND, "crash", 1);
    await save(AUTHOR, "crash", taxed("0.4"), 1);
    const before = await as(READER).history("p1", "crash"), first = await as(READER).read("p1", "crash", 1);
    execFileSync(process.env.TEST_DEFINITIONS_RESTART!, { stdio: "pipe" });
    await admin.end({ timeout: 1 }).catch(() => {});
    clients = [];
    open();
    expect(await as(READER).history("p1", "crash")).toEqual(before);
    expect(await as(READER).read("p1", "crash", 1)).toEqual(first);
    expect(await code(save(SECOND, "crash", taxed("0.5"), 1))).toBe("version_conflict");
  }, 60_000);
});

// Collected with or without a database, so a run without one is not an empty file.
describe("saved model definitions", () => { it("uses a sound synthetic definition", () => { expect(definitionFixture().outputs).toHaveLength(3); }); });
