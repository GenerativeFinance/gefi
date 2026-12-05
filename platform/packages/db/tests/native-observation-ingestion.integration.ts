/**
 * #84: real native supervisor observations through measurements.normalize into the #417 durable ingestion route.
 *
 * The raw ring snapshots come from an actual Supervisor run (services/zk-verifier/tests/linux_observation_sequence.rs):
 * 64-entry ring eviction, a SIGKILLed native worker and its replacement, and shutdown. They are normalized by the
 * unchanged Python normalizer for the exact attempt tuple reserved here, then recorded through createJobObservations
 * on PostgreSQL with duplicate, reverse-order and late delivery. Recording grants no stop authority.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { createDurableJobs, type JobServices } from "../../../apps/api/src/durable-jobs.js";
import { createJobObservations, observationId, type JobObservation } from "../../../apps/api/src/job-observations.js";
import { createRunManifestRepository, type RunManifestServices } from "../../../apps/api/src/run-manifests.js";
import { postgresRepository } from "../src/repository.js";

const url = process.env.TEST_NATIVE_OBSERVATION_DATABASE_URL;
const snapshotsPath = process.env.TEST_NATIVE_OBSERVATION_SNAPSHOTS;
const python = process.env.TEST_NATIVE_OBSERVATION_PYTHON ?? "python3";
const conformance = fileURLToPath(new URL("../../../services/zk-verifier/job-conformance/", import.meta.url));
const org = "11111111-1111-4111-8111-111111111111";
const user = "33333333-3333-4333-8333-333333333333";
const subject = "github|1072";
const scope = { tenantId: org, projectId: "portfolio" };
const bytes = Buffer.from(JSON.stringify({ value: "observed" }));
const artifact = { id: "fixture-result", mediaType: "application/json", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
const baseBody = {
  schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "runway", modelVersionId: "v1",
  sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64),
  engine: artifact, datasets: [], transforms: [], numericalSemanticsId: "exact-cash", parameters: { horizon: 1 },
  policies: ["d".repeat(64)],
  ceilings: { cpuSeconds: 1, memoryBytes: 1048576, wallSeconds: 3, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" },
  requestedAssurance: "none",
};
const runServices: RunManifestServices = {
  resolveGrants: () => ({ projectIds: [scope.projectId], permissions: ["runs:read", "runs:write"] }),
  checkBindings: () => true,
  readPermittedArtifact: async () => Uint8Array.from(bytes),
};
const grants = (permissions: string[]) => () => ({ projectIds: [scope.projectId], permissions });

type Snapshots = { snapshots: { afterFirstProof: unknown[]; afterEviction: unknown[]; afterShutdown: unknown[] }; window: Record<string, unknown>; firstWorkerPid: number };
type Execution = { tenant_id: string; project_id: string; job_id: string; attempt_id: string; worker_subject: string; fence: number };

/** measurements.normalize for one execution, merging earlier ring snapshots by producer sequence. */
function normalize(execution: Execution, final: unknown[], earlier: unknown[][]): JobObservation[] {
  const script = `import json,sys
sys.path.insert(0,sys.argv[1])
from measurements import normalize
x=json.load(sys.stdin)
s,b,d='e'*40,'f'*64,'0'*64
print(json.dumps(normalize({'sourceRevision':s,'normalBinarySha256':b,'genuineWorkFixtureBinarySha256':'1'*64,'driverSha256':d,
 'executions':[{'execution':x['execution'],'sourceRevision':s,'nativeBinarySha256':b,'driverSha256':d,
 'earlierObservationSnapshots':x['earlier'],'outcome':{'execution':x['execution'],'observations':x['final']}}]})))`;
  return JSON.parse(execFileSync(python, ["-I", "-c", script, conformance], { input: JSON.stringify({ execution, final, earlier }), encoding: "utf8" }));
}

