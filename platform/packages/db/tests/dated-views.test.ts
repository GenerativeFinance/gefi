// #1538: stored dated input views over HTTP on PostgreSQL. The API decides when a file became available here, so the cutoffs below are real
// moments between admissions. Every entity and value is fictional.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { DATED_FIELDS } from "../../schemas/src/domain/dated-upload.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { control as ledgerControl, dataset, datasetsAs, grantFor, ORG, OTHER, PEOPLE, policy, profile as ledgerProfile, PROJECT, provision, sha, subject, type Person } from "./dataset-uploads-fixture.js";

const url = process.env.TEST_DATED_DATABASE_URL, project = `/v1/projects/${PROJECT}`, views = `${project}/dated-views`, SERIES = "series";
type Edit = Partial<Record<(typeof DATED_FIELDS)[number], string>>;
const row = (entity: string, value: string, revision: string, edit: Edit = {}) => { const cells = { entity_id: entity, period: "2026-03-27", revision_id: revision, correction_of: "", kind: "value", value, unit: "score", event_at: "2026-03-27T16:00:00+01:00", published_at: "2026-03-27T18:00:00+01:00", time_zone: "Europe/Paris", transformation_version: "t1", ...edit }; return DATED_FIELDS.map(name => cells[name]); };
const file = (...rows: string[][]) => new TextEncoder().encode([[...DATED_FIELDS], ...rows].map(cells => cells.join(",")).join("\n") + "\n");
const later = { published_at: "2026-04-20T09:00:00+02:00" };

