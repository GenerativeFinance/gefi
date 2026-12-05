import { z } from "zod";
import { DOMAIN_VERSION, Digest, Id, Scope, Timestamp, authorize, digest, immutable, tenantKey, type Admission } from "./common";
import { ResourceCeilings } from "./manifests";

export const JobSpec = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, idempotencyKey: Id, scope: Scope, runId: Id, manifestId: Digest,
  ceilings: ResourceCeilings, inputBytes: z.number().int().nonnegative().safe(), maxInputBytes: z.number().int().positive().safe(),
  cpuSlots: z.number().int().positive(), maxAttempts: z.number().int().min(1).max(10), leaseSeconds: z.number().positive().max(300),
}).strict();
export const Measurements = z.object({ cpuSeconds: z.number().finite().nonnegative().nullable(), peakMemoryBytes: z.number().int().nonnegative().safe().nullable(), artifactBytes: z.number().int().nonnegative().safe().nullable(), costMicros: z.string().max(40).regex(/^(0|[1-9][0-9]*)$/).nullable() }).strict();
export type JobSpec = z.infer<typeof JobSpec>;
export type Measurements = z.infer<typeof Measurements>;
export type JobStage = "queued" | "preparing" | "training" | "proving" | "verifying" | "evaluating" | "publishing" | "completed" | "failed" | "cancel_requested" | "canceled";
export type JobState = { spec: JobSpec; specDigest: string; stage: JobStage; attempt: number; fence: number; leaseUntil: string | null; startedAt: string | null;
  // The reference coordinator exposes this field. Durable workers use a separate authorized receipt lookup.
  outputReceiptId?: string | null; measurements: Measurements; exposureReceiptIds: string[]; events: { stage: JobStage; at: string; reason: string | null; attempt: number }[] };
export type Capacity = { cpuSlots: number; memoryBytes: number; gpuCount: number };
/** Durable implementation must transactionally compare the fencing generation and
 * update job + reservations + events together. Never implement this as get/set.
 */
export interface DurableJobStorage {
  transact<T>(operation: (jobs: Map<string, JobState>) => T): Promise<T>;
}
const emptyMeasurements = (): Measurements => ({ cpuSeconds: null, peakMemoryBytes: null, artifactBytes: null, costMicros: null });
const active = (job: JobState) => job.leaseUntil !== null;
const transitions: Partial<Record<JobStage, JobStage[]>> = {
  preparing: ["training", "proving", "evaluating"], training: ["proving", "verifying", "evaluating"],
  proving: ["verifying"], verifying: ["evaluating"], evaluating: ["publishing"], publishing: ["completed"],
};

/** In-process reference coordinator, not a durable scheduler or OS sandbox.
 * Worker adapters must enforce hard resource limits and honor lease expiry.
 */