describe.skipIf(!url || !snapshotsPath)("real native supervisor observations through durable ingestion", () => {
  let admin: ReturnType<typeof postgres>;
  let repo: ReturnType<typeof postgresRepository>;
  let raw: Snapshots;
  const results: Record<string, unknown> = {};

  beforeAll(async () => {
    if (new URL(url!).hostname !== "127.0.0.1" || !new URL(url!).pathname.endsWith("_test")) throw new Error("isolated loopback *_test database required");
    raw = JSON.parse(readFileSync(snapshotsPath!, "utf8"));
    admin = postgres(url!, { onnotice: () => undefined });
    repo = postgresRepository(url!);
    await admin.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin`insert into organizations (id, name, slug) values (${org}, 'Owner', 'owner')`;
    await admin`insert into users (id, email, display_name, identity_subject) values (${user}, 'owner@example.test', 'Owner', ${subject})`;
    await admin`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
  }, 60_000);
  afterAll(async () => {
    if (process.env.TEST_NATIVE_OBSERVATION_EVIDENCE) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(process.env.TEST_NATIVE_OBSERVATION_EVIDENCE, JSON.stringify(results, null, 2) + "\n");
    }
    await repo?.close(); await admin?.end();
  });

  it("attributes evicted, duplicated, reversed and late real records to the original attempt, worker and fence", async () => {
    const { afterFirstProof, afterEviction, afterShutdown } = raw.snapshots;
    expect(raw.window).toMatchObject({ capacity: 64 });
    expect(Number(raw.window.evicted)).toBeGreaterThan(0);
    let clock = Date.now();
    let stopped = false;
    const services: JobServices = {
      resolveGrants: grants(["jobs:write", "jobs:work", "jobs:recover", "jobs:read"]),
      capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
      approveRun: () => true, executionStopped: () => stopped, exposureReceiptIds: () => [], now: () => clock,
    };
    const run = createRunManifestRepository(repo, { subject, organizationId: org }, runServices);
    const jobs = createDurableJobs(repo, { subject, organizationId: org }, services);
    const recorder = createJobObservations(repo, { subject, organizationId: org }, grants(["jobs:recover", "jobs:read"]));
    const manifest = await buildManifest(baseBody);
    await run.admit(manifest);
    const first = await run.attempt({ id: "attempt-1", runId: "native-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt: "2026-12-05T00:00:00Z" });
    const spec = { schemaVersion: "gefi.domain.v1", id: "native-job", idempotencyKey: "native-key", scope, runId: first.runId,
      manifestId: manifest.manifestId, ceilings: baseBody.ceilings, inputBytes: 2, maxInputBytes: 16, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 0.5 };
    await jobs.admit(spec);
    const reserved = await jobs.reserve(scope, spec.id, first.id);
    const original: Execution = { tenant_id: org, project_id: scope.projectId, job_id: spec.id, attempt_id: first.id, worker_subject: subject, fence: reserved.fence };

    // Delivery 1: the first snapshot. Delivery 2: the post-eviction snapshot merged with it, in reverse order, twice.
    const early = normalize(original, afterFirstProof, []);
    const evicted = normalize(original, afterEviction, [afterFirstProof]);
    expect(await recorder.record(scope, spec.id, { observations: early })).toMatchObject({ accepted: early.map(r => r.observationId), duplicates: [] });
    const second = await recorder.record(scope, spec.id, { observations: [...evicted].reverse() });
    expect(second.duplicates.sort()).toEqual(early.map(r => r.observationId).sort());
    expect(second.accepted).toHaveLength(evicted.length - early.length);
    expect(await recorder.record(scope, spec.id, { observations: evicted })).toMatchObject({ accepted: [] });

    // The former position-derived sequence would give the post-eviction snapshot's records the ids of different,
    // already stored records: the route refuses them rather than misattributing.
    const byProducer = new Map(evicted.map(r => [r.observationSequence, r]));
    const legacy = (afterEviction as { observationSequence: number }[]).map((rawRecord, position) => {
      const record = { ...byProducer.get(rawRecord.observationSequence)!, observationSequence: position };
      return { ...record, observationId: observationId(record) };
    });
    // Positions 0 and 1 of the evicted snapshot hold producer records 8 and 9 but receive the ids of records 0 and 1.
    const collided = legacy.filter(r => early.some(e => e.observationId === r.observationId));
    expect(collided.map(r => r.observationSequence)).toEqual(early.map(r => r.observationSequence));
    expect(collided.map(r => r.event)).not.toEqual(early.map(r => r.event));
    await expect(recorder.record(scope, spec.id, { observations: collided })).rejects.toThrow("conflicting_duplicate_observation");

    // The final snapshot, taken after the supervisor terminated. Everything up to the killed worker's reaped,
    // signal-9 exit is delivered before recovery: stored evidence of reaping still grants no stop authority.
    const late = normalize(original, afterShutdown, [afterFirstProof, afterEviction]);
    const shutdown = late.filter(r => r.event === "supervisor_shutdown");
    expect(shutdown).toHaveLength(1);
    const killedExit = late.find(r => r.pid === raw.firstWorkerPid && r.reaped === true);
    expect(killedExit).toMatchObject({ reaped: true, cleanupComplete: true });
    const beforeShutdown = late.filter(r => r.observationSequence < shutdown[0].observationSequence);
    const third = await recorder.record(scope, spec.id, { observations: beforeShutdown });
    expect(third.accepted).toContain(killedExit!.observationId);
    clock += 1000;
    await expect(jobs.recover(scope, spec.id)).rejects.toThrow("worker_stop_unconfirmed");
    stopped = true;
    await jobs.recover(scope, spec.id);
    const retry = await run.attempt({ id: "attempt-2", runId: "native-run", manifestId: manifest.manifestId, parentAttemptId: first.id, createdAt: "2026-12-05T00:00:01Z" });
    const retried = await jobs.reserve(scope, spec.id, retry.id);
    expect(retried.fence).toBeGreaterThan(reserved.fence);

    // Late delivery: the shutdown record arrives after process termination, recovery and a new reservation,
    // then the whole final snapshot is replayed again.
    const fourth = await recorder.record(scope, spec.id, { observations: shutdown });
    expect(fourth).toMatchObject({ accepted: [shutdown[0].observationId], duplicates: [] });
    expect(await recorder.record(scope, spec.id, { observations: [...late].reverse() })).toMatchObject({ accepted: [] });

    const view = await recorder.list(scope, spec.id);
    const [attempt1, attempt2] = view.attempts;
    expect([attempt1.attemptId, attempt1.workerSubject, attempt1.fence]).toEqual([first.id, subject, reserved.fence]);
    expect([attempt2.attemptId, attempt2.fence, attempt2.observations.length]).toEqual([retry.id, retried.fence, 0]);
    const sequences = attempt1.observations.map(r => r.observationSequence);
    expect(sequences).toEqual([...new Set(late.map(r => r.observationSequence))].sort((a, b) => a - b));
    expect(attempt1.observations.every(r => r.execution.attempt_id === first.id && r.execution.fence === reserved.fence)).toBe(true);
    for (const record of attempt1.observations) expect(observationId(record)).toBe(record.observationId);
    // Measurements and stop are separate facts: summaries carry maxima only, per-attempt CPU/cost/GPU stay null.
    expect(attempt1.summary).toMatchObject({ perAttemptCpuSeconds: null, costMicros: null, gpuUsage: null });
    expect(view.authority).toBe("evidence_only_no_acceptance_or_executionStopped_authority");

    results.window = raw.window;
    results.snapshotSizes = { afterFirstProof: afterFirstProof.length, afterEviction: afterEviction.length, afterShutdown: afterShutdown.length };
    results.deliveries = { first: early.length, secondAccepted: second.accepted.length, secondDuplicates: second.duplicates.length,
      finalBeforeRecoveryAccepted: third.accepted.length, finalBeforeRecoveryDuplicates: third.duplicates.length,
      lateShutdownAccepted: fourth.accepted.length };
    results.legacyCollisionsRefused = collided.length;
    results.storedForOriginalAttempt = { attemptId: first.id, fence: reserved.fence, workerSubject: subject, records: attempt1.observations.length,
      sequences: { first: sequences[0], last: sequences.at(-1), lostBetweenSnapshots: (sequences.at(-1)! + 1) - sequences.length } };
    results.retryAttempt = { attemptId: retry.id, fence: retried.fence, records: 0 };
    results.killedWorkerExit = { pid: killedExit!.pid, observationSequence: killedExit!.observationSequence, reaped: killedExit!.reaped,
      cleanupComplete: killedExit!.cleanupComplete, storedBeforeRecovery: true, recoveryWithoutStopCallback: "refused_worker_stop_unconfirmed" };
    results.lateShutdown = { observationSequence: shutdown[0].observationSequence, reaped: shutdown[0].reaped, deliveredAfterRecovery: true };
    results.summary = attempt1.summary;
  }, 60_000);
});
