import { createHash } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { DurableJobRow, MemoryStore, Repository } from "@gefi/db";
import { authorize, canonical, Digest, digest, Id, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { JobSpec, Measurements, type Capacity, type JobStage, type JobState } from "@gefi/schemas/domain/jobs";
import { Attempt, RunManifest, type ResourceCeilings } from "@gefi/schemas/domain/manifests";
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
  /** How long a queued event may be sent and claimed. After this only `redrive` can dispatch the job. */
  dispatchDeadlineMs?: number;
  /** Names the attempt a recovered job continues with. Without it somebody else has to record that attempt first. */
  retryAttemptId?(spec: Readonly<JobSpec>, attempt: number): string;
  /** A project's queued jobs beyond this number are refused. */
  maxWaitingJobs?: number;
};

const DISPATCH_DEADLINE_MS = 15 * 60_000;
/** What a queue consumer does with one message. `ack: false` asks the queue to deliver it again. */
export type Delivery = { ack: boolean; status: "claimed" | "not_pending" | "expired" | "refused" | "busy" | "unavailable"; job?: JobState };

/** The same for every matching retry of a submission, whatever the job has done since. */
export const jobReceipt = (job: JobState) => immutable({
  jobId: job.spec.id, scope: job.spec.scope, specDigest: job.specDigest, admittedAt: job.events[0]!.at,
});

export const waitingJobs = (state: MemoryStore, projectId: string) =>
  state.durableJobs.filter(row => row.projectId === projectId && (row.body as JobSnapshot).stage === "queued").length;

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

