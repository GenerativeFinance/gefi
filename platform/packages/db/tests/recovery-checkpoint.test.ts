// #1526: a ledger and an object store restored from different moments. Each database copy is a real PostgreSQL copy of one
// moment, and the object store is a map copied at its own moment. Synthetic jobs only.
//   TEST_RECOVERY_CHECKPOINT_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { createHash } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDurableJobs, type JobServices } from "../../../apps/api/src/durable-jobs.js";
import { createOutputStore, outputKey, type OutputObjects } from "../../../apps/api/src/output-store.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { acceptLoss, captureCheckpoint, recoveryHold, recoveryReportFromEnvironment, verifyRestored, type RecoveryCheckpoint } from "../../../apps/api/src/recovery-checkpoint.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { appendAuditEvent, type ChainHead } from "../../audit-events/src/index.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { systemIdentity } from "../src/migration-state.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { applicationUrl, setUpApplicationRole } from "./application-role.js";

const url = process.env.TEST_RECOVERY_CHECKPOINT_DATABASE_URL;
const ORG = "15260000-0000-4000-8000-000000000001", USER = "15260000-0000-4000-8000-000000000011", VIEWER = "15260000-0000-4000-8000-000000000012";
const worker = { organizationId: ORG, subject: "github|15260011" }, viewer = { organizationId: ORG, subject: "github|15260012" };
const scope = { tenantId: ORG, projectId: "restore" };
const ceilings = { cpuSeconds: 100, memoryBytes: 1024, wallSeconds: 86_400, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" };
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
type Bucket = Map<string, { bytes: Uint8Array; createdAt: number }>;

describe.skipIf(!url)("restores from different moments against PostgreSQL", () => {
  const maintenance = () => { const target = new URL(url!); target.pathname = "/postgres"; return target.href; };
  const copyName = (label: string) => `${new URL(url!).pathname.slice(1).replace(/_test$/, "")}_${label}_test`;
  const copyUrl = (label: string) => { const target = new URL(url!); target.pathname = `/${copyName(label)}`; return target.href; };
  let admin: ReturnType<typeof postgres>, manifestId: string, clock = Date.now();
  const stopped = new Set<string>(), open: Repository[] = [], live: Bucket = new Map();
  const moments: Record<string, { bucket: Bucket; checkpoint: RecoveryCheckpoint }> = {};
  const objectsOf = (bucket: Bucket): OutputObjects => ({
    create: async (key, bytes) => { if (bucket.has(key)) return false; bucket.set(key, { bytes, createdAt: clock }); return true; },
    read: async key => bucket.get(key)?.bytes ?? null,
    list: async prefix => [...bucket].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, createdAt: value.createdAt })),
    remove: async key => { bucket.delete(key); },
  });
  const jobsOn = (repo: Repository, approveRun: JobServices["approveRun"] = () => true) => createDurableJobs(repo, worker, { resolveGrants: resolveProjectGrants,
    capacity: { cpuSlots: 100, memoryBytes: 102_400, gpuCount: 0 }, approveRun, executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now: () => clock });
  const storeOn = (repo: Repository, bucket: Bucket, who = worker) => createOutputStore(repo, who, { resolveGrants: resolveProjectGrants, checkBindings: () => true,
    approveArtifactRead: () => true, objects: objectsOf(bucket), held: () => false, graceMs: 1, now: () => clock });
  const runsOn = (repo: Repository) => createRunManifestRepository(repo, worker, { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => { throw new Error("unused"); } });
  const spec = (name: string) => ({ schemaVersion: "gefi.domain.v1" as const, id: name, idempotencyKey: name, scope, runId: `${name}-run`, manifestId, ceilings, inputBytes: 1,
    maxInputBytes: 1, cpuSlots: 1, maxAttempts: 1, leaseSeconds: 300 });
  const bytesOf = (name: string) => Buffer.from(JSON.stringify({ name }));
  const receipt = (name: string) => ({ id: `${name}-r`, scope, runId: `${name}-run`, attemptId: `${name}-a`, manifestId, modelVersionId: "v1", createdAt: "2026-12-23T12:00:00.000Z",
    artifact: { id: `${name}-output`, mediaType: "application/json", bytes: bytesOf(name).length, sha256: sha256(bytesOf(name)) } });
  async function submit(repo: Repository, name: string, approve?: JobServices["approveRun"]) {
    await runsOn(repo).attempt({ id: `${name}-a`, runId: `${name}-run`, manifestId, parentAttemptId: null, createdAt: "2026-12-23T11:00:00.000Z" });
    return jobsOn(repo, approve).admit(spec(name));
  }
  async function finish(repo: Repository, bucket: Bucket, name: string, fence: number) {
    await storeOn(repo, bucket).publish(receipt(name), fence, bytesOf(name));
    await jobsOn(repo).advance(scope, name, fence, "evaluating");
    await jobsOn(repo).advance(scope, name, fence, "publishing");
    stopped.add(name);
    await jobsOn(repo).advance(scope, name, fence, "completed", `${name}-r`);
  }
  async function using<T>(target: string, work: (repo: Repository) => Promise<T>) {
    const repo = postgresRepository(applicationUrl(target));
    try { return await work(repo); } finally { await repo.close(); }
  }
  /** The whole check again, with the real chain verifier. */
  async function check(target: string, repo: Repository, bucket: Bucket, checkpoint: RecoveryCheckpoint) {
    const chain = async (head: ChainHead | null) => (await verifyAuditChains(target, head ? { [ORG]: head } : {})).organizations.find(row => row.organizationId === ORG)!;
    return verifyRestored(repo, objectsOf(bucket), checkpoint, chain, await systemIdentity(target), clock);
  }
  const copy = async (from: string, to: string) => { await admin.unsafe(`drop database if exists "${copyName(to)}"`); await admin.unsafe(`create database "${copyName(to)}" template "${from}"`); };
  /** Saves both stores and the checkpoint. The live database must have no open connection while it is copied. */
  async function save(label: string) {
    moments[label] = { bucket: new Map(live), checkpoint: await using(url!, async repo => captureCheckpoint(repo, ORG, await systemIdentity(url!), clock)) };
    await copy(new URL(url!).pathname.slice(1), label);
  }
  /** Restores the ledger of one moment and the objects of another, and compares them with the latest checkpoint. */
  async function restore(ledger: string, bucketOf: string, change: (bucket: Bucket) => void = () => undefined, checkpoint = moments.late!.checkpoint) {
    const label = `restored_${open.length}`;
    await copy(copyName(ledger), label);
    const repo = postgresRepository(applicationUrl(copyUrl(label))), bucket = new Map(moments[bucketOf]!.bucket);
    open.push(repo);
    change(bucket);
    const report = await check(copyUrl(label), repo, bucket, checkpoint);
    return { repo, bucket, report, target: copyUrl(label), found: report.findings.map(finding => `${finding.subjectId?.replace("restore:", "") ?? "ledger"}:${finding.reason}`).sort() };
  }

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    admin = postgres(maintenance(), { max: 1, onnotice: () => undefined });
    const sql = postgres(url!, { max: 1, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setUpApplicationRole(sql);
    await sql`insert into organizations(id, name, slug) values (${ORG}, 'Restore', 'restore')`;
    await sql`insert into domain_projects(organization_id, id) values (${ORG}, 'restore')`;
    for (const [id, who, role, permissions] of [[USER, worker, "owner", ["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write"]], [VIEWER, viewer, "viewer", ["runs:read"]]] as const) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${id}, ${id + "@example.test"}, 'Synthetic', ${who.subject})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${ORG}, ${id}, ${role})`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, 'restore', ${id}, ${permissions as unknown as string[]})`;
    }
    await sql.end(); // A database can be copied only while nobody is connected to it.
    const engine = { id: "engine", mediaType: "application/json", bytes: 1, sha256: "e".repeat(64) };
    await using(url!, async repo => {
      manifestId = (await runsOn(repo).admit(await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "synthetic", modelVersionId: "v1", sourceRevision: "a".repeat(40),
        sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64), engine, datasets: [], transforms: [], numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" }))).manifestId;
      // Early: "done" is complete, "running" holds a lease, and "dropped" left an upload that no receipt names.
      for (const name of ["done", "running", "dropped"]) await submit(repo, name);
      const fences = Object.fromEntries(await Promise.all(["done", "running", "dropped"].map(async name => [name, (await jobsOn(repo).reserve(scope, name, `${name}-a`)).fence])));
      await finish(repo, live, "done", fences.done);
      live.set(outputKey(receipt("dropped")), { bytes: bytesOf("dropped"), createdAt: 0 });
      await jobsOn(repo).cancel(scope, "dropped");
      stopped.add("dropped");
      await jobsOn(repo).acknowledgeCancel(scope, "dropped", fences.dropped);
      running = fences.running;
    });
    await save("early");
    await using(url!, async repo => {
      // Late: "running" finished, the dropped upload was removed, the viewer lost access and "queued" waits.
      await finish(repo, live, "running", running);
      expect((await storeOn(repo, live).reconcile()).removed).toBe(1);
      await submit(repo, "queued");
      await repo.transaction(ORG, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: USER, kind: "spend.settled", subjectType: "job", subjectId: "restore:done", createdAt: new Date(clock), payload: { costMinor: "940" } }); });
    });
    const later = postgres(url!, { max: 1 });
    await later`update domain_project_grants set revoked_at = now() where user_id = ${VIEWER}`;
    await later.end();
    await save("late");
  }, 90_000);
  let running = 0;
  afterAll(async () => {
    await Promise.all(open.map(repo => repo.close()));
    if (admin) for (const label of ["early", "late", ...open.map((_, n) => `restored_${n}`)]) await admin.unsafe(`drop database if exists "${copyName(label)}"`);
    await admin?.end();
    // Seven full copies of the database are deleted one after another. On a busy disk each takes seconds.
  }, 90_000);

  it("accepts one moment restored whole, serves its result, keeps the revocation and finishes the next job once", async () => {
    const { repo, bucket, report } = await restore("late", "late");
    expect(report).toEqual({ organizationId: ORG, usable: true, ledgerTrusted: true, findings: [] });
    expect(Buffer.from((await storeOn(repo, bucket).download(scope, "running-r")).bytes)).toEqual(bytesOf("running"));
    await expect(storeOn(repo, bucket, viewer).download(scope, "running-r")).rejects.toThrow("not_found");
    const approve = recoveryHold(report, () => true), [reference] = await jobsOn(repo).pendingDispatches(scope);
    const delivered = await Promise.all([1, 2, 3].map(() => jobsOn(repo, approve).deliver(reference)));
    expect(delivered.map(delivery => delivery.status).sort()).toEqual(["claimed", "not_pending", "not_pending"]);
    await finish(repo, bucket, "queued", delivered.find(delivery => delivery.job)!.job!.fence);
    expect((await jobsOn(repo).get(scope, "queued")).stage).toBe("completed");
  }, 30_000);

  it("closes everything when the ledger is older than the checkpoint, and shows what it has forgotten", async () => {
    const { repo, report, found } = await restore("early", "late");
    expect(report.ledgerTrusted).toBe(false);
    expect(found).toEqual(["done:settlement_missing_from_ledger", `grant:${VIEWER}:access_returned`, "ledger:ledger_behind_checkpoint", "queued:job_missing_from_ledger", "running-r:output_missing_from_ledger", "running:attempt_uncertain", "running:job_missing_from_ledger"]);
    const approve = recoveryHold(report, () => true);
    await expect(submit(repo, "new", approve)).rejects.toThrow("job_policy_unavailable");
    // A server with this report does not start, because the viewer could read again.
    const file = join(await mkdtemp(join(tmpdir(), "gefi-recovery-")), "report.json"), start = (body: unknown, organization = ORG) => {
      writeFileSync(file, JSON.stringify(body));
      return recoveryReportFromEnvironment({ GEFI_RECOVERY_REPORT: file, GEFI_ORGANIZATION_ID: organization });
    };
    const open = { organizationId: ORG, usable: false, ledgerTrusted: true, findings: [{ subjectId: "restore:running", reason: "attempt_uncertain" }] };
    try {
      expect(() => start(report)).toThrow("recovery_not_accepted");
      expect(() => start({ ...open, findings: [{ subjectId: null, reason: "access_returned" }] })).toThrow("recovery_not_accepted");
      expect(() => start(open, "15260000-0000-4000-8000-000000000002")).toThrow("recovery_report_for_another_organisation");
      expect(start(open)).toEqual(open);
      expect(recoveryReportFromEnvironment({})).toBeUndefined();
    } finally { rmSync(dirname(file), { recursive: true }); }
    // A worker from before the restore still has a matching fence. The hold is what stops it from finishing twice.
    await expect(jobsOn(repo, approve).advance(scope, "running", running, "evaluating")).rejects.toThrow("job_policy_unavailable");
    expect((await jobsOn(repo).get(scope, "running")).stage).toBe("preparing");
  }, 30_000);

  it("finds results whose objects are missing, and removed bytes that came back, when the objects are older", async () => {
    const { repo, bucket, report, target, found } = await restore("late", "early");
    expect(found).toEqual(["dropped-a:removed_object_returned", "running-r:object_missing"]);
    expect([report.usable, report.ledgerTrusted]).toEqual([false, true]);
    await expect(storeOn(repo, bucket).download(scope, "running-r")).rejects.toThrow("output_unavailable");
    expect(Buffer.from((await storeOn(repo, bucket).download(scope, "done-r")).bytes)).toEqual(bytesOf("done"));
    // Copying the missing object back and removing the returned one clears the report.
    const key = outputKey(receipt("running"));
    bucket.set(key, moments.late!.bucket.get(key)!);
    expect((await storeOn(repo, bucket).reconcile()).removed).toBe(1);
    expect((await check(target, repo, bucket, moments.late!.checkpoint)).usable).toBe(true);
  }, 30_000);

  it("finds a changed object and a ledger that was edited or took another path", async () => {
    const changed = await restore("late", "late", bucket => { bucket.set(outputKey(receipt("done")), { bytes: bytesOf("d0ne"), createdAt: 0 }); });
    expect(changed.found).toEqual(["done-r:object_changed"]);
    await expect(storeOn(changed.repo, changed.bucket).download(scope, "done-r")).rejects.toThrow("output_conflict");

    const other = { ...moments.late!.checkpoint, audit: { ...moments.late!.checkpoint.audit, hash: "f".repeat(64) } };
    expect((await restore("late", "late", undefined, other)).found).toEqual(["ledger:ledger_diverged"]);

    const system = { ...moments.late!.checkpoint.system, migrations: "f".repeat(64) };
    expect((await restore("late", "late", undefined, { ...moments.late!.checkpoint, system })).found).toEqual(["ledger:system_differs"]);

    const edited = await restore("late", "late"), sql = postgres(edited.target, { max: 1 });
    await sql.unsafe("set session_replication_role = replica; update audit_events set actor_id = 'someone-else' where sequence = 1");
    await sql.end();
    expect(await check(edited.target, edited.repo, edited.bucket, moments.late!.checkpoint)).toMatchObject({ usable: false, ledgerTrusted: false, findings: [{ reason: "audit_chain_broken" }] });
  }, 30_000);

  it("names everyone who can get in again, whatever else was written, until each way in is closed or explained", async () => {
    const checkpoint = structuredClone(moments.late!.checkpoint);
    const { target, repo, bucket } = await restore("late", "late"), sql = postgres(target, { max: 1 });
    const returned = async () => (await check(target, repo, bucket, checkpoint)).findings.map(finding => `${finding.reason}:${finding.subjectId}`).sort();
    const person = "15260000-0000-4000-8000-000000000013";
    try {
      expect(await returned()).toEqual([]);
      // Each of these was closed in SQL before the checkpoint, so the audit heads are equal and nothing else differs.
      await sql`update domain_project_grants set revoked_at = null where user_id = ${VIEWER}`;
      await sql`insert into users(id, email, display_name, identity_subject) values (${person}, 'third@example.test', 'Synthetic', 'github|15260013')`;
      await sql`insert into memberships(organization_id, user_id, role) values (${ORG}, ${person}, 'viewer')`;
      await sql`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${ORG}, 'restore', ${USER}, 'feed')`;
      await sql`insert into domain_projects(organization_id, id) values (${ORG}, 'archived')`;
      await sql`insert into organization_invitations(id, organization_id, email, role, token_digest, invited_by, created_at, expires_at) values (gen_random_uuid(), ${ORG}, 'x@example.test', 'admin', ${"1".repeat(64)}, ${USER}, now(), now() + interval '1 day')`;
      const [{ id: invitation }] = await sql`select id from organization_invitations`;
      const all = [`access_returned:grant:restore:${VIEWER}`, `access_returned:invitation:${invitation}`, `access_returned:member:${person}`, "access_returned:project:archived", `access_returned:provider:restore:${USER}`];
      expect(await returned()).toEqual(all);
      // Closing one with an audit event makes the ledger newer than the checkpoint. The others stay listed.
      await sql`update organization_invitations set revoked_at = now(), revoked_by = ${USER}`;
      const write = (kind: string, subjectId: string, payload: Record<string, unknown>) => repo.transaction(ORG, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: USER, kind, subjectType: "fixture", subjectId, createdAt: new Date(clock), payload }); });
      await write("invitation.revoked", invitation, { role: "admin" });
      expect(await returned()).toEqual(all.filter(line => !line.includes("invitation")));
      // An event explains exactly what it gave, and a disabled person cannot get in.
      await write("project_grant.granted", "restore", { userId: VIEWER, permissions: ["runs:read", "runs:write"], expiresAt: null });
      await write("project.created", "archived", {});
      await sql`update users set disabled_at = now() where id = ${person}`;
      expect(await returned()).toEqual([`access_returned:grant:restore:${VIEWER}`, `access_returned:provider:restore:${USER}`]);
      await write("project_grant.changed", "restore", { userId: VIEWER, permissions: ["runs:read"], expiresAt: null });
      expect(await returned()).toEqual([`access_returned:provider:restore:${USER}`]);
    } finally { await sql.end(); }
  }, 30_000);

  it("notices a person who was disabled after the backup", async () => {
    const live = await restore("late", "late"), old = await restore("late", "late"), sql = postgres(live.target, { max: 1 });
    await sql`update users set disabled_at = now() where id = ${VIEWER}`;
    await sql.end();
    const checkpoint = await captureCheckpoint(live.repo, ORG.toUpperCase(), await systemIdentity(live.target), clock);
    expect(checkpoint.audit).toEqual(moments.late!.checkpoint.audit);
    expect((await check(old.target, old.repo, old.bucket, checkpoint)).findings).toEqual([{ subjectId: `member:${VIEWER}`, reason: "access_returned" }]);
  }, 30_000);

  it("opens an older ledger only after an owner accepted the exact loss, and still not while access is back", async () => {
    const { repo, bucket, target } = await restore("early", "late"), checkpoint = moments.late!.checkpoint, decision = { requestedBy: USER, reference: "incident-1" };
    const again = async () => { const report = await check(target, repo, bucket, checkpoint);
      return [report.ledgerTrusted, report.findings.map(finding => `${finding.reason}:${finding.subjectId}`).sort()]; };
    await expect(acceptLoss(repo, checkpoint, { ...decision, requestedBy: VIEWER })).rejects.toThrow("recovery_needs_an_owner");
    await expect(acceptLoss(repo, checkpoint, { ...decision, reference: "about a person" })).rejects.toThrow("recovery_reference_invalid");
    const kept = moments.early!.checkpoint.audit.sequence, lost = { lost: { from: kept + 1, through: checkpoint.audit.sequence } };
    expect(await acceptLoss(repo, checkpoint, decision)).toEqual(lost);
    expect(await acceptLoss(repo, checkpoint, decision)).toEqual(lost);
    // The job that finished after the backup may still run on its host, and a charge may have been made.
    const open = ["attempt_uncertain:restore:running", "job_missing_from_ledger:restore:running", "settlement_missing_from_ledger:restore:done"];
    expect(await again()).toEqual([true, [`access_returned:grant:restore:${VIEWER}`, ...open]]);
    const sql = postgres(target, { max: 1 });
    await sql`update domain_project_grants set revoked_at = now() where user_id = ${VIEWER}`;
    expect(await again()).toEqual([true, open]);
    // Work goes on past the checkpoint's own number without looking like another history.
    for (let n = kept; n <= checkpoint.audit.sequence; n++) await repo.transaction(ORG, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: USER, kind: "fixture.note", subjectType: "fixture", subjectId: String(n), createdAt: new Date(clock), payload: {} }); });
    expect(await again()).toEqual([true, open]);
    // The acceptance belongs to one checkpoint, and an ended job no longer waits for anything.
    const other = { ...checkpoint, audit: { ...checkpoint.audit, hash: "f".repeat(64) } };
    expect((await check(target, repo, bucket, other)).findings).toContainEqual({ subjectId: null, reason: "ledger_diverged" });
    await jobsOn(repo).cancel(scope, "running"); stopped.add("running");
    await jobsOn(repo).acknowledgeCancel(scope, "running", running);
    expect(await again()).toEqual([true, ["settlement_missing_from_ledger:restore:done"]]);
    await sql.unsafe("set session_replication_role = replica; update audit_events set actor_id = 'someone-else' where sequence = 1");
    await sql.end();
    expect((await again())[0]).toBe(false);
    await expect(acceptLoss(repo, moments.early!.checkpoint, decision)).rejects.toThrow("recovery_nothing_lost");
  }, 30_000);

  it("keeps only the uncertain job closed after an exact restore of a moment with a running attempt", async () => {
    const { repo, bucket, report, target, found } = await restore("early", "early", undefined, moments.early!.checkpoint);
    expect(found).toEqual(["running:attempt_uncertain"]);
    const approve = recoveryHold(report, () => true);
    await submit(repo, "next", approve);
    await expect(jobsOn(repo, approve).advance(scope, "running", running, "evaluating")).rejects.toThrow("job_policy_unavailable");
    // The supervisor confirms that the old attempt stopped. Only then does a new report release the job.
    stopped.add("running");
    clock += 300_000;
    await jobsOn(repo).recover(scope, "running");
    expect((await check(target, repo, bucket, moments.early!.checkpoint)).usable).toBe(true);
  }, 30_000);
});
