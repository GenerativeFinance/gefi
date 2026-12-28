// #1522: the job outbox in PostgreSQL: duplicate and lost deliveries, expiry, authorised redrive, and cancellation against
// completion at every step, artifact reads and recovery included. Synthetic jobs only; nothing is executed and no queue is involved.
//   TEST_JOB_DISPATCH_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import { createDurableJobs, jobReceipt, type JobServices } from "../../../apps/api/src/durable-jobs.js";
import { registerJobWorkerRoutes } from "../../../apps/api/src/job-worker-routes.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";
import { applicationUrl, setUpApplicationRole } from "./application-role.js";

const url = process.env.TEST_JOB_DISPATCH_DATABASE_URL;
const id = (n: number) => `15220000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = id(1), OTHER = id(2);
const analyst = { organizationId: ORG, subject: "github|15220011" }, worker = { organizationId: ORG, subject: "github|15220012" };
const viewer = { organizationId: ORG, subject: "github|15220013" }, stranger = { organizationId: OTHER, subject: "github|15220014" };
const people = [[id(11), analyst, "owner", ["jobs:write", "jobs:recover", "runs:read", "runs:write", "jobs:read"]], [id(12), worker, "developer", ["jobs:work", "runs:read", "runs:write"]],
  [id(13), viewer, "viewer", ["runs:read", "jobs:read"]], [id(14), stranger, "owner", ["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write"]]] as const;
const scope = { tenantId: ORG, projectId: "dispatch" };
const bytes = Buffer.from('{"value":"1.00"}');
const artifact = { id: "dispatch-result", mediaType: "application/json", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
const ceilings = { cpuSeconds: 100, memoryBytes: 1024, wallSeconds: 86_400, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" };
const DEADLINE = 60_000;

describe.skipIf(!url)("job dispatch against PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, first: ReturnType<typeof postgresRepository>, second: ReturnType<typeof postgresRepository>;
  let manifestId: string, clock = Date.now();
  const stopped = new Set<string>();
  const services: JobServices = {
    resolveGrants: resolveProjectGrants, capacity: { cpuSlots: 1000, memoryBytes: 1_024_000, gpuCount: 0 }, dispatchDeadlineMs: DEADLINE,
    approveRun: () => true, executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now: () => clock,
  };
  const artifacts = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Uint8Array.from(bytes) };
  const jobsFor = (who: typeof analyst, repo = first, change: Partial<JobServices> = {}) => createDurableJobs(repo, who, { ...services, ...change });
  const runsFor = (who: typeof analyst) => createRunManifestRepository(first, who, artifacts);
  const spec = (name: string) => ({ schemaVersion: "gefi.domain.v1", id: name, idempotencyKey: `${name}-key`, scope, runId: `${name}-run`, manifestId,
    ceilings, inputBytes: 1, maxInputBytes: 1, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 300 });
  const attempt = (name: string, n = 1) => runsFor(analyst).attempt({ id: `${name}-a${n}`, runId: `${name}-run`, manifestId,
    parentAttemptId: n > 1 ? `${name}-a${n - 1}` : null, createdAt: new Date(clock + n).toISOString() });
  const output = (name: string, n = 1) => runsFor(worker).recordOutput({ id: `${name}-r${n}`, scope, manifestId, runId: `${name}-run`,
    attemptId: `${name}-a${n}`, modelVersionId: "v1", artifact, createdAt: new Date(clock + 1000).toISOString() });
  async function submit(name: string) { await attempt(name); return jobsFor(analyst).admit(spec(name)); }
  /** The one reference that appeared for a new submission. */
  async function submitted(name: string) {
    const before = new Set(await jobsFor(worker).pendingDispatches(scope));
    await submit(name);
    const added = (await jobsFor(worker).pendingDispatches(scope)).filter(reference => !before.has(reference));
    expect(added).toHaveLength(1);
    return added[0]!;
  }
  const row = async (name: string) => (await sql`select revision, completed_receipt_id, body from domain_jobs where id = ${`dispatch:${name}`}`)[0]!;
  async function finish(name: string, fence: number, n = 1) {
    const jobs = jobsFor(worker);
    await jobs.advance(scope, name, fence, "evaluating");
    await jobs.advance(scope, name, fence, "publishing");
    await output(name, n);
    stopped.add(name);
    return jobs.advance(scope, name, fence, "completed", `${name}-r${n}`);
  }

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setUpApplicationRole(sql);
    await sql`insert into organizations(id, name, slug) values (${ORG}, 'Dispatch', 'dispatch'), (${OTHER}, 'Other', 'other')`;
    await sql`insert into domain_projects(organization_id, id) values (${ORG}, 'dispatch'), (${OTHER}, 'dispatch')`;
    for (const [user, who, role, permissions] of people) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${user}, ${user + "@example.test"}, 'Synthetic', ${who.subject})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${who.organizationId}, ${user}, ${role})`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${who.organizationId}, 'dispatch', ${user}, ${permissions as unknown as string[]})`;
    }
    first = postgresRepository(applicationUrl(url!));
    second = postgresRepository(applicationUrl(url!));
    const manifest = await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "synthetic", modelVersionId: "v1",
      sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64), engine: artifact, datasets: [], transforms: [],
      numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" });
    manifestId = (await runsFor(analyst).admit(manifest)).manifestId;
  }, 60_000);
  afterAll(async () => { await Promise.all([first?.close(), second?.close(), sql?.end()]); });

  it("commits a job and its event together and returns one receipt for every matching retry", async () => {
    await attempt("receipt");
    const failing = jobsFor(analyst, first, { exposureReceiptIds: () => { throw new Error("synthetic_crash"); } });
    await expect(failing.admit(spec("receipt"))).rejects.toThrow("synthetic_crash");
    expect(await sql`select id from domain_jobs`).toHaveLength(0);
    expect(await sql`select id from domain_job_events`).toHaveLength(0);

    const [one, two] = await Promise.all([jobsFor(analyst).admit(spec("receipt")), jobsFor(analyst, second).admit(spec("receipt"))]);
    const receipt = jobReceipt(one);
    expect(jobReceipt(two)).toEqual(receipt);
    await expect(jobsFor(analyst).admit({ ...spec("receipt"), inputBytes: 0 })).rejects.toThrow("idempotency_conflict");
    const [reference] = await jobsFor(worker).pendingDispatches(scope);
    clock += 5;
    expect(await jobsFor(worker).deliver(reference)).toMatchObject({ ack: true, status: "claimed", job: { attempt: 1 } });
    const later = await jobsFor(analyst, second).admit(spec("receipt"));
    expect(later.stage).toBe("preparing");
    expect(jobReceipt(later)).toEqual(receipt);
  });

  it("recovers ten jobs from both dispatcher crashes and twenty deliveries each, with one execution attempt per job", async () => {
    const names = Array.from({ length: 10 }, (_, n) => `bulk-${n}`);
    for (const name of names) await submit(name);
    const queue: string[] = [];
    // Each dispatcher starts from the database. The first dies before it sends, the second after sending half.
    const dispatch = async (sends: number) => { queue.push(...(await jobsFor(worker, second).pendingDispatches(scope)).slice(0, sends)); };
    await dispatch(0);
    expect(queue).toHaveLength(0);
    await dispatch(5);
    await dispatch(10);
    expect(new Set(queue).size).toBe(10);
    const references = [...new Set(queue)];
    const deliveries = await Promise.all(Array.from({ length: 200 }, (_, n) =>
      jobsFor(worker, n % 2 ? first : second).deliver(references[n % 10])));
    const claimed = deliveries.filter(delivery => delivery.status === "claimed");
    expect({ deliveries: deliveries.length, claimed: claimed.length, repeated: deliveries.filter(delivery => delivery.status === "not_pending" && delivery.ack).length })
      .toEqual({ deliveries: 200, claimed: 10, repeated: 190 });
    expect(await jobsFor(worker).pendingDispatches(scope)).toEqual([]);
    for (const { job } of claimed) await finish(job!.spec.id, job!.fence);
    const [count] = await sql`select count(*)::int as jobs, count(distinct completed_receipt_id)::int as results,
      (select count(*)::int from domain_job_attempt_bindings where job_id like 'dispatch:bulk-%') as attempts from domain_jobs where id like 'dispatch:bulk-%'`;
    expect(count).toEqual({ jobs: 10, results: 10, attempts: 10 });
    for (const reference of references) expect((await jobsFor(worker).deliver(reference)).status).toBe("not_pending");
  }, 60_000);

  it("sends only an opaque reference and gives another tenant or a made-up reference nothing", async () => {
    const reference = await submitted("opaque");
    expect(reference).toMatch(/^[a-f0-9]{64}$/);
    expect(await jobsFor(stranger).deliver(reference)).toEqual({ ack: true, status: "not_pending" });
    expect(await jobsFor(worker).deliver("0".repeat(64))).toEqual({ ack: true, status: "not_pending" });
    for (const bad of [undefined, "", "opaque", { reference }, reference.toUpperCase() + "0"]) {
      expect(await jobsFor(worker).deliver(bad)).toEqual({ ack: true, status: "refused" });
    }
    await expect(jobsFor(viewer).pendingDispatches(scope)).rejects.toThrow("not_found");
    await expect(jobsFor(stranger).pendingDispatches(scope)).rejects.toThrow("not_found");
    expect((await row("opaque")).body.stage).toBe("queued");
  });

  it("checks rights and policy at each claim, and asks for another delivery only when waiting can help", async () => {
    const reference = await submitted("rights");
    expect(await jobsFor(viewer).deliver(reference)).toEqual({ ack: true, status: "refused" });
    expect(await jobsFor(worker, first, { approveRun: () => false }).deliver(reference)).toEqual({ ack: true, status: "refused" });
    await sql`update domain_project_grants set revoked_at = now() where user_id = ${id(12)}`;
    try {
      expect(await jobsFor(worker).deliver(reference)).toEqual({ ack: true, status: "refused" });
    } finally {
      await sql`update domain_project_grants set revoked_at = null where user_id = ${id(12)}`;
    }
    // "receipt" still holds one slot.
    expect(await jobsFor(worker, first, { capacity: { cpuSlots: 1, memoryBytes: 1_024_000, gpuCount: 0 } }).deliver(reference)).toEqual({ ack: false, status: "busy" });
    const down = postgresRepository("postgres://gefi@127.0.0.1:1/none_test");
    try { expect(await jobsFor(worker, down).deliver(reference)).toEqual({ ack: false, status: "unavailable" }); } finally { await down.close(); }
    expect(await row("rights")).toMatchObject({ revision: 0 });
    expect((await jobsFor(worker).deliver(reference)).status).toBe("claimed");
  });

  it("stops dispatching at the deadline until an authorised redrive with fresh checks", async () => {
    const reference = await submitted("late");
    await expect(jobsFor(analyst).redrive(scope, reference)).rejects.toThrow("dispatch_not_expired");
    clock += DEADLINE - 1;
    expect(await jobsFor(worker).pendingDispatches(scope)).toContain(reference);
    clock += 1;
    expect(await jobsFor(worker).pendingDispatches(scope)).not.toContain(reference);
    expect(await jobsFor(worker).deliver(reference)).toEqual({ ack: true, status: "expired" });
    expect(await jobsFor(analyst).expiredDispatches(scope)).toContainEqual({ jobId: "late", reference });
    await expect(jobsFor(worker).expiredDispatches(scope)).rejects.toThrow("not_found");
    await expect(jobsFor(worker).redrive(scope, reference)).rejects.toThrow("not_found");
    await expect(jobsFor(stranger).redrive(scope, reference)).rejects.toThrow("not_found");
    await expect(jobsFor(analyst, first, { approveRun: () => false }).redrive(scope, reference)).rejects.toThrow("job_policy_unavailable");
    expect((await row("late")).revision).toBe(0);

    const both = await Promise.allSettled([jobsFor(analyst).redrive(scope, reference), jobsFor(analyst, second).redrive(scope, reference)]);
    expect(both.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await jobsFor(worker).deliver(reference)).status).toBe("not_pending");
    const [fresh] = await jobsFor(worker).pendingDispatches(scope).then(all => all.filter(value => value !== reference).slice(-1));
    expect(await sql`select actor_id, payload from audit_events where kind = 'job.dispatch_redriven'`).toEqual([{ actor_id: id(11), payload: { revision: 1, attempt: 0 } }]);
    const claimed = await jobsFor(worker).deliver(fresh);
    expect(claimed).toMatchObject({ status: "claimed", job: { spec: { id: "late" }, attempt: 1 } });

    // A second attempt gets a new reference. The first attempt's reference and fence no longer work.
    await attempt("late", 2);
    stopped.add("late");
    clock += 300_000;
    await jobsFor(analyst).recover(scope, "late");
    const [retry] = await jobsFor(worker).pendingDispatches(scope);
    expect((await jobsFor(worker).deliver(fresh)).status).toBe("not_pending");
    const again = await jobsFor(worker).deliver(retry);
    expect(again).toMatchObject({ status: "claimed", job: { spec: { id: "late" }, attempt: 2 } });
    await expect(jobsFor(worker).advance(scope, "late", claimed.job!.fence, "evaluating")).rejects.toThrow("stale_worker_lease");
    await finish("late", again.job!.fence, 2);
    expect(await row("late")).toMatchObject({ completed_receipt_id: "dispatch:late-r2" });
  });

  it("refuses to redrive a job whose time budget is spent", async () => {
    await submitted("spent");
    const claimed = await jobsFor(worker).deliver((await jobsFor(worker).pendingDispatches(scope)).at(-1));
    expect(claimed.status).toBe("claimed");
    await attempt("spent", 2);
    stopped.add("spent");
    clock += 300_000;
    await jobsFor(analyst).recover(scope, "spent");
    const [reference] = await jobsFor(worker).pendingDispatches(scope);
    clock += ceilings.wallSeconds * 1000;
    await expect(jobsFor(analyst).redrive(scope, reference)).rejects.toThrow("job_budget_exhausted");
  });

  // Twenty worker commands. The worker pauses before command `point`, and cancellation commits before or after it.
  const steps: ((name: string, fence: number) => Promise<unknown>)[] = [];
  const beat = (name: string, fence: number) => jobsFor(worker).heartbeat(scope, name, fence);
  const measure = (name: string, fence: number) => jobsFor(worker).measure(scope, name, fence, { cpuSeconds: 1, peakMemoryBytes: 1, artifactBytes: 1, costMicros: "0" });
  for (const stage of ["training", "proving", "verifying", "evaluating", "publishing"] as const) {
    steps.push(beat, measure, (name, fence) => jobsFor(worker).advance(scope, name, fence, stage));
  }
  steps.push(beat, measure, name => output(name), (name, fence) => jobsFor(worker).advance(scope, name, fence, "completed", `${name}-r1`));
  const LAST = steps.length;
  it.each(["cancel first", "command first", "at once"] as const)("never publishes after a cancellation at twenty pause points: %s", async order => {
    expect(LAST + 1).toBe(20);
    for (let point = 0; point <= LAST; point++) {
      const name = `${order.replace(" ", "-")}-${point}`;
      const reference = await submitted(name);
      let fence = 0;
      const command = async (n: number) => {
        clock += 10;
        if (n > 0) return steps[n - 1]!(name, fence);
        const delivery = await jobsFor(worker).deliver(reference);
        fence = delivery.job?.fence ?? 0;
      };
      for (let n = 0; n < point; n++) await command(n);
      if (point === LAST) stopped.add(name); // The last command is refused until the supervisor confirms the stop.
      const cancel = () => jobsFor(analyst, second).cancel(scope, name);
      if (order === "cancel first") { await cancel(); await command(point).catch(() => undefined); }
      else if (order === "command first") { await command(point); await cancel(); }
      else await Promise.allSettled([command(point), cancel()]);

      const seen = (await row(name)).body as { stage: string; leaseUntil: string | null };
      if (seen.stage === "completed") {
        expect([point, order]).not.toEqual([LAST, "cancel first"]);
        expect(point).toBe(LAST);
        expect((await cancel()).stage).toBe("completed");
        continue;
      }
      if (fence === 0) expect(seen).toMatchObject({ stage: "canceled", leaseUntil: null });
      else {
        expect(seen.stage).toBe("cancel_requested");
        expect(seen.leaseUntil).not.toBeNull(); // Capacity counts every job with a lease.
        if (point !== LAST) {
          await expect(jobsFor(worker).acknowledgeCancel(scope, name, fence)).rejects.toThrow("worker_stop_unconfirmed");
          stopped.add(name);
        }
        expect(await jobsFor(worker).acknowledgeCancel(scope, name, fence)).toMatchObject({ stage: "canceled", leaseUntil: null });
      }
      await expect(jobsFor(worker).advance(scope, name, Math.max(fence, 1), "completed", `${name}-r1`)).rejects.toThrow("stale_worker_lease");
      expect((await jobsFor(worker).deliver(reference)).status).toBe("not_pending");
      expect(await row(name)).toMatchObject({ completed_receipt_id: null, body: { stage: "canceled" } });
    }
    if (order === "command first") expect((await row(`command-first-${LAST}`)).completed_receipt_id).toBe(`dispatch:command-first-${LAST}-r1`);
  }, 120_000);

  /** A job at its last stage with a recorded output, so its worker may read that output. */
  async function publishing(name: string) {
    const fence = (await jobsFor(worker).deliver(await submitted(name))).job!.fence;
    await jobsFor(worker).advance(scope, name, fence, "evaluating");
    await jobsFor(worker).advance(scope, name, fence, "publishing");
    await output(name);
    return fence;
  }
  const grant = (permissions: readonly string[]) => sql`update domain_project_grants set permissions = ${permissions as string[]}
    where organization_id = ${ORG} and project_id = 'dispatch' and user_id = ${id(12)}`;

  const endings = {
    "nothing": { status: [200], act: async () => undefined },
    "a cancellation": { status: [409], act: (name: string) => jobsFor(analyst, second).cancel(scope, name) },
    "a withdrawn grant": { status: [404], act: () => grant([]) },
    "a withdrawn work right": { status: [404], act: () => grant(["runs:read", "runs:write"]) },
    "a withdrawn policy": { status: [409, 503], // A refusal by policy; which of the two codes is not what this checks.
      act: async () => { approved = false; } },
    "the end of the lease": { status: [409], act: async () => { clock += 301_000; } },
    "a recovery and a new attempt": { status: [409], act: async (name: string) => {
      await attempt(name, 2);
      clock += 301_000;
      stopped.add(name);
      await jobsFor(analyst, second).recover(scope, name);
      await jobsFor(worker, second).reserve(scope, name, `${name}-a2`);
    } },
  };
  let approved = true;
  it.each(Object.keys(endings) as (keyof typeof endings)[])("answers an artifact read that is under way during %s", async ending => {
    const name = `read-${Object.keys(endings).indexOf(ending)}`, token = "c".repeat(64);
    const fence = await publishing(name);
    let started = () => {}, release = () => {};
    const reading = new Promise<void>(resolve => { started = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
    const app = createApp(first, ORG);
    registerJobWorkerRoutes(app, first, ORG, { credentials: [{ subject: worker.subject, token }],
      jobs: { ...services, approveRun: () => approved },
      artifacts: { ...artifacts, readPermittedArtifact: async () => { started(); await held; return Uint8Array.from(bytes); } } });
    try {
      const answer = Promise.resolve(app.request(`/internal/v1/jobs/dispatch/${name}`, { method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ command: "read_artifact", fence, receiptId: `${name}-r1` }) }));
      await Promise.race([reading, answer.then(response => { throw new Error(`answered ${response.status} before reading`); })]);
      await endings[ending].act(name); // Finishes while the bytes are still being read: a read holds no lock.
      release();
      const response = await answer, received = Buffer.from(await response.arrayBuffer());
      expect(endings[ending].status).toContain(response.status);
      if (ending === "nothing") expect(received).toEqual(bytes);
      else {
        expect(received.includes(bytes)).toBe(false);
        expect(response.headers.get("X-Content-SHA256")).toBeNull();
      }
    } finally {
      release();
      approved = true;
      await grant(people[1][3]);
    }
  }, 20_000);

  it("recovers an attempt once when two administrators, a cancellation and the old worker act at once", async () => {
    for (let round = 0; round < 10; round++) {
      const name = `recover-${round}`, canceled = round % 2 === 1;
      const fence = await publishing(name);
      await attempt(name, 2);
      clock += 301_000;
      stopped.add(name);
      const [one, two, late] = await Promise.allSettled([
        jobsFor(analyst).recover(scope, name), jobsFor(analyst, second).recover(scope, name),
        jobsFor(worker, second).advance(scope, name, fence, "completed", `${name}-r1`),
        ...(canceled ? [jobsFor(analyst, second).cancel(scope, name)] : []),
      ]);
      expect([one, two].filter(result => result!.status === "fulfilled")).toHaveLength(1);
      expect([one, two].find(result => result!.status === "rejected")).toMatchObject({ reason: new Error("lease_not_expired") });
      expect(late).toMatchObject({ status: "rejected", reason: new Error("stale_worker_lease") });
      expect(await row(name)).toMatchObject({ completed_receipt_id: null,
        body: { stage: canceled ? "canceled" : "queued", leaseUntil: null, fence: fence + 1 } });
      const count = (await sql`select count(*)::int n from domain_job_events where job_id = ${`dispatch:${name}`} and event->>'reason' = 'lease_expired'`)[0]!.n;
      expect(count).toBe(1);

      // Two processes of the same worker take the next attempt: one gets it, or none after a cancellation.
      const claims = await Promise.allSettled([first, second].map(repo => jobsFor(worker, repo).reserve(scope, name, `${name}-a2`)));
      expect(claims.filter(claim => claim.status === "fulfilled")).toHaveLength(canceled ? 0 : 1);
      expect(claims.find(claim => claim.status === "rejected")).toMatchObject({ reason: new Error("job_not_reservable") });
      await expect(jobsFor(worker).heartbeat(scope, name, fence)).rejects.toThrow("stale_worker_lease");
    }
  }, 60_000);

  it("reopens a job from the durable record and shows a revoked reader nothing", async () => {
    // Another session on another instance, after the response to admission was lost.
    expect((await jobsFor(analyst, second).get(scope, "bulk-0")).stage).toBe("completed");
    expect(Buffer.from((await runsFor(viewer).retrieve(scope, "bulk-0-r1")).bytes)).toEqual(bytes);
    await expect(jobsFor(viewer).cancel(scope, "bulk-0")).rejects.toThrow("not_found");
    await sql`update domain_project_grants set revoked_at = now() where user_id in (${id(11)}, ${id(13)})`;
    await expect(runsFor(viewer).retrieve(scope, "bulk-0-r1")).rejects.toThrow("not_found");
    await expect(runsFor(viewer).receipt(scope, "bulk-0-r1")).rejects.toThrow("not_found");
    await expect(jobsFor(analyst).get(scope, "bulk-0")).rejects.toThrow("not_found");
    await expect(jobsFor(analyst).cancel(scope, "rights")).rejects.toThrow("not_found");
  });

  it("lets another session reopen a job after a lost response, shows its real state, and cancels only for those allowed", async () => {
    await sql`update domain_project_grants set revoked_at = null`;
    // The routes read the real clock, which this file's own clock has left behind.
    vi.useFakeTimers({ toFake: ["Date"], now: clock });
    const app = createApp(first, ORG, { mode: "authenticated", audience: "canonical:test", identityEnvironment: "dev", verifyIdentity: async (request: Request) => ({
      active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${request.headers.get("authorization")!.slice("Bearer gho_".length)}`, aud: "canonical:test",
        iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60, roles: ["owner"], tenant_id: ORG } }) });
    const call = async (who: { subject: string }, path = "", method = "GET") => {
      const response = await app.request(`/v1/projects/dispatch/jobs${path}`, { method, headers: { authorization: `Bearer ${who.subject.replace("github|", "gho_")}` } });
      return { status: response.status, body: await response.json() as Record<string, any> };
    };
    const audited = () => sql`select actor_id, subject_id, payload from audit_events where kind = 'job.cancel_requested' and subject_id = 'dispatch:desk'`;

    const reference = await submitted("desk");
    expect(await call(viewer, "/desk")).toEqual({ status: 200, body: expect.objectContaining({ jobId: "desk", runId: "desk-run", status: "queued",
      capacityHeld: false, attempt: 0, maxAttempts: 2, result: { status: "none" }, canCancel: false, history: [expect.objectContaining({ stage: "queued", attempt: 0 })] }) });
    vi.setSystemTime(clock += 5);
    const { job } = await jobsFor(worker).deliver(reference);
    const running = await call(analyst, "/desk");
    expect(running.body).toMatchObject({ status: "running", stage: "preparing", capacityHeld: true, attempt: 1, canCancel: true });
    // Who works on it and with which fence is for the supervisor only.
    expect(JSON.stringify(running.body)).not.toMatch(/fence|lease|github|idempotency/i);

    expect(await call(viewer, "/desk/cancellation", "POST")).toEqual({ status: 403, body: { error: "permission_denied" } });
    await sql`update domain_project_grants set permissions = array_remove(permissions, 'jobs:write') where organization_id = ${ORG} and user_id = ${id(11)}`;
    expect((await call(analyst, "/desk")).body.canCancel).toBe(false);
    expect(await call(analyst, "/desk/cancellation", "POST")).toEqual({ status: 404, body: { error: "not_found" } });
    await sql`update domain_project_grants set permissions = permissions || array['jobs:write'] where organization_id = ${ORG} and user_id = ${id(11)}`;
    expect(await audited()).toHaveLength(0);

    const stopping = await call(analyst, "/desk/cancellation", "POST");
    expect(stopping).toMatchObject({ status: 200, body: { status: "stopping", capacityHeld: true, canCancel: false } });
    expect((await call(analyst, "/desk/cancellation", "POST")).body).toEqual(stopping.body);
    expect(await audited()).toEqual([{ actor_id: id(11), subject_id: "dispatch:desk", payload: { revision: 2, attempt: 1, stage: "cancel_requested" } }]);
    expect((await call(viewer, "/desk")).body).toMatchObject({ status: "stopping", capacityHeld: true });
    stopped.add("desk");
    await jobsFor(worker).acknowledgeCancel(scope, "desk", job!.fence);
    expect((await call(viewer, "/desk")).body).toMatchObject({ status: "canceled", capacityHeld: false, result: { status: "none" } });

    // Completed first: the late cancellation changes nothing and says so.
    const second = await jobsFor(worker).deliver(await submitted("desk-done"));
    await finish("desk-done", second.job!.fence);
    expect((await call(analyst, "/desk-done/cancellation", "POST")).body).toMatchObject({ status: "completed", result: { status: "accepted", receiptId: "desk-done-r1" }, canCancel: false });

    const list = (await call(viewer)).body;
    expect(list.jobs.length).toBe(Math.min(list.total, 50));
    expect(list.jobs.map((each: { submittedAt: string }) => each.submittedAt)).toEqual(list.jobs.map((each: { submittedAt: string }) => each.submittedAt).toSorted().reverse());

    // Without runs:read there is no result to follow, and a revoked viewer sees no job at all.
    const grant = (set: string) => sql.unsafe(`update domain_project_grants set ${set} where organization_id = '${ORG}' and user_id = '${id(13)}'`);
    await grant("permissions = '{jobs:read}'");
    expect((await call(viewer, "/desk-done")).body.result).toEqual({ status: "withheld", reason: "runs_read_required" });
    await grant("revoked_at = now()");
    for (const path of ["", "/desk-done", "/no-such-job"]) expect(await call(viewer, path)).toEqual({ status: 404, body: { error: "not_found" } });
    expect((await call(stranger, "/desk-done")).status).toBe(403);
    vi.useRealTimers();
  }, 30_000);
});
