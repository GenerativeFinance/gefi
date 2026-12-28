// #1525: publishing run outputs to private object storage, with the storage faults injected in memory and every decision in
// PostgreSQL. Synthetic jobs and bytes only. The same storage contract runs against local R2 in research/cloudflare-outputs.
//   TEST_OUTPUT_STORE_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDurableJobs, type JobServices } from "../../../apps/api/src/durable-jobs.js";
import { createOutputStore, outputKey, type OutputObjects, type OutputServices } from "../../../apps/api/src/output-store.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { postgresOutputObjects } from "../src/output-objects.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { applicationUrl, setUpApplicationRole } from "./application-role.js";

const url = process.env.TEST_OUTPUT_STORE_DATABASE_URL;
const id = (n: number) => `15250000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = id(1), OTHER = id(2), GRACE = 3_600_000;
const person = (n: number, organizationId = ORG) => ({ organizationId, subject: `github|152500${n}` });
const worker = person(11), reader = person(12), historian = person(13), stranger = person(14, OTHER);
const people = [[11, worker, "owner", ["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write"]], [12, reader, "viewer", ["runs:read"]],
  [13, historian, "reviewer", ["runs:read", "replay:read"]], [14, stranger, "owner", ["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write", "replay:read"]]] as const;
const scope = { tenantId: ORG, projectId: "outputs" };
const ceilings = { cpuSeconds: 100, memoryBytes: 1024, wallSeconds: 86_400, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" };
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (value: string) => Buffer.from(JSON.stringify({ value }));

describe.skipIf(!url)("run output publication against PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, manifestId: string, clock = Date.now(), serial = 0;
  const stopped = new Set<string>(), holds = new Set<string>(), bucket = new Map<string, { bytes: Uint8Array; createdAt: number }>();
  /** Each fault runs before or after one storage call. Reset for every test. */
  let faults: { beforeCreate?: () => void; afterCreate?: () => unknown; read?: (found: Uint8Array | null) => Uint8Array | null | Promise<Uint8Array | null>; remove?: () => void } = {};
  const objects: OutputObjects = {
    async create(key, bytes) {
      faults.beforeCreate?.();
      const created = !bucket.has(key);
      if (created) bucket.set(key, { bytes, createdAt: clock });
      await faults.afterCreate?.();
      return created;
    },
    async read(key) { const found = bucket.get(key)?.bytes ?? null; return faults.read ? faults.read(found) : found; },
    async list(prefix) { return [...bucket].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, createdAt: value.createdAt })); },
    async remove(key) { faults.remove?.(); bucket.delete(key); },
  };
  let licensed = true;
  const services: OutputServices = { resolveGrants: resolveProjectGrants, checkBindings: () => true, approveArtifactRead: () => licensed, objects,
    held: (_state, _project, attemptId) => holds.has(attemptId), graceMs: GRACE, now: () => clock };
  const store = (who = worker, repository: Repository = repo) => createOutputStore(repository, who, services);
  const jobServices: JobServices = { resolveGrants: resolveProjectGrants, capacity: { cpuSlots: 1000, memoryBytes: 1_024_000, gpuCount: 0 },
    approveRun: () => true, executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now: () => clock };
  const jobs = () => createDurableJobs(repo, worker, jobServices);
  const runs = () => createRunManifestRepository(repo, worker, { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => { throw new Error("unused"); } });

  async function claim(maxAttempts = 2) {
    const name = `job-${++serial}`;
    await runs().attempt({ id: `${name}-a1`, runId: `${name}-run`, manifestId, parentAttemptId: null, createdAt: new Date(clock).toISOString() });
    await jobs().admit({ schemaVersion: "gefi.domain.v1", id: name, idempotencyKey: name, scope, runId: `${name}-run`, manifestId, ceilings,
      inputBytes: 1, maxInputBytes: 1, cpuSlots: 1, maxAttempts, leaseSeconds: 300 });
    return { name, fence: (await jobs().reserve(scope, name, `${name}-a1`)).fence };
  }
  const receipt = (name: string, bytes: Uint8Array, n = 1, receiptId = `${name}-r${n}`) => ({ id: receiptId, scope, runId: `${name}-run`, attemptId: `${name}-a${n}`,
    manifestId, modelVersionId: "v1", createdAt: new Date(clock).toISOString(),
    artifact: { id: `${name}-output`, mediaType: "application/json", bytes: bytes.length, sha256: sha256(bytes) } });
  async function complete(name: string, fence: number, receiptId: string) {
    await jobs().advance(scope, name, fence, "evaluating");
    await jobs().advance(scope, name, fence, "publishing");
    stopped.add(name);
    await jobs().advance(scope, name, fence, "completed", receiptId);
  }
  /** The first attempt loses its lease and a second one claims the job. */
  async function nextAttempt(name: string) {
    await runs().attempt({ id: `${name}-a2`, runId: `${name}-run`, manifestId, parentAttemptId: `${name}-a1`, createdAt: new Date(clock).toISOString() });
    stopped.add(name);
    clock += 300_000;
    await jobs().recover(scope, name);
    const { fence } = await jobs().reserve(scope, name, `${name}-a2`);
    stopped.delete(name);
    return fence;
  }
  const receipts = async (name: string) => (await sql`select id from domain_run_outputs where run_id = ${`${name}-run`} order by id`).map(row => row.id);
  const events = async (kind: string, name: string) => sql`select actor_id, payload from audit_events where kind = ${kind} and subject_id like ${`outputs:${name}-%`} order by sequence`;

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setUpApplicationRole(sql);
    await sql`insert into organizations(id, name, slug) values (${ORG}, 'Outputs', 'outputs'), (${OTHER}, 'Other', 'other')`;
    await sql`insert into domain_projects(organization_id, id) values (${ORG}, 'outputs'), (${OTHER}, 'outputs')`;
    for (const [n, who, role, permissions] of people) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${id(n)}, ${n + "@example.test"}, 'Synthetic', ${who.subject})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${who.organizationId}, ${id(n)}, ${role})`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${who.organizationId}, 'outputs', ${id(n)}, ${permissions as unknown as string[]})`;
    }
    repo = postgresRepository(applicationUrl(url!));
    const engine = { id: "engine", mediaType: "application/json", bytes: 1, sha256: "e".repeat(64) };
    manifestId = (await runs().admit(await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "synthetic", modelVersionId: "v1",
      sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64), engine, datasets: [], transforms: [],
      numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" }))).manifestId;
  }, 60_000);
  beforeEach(() => { faults = {}; licensed = true; });
  afterAll(async () => { await Promise.all([repo?.close(), sql?.end()]); });

  it("publishes once under an opaque key and binds the receipt to its attempt, fence and rights", async () => {
    const { name, fence } = await claim(), bytes = text("1.00"), wanted = receipt(name, bytes);
    const results = await Promise.all([store().publish(wanted, fence, bytes), store().publish(wanted, fence, bytes), store().publish(wanted, fence, bytes)]);
    for (const result of results) expect(result).toEqual(wanted);
    expect(await receipts(name)).toEqual([`outputs:${wanted.id}`]);
    const key = outputKey(wanted);
    expect(key).toMatch(/^[a-f0-9]{64}\/[a-f0-9]{64}\/[a-f0-9]{64}$/);
    for (const readable of [ORG, "outputs", name]) expect(key).not.toContain(readable);
    expect(await events("run.output_published", name)).toEqual([{ actor_id: id(11), payload: { sha256: wanted.artifact.sha256, bytes: bytes.length, manifestId,
      attemptId: `${name}-a1`, fence, rightsRevision: expect.stringMatching(/^[a-f0-9]{64}$/), publicationVersion: 1 } }]);

    // A second result for the same attempt, and a changed receipt under the same id.
    const other = text("2.00");
    await expect(store().publish(receipt(name, other, 1, `${name}-second`), fence, other)).rejects.toThrow("output_conflict");
    await expect(store().publish(receipt(name, other), fence, other)).rejects.toThrow("output_conflict");
    await expect(store().publish(wanted, fence, other)).rejects.toThrow("output_conflict");
    expect(await receipts(name)).toHaveLength(1);
    expect(bucket.has(outputKey(receipt(name, other)))).toBe(false); // Refused before anything was uploaded.
  });

  it("refuses a canceled, expired or replaced attempt, also when it lost the job during the upload", async () => {
    for (const lose of ["cancel", "expire", "replace"] as const) {
      const { name, fence } = await claim(), bytes = text(lose), wanted = receipt(name, bytes);
      faults.afterCreate = async () => {
        faults = {};
        if (lose === "cancel") await jobs().cancel(scope, name);
        else if (lose === "expire") clock += 300_000;
        else await nextAttempt(name);
      };
      const reason = lose === "cancel" ? "cancellation_requested" : "stale_worker_lease";
      await expect(store().publish(wanted, fence, bytes)).rejects.toThrow(reason);
      await expect(store().publish(wanted, fence, bytes)).rejects.toThrow(reason);
      expect(await receipts(name)).toEqual([]);
      await expect(store(reader).download(scope, wanted.id)).rejects.toThrow("not_found");
    }
    // The worker of the second attempt holds a valid lease, but not for the first attempt.
    const replaced = await claim(), late = text("late"), current = await nextAttempt(replaced.name);
    await expect(store().publish(receipt(replaced.name, late), current, late)).rejects.toThrow("stale_worker_lease");
    const { name, fence } = await claim(), bytes = text("not mine");
    await expect(store(stranger).publish(receipt(name, bytes), fence, bytes)).rejects.toThrow("not_found");
    await expect(store(reader).publish(receipt(name, bytes), fence, bytes)).rejects.toThrow("not_found");
    await expect(store().publish(receipt(name, bytes), fence + 1, bytes)).rejects.toThrow("stale_worker_lease");
    expect(bucket.has(outputKey(receipt(name, bytes)))).toBe(false);
  });

  it("reconciles interrupted uploads, lost answers and stale reads to one receipt", async () => {
    const lostCommit: Repository = { ...repo, kind: "postgres", close: repo.close, transaction: async (tenant, work) => {
      const answer = await repo.transaction(tenant, work);
      if (dropAnswer && (await receipts(dropAnswer)).length > 0) { dropAnswer = ""; throw new Error("connection_lost"); }
      return answer;
    } };
    let dropAnswer = "";
    const cases: [string, (name: string) => void][] = [
      ["before upload", () => { faults.beforeCreate = () => { faults = {}; throw new Error("storage_down"); }; }],
      ["after upload, answer lost", () => { faults.afterCreate = () => { faults = {}; throw new Error("storage_down"); }; }],
      ["cached negative answer", () => { faults.read = () => { faults = {}; return null; }; }],
      ["commit answer lost", name => { dropAnswer = name; }],
    ];
    for (const [label, inject] of cases) {
      const { name, fence } = await claim(), bytes = text(label), wanted = receipt(name, bytes);
      inject(name);
      const first = await store(worker, lostCommit).publish(wanted, fence, bytes).then(() => "published", (error: Error) => error.message);
      expect([label, first]).toEqual([label, { "before upload": "storage_down", "after upload, answer lost": "storage_down",
        "cached negative answer": "output_unavailable", "commit answer lost": "published" }[label]]);
      if (label !== "commit answer lost") expect(await receipts(name)).toEqual([]);
      expect(await store().publish(wanted, fence, bytes)).toEqual(wanted);
      expect(await receipts(name)).toHaveLength(1);
      expect(await events("run.output_published", name)).toHaveLength(1);
    }
  });

  it("never publishes or serves bytes that differ from the receipt", async () => {
    const { name, fence } = await claim(), bytes = text("3.00"), wanted = receipt(name, bytes), key = outputKey(wanted);
    bucket.set(key, { bytes: text("9.00"), createdAt: clock });
    await expect(store().publish(wanted, fence, bytes)).rejects.toThrow("output_conflict");
    expect(Buffer.from(bucket.get(key)!.bytes)).toEqual(text("9.00")); // The conflicting object is kept as found.
    expect(await receipts(name)).toEqual([]);
    bucket.delete(key);
    await store().publish(wanted, fence, bytes);
    await complete(name, fence, wanted.id);
    expect(Buffer.from((await store(reader).download(scope, wanted.id)).bytes)).toEqual(bytes);
    bucket.set(key, { bytes: text("9.00"), createdAt: clock });
    await expect(store(reader).download(scope, wanted.id)).rejects.toThrow("output_conflict");
    bucket.delete(key);
    await expect(store(reader).download(scope, wanted.id)).rejects.toThrow("output_unavailable");
  });

  it("checks acceptance, grants, licence and institution on every download and records the outcome", async () => {
    const { name, fence } = await claim(), first = text("first"), second = text("second"), old = receipt(name, first);
    await store().publish(old, fence, first);
    await expect(store(reader).download(scope, old.id)).rejects.toThrow("artifact_use_denied"); // Published, not accepted.
    const next = await nextAttempt(name), current = receipt(name, second, 2);
    await store().publish(current, next, second);
    await complete(name, next, current.id);
    expect((await events("run.output_published", name)).map(event => event.payload.publicationVersion)).toEqual([1, 2]);

    expect(Buffer.from((await store(reader).download(scope, current.id)).bytes)).toEqual(second);
    await expect(store(reader).download(scope, old.id)).rejects.toThrow("artifact_use_denied"); // Superseded.
    expect(Buffer.from((await store(historian).download(scope, old.id)).bytes)).toEqual(first);
    licensed = false;
    await expect(store(historian).download(scope, old.id)).rejects.toThrow("artifact_use_denied");
    await expect(store(reader).download(scope, current.id)).rejects.toThrow("artifact_use_denied");
    licensed = true;
    await expect(store(stranger).download(scope, current.id)).rejects.toThrow("not_found");
    await expect(store(stranger).download({ ...scope, tenantId: OTHER }, current.id)).rejects.toThrow("not_found");
    // Revoked while the bytes are being read.
    let revoked = 0;
    faults.read = async found => { revoked = (await sql`update domain_project_grants set revoked_at = now() where user_id = ${id(12)}`).count; return found; };
    await expect(store(reader).download(scope, current.id)).rejects.toThrow("not_found");
    expect(revoked).toBe(1);
    faults = {};
    await expect(store(reader).download(scope, current.id)).rejects.toThrow("not_found");
    await sql`update domain_project_grants set revoked_at = null where user_id = ${id(12)}`;

    const access = await events("run.output_access", name);
    expect(access.map(event => [event.actor_id, event.payload])).toEqual([[id(12), { outcome: "refused" }], [id(12), { outcome: "served" }], [id(12), { outcome: "refused" }],
      [id(13), { outcome: "served" }], [id(13), { outcome: "refused" }], [id(12), { outcome: "refused" }], [id(12), { outcome: "refused" }], [id(12), { outcome: "refused" }]]);
    expect(await sql`select id from audit_events where organization_id = ${OTHER}`).toEqual([]);
  });

  it("removes only unreferenced uploads, after the grace period, and survives an interrupted cleanup", async () => {
    bucket.clear();
    const keep = await claim(), kept = receipt(keep.name, text("keep"));
    await store().publish(kept, keep.fence, text("keep"));
    await complete(keep.name, keep.fence, kept.id);
    const orphan = async (label: string) => {
      const { name, fence } = await claim(), bytes = text(label), wanted = receipt(name, bytes);
      faults.read = () => { faults = {}; return null; };
      await expect(store().publish(wanted, fence, bytes)).rejects.toThrow("output_unavailable");
      return { name, fence, bytes, wanted, key: outputKey(wanted) };
    };
    const running = await orphan("running"), lost = await orphan("lost"), held = await orphan("held");
    holds.add(`${held.name}-a1`);
    for (const { name, fence } of [lost, held]) { await jobs().cancel(scope, name); stopped.add(name); await jobs().acknowledgeCancel(scope, name, fence); }
    const foreign = `${outputKey(kept).slice(0, 65)}${"0".repeat(64)}/${"1".repeat(64)}`;
    bucket.set(foreign, { bytes: text("foreign"), createdAt: 0 });

    expect(await store().reconcile()).toEqual({ referenced: 1, recent: 1, unresolved: 1, held: 1, skipped: 1, removed: 0 });
    clock += GRACE;
    expect(await store(historian).reconcile()).toEqual({ referenced: 0, recent: 0, unresolved: 0, held: 0, skipped: 5, removed: 0 });
    expect(await store(stranger).reconcile()).toEqual({ referenced: 0, recent: 0, unresolved: 0, held: 0, skipped: 0, removed: 0 });
    faults.remove = () => { throw new Error("cleanup_interrupted"); };
    await expect(store().reconcile()).rejects.toThrow("cleanup_interrupted");
    expect(bucket.has(lost.key)).toBe(true);
    // The object is still there, and its attempt still cannot publish it.
    await expect(store().publish(lost.wanted, lost.fence, lost.bytes)).rejects.toThrow("stale_worker_lease");
    faults = {};
    expect(await store().reconcile()).toEqual({ referenced: 1, recent: 0, unresolved: 1, held: 1, skipped: 1, removed: 1 });
    expect([...bucket.keys()].sort()).toEqual([outputKey(kept), running.key, held.key, foreign].sort());
    expect(Buffer.from((await store(reader).download(scope, kept.id)).bytes)).toEqual(text("keep"));
    expect(await events("run.output_removal_started", lost.name)).toHaveLength(2);
    expect(await events("run.output_removed", lost.name)).toEqual([{ actor_id: id(11), payload: { sha256: lost.wanted.artifact.sha256 } }]);
  });

  describe("with the bytes in PostgreSQL", () => {
    let stored: ReturnType<typeof postgresOutputObjects>;
    const within = (who = worker, bytes: OutputObjects = stored) => createOutputStore(repo, who, { ...services, objects: bytes });
    const keys = async () => (await sql`select key from domain_run_output_objects order by key`).map(row => row.key);
    beforeAll(() => { stored = postgresOutputObjects(url!, ORG); });
    afterAll(async () => { await stored?.close(); });

    it("keeps one object per output, also for simultaneous retries, and a new process reads it back", async () => {
      const { name, fence } = await claim(), bytes = Buffer.from([0, 255, 10, 13, 0, 39, 92]), wanted = receipt(name, bytes);
      await Promise.all([within().publish(wanted, fence, bytes), within().publish(wanted, fence, bytes), within().publish(wanted, fence, bytes)]);
      expect(await keys()).toEqual([outputKey(wanted)]);
      expect(await receipts(name)).toEqual([`outputs:${wanted.id}`]);
      expect(await stored.create(outputKey(wanted), bytes)).toBe(false);
      await complete(name, fence, wanted.id);
      const restarted = postgresOutputObjects(url!, ORG);
      try { expect(Buffer.from((await within(reader, restarted).download(scope, wanted.id)).bytes)).toEqual(bytes); }
      finally { await restarted.close(); }
      await expect(within(stranger).download(scope, wanted.id)).rejects.toThrow("not_found");
    });

    it("lets nobody store other bytes under a key, change stored bytes, or reach another organisation's", async () => {
      const [key] = await keys(), other = postgresOutputObjects(url!, OTHER);
      try {
        expect(await other.read(key!)).toBeNull();
        expect(await other.list("")).toEqual([]);
        await other.remove(key!);
        expect(await stored.read(key!)).not.toBeNull();
        const free = `${key!.slice(0, 130)}${"0".repeat(64)}`;
        await expect(stored.create(free, text("1.00"))).rejects.toMatchObject({ code: "23514", constraint_name: "domain_run_output_object_digest" });
        await expect(sql`update domain_run_output_objects set created_at = now() where key = ${key!}`).rejects.toMatchObject({ code: "23514" });
      } finally { await other.close(); }
      // The same through a role that row-level security binds, with a query that names no organisation.
      await sql`create role gefi_output_reader nologin`;
      try {
        await sql`grant select, insert on domain_run_output_objects to gefi_output_reader`;
        const seen = (organization: string) => sql.begin(async tx => {
          await tx`select set_config('gefi.organization_id', ${organization}, true), set_config('role', 'gefi_output_reader', true)`;
          return (await tx`select key from domain_run_output_objects`).length;
        });
        expect([await seen(ORG), await seen(OTHER), await seen("")]).toEqual([1, 0, 0]);
        await expect(sql.begin(async tx => {
          await tx`select set_config('gefi.organization_id', ${OTHER}, true), set_config('role', 'gefi_output_reader', true)`;
          await tx`insert into domain_run_output_objects(organization_id, key, bytes) values (${ORG}, ${"a".repeat(64) + "/" + "b".repeat(64) + "/" + sha256(text("x"))}, ${text("x")})`;
        })).rejects.toMatchObject({ code: "42501" });
      } finally { await sql.unsafe("drop owned by gefi_output_reader; drop role gefi_output_reader"); }
    });

    it("removes an upload that never got its receipt, and keeps the published ones", async () => {
      clock = Date.now(); // The database stamps the bytes with its own time; earlier tests moved this clock ahead.
      const published = await keys(), { name, fence } = await claim(), bytes = text("lost upload"), wanted = receipt(name, bytes);
      const interrupted: OutputObjects = { ...stored, read: async () => { throw new Error("connection_lost"); } };
      await expect(within(worker, interrupted).publish(wanted, fence, bytes)).rejects.toThrow("connection_lost");
      expect(await receipts(name)).toEqual([]);
      expect(await keys()).toContain(outputKey(wanted));
      await jobs().cancel(scope, name); stopped.add(name); await jobs().acknowledgeCancel(scope, name, fence);
      expect(await within().reconcile()).toMatchObject({ referenced: published.length, recent: 1, removed: 0 });
      clock += GRACE + 60_000;
      expect(await within().reconcile()).toMatchObject({ referenced: published.length, recent: 0, removed: 1 });
      expect(await keys()).toEqual(published);
    });
  });
});
