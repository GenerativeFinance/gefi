import type { Context, Hono } from "hono";
import type { DurableJobEventRow, DurableJobRow, MemoryStore, Repository } from "@gefi/db";
import { authorize, Id, type Admission, type Scope } from "@gefi/schemas/domain/common";
import type { JobStage, JobState } from "@gefi/schemas/domain/jobs";
import { z } from "zod";
import { JOB_CANCELLER_ROLES, type Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type VerifiedDomainPrincipal } from "./domain-access.js";
import { createDurableJobs } from "./durable-jobs.js";
import type { AppEnv } from "./index.js";
import { resolveProjectGrants } from "./project-admission.js";

/** The list holds this many jobs, newest first. */
const JOB_LIST_LIMIT = 50;

/** What a person reads. `stopping` holds its capacity until the supervisor confirms the stop; `canceled` does not. */
export type JobStatus = "queued" | "running" | "stopping" | "completed" | "failed" | "canceled";
const STATUS: Partial<Record<JobStage, JobStatus>> = { queued: "queued", cancel_requested: "stopping", completed: "completed", failed: "failed", canceled: "canceled" };
const statusOf = (stage: JobStage) => STATUS[stage] ?? "running";
const CANCELLABLE = new Set<JobStatus>(["queued", "running"]);

function jobRecord(row: DurableJobRow, events: readonly DurableJobEventRow[], access: Admission, principal: Principal) {
  const job = row.body as Omit<JobState, "events">;
  const history = events.filter(event => event.jobId === row.id).sort((left, right) => left.revision - right.revision)
    .map(event => event.event as JobState["events"][number]);
  const status = statusOf(job.stage);
  const prefix = row.projectId.length + 1;
  return {
    jobId: job.spec.id, projectId: row.projectId, runId: job.spec.runId, manifestId: row.manifestId,
    status, stage: job.stage, revision: row.revision,
    // Reserved until the worker is known to have stopped, also after a failure or a cancellation.
    capacityHeld: job.leaseUntil !== null,
    attempt: job.attempt, maxAttempts: job.spec.maxAttempts,
    submittedAt: history[0]!.at, updatedAt: history.at(-1)!.at,
    result: row.completedReceiptId === null ? { status: "none" as const }
      : access.permissions.includes("runs:read") ? { status: "accepted" as const, receiptId: row.completedReceiptId.slice(prefix) }
        : { status: "withheld" as const, reason: "runs_read_required" as const },
    canCancel: CANCELLABLE.has(status) && access.permissions.includes("jobs:write") && JOB_CANCELLER_ROLES.includes(principal.role),
    history,
  };
}
export type JobRecord = ReturnType<typeof jobRecord>;

/** The jobs of one project for the people who work on it (#1522). Everything is read from the durable record, so another
 * browser session sees the same. It starts nothing: a job is submitted, claimed and completed elsewhere. */
export function createJobDesk(repository: Repository, principal: VerifiedDomainPrincipal, now?: () => number) {
  if (repository.kind !== "postgres") throw new Error("job_storage_required");
  const transaction = createDomainAccess(repository, principal, resolveProjectGrants);
  const read = <T>(scope: Scope, work: (state: MemoryStore, access: Admission, actor: Principal) => T) => transaction(async (state, access, actor) => {
    authorize(access, scope, "jobs:read");
    return work(state, access, actor);
  }, scope.projectId);
  const get = (scope: Scope, id: string) => read(scope, (state, access, actor) => {
    const row = state.durableJobs.find(candidate => candidate.id === scopedDomainId(scope.projectId, Id.parse(id)));
    if (!row) throw new Error("not_found");
    return jobRecord(row, state.durableJobEvents, access, actor);
  });
  return {
    get,
    list: (scope: Scope) => read(scope, (state, access, actor) => {
      const rows = state.durableJobs.filter(row => row.projectId === scope.projectId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime() || (left.id < right.id ? -1 : 1));
      return { total: rows.length, jobs: rows.slice(0, JOB_LIST_LIMIT).map(row => jobRecord(row, state.durableJobEvents, access, actor)) };
    }),
    async cancel(scope: Scope, id: string) {
      await get(scope, id); // Nobody stops a job they may not see.
      // The desk may ask for a stop and nothing else: with these services every other command is refused.
      await createDurableJobs(repository, principal, { resolveGrants: resolveProjectGrants, capacity: { cpuSlots: 1, memoryBytes: 1, gpuCount: 0 },
        approveRun: () => false, executionStopped: () => false, exposureReceiptIds: () => [], now }).cancel(scope, id);
      return get(scope, id);
    },
  };
}

export function registerJobRoutes(app: Hono<AppEnv>, repository: Repository) {
  const handle = async (c: Context<AppEnv>, work: (desk: ReturnType<typeof createJobDesk>, scope: Scope, jobId: string) => Promise<object>) => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "jobs_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    const parsed = z.object({ projectId: Id, jobId: Id.optional() }).safeParse(c.req.param());
    if (!parsed.success) return c.json({ error: "invalid_job_identity" }, 400);
    try {
      return c.json(await work(createJobDesk(repository, principal), { tenantId: principal.organizationId, projectId: parsed.data.projectId }, parsed.data.jobId ?? ""));
    } catch (error) {
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      return c.json({ error: "jobs_unavailable" }, 503);
    }
  };
  const path = "/v1/projects/:projectId/jobs";
  app.get(path, c => handle(c, (desk, scope) => desk.list(scope)));
  app.get(`${path}/:jobId`, c => handle(c, (desk, scope, id) => desk.get(scope, id)));
  // Repeating a cancellation is safe: it returns the job as it now is, also when the job finished first.
  app.post(`${path}/:jobId/cancellation`, c => handle(c, (desk, scope, id) => desk.cancel(scope, id)));
}
