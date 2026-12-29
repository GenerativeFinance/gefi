// #1536: uploaded files over HTTP on PostgreSQL, through the application role without BYPASSRLS. Every party and amount is fictional.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createDatasetUploads } from "../../../apps/api/src/dataset-uploads.js";
import { createApp } from "../../../apps/api/src/index.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { control, DATASET, dataset, datasetsAs, grantFor, ledger, ORG, OTHER, PEOPLE, personId, policy, profile, PROJECT, provision, sha, subject, type Person } from "./dataset-uploads-fixture.js";

const url = process.env.TEST_UPLOAD_DATABASE_URL, uploads = `/v1/projects/${PROJECT}/dataset-uploads`;

describe.skipIf(!url)("uploaded files in quarantine on PostgreSQL", () => {
  let admin: postgres.Sql, direct: postgres.Sql, repository: Repository, second: Repository, app: ReturnType<typeof createApp>, version = 1;
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "upload-fixture", verifyIdentity: async request => {
    const token = request.headers.get("authorization")?.replace(/^Bearer gho_/, "") as Person | undefined, iat = Math.floor(Date.now() / 1000);
    return token && PEOPLE.includes(token) ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(token), aud: "upload-fixture", iat, exp: iat + 60 } } : { active: false };
  } };
  const call = async (who: Person, method: "GET" | "POST", path: string, body?: unknown, key: string | null = crypto.randomUUID()) => {
    const raw = body instanceof Uint8Array;
    const response = await app.request(path, { method, headers: { authorization: `Bearer gho_${who}`, "content-type": raw ? "application/octet-stream" : "application/json", ...(key === null ? {} : { "Idempotency-Key": key }) },
      ...(body === undefined ? {} : { body: raw ? Buffer.from(body as Uint8Array) : JSON.stringify(body) }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
    return { status: response.status, body: await response.json() as any };
  };
  const part = (who: Person, id: string, number: number, bytes: Uint8Array) => call(who, "POST", `${uploads}/${id}/parts/${number}`, bytes, null);
  const step = (who: Person, id: string, name: string, body: unknown = {}, key?: string) => call(who, "POST", `${uploads}/${id}/${name}`, body, key);
  const open = async (bytes: Uint8Array, change: object = {}, who: Person = "uploader") => { const made = await call(who, "POST", uploads, grantFor(bytes, change)); expect(made.body).toMatchObject({ state: "receiving" }); return made.body.id as string; };
  const queue = async (bytes: Uint8Array, change: object = {}) => { const id = await open(bytes, change); expect((await part("uploader", id, 1, bytes)).status).toBe(201); expect((await step("uploader", id, "completion")).body.state).toBe("queued"); return id; };
  const reconcile = async (bytes: Uint8Array, change: object = {}) => { const id = await queue(bytes, change); expect((await step("uploader", id, "checks", { profile, control })).body).toMatchObject({ state: "reconciled", check: { exceptions: [] } }); return id; };
  const admit = async (bytes: Uint8Array, change: object = {}) => { const id = await reconcile(bytes, change); expect((await step("controller", id, "reviews", { decision: "admit", sha256: sha(bytes), reason: "Agrees with the books" })).body.state).toBe("admitted"); return id; };
  const objects = async (id: string) => (await admin`select name from domain_dataset_upload_objects where upload_id = ${id} order by name`).map(row => row.name as string);
  const snapshots = async () => (await call("analyst", "GET", `/v1/projects/${PROJECT}/datasets/${DATASET}`)).body.snapshots.map((s: { id: string }) => s.id) as string[];
  const decision = async (id: string) => (await call("analyst", "GET", `/v1/projects/${PROJECT}/datasets/${DATASET}?snapshotId=upload-${id}&use=derived_artifact&output=derived_artifact`)).body.decision;
  const setPolicy = async (change: object = {}) => { await datasetsAs(repository, "uploader").policy(policy(++version, change)); };

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    process.env.PGUSER = DATABASE_ROLES.application;
    [repository, second] = [postgresRepository(url!), postgresRepository(url!)];
    direct = postgres(url!, { max: 1, onnotice: () => {} });
    app = createApp(repository, ORG, security);
    await datasetsAs(repository, "uploader").register(dataset());
    await datasetsAs(repository, "uploader").policy(policy(1));
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), second?.close(), direct?.end(), admin?.end()]); });

  it("resumes an interrupted upload, reconciles it, and lets only a second person make it selectable", async () => {
    const bytes = ledger("one"), id = await open(bytes);
    // The connection broke after part 2. Completing early is refused, and sending a part again changes nothing.
    expect((await part("uploader", id, 2, bytes.slice(100))).status).toBe(201);
    expect((await step("uploader", id, "completion")).body).toEqual({ error: "upload_incomplete" });
    for (let i = 0; i < 2; i++) expect((await part("uploader", id, 1, bytes.slice(0, 100))).body.receivedParts).toHaveLength(2);
    expect((await part("uploader", id, 1, bytes.slice(0, 99))).body).toEqual({ error: "upload_part_conflict" });
    expect((await part("uploader", id, 3, new Uint8Array([1]))).body).toEqual({ error: "upload_size_exceeded" });
    expect((await part("colleague", id, 1, bytes.slice(0, 100))).body).toEqual({ error: "upload_belongs_to_another_person" });
    expect((await step("uploader", id, "completion", {}, "finish")).body.state).toBe("queued");
    expect((await step("uploader", id, "completion", {}, "finish")).body.state).toBe("queued");
    const checked = await step("uploader", id, "checks", { profile, control });
    expect(checked.body.check).toMatchObject({ rows: 3, refused: null, totals: { USD: { closingCash: "119990", closingReceivable: "75000" } }, exceptions: [] });
    // Before review nothing can be selected, and a plain reader does not see the file.
    expect(await snapshots()).toEqual([]);
    expect((await call("analyst", "GET", uploads)).body.uploads).toEqual([]);
    expect((await call("analyst", "GET", `${uploads}/${id}/rows`)).status).toBe(404);
    const review = { decision: "admit", sha256: sha(bytes), reason: "Agrees with the books" };
    expect((await step("uploader", id, "reviews", review)).body).toEqual({ error: "upload_independence_required" });
    expect((await step("colleague", id, "reviews", review)).status).toBe(404);
    expect((await step("controller", id, "reviews", { ...review, sha256: "0".repeat(64) })).body).toEqual({ error: "upload_content_mismatch" });
    const admitted = await step("controller", id, "reviews", review);
    expect(admitted.body).toMatchObject({ state: "admitted", snapshot: { id: `upload-${id}`, use: "permitted" }, review: { reviewerId: personId("controller") } });
    expect(await snapshots()).toEqual([`upload-${id}`]);
    expect(await decision(id)).toMatchObject({ status: "permitted", binding: { snapshotDigest: admitted.body.snapshot.snapshotDigest } });
    const rows = await call("analyst", "GET", `${uploads}/${id}/rows`);
    expect(rows.body.rows[0]).toMatchObject({ entryId: "E1", minor: "125000", source: { cell: "R2C7", row: 2, amountText: "1,250.00", dateText: "2026-01-05" } });
    const audit = JSON.stringify(await admin`select payload from audit_events where kind like 'dataset_upload.%'`);
    expect(audit).not.toMatch(/Acme|1,250|INV-1/);
  });

  it("keeps an unfinished file in its uploader's unfinished work until its totals were compared or its time ran out", async () => {
    const bytes = ledger("unfinished"), id = await open(bytes), late = await open(ledger("too-late"));
    const mine = async (person: Person = "uploader") => (await call(person, "GET", "/v1/open-work")).body.unfinished.filter((row: { id: string }) => [id, late].includes(row.id));
    const item = (reason: string, which = id) => ({ kind: "file", id: which, projectId: PROJECT, reason });
    expect(await mine()).toEqual([item("not_sent"), item("not_sent", late)]);
    for (const person of ["colleague", "controller", "analyst"] as const) expect(await mine(person), person).toEqual([]);
    expect((await step("uploader", late, "withdrawal", { reason: "Wrong file" })).status).toBeLessThan(300);
    expect((await part("uploader", id, 1, bytes)).status).toBe(201);
    expect(await mine()).toEqual([item("not_sent")]);
    expect((await step("uploader", id, "completion")).body.state).toBe("queued");
    expect(await mine()).toEqual([item("not_checked")]);
    expect((await step("uploader", id, "checks", { profile, control })).body.state).toBe("reconciled");
    expect(await mine()).toEqual([]);
    expect((await step("uploader", id, "withdrawal", { reason: "Only a test" })).status).toBeLessThan(300);
  });

  it("gives a refused or rejected file back to its uploader until a corrected one names it", async () => {
    const mine = async (id: string) => (await call("uploader", "GET", "/v1/open-work")).body.unfinished.filter((row: { id: string }) => row.id === id).map((row: { reason: string }) => row.reason);
    const refused = await queue(ledger("unread", ["E1,invoice,2026-01-05,=NOTE,INV-1,USD,1.00,"]));
    expect((await step("uploader", refused, "checks", { profile, control })).body.state).toBe("refused");
    expect(await mine(refused)).toEqual(["to_correct"]);
    const bytes = ledger("sent-back"), rejected = await reconcile(bytes);
    expect(await mine(rejected)).toEqual([]);
    expect((await step("controller", rejected, "reviews", { decision: "reject", sha256: sha(bytes), reason: "Wrong month" })).body.state).toBe("rejected");
    expect(await mine(rejected)).toEqual(["sent_back"]);
    // The correction answers it. Once that is taken back, the first file needs one again.
    const next = await open(ledger("sent-back-2"), { corrects: { uploadId: rejected, reason: "Right month" } });
    expect(await mine(rejected)).toEqual([]); expect(await mine(next)).toEqual(["not_sent"]);
    expect((await step("uploader", next, "withdrawal", { reason: "Wrong again" })).status).toBeLessThan(300);
    expect(await mine(rejected)).toEqual(["sent_back"]); expect(await mine(next)).toEqual([]);
    for (const id of [refused, rejected]) { expect((await step("uploader", id, "withdrawal", { reason: "Not needed" })).status).toBeLessThan(300); expect(await mine(id)).toEqual([]); }
  });

  it("records refusals and exceptions, and resolves an exception only with a corrected file that names it", async () => {
    const formula = await queue(ledger("formula", ["E1,invoice,2026-01-05,=NOTE,INV-1,USD,1.00,"]));
    expect((await step("uploader", formula, "checks", { profile, control })).body).toMatchObject({ state: "refused", check: { refused: { code: "FORMULA_REFUSED", where: "row 2" }, totals: null } });
    expect((await call("controller", "GET", `${uploads}/${formula}/rows`)).body).toEqual({ error: "upload_not_allowed_from_refused" });
    const short = ledger("two", ["E1,invoice,2026-01-05,Acme NOTE,INV-1,USD,\"1,250.00\",", "E2,receipt,2026-01-20,Acme NOTE,INV-1,USD,500.00,"]), first = await queue(short);
    const differing = await step("uploader", first, "checks", { profile, control });
    expect(differing.body).toMatchObject({ state: "exceptions", check: { exceptions: ["closing_cash_difference:USD:30010", "row_count:2:3"] } });
    expect((await step("controller", first, "reviews", { decision: "admit", sha256: sha(short), reason: "Close enough" })).body).toEqual({ error: "upload_not_allowed_from_exceptions" });
    const corrects = { uploadId: first, reason: "The rent row was missing" };
    expect((await call("uploader", "POST", uploads, grantFor(short, { corrects }))).body).toEqual({ error: "upload_correction_invalid" });
    const fixed = await admit(ledger("two"), { corrects });
    // Correcting an admitted file makes a new snapshot that names the earlier one. The earlier one stays.
    const again = await admit(ledger("two-b"), { corrects: { uploadId: fixed, reason: "The party was misspelt" } });
    const [row] = await admin`select body from domain_dataset_snapshots where id = ${`${PROJECT}:upload-${again}`}`;
    expect(row!.body).toMatchObject({ parentSnapshotId: `upload-${fixed}`, correctionReason: "The party was misspelt" });
    expect(await snapshots()).toEqual(expect.arrayContaining([`upload-${fixed}`, `upload-${again}`]));
    const future = await queue(ledger("later", ["E1,disbursement,2098-01-05,NOTE,,USD,1.00,"]));
    expect((await step("uploader", future, "checks", { profile, control: { rows: 1, currencies: { USD: { openingCash: "100", openingReceivable: "0", closingCash: "0", closingReceivable: "0" } } } })).body.check.exceptions).toEqual(["date_after_upload:E1"]);
  });

  it("takes a part as JSON, because a signed-in browser may send nothing else, and stores the same bytes", async () => {
    const bytes = ledger("json"), id = await open(bytes), send = (base64: unknown, more: object = {}) => call("uploader", "POST", `${uploads}/${id}/parts/1`, { base64, ...more }, null);
    const base64 = Buffer.from(bytes).toString("base64");
    for (const [body, more] of [["not base64!", {}], [base64, { note: "x" }], [7, {}]] as const) expect(await send(body, more)).toEqual({ status: 400, body: { error: "invalid_upload_request" } });
    expect((await send("")).body).toEqual({ error: "upload_part_invalid" });
    // The limit on the bytes holds for both forms: one byte too many, and a request far too large.
    expect((await send(Buffer.alloc(256_001).toString("base64"))).body).toEqual({ error: "upload_part_invalid" });
    expect(await send(Buffer.alloc(300_000).toString("base64"))).toEqual({ status: 413, body: { error: "upload_request_too_large" } });
    expect((await send(base64)).body.receivedParts).toEqual([{ number: 1, sha256: sha(bytes), bytes: bytes.length }]);
    expect((await part("uploader", id, 1, bytes)).status).toBe(201);
    expect((await step("uploader", id, "completion")).body.state).toBe("queued");
  });

  it("queues one of two simultaneous imports of the same file, from two API processes", async () => {
    const bytes = ledger("race"), ids = [await open(bytes), await open(bytes)];
    for (const id of ids) await part("uploader", id, 1, bytes);
    const identity = { organizationId: ORG, subject: subject("uploader") }, services = [createDatasetUploads(repository, identity), createDatasetUploads(second, identity)];
    const results = await Promise.allSettled(ids.map((id, i) => services[i]!.complete(PROJECT, id, `race-${i}`)));
    expect(results.map(r => r.status === "fulfilled" ? r.value.state : (r.reason as Error).message).sort()).toEqual(["queued", "upload_duplicate_content"]);
  });

  it("refuses an expired grant and deletes abandoned parts, but keeps a finished file", async () => {
    const start = Date.now(), at = (minutes: number) => createDatasetUploads(repository, { organizationId: ORG, subject: subject("uploader") }, { now: () => new Date(start + minutes * 60_000) });
    const bytes = ledger("abandoned"), id = await open(bytes), kept = await queue(ledger("kept"));
    await part("uploader", id, 1, bytes.slice(0, 50));
    await expect(at(31).putPart(PROJECT, id, 2, bytes.slice(50))).rejects.toThrow("upload_grant_expired");
    await expect(at(31).complete(PROJECT, id, "late")).rejects.toThrow("upload_grant_expired");
    expect((await at(1).expire(PROJECT)).expired).not.toContain(id);
    expect((await at(31).expire(PROJECT)).expired).toContain(id);
    expect((await at(32).expire(PROJECT)).expired).toEqual([]);
    expect([await objects(id), await objects(kept)]).toEqual([[], ["part-1"]]);
    expect((await part("uploader", id, 2, bytes.slice(50))).body).toEqual({ error: "upload_not_allowed_from_expired" });
  });

  it("deletes a file while it is queued, and an admitted file's snapshot can no longer be used", async () => {
    const queued = await queue(ledger("queued"));
    expect((await step("uploader", queued, "withdrawal", { reason: "Sent by mistake" })).body.state).toBe("withdrawn");
    expect(await objects(queued)).toEqual([]);
    expect((await step("uploader", queued, "checks", { profile, control })).body).toEqual({ error: "upload_not_allowed_from_withdrawn" });
    const id = await admit(ledger("deleted"));
    expect(await objects(id)).toEqual(["part-1", "rows"]);
    expect((await step("uploader", id, "withdrawal", { reason: "The institution withdrew it" })).status).toBe(201);
    expect(await objects(id)).toEqual([]);
    expect(await decision(id)).toEqual({ status: "blocked", reason: "source_file_withdrawn" });
    expect((await call("controller", "GET", `${uploads}/${id}/rows`)).body).toEqual({ error: "upload_content_deleted" });
    // The file may be sent again after its deletion.
    await queue(ledger("deleted"));
  });

  it("asks for the right again at every step, so a revoked or expired right stops later access", async () => {
    const admitted = await admit(ledger("rights")), checked = await reconcile(ledger("rights-b")), waiting = await queue(ledger("rights-c")), bytes = ledger("rights-d"), sending = await open(bytes);
    await part("uploader", sending, 1, bytes);
    for (const lapse of [{ revoked: true }, { expiresAt: "2026-06-01T00:00:00Z" }, { permittedUses: ["evaluation"] }]) {
      await setPolicy(lapse);
      expect((await step("uploader", sending, "completion")).body).toEqual({ error: "upload_source_right_missing" });
      expect((await step("uploader", waiting, "checks", { profile, control })).body).toEqual({ error: "upload_source_right_missing" });
      expect((await step("controller", checked, "reviews", { decision: "admit", sha256: sha(ledger("rights-b")), reason: "x" })).body).toEqual({ error: "upload_source_right_missing" });
      expect((await call("analyst", "GET", `${uploads}/${admitted}/rows`)).body).toEqual({ error: "upload_source_right_missing" });
      expect((await call("uploader", "POST", uploads, grantFor(ledger("rights-e")))).body).toEqual({ error: "upload_source_right_missing" });
      expect((await decision(admitted)).status).toBe("blocked");
      await setPolicy();
    }
    expect((await call("analyst", "GET", `${uploads}/${admitted}/rows`)).status).toBe(200);
    // The uploader loses the provider's permission: their waiting file can no longer be admitted by anyone.
    await admin`update domain_dataset_provider_grants set revoked_at = now() where organization_id = ${ORG} and user_id = ${personId("uploader")}`;
    expect((await step("controller", checked, "reviews", { decision: "admit", sha256: sha(ledger("rights-b")), reason: "x" })).body).toEqual({ error: "upload_uploader_not_permitted" });
    await admin`update domain_dataset_provider_grants set revoked_at = null where organization_id = ${ORG} and user_id = ${personId("uploader")}`;
    // A reviewer whose project access ended is refused at the next request.
    await admin`update domain_project_grants set revoked_at = now() where organization_id = ${ORG} and user_id = ${personId("controller")}`;
    expect((await step("controller", checked, "reviews", { decision: "admit", sha256: sha(ledger("rights-b")), reason: "x" })).status).toBe(404);
    await admin`update domain_project_grants set revoked_at = null where organization_id = ${ORG} and user_id = ${personId("controller")}`;
  });

  it("refuses an unregistered source, a wrong schema, other content, bad input and a reused key", async () => {
    const bytes = ledger("input");
    expect((await call("uploader", "POST", uploads, grantFor(bytes, { source: { sourceId: "unknown-vendor", termsVersion: "v1" } }))).body).toEqual({ error: "dataset_source_unregistered" });
    expect((await call("uploader", "POST", uploads, grantFor(bytes, { source: { sourceId: "tenant-supplied", termsVersion: "old" } }))).body).toEqual({ error: "dataset_source_withdrawn" });
    expect((await call("uploader", "POST", uploads, grantFor(bytes, { datasetId: "missing" }))).status).toBe(404);
    await datasetsAs(repository, "uploader").register(dataset(ORG, { id: "prices", fields: [{ name: "price", type: "number", unit: "USD" }] }));
    expect((await call("uploader", "POST", uploads, grantFor(bytes, { datasetId: "prices" }))).body).toEqual({ error: "upload_dataset_schema_mismatch" });
    for (const change of [{ minutes: 61 }, { bytes: 2_000_001 }, { format: "xlsx" }, { extra: 1 }]) expect((await call("uploader", "POST", uploads, grantFor(bytes, change))).body).toEqual({ error: "invalid_upload_request" });
    expect((await call("uploader", "POST", uploads, grantFor(bytes), null)).body).toEqual({ error: "idempotency_key_required" });
    const first = await call("uploader", "POST", uploads, grantFor(bytes), "one-key"), retried = await call("uploader", "POST", uploads, grantFor(bytes), "one-key");
    expect(retried.body.id).toBe(first.body.id);
    expect((await call("uploader", "POST", uploads, grantFor(bytes, { minutes: 5 }), "one-key")).body).toEqual({ error: "idempotency_conflict" });
    const other = ledger("other"), id = await open(bytes, { bytes: other.length });
    await part("uploader", id, 1, other);
    expect((await step("uploader", id, "completion")).body).toEqual({ error: "upload_content_mismatch" });
    expect((await part("uploader", id, 65, other)).body).toEqual({ error: "upload_part_invalid" });
    expect((await part("uploader", id, 2, new Uint8Array(256_001))).status).toBe(413);
    for (const who of ["analyst", "outsider"] as const) expect((await call(who, "POST", uploads, grantFor(bytes))).status).toBe(404);
  });

  // Today's behaviour, recorded for #2331. The pilot rule for files is a proposal until the owner has reviewed it.
  it("takes a whole file in staging from someone who never accepted the synthetic-data notice, and still checks the member and the project", async () => {
    const usual = app; app = createApp(repository, ORG, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, "staging");
    try {
      expect(await call("uploader", "POST", `/v1/projects/${PROJECT}/model-registry/x/runs`, {})).toEqual({ status: 403, body: { error: "pilot_notice_not_acknowledged" } });
      const bytes = ledger("no-notice"), id = await open(bytes);
      expect((await part("uploader", id, 1, bytes.slice(0, 100))).status).toBe(201);
      // Between two parts: the same upload under another project, and a member whose account was disabled. Neither stores anything.
      const before = await objects(id);
      expect((await call("uploader", "POST", `/v1/projects/elsewhere/dataset-uploads/${id}/parts/2`, bytes.slice(100), null)).status).toBe(404);
      await admin`update users set disabled_at = now() where id = ${personId("uploader")}`;
      try { expect(await part("uploader", id, 2, bytes.slice(100))).toEqual({ status: 403, body: { error: "membership_required" } }); }
      finally { await admin`update users set disabled_at = null where id = ${personId("uploader")}`; }
      expect(await objects(id)).toEqual(before);
      expect((await part("uploader", id, 2, bytes.slice(100))).status).toBe(201);
      expect((await step("uploader", id, "completion")).body.state).toBe("queued");
      expect((await objects(id)).length).toBeGreaterThan(0);
    } finally { app = usual; }
  });

  it("keeps the other organisation out and refuses writes that skip the service", async () => {
    const bytes = ledger("tamper"), id = await admit(bytes);
    const stranger = createDatasetUploads(repository, { organizationId: OTHER, subject: subject("uploader", OTHER) });
    await expect(stranger.rows(PROJECT, id)).rejects.toThrow("not_found");
    expect((await stranger.list(PROJECT)).uploads).toEqual([]);
    const as = <T>(org: string, work: (sql: postgres.TransactionSql) => Promise<T>) => direct.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });
    expect(await as(OTHER, sql => sql`select 1 from domain_dataset_upload_objects`)).toHaveLength(0);
    const content = Buffer.from("x");
    await expect(as(ORG, sql => sql`insert into domain_dataset_upload_objects(organization_id, upload_id, name, sha256, bytes) values (${ORG}, ${id}, 'part-9', ${sha(content)}, ${content})`)).rejects.toThrow("need the record that names them");
    await expect(as(ORG, sql => sql`insert into domain_dataset_upload_objects(organization_id, upload_id, name, sha256, bytes) values (${ORG}, ${id}, 'part-9', ${"0".repeat(64)}, ${content})`)).rejects.toThrow("domain_dataset_upload_object_digest");
    await expect(as(ORG, sql => sql`update domain_dataset_upload_objects set bytes = ${content} where upload_id = ${id}`)).rejects.toThrow("written once");
    await expect(as(ORG, sql => sql`delete from domain_dataset_upload_objects where upload_id = ${id}`)).rejects.toThrow("stay until the upload ends");
    await expect(as(ORG, sql => sql`update domain_dataset_upload_records set outcome = 'rejected' where upload_id = ${id} and kind = 'reviewed'`)).rejects.toThrow("append-only");
    await expect(as(ORG, sql => sql`delete from domain_dataset_upload_records where upload_id = ${id}`)).rejects.toThrow("append-only");
    // The database also refuses the uploader as reviewer and a review of a file nobody checked.
    const waiting = await reconcile(ledger("tamper-b"));
    const forge = (upload: string, actor: string) => as(ORG, sql => sql`insert into domain_dataset_upload_records(id, organization_id, project_id, upload_id, sequence, kind, outcome, actor_id, record, record_digest, previous_digest, idempotency_key, input_hash, created_at)
      select gen_random_uuid(), organization_id, project_id, upload_id, sequence + 1, 'reviewed', 'admitted', ${actor}, '{}'::jsonb, ${"a".repeat(64)}, record_digest, ${`forged-${actor}`}, ${"a".repeat(64)}, now()
      from domain_dataset_upload_records where upload_id = ${upload} order by sequence desc limit 1`);
    await expect(forge(waiting, personId("uploader"))).rejects.toThrow("second person");
    await expect(forge(await queue(ledger("tamper-c")), personId("controller"))).rejects.toThrow("cannot go from completed to reviewed");
    if (process.env.TEST_UPLOAD_HANDOFF) writeFileSync(process.env.TEST_UPLOAD_HANDOFF, JSON.stringify({ id, waiting, sha256: sha(bytes) }));
  });
});