describe.skipIf(!url)("dated input views on PostgreSQL", () => {
  let admin: postgres.Sql, direct: postgres.Sql, repository: Repository, second: Repository, app: ReturnType<typeof createApp>, other: ReturnType<typeof createApp>, version = 1;
  /** The first release, its cutoff and view, then the revision, its cutoff and view. */
  const e03 = {} as { firstFile: string; firstCutoff: string; first: string; revisedFile: string; revisedCutoff: string; revised: string };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "dated-fixture", verifyIdentity: async request => {
    const token = request.headers.get("authorization")?.replace(/^Bearer gho_/, "") as Person | undefined, iat = Math.floor(Date.now() / 1000);
    return token && PEOPLE.includes(token) ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(token), aud: "dated-fixture", iat, exp: iat + 60 } } : { active: false };
  } };
  const call = async (who: Person, method: "GET" | "POST", path: string, body?: unknown, key: string = crypto.randomUUID(), target = app) => {
    const raw = body instanceof Uint8Array;
    const response = await target.request(path, { method, headers: { authorization: `Bearer gho_${who}`, "content-type": raw ? "application/octet-stream" : "application/json", "Idempotency-Key": key }, ...(body === undefined ? {} : { body: raw ? Buffer.from(body as Uint8Array) : JSON.stringify(body) }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
    return { status: response.status, body: await response.json() as any };
  };
  /** The next whole second. Whatever was admitted before it is available by then, and whatever follows is not. */
  const cutoffNow = async () => { const at = Math.ceil(Date.now() / 1000) * 1000; await new Promise(resolve => setTimeout(resolve, at - Date.now() + 20)); return new Date(at).toISOString().replace(".000Z", "Z"); };
  const check = async (bytes: Uint8Array, control: unknown, change: object = {}) => {
    const { id } = (await call("uploader", "POST", `${project}/dataset-uploads`, grantFor(bytes, { datasetId: SERIES, format: "dated-csv-v1", ...change }))).body, step = (name: string, body: unknown = {}) => call("uploader", "POST", `${project}/dataset-uploads/${id}/${name}`, body);
    await step("parts/1", bytes); await step("completion");
    return { id: id as string, checked: (await step("checks", { profile: { delimiter: "," }, control })).body };
  };
  const admit = async (bytes: Uint8Array, rows: number, sum: string, change: object = {}) => {
    const { id, checked } = await check(bytes, { rows, units: { score: sum } }, change);
    expect(checked).toMatchObject({ state: "reconciled", check: { exceptions: [], refused: null } });
    expect((await call("controller", "POST", `${project}/dataset-uploads/${id}/reviews`, { decision: "admit", sha256: sha(bytes), reason: "Agrees with the publication" })).body.state).toBe("admitted");
    return id;
  };
  const question = (cutoff: string, change: object = {}) => ({ datasetId: SERIES, use: "derived_artifact", output: "derived_artifact", purpose: "input", cutoff, maxAgeDays: 3660, calendar: { id: "fictional", closed: [] },
    universe: ["alpha", "beta"].map(entityId => ({ entityId, from: "2020-01-01", to: null, toKnownAt: null })), periods: ["2026-03-27"], ...change });
  const record = (cutoff: string, change: object = {}, key?: string) => call("uploader", "POST", views, question(cutoff, change), key);
  const read = async (id: string) => { const got = await call("analyst", "GET", `${views}/${id}`); return got.status === 200 ? "read" : got.body.error as string; };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
  const ranking = (view: any) => [...view.selected].sort((a, b) => Number(b.value) - Number(a.value)).map(s => s.entityId);
  const setPolicy = (change: object = {}) => datasetsAs(repository, "uploader").policy(policy(++version, { id: `series-policy-${version}`, datasetId: SERIES, ...change }));

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    process.env.PGUSER = DATABASE_ROLES.application;
    [repository, second] = [postgresRepository(url!), postgresRepository(url!)];
    direct = postgres(url!, { max: 1, onnotice: () => {} });
    [app, other] = [createApp(repository, ORG, security), createApp(second, ORG, security)];
    await datasetsAs(repository, "uploader").register(dataset(ORG, { id: SERIES, name: "Fictional scores", fields: DATED_FIELDS.map(name => ({ name, type: "string", unit: "none" })) }));
    await setPolicy();
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), second?.close(), direct?.end(), admin?.end()]); });

  it("keeps the first release and the revision as two views with their own ranking", async () => {
    e03.firstFile = await admit(file(row("alpha", "0.62", "a1"), row("beta", "0.58", "b1")), 2, "1.2");
    e03.firstCutoff = await cutoffNow();
    const first = await record(e03.firstCutoff, {}, "first");
    expect(first).toMatchObject({ status: 201, body: { files: [{ uploadId: e03.firstFile, snapshotId: `upload-${e03.firstFile}`, role: "read" }], view: { excluded: [], missing: [], stale: [] } } });
    expect(ranking(first.body.view)).toEqual(["alpha", "beta"]);
    e03.first = first.body.id;
    // The revision was published in April. Asking about the first cutoff again still cannot see it.
    e03.revisedFile = await admit(file(row("alpha", "0.51", "a2", { correction_of: "a1", ...later })), 1, "0.51");
    e03.revisedCutoff = await cutoffNow();
    const again = await record(e03.firstCutoff);
    expect(again.body.view.selected).toEqual(first.body.view.selected);
    expect(again.body.view.excluded).toEqual([{ deliveryId: `${e03.revisedFile}:row-2`, reason: "retrieved_after_cutoff" }]);
    const revised = await record(e03.revisedCutoff, { purpose: "target" });
    expect(ranking(revised.body.view)).toEqual(["beta", "alpha"]);
    expect(revised.body.view).toMatchObject({ purpose: "target", excluded: [{ deliveryId: `${e03.firstFile}:row-2`, reason: "superseded" }] });
    e03.revised = revised.body.id;
    // The original is unchanged, on another server too, and its key returns it.
    expect((await call("analyst", "GET", `${views}/${e03.first}`, undefined, undefined, other)).body).toEqual(first.body);
    expect((await record(e03.firstCutoff, {}, "first")).body).toEqual(first.body);
    expect((await record(e03.revisedCutoff, {}, "first")).body).toEqual({ error: "idempotency_conflict" });
  });

  it("explains a late publication, a holiday, a clock change, a second delivery and a retraction, exactly as Python does", async () => {
    // Beta's correction arrives twice, once in each file. Gamma's retraction arrives before the row it retracts.
    const corrected = row("beta", "0.6", "b2", { correction_of: "b1", ...later });
    const one = await admit(file(corrected, row("gamma", "", "g2", { kind: "retraction", correction_of: "g1", ...later }), row("alpha", "0.7", "a3", { period: "2026-03-30", published_at: "2026-03-30T09:00:00+02:00" })), 3, "1.3");
    await cutoffNow();
    const two = await admit(file(corrected, row("gamma", "0.4", "g1"), row("alpha", "0.1", "a4", { period: "2026-04-03", published_at: "2026-05-04T09:00:00+02:00" }), row("delta", "0.2", "d1")), 4, "1.3"), cutoff = await cutoffNow();
    const made = await record(cutoff, { calendar: { id: "fictional", closed: ["2026-04-06"] }, periods: ["2026-03-27", "2026-03-30", "2026-04-06"], universe: [...question(cutoff).universe, { entityId: "gamma", from: "2020-01-01", to: null, toKnownAt: null }, { entityId: "delta", from: "2020-01-01", to: "2026-03-01", toKnownAt: "2026-02-01T00:00:00Z" }] });
    const at = (id: string, line: number) => `${id}:row-${line}`, excluded = Object.fromEntries(made.body.view.excluded.map((e: { deliveryId: string; reason: string }) => [e.deliveryId, e.reason]));
    expect(excluded).toEqual({ [at(e03.firstFile, 2)]: "superseded", [at(e03.firstFile, 3)]: "superseded", [at(two, 2)]: "duplicate_delivery", [at(one, 3)]: "retraction_notice", [at(two, 3)]: "retracted", [at(two, 4)]: "period_not_requested", [at(two, 5)]: "outside_universe" });
    const missing = (entityId: string, period: string, reason: string) => ({ entityId, period, reason });
    expect(made.body.view.missing).toEqual([missing("alpha", "2026-04-06", "market_closed"), missing("beta", "2026-03-30", "not_delivered"), missing("beta", "2026-04-06", "market_closed"), missing("gamma", "2026-03-27", "retracted"), missing("gamma", "2026-03-30", "not_delivered"), missing("gamma", "2026-04-06", "market_closed")]);
    for (const id of [made.body.id, e03.first, e03.revised]) {
      const { input, viewSha256 } = (await call("analyst", "GET", `${views}/${id}/input`)).body;
      const python = JSON.parse(execFileSync(process.env.TEST_UPLOAD_PYTHON ?? "python3", ["-c", "import json,sys;from dated_input_view import dated_input_view as f;print(json.dumps(f(json.load(sys.stdin))))"], { cwd: fileURLToPath(new URL("../../../evaluation", import.meta.url)), input: JSON.stringify(input), encoding: "utf8" }));
      expect(python).toEqual((await call("analyst", "GET", `${views}/${id}`)).body.view);
      expect(python.viewSha256).toBe(viewSha256);
    }
    // A clock reading that daylight saving skipped refuses the file.
    const skipped = file(row("alpha", "1", "a9", { published_at: "2026-03-29T02:30:00+01:00" }));
    expect((await check(skipped, { rows: 1, units: { score: "1" } })).checked).toMatchObject({ state: "refused", check: { refused: { code: "OFFSET_ZONE_MISMATCH", where: "row 2" } } });
  });

  it("does not let a file say when it arrived, or publish something after it arrived", async () => {
    const claimed = new TextEncoder().encode(`${[...DATED_FIELDS, "retrieved_at"].join(",")}\n${[...row("alpha", "9", "z1"), "2026-03-27T18:00:00Z"].join(",")}\n`);
    expect((await check(claimed, { rows: 1, units: { score: "9" } })).checked.check.refused).toEqual({ code: "MAPPING_AMBIGUOUS", where: "header" });
    const future = file(row("alpha", "9", "z1", { published_at: "2097-04-20T09:00:00+02:00" }));
    expect((await check(future, { rows: 1, units: { score: "9.1" } })).checked).toMatchObject({ state: "exceptions", check: { exceptions: ["date_after_upload:z1", "unit_sum_difference:score:-0.1"] } });
    expect((await check(file(row("alpha", "8", "z2")), ledgerControl)).checked).toEqual({ error: "invalid_upload_request" });
    const { id } = (await call("uploader", "POST", `${project}/dataset-uploads`, grantFor(file(row("alpha", "7", "z3")), { datasetId: SERIES, format: "dated-csv-v1" }))).body;
    await call("uploader", "POST", `${project}/dataset-uploads/${id}/parts/1`, file(row("alpha", "7", "z3"))); await call("uploader", "POST", `${project}/dataset-uploads/${id}/completion`, {});
    expect((await call("uploader", "POST", `${project}/dataset-uploads/${id}/checks`, { profile: ledgerProfile, control: ledgerControl })).body).toEqual({ error: "upload_check_for_another_format" });
    expect((await record("2097-01-01T00:00:00Z")).body).toEqual({ error: "dated_view_cutoff_in_future" });
    expect((await record("2026-03-27")).body).toEqual({ error: "dated_view_invalid_instant" });
    expect((await record(e03.firstCutoff, { periods: ["2026-03-27", "2026-03-27"] })).body).toEqual({ error: "dated_view_duplicate_or_empty" });
    expect((await record(e03.firstCutoff, { rows: [] })).body).toEqual({ error: "invalid_upload_request" });
  });

  it("reads the original file before its correction was available, and the corrected one after", async () => {
    const wrong = await admit(file(row("omega", "5", "o1")), 1, "5"), before = await cutoffNow();
    const fixed = await admit(file(row("omega", "0.5", "o1")), 1, "0.5", { corrects: { uploadId: wrong, reason: "A decimal point was lost" } }), after = await cutoffNow();
    const only = { universe: [{ entityId: "omega", from: "2020-01-01", to: null, toKnownAt: null }] };
    const told = async (cutoff: string) => { const { body } = await record(cutoff, only); return [body.view.selected[0].value, ...[wrong, fixed].map(id => body.files.find((f: { uploadId: string }) => f.uploadId === id).role)]; };
    expect(await told(before)).toEqual(["5", "read", "correction_after_cutoff"]);
    expect(await told(after)).toEqual(["0.5", "replaced", "read"]);
  });

  it("asks for the right at every read, and stops for good when a file is withdrawn", async () => {
    for (const lapse of [{ revoked: true }, { expiresAt: "2026-06-01T00:00:00Z" }, { permittedUses: ["evaluation"] }]) {
      await setPolicy(lapse);
      expect(await read(e03.first)).toBe("dated_view_right_missing");
      expect((await call("analyst", "GET", `${views}/${e03.first}/input`)).body).toEqual({ error: "dated_view_right_missing" });
      expect((await record(e03.firstCutoff)).body).toEqual({ error: "dated_view_right_missing" });
      await setPolicy();
    }
    expect(await read(e03.first)).toBe("read");
    await call("uploader", "POST", `${project}/dataset-uploads/${e03.revisedFile}/withdrawal`, { reason: "The publisher asked for it" });
    expect([await read(e03.first), await read(e03.revised)]).toEqual(["read", "dated_view_file_withdrawn"]);
    // A new view says that a file is gone, so the answer is not mistaken for the complete one.
    expect((await record(e03.revisedCutoff)).body).toMatchObject({ withdrawnUploadIds: [e03.revisedFile] });
    expect((await call("analyst", "GET", views)).body.views.map((v: { id: string }) => v.id)).toContain(e03.revised);
    expect(JSON.stringify(await admin`select payload from audit_events where kind = 'dated_view.recorded'`)).not.toMatch(/alpha|0\.62|score/);
  });

  it("keeps others out, and refuses writes that skip the service", async () => {
    expect((await call("analyst", "POST", views, question(e03.firstCutoff))).status).toBe(404);
    expect((await call("outsider", "GET", `${views}/${e03.first}`)).status).toBe(404);
    const as = <T>(work: (sql: postgres.TransactionSql) => Promise<T>, org = ORG) => direct.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });
    expect(await as(sql => sql`select 1 from domain_dated_views`, OTHER)).toHaveLength(0);
    await expect(as(sql => sql`update domain_dated_views set record = null`)).rejects.toThrow("append-only");
    await expect(as(sql => sql`delete from domain_dated_views`)).rejects.toThrow("append-only");
    const forge = (record: string, id = e03.first) => as(sql => sql.unsafe(`insert into domain_dated_views select gen_random_uuid(), organization_id, project_id, dataset_id, purpose, cutoff, view_sha256, record_sha256, ${record}, actor_id, 'forged', input_hash, now() from domain_dated_views where id = '${id}'`));
    // An earlier arrival, a withdrawn file and another cutoff are each refused by the database itself.
    await expect(forge(`jsonb_set(record, '{files,0,availableAt}', '"2026-03-27T18:00:00Z"')`)).rejects.toThrow("only admitted files");
    await expect(forge("record", e03.revised)).rejects.toThrow("only admitted files");
    await expect(forge(`jsonb_set(record, '{request,cutoff}', '"2026-01-01T00:00:00Z"')`)).rejects.toThrow("keeps one cutoff");
    const change = (sql: string) => admin.begin(async tx => { await tx`set local session_replication_role = replica`; await tx.unsafe(sql); });
    await change(`update domain_dated_views set record = jsonb_set(record, '{request,maxAgeDays}', '1') where id = '${e03.first}'`);
    expect(await read(e03.first)).toBe("dated_view_changed");
    // Retention clears one upload's records: the other files can still be used.
    const id = await admit(file(row("sigma", "3", "s1")), 1, "3");
    await change(`update domain_dataset_upload_records set record = null where upload_id = '${id}'`);
    expect((await record(e03.firstCutoff)).status).toBe(201);
    expect((await call("uploader", "GET", `${project}/dataset-uploads`)).status).toBe(200);
  });
});