export class JobCoordinator {
  constructor(private readonly capacity: Capacity, private readonly outputCommitted: (job: JobState, receiptId: string) => boolean,
    // A trusted store can outlive this coordinator instance. This reference map
    // only serializes transitions within one process.
    private readonly jobs = new Map<string, JobState>()) {}
  async admit(context: Admission, input: unknown, now: string): Promise<JobState> {
    const spec = JobSpec.parse(input); Timestamp.parse(now); authorize(context, spec.scope, "jobs:write");
    if (spec.inputBytes > spec.maxInputBytes || spec.cpuSlots > this.capacity.cpuSlots || spec.ceilings.memoryBytes > this.capacity.memoryBytes || spec.ceilings.gpuCount > this.capacity.gpuCount) throw new Error("capacity_or_input_limit");
    const specDigest = await digest("job-spec", spec);
    const previous = [...this.jobs.values()].find((j) => j.spec.scope.tenantId === spec.scope.tenantId && j.spec.scope.projectId === spec.scope.projectId && j.spec.idempotencyKey === spec.idempotencyKey);
    if (previous) { if (previous.specDigest !== specDigest) throw new Error("idempotency_conflict"); return immutable(previous); }
    if (this.jobs.has(tenantKey(spec.scope.tenantId, spec.id))) throw new Error("job_exists");
    const job: JobState = { spec, specDigest, stage: "queued", attempt: 0, fence: 0, leaseUntil: null, startedAt: null, outputReceiptId: null, measurements: emptyMeasurements(), exposureReceiptIds: [], events: [{ stage: "queued", at: now, reason: null, attempt: 0 }] };
    return this.commit(job);
  }
  get(context: Admission, id: string): JobState {
    const job = this.jobs.get(tenantKey(context.tenantId, id)); if (!job) throw new Error("not_found");
    authorize(context, job.spec.scope, "jobs:write"); return immutable(job);
  }
  private owned(context: Admission, id: string): JobState { this.get(context, id); return structuredClone(this.jobs.get(tenantKey(context.tenantId, id))!); }
  private commit(job: JobState): JobState { this.jobs.set(tenantKey(job.spec.scope.tenantId, job.spec.id), immutable(job)); return immutable(job); }
  private event(job: JobState, stage: JobStage, now: string, reason: string | null = null): void {
    Timestamp.parse(now);
    if (Date.parse(now) < Date.parse(job.events.at(-1)!.at)) throw new Error("time_moved_backwards");
    job.stage = stage; job.events.push({ stage, at: now, reason, attempt: job.attempt });
  }
  reserve(context: Admission, id: string, now: string): JobState {
    const job = this.owned(context, id); Timestamp.parse(now);
    if (job.stage !== "queued" || job.attempt >= job.spec.maxAttempts) throw new Error("job_not_reservable");
    if (job.startedAt && Date.parse(now) >= Date.parse(job.startedAt) + job.spec.ceilings.wallSeconds * 1000) { this.event(job, "failed", now, "wall_limit_exceeded"); return this.commit(job); }
    const reserved = [...this.jobs.values()].filter(active);
    if (reserved.reduce((s, j) => s + j.spec.cpuSlots, job.spec.cpuSlots) > this.capacity.cpuSlots
      || reserved.reduce((s, j) => s + j.spec.ceilings.memoryBytes, job.spec.ceilings.memoryBytes) > this.capacity.memoryBytes
      || reserved.reduce((s, j) => s + j.spec.ceilings.gpuCount, job.spec.ceilings.gpuCount) > this.capacity.gpuCount) throw new Error("capacity_reserved");
    job.attempt++; job.fence++; job.startedAt ??= now;
    job.leaseUntil = new Date(Math.min(Date.parse(now) + job.spec.leaseSeconds * 1000, Date.parse(job.startedAt) + job.spec.ceilings.wallSeconds * 1000)).toISOString();
    this.event(job, "preparing", now); return this.commit(job);
  }
  private leased(context: Admission, id: string, fence: number, now: string): JobState {
    const job = this.owned(context, id); Timestamp.parse(now);
    if (job.fence !== fence || !job.leaseUntil || Date.parse(now) >= Date.parse(job.leaseUntil)) throw new Error("stale_worker_lease");
    return job;
  }
  advance(context: Admission, id: string, fence: number, stage: JobStage, now: string, receiptId?: string): JobState {
    const job = this.leased(context, id, fence, now);
    if (!transitions[job.stage]?.includes(stage)) throw new Error("invalid_job_transition");
    if (stage === "completed") {
      const receipt = Id.parse(receiptId);
      const previous = this.jobs.get(tenantKey(context.tenantId, id));
      if (this.outputCommitted(immutable(job), receipt) !== true) throw new Error("output_not_committed");
      if (this.jobs.get(tenantKey(context.tenantId, id)) !== previous) throw new Error("job_changed_during_completion");
      job.outputReceiptId = receipt;
      job.leaseUntil = null;
    }
    this.event(job, stage, now);
    return this.commit(job);
  }
  measure(context: Admission, id: string, fence: number, input: unknown, exposureReceiptIds: string[], now: string): JobState {
    const job = this.leased(context, id, fence, now); const measured = Measurements.parse(input); z.array(Id).parse(exposureReceiptIds);
    // All resource observations are cumulative over the job, including retries.
    for (const field of ["cpuSeconds", "peakMemoryBytes", "artifactBytes"] as const) {
      const value = measured[field]; if (value !== null && job.measurements[field] !== null && value < job.measurements[field]!) throw new Error("measurements_cannot_decrease");
      if (value !== null) job.measurements[field] = value;
    }
    if (measured.costMicros !== null) {
      if (job.measurements.costMicros !== null && BigInt(measured.costMicros) < BigInt(job.measurements.costMicros)) throw new Error("cost_cannot_decrease");
      job.measurements.costMicros = measured.costMicros;
    }
    job.exposureReceiptIds = [...new Set([...job.exposureReceiptIds, ...exposureReceiptIds])];
    if ((job.measurements.cpuSeconds ?? 0) > job.spec.ceilings.cpuSeconds || (job.measurements.peakMemoryBytes ?? 0) > job.spec.ceilings.memoryBytes
      || (job.measurements.artifactBytes ?? 0) > job.spec.ceilings.artifactBytes || BigInt(job.measurements.costMicros ?? "0") > BigInt(job.spec.ceilings.spendingMicros)) {
      this.event(job, "failed", now, "resource_limit_exceeded"); job.leaseUntil = null; job.fence++;
    }
    return this.commit(job);
  }
  cancel(context: Admission, id: string, now: string): JobState {
    const job = this.owned(context, id);
    if (["completed", "failed", "cancel_requested", "canceled"].includes(job.stage)) return immutable(job);
    this.event(job, active(job) ? "cancel_requested" : "canceled", now);
    return this.commit(job);
  }
  acknowledgeCancel(context: Admission, id: string, fence: number, now: string): JobState {
    const job = this.leased(context, id, fence, now); if (job.stage !== "cancel_requested") throw new Error("cancellation_not_requested");
    this.event(job, "canceled", now); job.leaseUntil = null; job.fence++; return this.commit(job);
  }
  recover(context: Admission, id: string, now: string): JobState {
    const job = this.owned(context, id); Timestamp.parse(now);
    if (!job.leaseUntil || Date.parse(now) < Date.parse(job.leaseUntil)) throw new Error("lease_not_expired");
    const wallExceeded = Date.parse(now) >= Date.parse(job.startedAt!) + job.spec.ceilings.wallSeconds * 1000;
    const stage = job.stage === "cancel_requested" ? "canceled" : wallExceeded || job.attempt >= job.spec.maxAttempts ? "failed" : "queued";
    this.event(job, stage, now, "lease_expired"); job.leaseUntil = null; job.fence++;
    return this.commit(job);
  }
}
