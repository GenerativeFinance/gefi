// #1522: the durable jobs of one project, read through the owner API proxy.
//   GET  /api/control/v1/projects/:projectId/jobs
//   GET  /api/control/v1/projects/:projectId/jobs/:jobId
//   POST /api/control/v1/projects/:projectId/jobs/:jobId/cancellation
import { Id, Timestamp } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { readProjectResponse, type Failure, type Outcome } from "./project-model-registry.ts";

const count = z.number().int().nonnegative();
const jobRecord = z.object({
  jobId: Id, projectId: Id, runId: Id, status: z.enum(["queued", "running", "stopping", "completed", "failed", "canceled"]),
  stage: z.string(), revision: count, capacityHeld: z.boolean(), attempt: count, maxAttempts: z.number().int().positive(),
  submittedAt: Timestamp, updatedAt: Timestamp,
  result: z.discriminatedUnion("status", [z.object({ status: z.literal("none") }), z.object({ status: z.literal("withheld") }),
    z.object({ status: z.literal("accepted"), receiptId: Id })]),
  canCancel: z.boolean(),
  history: z.array(z.object({ stage: z.string(), at: Timestamp, reason: z.string().nullable(), attempt: count })).min(1),
});
const jobList = z.object({ total: count, jobs: z.array(jobRecord) });
export type JobRecord = z.infer<typeof jobRecord>;
export type JobList = z.infer<typeof jobList>;

const at = (projectId: string, path = "") => `/api/control/v1/projects/${encodeURIComponent(projectId)}/jobs${path}`;

export async function readJobs(projectId: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Outcome<JobList>> {
  const answer = await readProjectResponse(at(projectId), jobList, signal, fetcher);
  return answer.kind === "ok" && answer.data.jobs.some(job => job.projectId !== projectId) ? { kind: "malformed", status: 200 } : answer;
}

async function one(projectId: string, jobId: string, path: string, signal: AbortSignal, fetcher: typeof fetch): Promise<Outcome<JobRecord>> {
  const answer = await readProjectResponse(at(projectId, `/${encodeURIComponent(jobId)}${path}`), jobRecord, signal, fetcher);
  return answer.kind === "ok" && (answer.data.projectId !== projectId || answer.data.jobId !== jobId) ? { kind: "malformed", status: 200 } : answer;
}
export const readJob = (projectId: string, jobId: string, signal: AbortSignal, fetcher: typeof fetch = fetch) => one(projectId, jobId, "", signal, fetcher);

/** Ask for a stop. When the answer is lost the job is read again, so the page shows what happened instead of guessing. */
export async function cancelJob(projectId: string, jobId: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Outcome<JobRecord> & { answerLost?: boolean }> {
  const answer = await one(projectId, jobId, "/cancellation", signal, (input, init) => fetcher(input, { ...init, method: "POST" }));
  if (answer.kind !== "unavailable" && answer.kind !== "malformed") return answer;
  return { ...await readJob(projectId, jobId, signal, fetcher), answerLost: true };
}

export const isSettled = (job: Pick<JobRecord, "status">) => job.status === "completed" || job.status === "failed" || job.status === "canceled";

export const STATUS_TEXT: Record<JobRecord["status"], { label: string; detail: string }> = {
  queued: { label: "Queued", detail: "Waiting for a worker. Nothing has started." },
  running: { label: "Running", detail: "A worker holds this job." },
  stopping: { label: "Stopping", detail: "A stop was requested. The worker is not confirmed as stopped yet." },
  completed: { label: "Completed", detail: "The result was accepted." },
  failed: { label: "Failed", detail: "The job ended without a result." },
  canceled: { label: "Stopped", detail: "The job was cancelled and no result was accepted." },
};
export const capacityText = (job: Pick<JobRecord, "capacityHeld">) => job.capacityHeld ? "Reserved until the worker is confirmed as stopped" : "Not reserved";

/** What to say after a cancellation, from the record and not from the click. */
export function cancelOutcome(job: Pick<JobRecord, "status">, answerLost = false) {
  const lost = answerLost ? "The answer to your request was lost, so the job was read again. " : "";
  switch (job.status) {
    case "stopping": return `${lost}The stop was requested.`;
    case "canceled": return `${lost}The job is stopped.`;
    case "completed": return `${lost}The job had already completed, so nothing was cancelled.`;
    case "failed": return `${lost}The job had already failed, so nothing was cancelled.`;
    default: return `${lost}The job is still ${STATUS_TEXT[job.status].label.toLowerCase()}. The stop did not arrive; you can ask again.`;
  }
}

const REASONS: Record<string, string> = {
  lease_renewed: "worker still active", lease_expired: "worker stopped answering", measurements_recorded: "use recorded",
  resource_limit_exceeded: "over its resource limit", wall_limit_exceeded: "over its time limit", dispatch_redriven: "sent to the workers again",
};
export const eventText = (event: JobRecord["history"][number]) => {
  const stage = event.stage === "canceled" ? "stopped" : event.stage === "cancel_requested" ? "stop requested" : event.stage;
  return event.reason ? `${stage} (${REASONS[event.reason] ?? event.reason})` : stage;
};

export const JOB_FAILURES: Record<Failure, string> = {
  signed_out: "Sign in again to read jobs.",
  denied: "This session may not do that.",
  not_found: "Not found. The project or job may not exist, or you no longer have access to it.",
  invalid_identity: "The project or job in this address is not valid.",
  unavailable: "The job service did not answer. Nothing is shown, because an earlier state may be out of date.",
  malformed: "The answer could not be checked, so nothing is shown.",
};