/** The worker still owns this attempt. Every command and every publication checks it inside its own transaction. */
export function requireLease(row: DurableJobRow, principal: Pick<Principal, "subject">, fence: number, time: number) {
  const job = row.body as JobSnapshot;
  if (terminal(job.stage) || row.workerSubject !== principal.subject || job.fence !== fence || !job.leaseUntil || time >= Date.parse(job.leaseUntil)) {
    throw new Error("stale_worker_lease");
  }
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
  const deadline = services.dispatchDeadlineMs ?? DISPATCH_DEADLINE_MS;
  if (!Number.isSafeInteger(deadline) || deadline < 1) throw new Error("invalid_dispatch_deadline");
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

  /** The outbox is the event log: a queued job's last event commits with the job and stays pending until a worker
   * claims it, so nothing has to be marked as sent. The queue carries only this digest of the event. */
  function pendingDispatch(state: MemoryStore, row: DurableJobRow) {
    if ((row.body as JobSnapshot).stage !== "queued") return null;
    const event = events(state, row).at(-1)!;
    const reference = createHash("sha256").update(canonical(["job-dispatch", organizationId, event.id])).digest("hex");
    return { reference, expired: now() >= event.createdAt.getTime() + deadline };
  }
  const dispatched = (state: MemoryStore, reference: string) =>
    state.durableJobs.find(row => pendingDispatch(state, row)?.reference === reference);

  function recordRetry(state: MemoryStore, row: DurableJobRow, job: JobSnapshot) {
    const createdAt = new Date(now());
    const attempt = Attempt.parse({ id: services.retryAttemptId!(job.spec, job.attempt + 1), runId: job.spec.runId, manifestId: row.manifestId,
      parentAttemptId: row.currentAttemptId!.slice(row.projectId.length + 1), createdAt: createdAt.toISOString() });
    const stored = { id: scopedDomainId(row.projectId, attempt.id), organizationId, projectId: row.projectId, attempt, manifestId: row.manifestId,
      runId: attempt.runId, parentAttemptId: row.currentAttemptId, createdAt };
    if (state.runAttempts.some(candidate => candidate.id === stored.id)) throw new Error("job_attempt_mismatch");
    state.runAttempts.push(stored);
    return stored;
  }

  function reserveIn(state: MemoryStore, principal: Principal, scope: Scope, row: DurableJobRow, job: JobSnapshot, attemptId: string) {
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
        if (waitingJobs(state, spec.scope.projectId) >= (services.maxWaitingJobs ?? Infinity)) throw new Error("too_many_waiting_jobs");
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
        return reserveIn(state, principal, scope, row, job, attemptId);
      }, scope.projectId);
    },
    /** References to send now. Sending one twice, or again after a crash, is safe. */
    pendingDispatches(scope: Scope) {
      return transaction(async (state, access) => {
        authorize(access, scope, "jobs:work");
        return state.durableJobs.filter(row => row.projectId === scope.projectId)
          .map(row => pendingDispatch(state, row)).filter(event => event && !event.expired).map(event => event!.reference);
      }, scope.projectId);
    },
    /** Jobs waiting for a redrive. Read from the record, because a dead-letter queue forgets its messages. */
    expiredDispatches(scope: Scope) {
      return transaction(async (state, access) => {
        authorize(access, scope, "jobs:recover");
        return state.durableJobs.filter(row => row.projectId === scope.projectId).flatMap(row => {
          const event = pendingDispatch(state, row);
          return event?.expired ? [{ jobId: (row.body as JobSnapshot).spec.id, reference: event.reference }] : [];
        });
      }, scope.projectId);
    },
    /** Claims the job behind one queue message, checking rights, policy, attempt and capacity in one transaction. */
    async deliver(input: unknown): Promise<Delivery> {
      const parsed = Digest.safeParse(input);
      if (!parsed.success) return { ack: true, status: "refused" };
      const reference = parsed.data;
      try {
        return await transaction(async (state, access, principal): Promise<Delivery> => {
          const row = dispatched(state, reference);
          // Already claimed, canceled, replaced by a newer event, or never issued. The caller cannot tell which.
          if (!row) return { ack: true, status: "not_pending" };
          const job = structuredClone(row.body as JobSnapshot);
          authorize(access, job.spec.scope, "jobs:work");
          if (pendingDispatch(state, row)!.expired) return { ack: true, status: "expired" };
          const recorded = state.runAttempts.filter(candidate => candidate.projectId === row.projectId
            && candidate.runId === job.spec.runId && candidate.manifestId === row.manifestId && candidate.parentAttemptId === row.currentAttemptId)
            .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || (left.id < right.id ? -1 : 1))[0];
          // Recorded in the transaction that claims it, so a crash leaves neither.
          const attempt = recorded ?? (row.currentAttemptId && services.retryAttemptId ? recordRetry(state, row, job) : undefined);
          if (!attempt) return { ack: false, status: "unavailable" };
          const view = reserveIn(state, principal, job.spec.scope, row, job, attempt.id.slice(row.projectId.length + 1));
          return view.stage === "preparing" ? { ack: true, status: "claimed", job: view } : { ack: true, status: "not_pending" };
        }, state => dispatched(state, reference)?.projectId);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "";
        if (reason === "capacity_reserved") return { ack: false, status: "busy" };
        if (reason === "not_found" || reason === "job_policy_unavailable") return { ack: true, status: "refused" };
        return { ack: false, status: "unavailable" };
      }
    },
    /** Authorised second chance for an expired dispatch: fresh rights, policy and budget, and a new event to send. */
    redrive(scope: Scope, input: unknown) {
      const reference = Digest.parse(input);
      return transaction(async (state, access, principal) => {
        authorize(access, scope, "jobs:recover");
        const row = state.durableJobs.find(row => row.projectId === scope.projectId && pendingDispatch(state, row)?.reference === reference);
        if (!row) throw new Error("not_found");
        if (!pendingDispatch(state, row)!.expired) throw new Error("dispatch_not_expired");
        const time = now();
        const job = structuredClone(row.body as JobSnapshot);
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        if (job.attempt >= job.spec.maxAttempts || overBudget(job.measurements, job.spec.ceilings)
          || (job.startedAt && time >= Date.parse(job.startedAt) + job.spec.ceilings.wallSeconds * 1000)) throw new Error("job_budget_exhausted");
        const view = commit(state, row, job, time, "dispatch_redriven");
        appendAuditEvent(state, { organizationId, actorId: principal.userId, kind: "job.dispatch_redriven", subjectType: "job",
          subjectId: row.id, payload: { revision: row.revision, attempt: job.attempt }, createdAt: new Date(time) });
        return view;
      }, scope.projectId);
    },
    heartbeat(scope: Scope, id: string, fence: number) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        requireLease(row, principal, fence, time);
        if (job.stage === "cancel_requested") throw new Error("cancellation_requested");
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        const limit = Date.parse(job.startedAt!) + job.spec.ceilings.wallSeconds * 1000;
        const renewed = new Date(Math.min(limit, time + job.spec.leaseSeconds * 1000)).toISOString();
        if (Date.parse(renewed) <= Date.parse(job.leaseUntil!)) return result(state, row, job);
        job.leaseUntil = renewed;
        return commit(state, row, job, time, "lease_renewed");
      }, scope.projectId);
    },
    /** What the worker has to run: the attempt it holds and the manifest that pins the calculation and its input. */
    assignment(scope: Scope, id: string, fence: number) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        requireLease(row, principal, fence, now());
        if (job.stage === "cancel_requested") throw new Error("cancellation_requested");
        if (services.approveRun(state, job.spec, principal) !== true) throw new Error("job_policy_unavailable");
        const manifest = RunManifest.parse(state.runManifests.find(candidate => candidate.id === row.manifestId)!.manifest);
        return immutable({ spec: job.spec, attemptId: row.currentAttemptId!.slice(scope.projectId.length + 1), leaseUntil: job.leaseUntil!,
          deadline: new Date(Date.parse(job.startedAt!) + job.spec.ceilings.wallSeconds * 1000).toISOString(), measurements: job.measurements, manifest });
      }, scope.projectId);
    },
    /** The supervisor of `workerSubject` states that an attempt's execution has ended. Repeating it changes nothing. */
    confirmStop(scope: Scope, id: string, attemptId: string, workerSubject: string) {
      return transaction(async (state, access, principal) => {
        const { row } = target(state, access, scope, id, "jobs:recover");
        const key = scopedDomainId(scope.projectId, Id.parse(attemptId));
        const binding = state.jobAttemptBindings.find(candidate => candidate.id === key && candidate.jobId === row.id);
        // A worker never confirms its own stop, and a supervisor speaks only for the worker it runs.
        if (!binding || binding.workerSubject !== workerSubject || principal.subject === workerSubject) throw new Error("not_found");
        const execution = { attemptId, workerSubject, fence: binding.fence };
        if (services.executionStopped(state, (row.body as JobSnapshot).spec, attemptId, execution) !== true) {
          appendAuditEvent(state, { organizationId, actorId: principal.userId, kind: "job.execution_stopped", subjectType: "job_attempt",
            subjectId: key, payload: { fence: binding.fence, attempt: binding.attempt }, createdAt: new Date(now()) });
        }
        return { attemptId, stopped: true as const };
      }, scope.projectId);
    },
    /** Attempts of one worker whose lease has run out while they still hold capacity. */
    expiredLeases(scope: Scope, workerSubject: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "jobs:recover");
        return state.durableJobs.filter(row => {
          const { leaseUntil } = row.body as JobSnapshot;
          return row.projectId === scope.projectId && row.workerSubject === workerSubject && leaseUntil !== null && now() >= Date.parse(leaseUntil);
        }).map(row => ({ jobId: (row.body as JobSnapshot).spec.id, attemptId: row.currentAttemptId!.slice(scope.projectId.length + 1),
          claimedAt: state.jobAttemptBindings.find(binding => binding.id === row.currentAttemptId)!.createdAt.toISOString() }));
      }, scope.projectId);
    },
    activeReceipt(scope: Scope, id: string, fence: number, receiptId: string) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        requireLease(row, principal, fence, now());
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
        requireLease(row, principal, fence, time);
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
        requireLease(row, principal, fence, time);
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
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:write");
        if (terminal(job.stage) || job.stage === "cancel_requested") return result(state, row, job);
        job.stage = job.leaseUntil === null ? "canceled" : "cancel_requested";
        const time = now();
        const view = commit(state, row, job, time);
        appendAuditEvent(state, { organizationId, actorId: principal.userId, kind: "job.cancel_requested", subjectType: "job",
          subjectId: row.id, payload: { revision: row.revision, attempt: job.attempt, stage: job.stage }, createdAt: new Date(time) });
        return view;
      }, scope.projectId);
    },
    acknowledgeCancel(scope: Scope, id: string, fence: number) {
      return transaction(async (state, access, principal) => {
        const { row, job } = target(state, access, scope, id, "jobs:work");
        const time = now();
        requireLease(row, principal, fence, time);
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
