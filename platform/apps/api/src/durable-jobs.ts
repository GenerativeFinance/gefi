import type { DurableJobRow, MemoryStore, Repository } from "@gefi/db";
import { authorize, digest, Id, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { JobSpec, Measurements, type Capacity, type JobStage, type JobState } from "@gefi/schemas/domain/jobs";
import { RunManifest, type ResourceCeilings } from "@gefi/schemas/domain/manifests";
import type { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";

type JobSnapshot = Omit<JobState, "events">;
type JobEvent = JobState["events"][number];
type Limits = z.infer<typeof ResourceCeilings>;
export type JobExecution = {
  attemptId: string;
  workerSubject: string;
  fence: number;
};

export type JobServices = {
  resolveGrants: DomainGrants;
  // All instances for this tenant use the same provisioned capacity.
  capacity: Capacity;
  approveRun(state: MemoryStore, spec: Readonly<JobSpec>, principal: Principal): boolean;
  // Only a trusted supervisor can establish that expired execution has stopped.
  executionStopped(state: MemoryStore, spec: Readonly<JobSpec>, attemptId: string, execution: Readonly<JobExecution>): boolean;
  exposureReceiptIds(state: MemoryStore, spec: Readonly<JobSpec>): readonly string[];
  now?: () => number;
};

const nextStages: Partial<Record<JobStage, readonly JobStage[]>> = {
  preparing: ["training", "proving", "evaluating"],
  training: ["proving", "verifying", "evaluating"],
  proving: ["verifying"],
  verifying: ["evaluating"],
  evaluating: ["publishing"],
  publishing: ["completed"],
};
const terminal = (stage: JobStage) => stage === "completed" || stage === "failed" || stage === "canceled";
const exceedsManifest = (job: Limits, maximum: Limits) =>
  job.cpuSeconds > maximum.cpuSeconds || job.memoryBytes > maximum.memoryBytes
  || job.wallSeconds > maximum.wallSeconds || job.artifactBytes > maximum.artifactBytes
  || job.gpuCount > maximum.gpuCount || BigInt(job.spendingMicros) > BigInt(maximum.spendingMicros);

function cumulative(previous: Measurements, observed: Measurements): Measurements {
  for (const field of ["cpuSeconds", "peakMemoryBytes", "artifactBytes"] as const) {
    const value = observed[field];
    const existing = previous[field];
    if (value !== null && existing !== null && value < existing) throw new Error("measurements_cannot_decrease");
  }
  if (observed.costMicros !== null && previous.costMicros !== null
    && BigInt(observed.costMicros) < BigInt(previous.costMicros)) throw new Error("cost_cannot_decrease");
  return {
    cpuSeconds: observed.cpuSeconds ?? previous.cpuSeconds,
    peakMemoryBytes: observed.peakMemoryBytes ?? previous.peakMemoryBytes,
    artifactBytes: observed.artifactBytes ?? previous.artifactBytes,
    costMicros: observed.costMicros ?? previous.costMicros,
  };
}

function overBudget(measurements: Measurements, ceilings: Limits) {
  return (measurements.cpuSeconds ?? 0) > ceilings.cpuSeconds
    || (measurements.peakMemoryBytes ?? 0) > ceilings.memoryBytes
    || (measurements.artifactBytes ?? 0) > ceilings.artifactBytes
    || BigInt(measurements.costMicros ?? "0") > BigInt(ceilings.spendingMicros);
}

/** Internal owner coordinator. Every lease, event and capacity change shares a
 * PostgreSQL tenant transaction. A separate supervisor supplies process control. */
export function createDurableJobs(repository: Repository, verifiedPrincipal: VerifiedDomainPrincipal, services: JobServices) {
  if (repository.kind !== "postgres") throw new Error("job_storage_required");
  const { organizationId } = verifiedPrincipal;
  const { cpuSlots, memoryBytes, gpuCount } = services.capacity;
  if (![cpuSlots, memoryBytes, gpuCount].every(Number.isSafeInteger)
    || cpuSlots < 1 || memoryBytes < 1 || gpuCount < 0) throw new Error("invalid_worker_capacity");
  const transaction = createDomainAccess(repository, verifiedPrincipal, services.resolveGrants);
  const now = services.now ?? Date.now;
  const target = (state: MemoryStore, access: Admission, scope: Scope, id: string, permission: "jobs:write" | "jobs:work" | "jobs:recover") => {
    authorize(access, scope, permission);
    const row = state.durableJobs.find(candidate => candidate.id === scopedDomainId(scope.projectId, Id.parse(id)));
    if (!row) throw new Error("not_found");
    return { row, job: structuredClone(row.body as JobSnapshot) };
  };
  const exposures = (state: MemoryStore, job: JobSnapshot) => [
    ...new Set([...job.exposureReceiptIds, ...services.exposureReceiptIds(state, job.spec).map(id => Id.parse(id))]),
  ];
  const events = (state: MemoryStore, row: DurableJobRow) =>
    state.durableJobEvents.filter(event => event.jobId === row.id)
      .sort((left, right) => left.revision - right.revision);
  const result = (state: MemoryStore, row: DurableJobRow, job: JobSnapshot): JobState =>
    immutable({ ...job, exposureReceiptIds: exposures(state, job), events: events(state, row).map(row => row.event as JobEvent) });

  function commit(state: MemoryStore, row: DurableJobRow, job: JobSnapshot, at: number, reason: string | null = null, reservedAttemptId: string | null = null) {
    const last = events(state, row).at(-1);
    if (last && at < last.createdAt.getTime()) throw new Error("time_moved_backwards");
    const revision = row.revision + 1;
    const createdAt = new Date(at);
    const event: JobEvent = { stage: job.stage, at: createdAt.toISOString(), reason, attempt: job.attempt };
    job.exposureReceiptIds = exposures(state, job);
    row.body = job;
    row.revision = revision;
    state.durableJobEvents.push({
      id: `${row.id}:${revision}`, organizationId, jobId: row.id, revision, event,
      attemptId: reservedAttemptId, createdAt,
    });
    return result(state, row, job);
  }

  function lease(row: DurableJobRow, job: JobSnapshot, principal: Principal, fence: number, time: number) {
    if (terminal(job.stage) || row.workerSubject !== principal.subject || job.fence !== fence || !job.leaseUntil || time >= Date.parse(job.leaseUntil)) {
      throw new Error("stale_worker_lease");
    }
  }

  function requireReceipt(state: MemoryStore, row: DurableJobRow, job: JobSnapshot, receiptId?: string) {
    const receipt = receiptId && state.runOutputs.find(candidate =>
      candidate.id === scopedDomainId(job.spec.scope.projectId, Id.parse(receiptId)));
    if (!receipt || receipt.manifestId !== job.spec.manifestId || receipt.runId !== job.spec.runId ||
      receipt.attemptId !== row.currentAttemptId) throw new Error("output_not_committed");
    return receipt;
  }

  function confirmStopped(state: MemoryStore, row: DurableJobRow, job: JobSnapshot) {
    const attempt = state.runAttempts.find(candidate => candidate.id === row.currentAttemptId);
    if (!attempt || !row.workerSubject) throw new Error("worker_stop_unconfirmed");
    // A resource failure fences the worker while still retaining its reservation.
    const fence = job.stage === "failed" ? job.fence - 1 : job.fence;
    const attemptId = attempt.id.slice(job.spec.scope.projectId.length + 1);
    if (services.executionStopped(state, job.spec, attemptId, { attemptId, workerSubject: row.workerSubject, fence }) !== true) {
      throw new Error("worker_stop_unconfirmed");
    }
  }

  return {
    async admit(input: unknown) {
      const spec = immutable(JobSpec.parse(input));
      const specDigest = await digest("job-spec", spec);
      return transaction(async (state, access, principal) => {
        authorize(access, spec.scope, "jobs:write");
        const previous = state.durableJobs.find(row => row.projectId === spec.scope.projectId && row.idempotencyKey === spec.idempotencyKey);
        if (previous) {
          const job = previous.body as JobSnapshot;
          if (job.specDigest !== specDigest) throw new Error("idempotency_conflict");
          return result(state, previous, job);
        }
        const manifestRow = state.runManifests.find(row => row.projectId === spec.scope.projectId && row.id === spec.manifestId);
        const root = state.runAttempts.find(attempt => attempt.projectId === spec.scope.projectId
          && attempt.manifestId === spec.manifestId && attempt.runId === spec.runId && attempt.parentAttemptId === null);
        if (!manifestRow || !root) throw new Error("not_found");
        if (spec.inputBytes > spec.maxInputBytes || spec.cpuSlots > cpuSlots
          || spec.ceilings.memoryBytes > memoryBytes || spec.ceilings.gpuCount > gpuCount
          || exceedsManifest(spec.ceilings, RunManifest.parse(manifestRow.manifest).body.ceilings)) {
          throw new Error("capacity_or_input_limit");
        }
        if (services.approveRun(state, spec, principal) !== true) throw new Error("job_policy_unavailable");
        const id = scopedDomainId(spec.scope.projectId, spec.id);
        if (state.durableJobs.some(row => row.id === id)) throw new Error("job_exists");
        const timestamp = now();
        const job: JobSnapshot = {
          spec, specDigest, stage: "queued", attempt: 0, fence: 0, leaseUntil: null, startedAt: null,
          measurements: { cpuSeconds: null, peakMemoryBytes: null, artifactBytes: null, costMicros: null },
          exposureReceiptIds: [],
        };
        const row: DurableJobRow = {
          id, organizationId, projectId: spec.scope.projectId, manifestId: spec.manifestId,
          idempotencyKey: spec.idempotencyKey, revision: -1, body: job, currentAttemptId: null,
          workerSubject: null, completedReceiptId: null, createdAt: new Date(timestamp),
        };
        state.durableJobs.push(row);
        return commit(state, row, job, timestamp);
      }, spec.scope.projectId);
    },
    get(scope: Scope, id: string) {
      return transaction(async (state, access) => {
        const { row, job } = target(state, access, scope, id, "jobs:write");
        return result(state, row, job);
      }, scope.projectId);
    },
    reserve(scope: Scope, id: string, attemptId: string) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        const spec = job.spec;
        if (job.stage !== "queued" || job.attempt >= spec.maxAttempts) throw new Error("job_not_reservable");
        const until = Date.parse(job.startedAt ?? new Date(time).toISOString()) + spec.ceilings.wallSeconds * 1000;
        if (time >= until) {
          job.stage = "failed";
          return commit(state, row, job, time, "wall_limit_exceeded");
        }
        if (services.approveRun(state, spec, principal) !== true) throw new Error("job_policy_unavailable");
        const attemptKey = scopedDomainId(scope.projectId, Id.parse(attemptId));
        const attempt = state.runAttempts.find(candidate => candidate.id === attemptKey);
        if (!attempt || attempt.manifestId !== spec.manifestId || attempt.runId !== spec.runId
          || attempt.parentAttemptId !== row.currentAttemptId
          || state.durableJobEvents.some(event => event.attemptId === attemptKey)) {
          throw new Error("job_attempt_mismatch");
        }
        const reserved = state.durableJobs.map(row => row.body as JobSnapshot).filter(job => job.leaseUntil !== null);
        if (reserved.reduce((sum, job) => sum + job.spec.cpuSlots, spec.cpuSlots) > cpuSlots
          || reserved.reduce((sum, job) => sum + job.spec.ceilings.memoryBytes, spec.ceilings.memoryBytes) > memoryBytes
          || reserved.reduce((sum, job) => sum + job.spec.ceilings.gpuCount, spec.ceilings.gpuCount) > gpuCount) {
          throw new Error("capacity_reserved");
        }
        job.attempt++;
        job.fence++;
        job.stage = "preparing";
        job.startedAt ??= new Date(time).toISOString();
        job.leaseUntil = new Date(Math.min(until, time + spec.leaseSeconds * 1000)).toISOString();
        row.currentAttemptId = attemptKey;
        row.workerSubject = principal.subject;
        const view = commit(state, row, job, time, null, attemptKey);
        // Preserve which subject and fence held this attempt; recovery later clears both from the job row.
        state.jobAttemptBindings.push({
          id: attemptKey, organizationId, projectId: scope.projectId, jobId: row.id, attempt: job.attempt,
          workerSubject: principal.subject, fence: job.fence, revision: row.revision, createdAt: new Date(time),
        });
        return view;
      }, scope.projectId);
    },
    heartbeat(scope: Scope, id: string, fence: number) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        lease(row, job, principal, fence, time);
        if (job.stage === "cancel_requested") throw new Error("cancellation_requested");
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        const limit = Date.parse(job.startedAt!) + job.spec.ceilings.wallSeconds * 1000;
        const renewed = new Date(Math.min(limit, time + job.spec.leaseSeconds * 1000)).toISOString();
        if (Date.parse(renewed) <= Date.parse(job.leaseUntil!)) return result(state, row, job);
        job.leaseUntil = renewed;
        return commit(state, row, job, time, "lease_renewed");
      }, scope.projectId);
    },
    activeReceipt(scope: Scope, id: string, fence: number, receiptId: string) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        lease(row, job, principal, fence, now());
        if (job.stage === "cancel_requested") throw new Error("cancellation_requested");
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        requireReceipt(state, row, job, receiptId);
        return true;
      }, scope.projectId);
    },
    advance(scope: Scope, id: string, fence: number, stage: JobStage, receiptId?: string) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        lease(row, job, principal, fence, time);
        if (!nextStages[job.stage]?.includes(stage)) throw new Error("invalid_job_transition");
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        if (stage === "completed") {
          const receipt = requireReceipt(state, row, job, receiptId);
          confirmStopped(state, row, job);
          row.completedReceiptId = receipt.id;
          row.workerSubject = null;
          job.leaseUntil = null;
        }
        job.stage = stage;
        return commit(state, row, job, time);
      }, scope.projectId);
    },
    measure(scope: Scope, id: string, fence: number, value: unknown) {
      const observed = Measurements.parse(value);
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        lease(row, job, principal, fence, time);
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        job.measurements = cumulative(job.measurements, observed);
        if (overBudget(job.measurements, job.spec.ceilings)) {
          job.stage = "failed";
          job.fence++;
          // Retain the reservation until the supervisor confirms execution stopped.
          return commit(state, row, job, time, "resource_limit_exceeded");
        }
        return commit(state, row, job, time, "measurements_recorded");
      }, scope.projectId);
    },
    cancel(scope: Scope, id: string) {
      return transaction(async (state, access) => {
        const { row, job } = target(state, access, scope, id, "jobs:write");
        if (terminal(job.stage) || job.stage === "cancel_requested") return result(state, row, job);
        job.stage = job.leaseUntil === null ? "canceled" : "cancel_requested";
        return commit(state, row, job, now());
      }, scope.projectId);
    },
    acknowledgeCancel(scope: Scope, id: string, fence: number) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        lease(row, job, principal, fence, time);
        if (job.stage !== "cancel_requested") throw new Error("cancellation_not_requested");
        confirmStopped(state, row, job);
        job.stage = "canceled";
        row.workerSubject = null;
        job.leaseUntil = null;
        job.fence++;
        return commit(state, row, job, time);
      }, scope.projectId);
    },
    recover(scope: Scope, id: string) {
      return transaction(async (state, access) => {
        const { row, job } = target(state, access, scope, id, "jobs:recover");
        const time = now();
        if (!job.leaseUntil || time < Date.parse(job.leaseUntil)) throw new Error("lease_not_expired");
        confirmStopped(state, row, job);
        const wallExhausted = time >= Date.parse(job.startedAt!) + job.spec.ceilings.wallSeconds * 1000;
        if (job.stage === "cancel_requested") job.stage = "canceled";
        else if (job.stage === "failed" || wallExhausted || job.attempt >= job.spec.maxAttempts) job.stage = "failed";
        else job.stage = "queued";
        row.workerSubject = null;
        job.leaseUntil = null;
        job.fence++;
        return commit(state, row, job, time, "lease_expired");
      }, scope.projectId);
    },
  };
}
