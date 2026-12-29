// #2312: what was measured while a job ran, by attempt. Read only: GET /api/control/v1/projects/:projectId/jobs/:jobId/observations
import { Id, Timestamp } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { readProjectResponse, type Outcome } from "./project-model-registry.ts";

const measured = z.number().finite().nonnegative().nullable();
const observation = z.object({
  execution: z.object({ project_id: Id, job_id: Id, attempt_id: Id, worker_subject: z.string(), fence: z.number().int().positive() }),
  observationSequence: z.number().int().nonnegative(), event: z.enum(["worker_ready", "native_operation_observed", "supervisor_shutdown"]),
  earlyRejection: z.string().nullable(), nativeOperationWallSeconds: measured, observedProcessPeakRssBytes: measured, wait4ResidentLifetimePeakRssBytes: measured,
  recordedAt: Timestamp,
});
const answer = z.object({
  jobId: Id,
  // The service says that these records decide nothing. Any other claim is not understood here.
  authority: z.literal("evidence_only_no_acceptance_or_executionStopped_authority"),
  attempts: z.array(z.object({
    attemptId: Id, attempt: z.number().int().positive(), workerSubject: z.string(), fence: z.number().int().positive(), reservedAt: Timestamp,
    observations: z.array(observation),
    summary: z.object({
      processes: z.record(z.string(), z.object({ residentLifetimeUserCpuSeconds: measured, residentLifetimeSystemCpuSeconds: measured })),
      peakObservedRssBytes: measured, perAttemptCpuSeconds: measured, costMicros: measured, gpuUsage: z.null(),
    }),
  })),
});
type Answer = z.infer<typeof answer>;
/** What the page needs. Worker names, process ids and record digests stay behind. */
export type AttemptMeasurements = {
  attempt: number; reservedAt: string;
  events: { sequence: number; text: string; recordedAt: string }[];
  peakBytes: number | null; cpuSeconds: number | null; costMicros: number | null;
  processes: { user: number | null; system: number | null }[];
};

const seconds = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 3 })} s`;
const EVENTS = { worker_ready: "Worker ready", native_operation_observed: "Calculation observed", supervisor_shutdown: "Worker shutdown observed" } as const;
const eventText = ({ event, nativeOperationWallSeconds: wall, earlyRejection }: z.infer<typeof observation>) =>
  `${EVENTS[event]}${wall === null ? "" : `, took ${seconds(wall)}`}${earlyRejection === null ? "" : `, refused early (${earlyRejection})`}`;
const unique = (values: unknown[]) => new Set(values).size === values.length;

/** Every record must belong to the attempt it is listed under, and the stated peak must be the highest one recorded. */
function consistent({ jobId, attempts }: Answer, projectId: string, asked: string) {
  return jobId === asked && unique(attempts.map(row => row.attempt)) && unique(attempts.map(row => row.attemptId)) && attempts.every(row => {
    const peaks = row.observations.flatMap(one => [one.observedProcessPeakRssBytes, one.wait4ResidentLifetimePeakRssBytes]).filter(value => value !== null);
    return unique(row.observations.map(one => one.observationSequence)) && row.summary.peakObservedRssBytes === (peaks.length ? Math.max(...peaks) : null) &&
      row.observations.every(({ execution }) => execution.project_id === projectId && execution.job_id === asked && execution.attempt_id === row.attemptId &&
        execution.worker_subject === row.workerSubject && execution.fence === row.fence);
  });
}

export async function readJobMeasurements(projectId: string, jobId: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Outcome<AttemptMeasurements[]>> {
  const result = await readProjectResponse(`/api/control/v1/projects/${encodeURIComponent(projectId)}/jobs/${encodeURIComponent(jobId)}/observations`, answer, signal, fetcher);
  if (result.kind !== "ok") return result;
  if (!consistent(result.data, projectId, jobId)) return { kind: "malformed", status: 200 };
  return { kind: "ok", data: [...result.data.attempts].sort((a, b) => a.attempt - b.attempt).map(({ attempt, reservedAt, observations, summary }) => ({
    attempt, reservedAt, peakBytes: summary.peakObservedRssBytes, cpuSeconds: summary.perAttemptCpuSeconds, costMicros: summary.costMicros,
    processes: Object.values(summary.processes).map(one => ({ user: one.residentLifetimeUserCpuSeconds, system: one.residentLifetimeSystemCpuSeconds })),
    events: [...observations].sort((a, b) => a.observationSequence - b.observationSequence)
      .map(one => ({ sequence: one.observationSequence, text: eventText(one), recordedAt: one.recordedAt })),
  })) };
}

export const MISSING = "Not available";
export const secondsText = (value: number | null) => value === null ? MISSING : seconds(value);
export function bytesText(value: number | null) {
  if (value === null) return MISSING;
  const exact = `${value.toLocaleString("en-US")} bytes`;
  return value < 1_048_576 ? exact : `${(value / 1_048_576).toLocaleString("en-US", { maximumFractionDigits: 1 })} MiB (${exact})`;
}
/** The API gives a cost in millionths and names no currency. */
export const costText = (micros: number | null) => micros === null ? MISSING : `${micros.toLocaleString("en-US")} millionths, currency not stated`;
