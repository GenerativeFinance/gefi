import { createHash } from "node:crypto";
import type { JobObservationRow, MemoryStore, Repository } from "@gefi/db";
import { authorize, canonical, digest, Id, type Scope } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";

/**
 * Evidence-only storage for trusted-host supervisor lifecycle observations (#84).
 *
 * The record shape is the one `platform/services/zk-verifier/job-conformance/measurements.py`
 * normalizes. Nothing here reads or writes job state, leases, fences, capacity, exposure,
 * completion or acceptance: this module has no access to JobServices.
 */
export const OBSERVATION_AUTHORITY = "evidence_only_no_acceptance_or_executionStopped_authority";

const hex64 = z.string().regex(/^[a-f0-9]{64}$/);
const measured = z.number().finite().nonnegative().nullable();
// Printable ASCII only, so the observation locator has one canonical byte encoding in Python and TypeScript.
const ascii = (max: number) => z.string().regex(new RegExp(`^[\\x21-\\x7e]{1,${max}}$`));

export const JobObservation = z.object({
  execution: z.object({
    tenant_id: z.uuid(), project_id: Id, job_id: Id, attempt_id: Id, worker_subject: ascii(128),
    fence: z.number().int().positive().safe(),
  }).strict(),
  sourceRevision: z.string().regex(/^[a-f0-9]{40}$/),
  executionIdentitySource: z.literal("trusted_host_invocation"),
  earlyRejection: ascii(128).nullable(),
  nativeBinarySha256: hex64,
  driverSha256: hex64,
  observationSequence: z.number().int().nonnegative().safe(),
  event: z.enum(["worker_ready", "native_operation_observed", "supervisor_shutdown"]),
  pid: z.number().int().positive().safe(),
  keyContextId: ascii(256),
  nativeOperationId: z.union([z.number().int().nonnegative().safe(), ascii(128)]).nullable(),
  configuredPerProcessAddressSpaceBytes: z.number().finite().nonnegative(),
  observedProcessPeakRssBytes: measured,
  wait4ResidentLifetimePeakRssBytes: measured,
  residentLifetimeUserCpuSeconds: measured,
  residentLifetimeSystemCpuSeconds: measured,
  nativeOperationWallSeconds: measured,
  reaped: z.boolean().nullable(),
  cleanupComplete: z.boolean().nullable(),
  // No producer measures these per attempt. They stay explicitly unavailable, never zero.
  perAttemptCpuSeconds: z.null(),
  costMicros: z.null(),
  gpuUsage: z.null(),
  scope: z.string().min(1).max(512),
  observationId: hex64,
}).strict();
export type JobObservation = z.infer<typeof JobObservation>;
export const JobObservationBatch = z.object({ observations: z.array(JobObservation).min(1).max(256) }).strict();

/** sha256 of the sorted, compact ASCII JSON locator, byte-identical to measurements.py. */
export function observationId(record: Pick<JobObservation, "execution" | "sourceRevision" | "nativeBinarySha256" | "driverSha256" | "observationSequence">) {
  const { execution, sourceRevision, nativeBinarySha256, driverSha256, observationSequence } = record;
  return createHash("sha256")
    .update(canonical({ driverSha256, execution, nativeBinarySha256, observationSequence, sourceRevision }), "utf8")
    .digest("hex");
}

const sourceKey = (row: { sourceRevision: string; nativeBinarySha256: string; driverSha256: string }) =>
  `${row.sourceRevision}/${row.nativeBinarySha256}/${row.driverSha256}`;
const max = (current: number | null, value: number | null) => value === null ? current : Math.max(current ?? 0, value);

function summarize(observations: JobObservation[]) {
  const processes: Record<string, { residentLifetimeUserCpuSeconds: number | null; residentLifetimeSystemCpuSeconds: number | null }> = {};
  let peakObservedRssBytes: number | null = null;
  for (const record of observations) {
    const process = processes[`${record.pid}:${record.keyContextId}`] ??= { residentLifetimeUserCpuSeconds: null, residentLifetimeSystemCpuSeconds: null };
    process.residentLifetimeUserCpuSeconds = max(process.residentLifetimeUserCpuSeconds, record.residentLifetimeUserCpuSeconds);
    process.residentLifetimeSystemCpuSeconds = max(process.residentLifetimeSystemCpuSeconds, record.residentLifetimeSystemCpuSeconds);
    peakObservedRssBytes = max(max(peakObservedRssBytes, record.observedProcessPeakRssBytes), record.wait4ResidentLifetimePeakRssBytes);
  }
  // Maxima, never sums: the summary does not depend on delivery order or duplicates.
  return { processes, peakObservedRssBytes, perAttemptCpuSeconds: null, costMicros: null, gpuUsage: null };
}

