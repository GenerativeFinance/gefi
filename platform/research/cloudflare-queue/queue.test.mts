// #1522: the PostgreSQL job outbox behind a real local Cloudflare Queue (workerd). Synthetic jobs; nothing is deployed or executed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createDurableJobs, type Delivery, type JobServices } from "../../apps/api/src/durable-jobs.js";
import { resolveProjectGrants } from "../../apps/api/src/project-admission.js";
import { createRunManifestRepository } from "../../apps/api/src/run-manifests.js";
import { postgresRepository } from "../../packages/db/src/repository.js";
import { buildManifest } from "../../packages/schemas/src/domain/manifests.js";

const db = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const cloudflare = createRequire(new URL("../../../infrastructure/cloudflare/package.json", import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = createRequire(cloudflare.resolve("wrangler/package.json"))("miniflare");
const url = process.env.GEFI_QUEUE_DATABASE_URL;
if (!url || !/^gefi_queue_trial[a-z_]*$/.test(new URL(url).pathname.slice(1))) throw new Error("GEFI_QUEUE_DATABASE_URL must name a disposable database called gefi_queue_trial*");

const org = "15220000-0000-4000-8000-000000000001", user = "15220000-0000-4000-8000-000000000011", subject = "github|15220011";
const scope = { tenantId: org, projectId: "dispatch" }, DEADLINE = 60_000;
const bytes = Buffer.from('{"value":"1.00"}');
const artifact = { id: "dispatch-result", mediaType: "application/json", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
const ceilings = { cpuSeconds: 1, memoryBytes: 1024, wallSeconds: 86_400, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" };
let sql: any, repository: ReturnType<typeof postgresRepository>, workerd: any, manifestId: string, ahead = 0;
const stopped = new Set<string>(), delivered: { body: string; status: string }[] = [], dead: string[] = [];
/** What the API does with a delivery: "crash" claims the job and then loses the answer. */
let fault: (body: string, seen: number) => "down" | "crash" | null = () => null;

const services: JobServices = { resolveGrants: resolveProjectGrants, capacity: { cpuSlots: 100, memoryBytes: 102_400, gpuCount: 0 }, dispatchDeadlineMs: DEADLINE,
  approveRun: () => true, executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now: () => Date.now() + ahead };
const who = { organizationId: org, subject };
const jobs = () => createDurableJobs(repository, who, services);
const runs = () => createRunManifestRepository(repository, who, { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Uint8Array.from(bytes) });
async function submit(name: string) {
  await runs().attempt({ id: `${name}-a`, runId: `${name}-run`, manifestId, parentAttemptId: null, createdAt: new Date().toISOString() });
  const before = new Set(await jobs().pendingDispatches(scope));
  await jobs().admit({ schemaVersion: "gefi.domain.v1", id: name, idempotencyKey: name, scope, runId: `${name}-run`, manifestId, ceilings, inputBytes: 1,
    maxInputBytes: 1, cpuSlots: 1, maxAttempts: 1, leaseSeconds: 300 });
  return (await jobs().pendingDispatches(scope)).find(reference => !before.has(reference))!;
}
async function send(references: unknown[]) {
  const response = await workerd.dispatchFetch("http://dispatch.internal/", { method: "POST", body: JSON.stringify(references) });
  return response.status as number;
}
async function until(done: () => boolean, what: string) {
  for (const end = Date.now() + 30_000; !done(); await sleep(20)) assert.ok(Date.now() < end, `timed out: ${what}`);
}
const statuses = (reference: string) => delivered.filter(entry => entry.body === reference).map(entry => entry.status);
const attempts = async (name: string) => (await sql`select count(*)::int as n from domain_job_attempt_bindings where job_id = ${"dispatch:" + name}`)[0].n;

before(async () => {
  sql = db("postgres")(url, { onnotice: () => {} });
  const { drizzle } = db("drizzle-orm/postgres-js"), { migrate } = db("drizzle-orm/postgres-js/migrator");
  await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../../packages/db/drizzle", import.meta.url)) });
  await sql`insert into organizations(id, name, slug) values (${org}, 'Queue trial', 'queue-trial')`;
  await sql`insert into users(id, email, display_name, identity_subject) values (${user}, 'queue@example.test', 'Synthetic', ${subject})`;
  await sql`insert into memberships(organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
  await sql`insert into domain_projects(organization_id, id) values (${org}, 'dispatch')`;
  await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, 'dispatch', ${user}, ${["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write"]})`;
  repository = postgresRepository(url!);
  manifestId = (await runs().admit(await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "synthetic", modelVersionId: "v1",
    sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64), engine: artifact, datasets: [], transforms: [],
    numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" }))).manifestId;
  const api = async (request: Request) => {
    const body = await request.json() as string;
    const mode = fault(body, statuses(body).length);
    const answer: Delivery | null = mode === "down" ? null : await jobs().deliver(body);
    delivered.push({ body, status: mode ?? answer!.status });
    return mode ? new Response("unavailable", { status: 503 }) : Response.json({ ack: answer!.ack, status: answer!.status });
  };
  const options = { modules: true, compatibilityDate: "2026-04-01" };
  workerd = new Miniflare(convertV4MiniflareOptions({ workers: [
    { ...options, name: "dispatch", script: readFileSync(new URL("./consumer.mjs", import.meta.url), "utf8"), serviceBindings: { API: api },
      queueProducers: { DISPATCH: "job-dispatch", DEAD_LETTERS: "job-dispatch-dead" },
      queueConsumers: { "job-dispatch": { maxBatchSize: 10, maxBatchTimeout: 0.05, maxRetries: 3, retryDelay: 0, deadLetterQueue: "job-dispatch-dead" } } },
    // Only records what reaches the dead-letter queue. It never sends anything back.
    { ...options, name: "dead-letters", script: "export default { async queue(batch, env) { for (const m of batch.messages) await env.RECORD.fetch('https://record.internal/', { method: 'POST', body: JSON.stringify(m.body) }); } }",
      serviceBindings: { RECORD: async (request: Request) => { dead.push(await request.json() as string); return new Response("ok"); } },
      queueConsumers: { "job-dispatch-dead": { maxBatchSize: 10, maxBatchTimeout: 0.05 } } },
  ] }));
  await workerd.ready;
});
after(async () => { await workerd?.dispose(); await repository?.close(); await sql?.end(); });

test("ten jobs, twenty deliveries each, two interrupted dispatchers: ten attempts and ten accepted results", async () => {
  const names = Array.from({ length: 10 }, (_, n) => `bulk-${n}`);
  for (const name of names) await submit(name);
  // The first dispatcher reads the outbox and dies. The second sends and dies before anyone hears of it. Neither loses an event.
  const lost = await jobs().pendingDispatches(scope);
  assert.equal(lost.length, 10);
  assert.equal(await send(await jobs().pendingDispatches(scope)), 200);
  for (let round = 1; round < 20; round++) assert.equal(await send(lost), 200);
  await until(() => delivered.length >= 200, "200 deliveries");
  await sleep(300);
  const count = (status: string) => delivered.filter(entry => entry.status === status).length;
  assert.deepEqual({ deliveries: delivered.length, claimed: count("claimed"), repeated: count("not_pending") }, { deliveries: 200, claimed: 10, repeated: 190 });
  for (const reference of lost) assert.equal(statuses(reference).length, 20);
  for (const name of names) {
    const { fence } = await jobs().get(scope, name);
    await jobs().advance(scope, name, fence, "evaluating");
    await jobs().advance(scope, name, fence, "publishing");
    await runs().recordOutput({ id: `${name}-r`, scope, manifestId, runId: `${name}-run`, attemptId: `${name}-a`, modelVersionId: "v1", artifact, createdAt: new Date().toISOString() });
    stopped.add(name);
    await jobs().advance(scope, name, fence, "completed", `${name}-r`);
  }
  const [totals] = await sql`select (select count(*)::int from domain_job_attempt_bindings) as attempts, count(distinct completed_receipt_id)::int as accepted from domain_jobs`;
  assert.deepEqual({ ...totals }, { attempts: 10, accepted: 10 });
  assert.deepEqual(dead, []);
});

test("one failing message is retried alone, and a lost answer after the claim does not start the job twice", async () => {
  const references: string[] = [];
  for (let n = 0; n < 5; n++) references.push(await submit(`batch-${n}`));
  fault = (body, seen) => seen > 0 ? null : body === references[1] ? "down" : body === references[3] ? "crash" : null;
  await send(references);
  await until(() => statuses(references[1]!).length === 2 && statuses(references[3]!).length === 2, "both retries");
  await sleep(300);
  assert.deepEqual(references.map(statuses), [["claimed"], ["down", "claimed"], ["claimed"], ["crash", "not_pending"], ["claimed"]]);
  assert.equal(await attempts("batch-3"), 1);
  assert.deepEqual(dead, []);
});

test("an outage past the last retry leaves the reference in the dead-letter queue and the job in the outbox", async () => {
  const reference = await submit("outage");
  fault = () => "down";
  await send([reference]);
  await until(() => dead.includes(reference), "dead letter");
  assert.deepEqual(statuses(reference), ["down", "down", "down", "down"]); // The first delivery and three retries.
  assert.deepEqual(dead, [reference]);
  fault = () => null;
  assert.deepEqual(await jobs().pendingDispatches(scope), [reference]);
  assert.equal(await attempts("outage"), 0);
});

test("after the deadline a message is dead-lettered, and only a redrive dispatches the job", async () => {
  const [reference] = await jobs().pendingDispatches(scope);
  ahead = DEADLINE;
  await send([reference]);
  await until(() => dead.length === 2, "expired dead letter");
  assert.equal(statuses(reference!).at(-1), "expired");
  assert.deepEqual(await jobs().pendingDispatches(scope), []);
  assert.deepEqual(await jobs().expiredDispatches(scope), [{ jobId: "outage", reference }]);
  await jobs().redrive(scope, reference);
  const [fresh] = await jobs().pendingDispatches(scope);
  assert.notEqual(fresh, reference);
  await send([reference, fresh]);
  await until(() => statuses(fresh!).length === 1 && statuses(reference!).at(-1) === "not_pending", "redriven delivery");
  assert.deepEqual(statuses(fresh!), ["claimed"]);
  assert.equal(await attempts("outage"), 1);
});

test("a message that is not a reference is refused when sent, and dropped without retry if it is already queued", async () => {
  assert.equal(await send([{ tenant: org, job: "bulk-0" }]), 422);
  const { DISPATCH } = await workerd.getBindings("dispatch");
  const total = delivered.length;
  await DISPATCH.send({ job: "bulk-0" });
  await until(() => delivered.length > total, "malformed delivery");
  await sleep(300);
  assert.deepEqual(delivered.slice(total).map(entry => entry.status), ["refused"]);
  assert.equal(dead.length, 2);
});