export function createJobObservations(repository: Repository, principal: VerifiedDomainPrincipal, resolveGrants: DomainGrants) {
  if (repository.kind !== "postgres") throw new Error("job_observation_storage_required");
  const transaction = createDomainAccess(repository, principal, resolveGrants);
  const jobOf = (state: MemoryStore, scope: Scope, jobId: string) => {
    const row = state.durableJobs.find(candidate => candidate.id === scopedDomainId(scope.projectId, Id.parse(jobId)) &&
      candidate.projectId === scope.projectId && candidate.organizationId === scope.tenantId);
    if (!row) throw new Error("not_found");
    return row;
  };

  return {
    /** Append a batch atomically. Replays of identical records are accepted once; changed ones are refused. */
    async record(scope: Scope, jobId: string, raw: unknown) {
      const { observations } = JobObservationBatch.parse(raw);
      for (const record of observations) {
        const { execution } = record;
        if (execution.tenant_id !== scope.tenantId || execution.project_id !== scope.projectId || execution.job_id !== jobId) {
          throw new Error("job_observation_scope_mismatch");
        }
        if (observationId(record) !== record.observationId) throw new Error("job_observation_identity_mismatch");
      }
      const digests = await Promise.all(observations.map(record => digest("job-observation-v1", record)));
      return transaction(async (state, access, actor) => {
        authorize(access, scope, "jobs:recover");
        const job = jobOf(state, scope, jobId);
        const accepted: string[] = [];
        const duplicates: string[] = [];
        for (const [index, record] of observations.entries()) {
          const { execution } = record;
          const attemptId = scopedDomainId(scope.projectId, execution.attempt_id);
          const binding = state.jobAttemptBindings.find(candidate => candidate.id === attemptId && candidate.jobId === job.id &&
            candidate.organizationId === scope.tenantId);
          if (!binding) throw new Error("job_attempt_binding_unavailable");
          if (binding.workerSubject !== execution.worker_subject || binding.fence !== execution.fence) {
            throw new Error("job_observation_binding_mismatch");
          }
          const prior = state.jobObservations.find(candidate => candidate.id === record.observationId &&
            candidate.organizationId === scope.tenantId);
          if (prior) {
            if (prior.recordDigest !== digests[index]) throw new Error("conflicting_duplicate_observation");
            duplicates.push(prior.id);
            continue;
          }
          if (state.jobObservations.some(candidate => candidate.attemptId === attemptId && candidate.organizationId === scope.tenantId &&
            sourceKey(candidate) !== sourceKey(record))) throw new Error("attempt_source_binding_conflict");
          const row: JobObservationRow = {
            id: record.observationId, organizationId: scope.tenantId, projectId: scope.projectId, jobId: job.id, attemptId,
            workerSubject: execution.worker_subject, fence: execution.fence, sourceRevision: record.sourceRevision,
            nativeBinarySha256: record.nativeBinarySha256, driverSha256: record.driverSha256,
            observationSequence: record.observationSequence, event: record.event, record, recordDigest: digests[index],
            recordedBy: actor.userId, createdAt: new Date(),
          };
          state.jobObservations.push(row);
          accepted.push(row.id);
        }
        return { jobId, accepted, duplicates, authority: OBSERVATION_AUTHORITY };
      }, scope.projectId);
    },

    /** Every reserved attempt with its exact worker and fence, its observations and an order-independent summary. */
    list(scope: Scope, jobId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "jobs:read");
        const job = jobOf(state, scope, jobId);
        const attempts = state.jobAttemptBindings.filter(binding => binding.jobId === job.id && binding.organizationId === scope.tenantId)
          .sort((left, right) => left.attempt - right.attempt)
          .map(binding => {
            const rows = state.jobObservations.filter(row => row.attemptId === binding.id && row.organizationId === scope.tenantId)
              .sort((left, right) => left.observationSequence - right.observationSequence);
            const records = rows.map(row => JobObservation.parse(row.record));
            return {
              attemptId: binding.id.slice(scope.projectId.length + 1), attempt: binding.attempt,
              workerSubject: binding.workerSubject, fence: binding.fence, reservedAt: binding.createdAt.toISOString(),
              observations: rows.map((row, index) => ({ ...records[index], recordDigest: row.recordDigest, recordedBy: row.recordedBy,
                recordedAt: row.createdAt.toISOString() })),
              summary: summarize(records),
            };
          });
        return { jobId, authority: OBSERVATION_AUTHORITY, attempts };
      }, scope.projectId);
    },
  };
}
