import { DOMAIN_VERSION, digest } from "@gefi/schemas/domain/common";
import {
  JobSpec,
  Measurements,
  type JobState,
} from "@gefi/schemas/domain/jobs";

export const jobHistoryExamples = {
  "retry-running": "Running after recovery",
  "cancel-requested": "Cancellation requested",
  "cancel-acknowledged": "Cancellation acknowledged",
  "resource-limit": "Resource limit exceeded",
} as const;

type Example = keyof typeof jobHistoryExamples;
type Event = JobState["events"][number];

function event(
  at: string,
  stage: Event["stage"],
  attempt: number,
  reason: Event["reason"] = null,
): Event {
  return { at: "2026-12-01T" + at + ".000Z", stage, attempt, reason };
}

export async function jobHistoryExample(
  key: string | string[] | undefined,
): Promise<JobState | null> {
  const name = key ?? "retry-running";
  if (typeof name !== "string" || !Object.hasOwn(jobHistoryExamples, name))
    return null;
  const example = name as Example;
  const spec = JobSpec.parse({
    schemaVersion: DOMAIN_VERSION,
    id: "sample-" + example,
    idempotencyKey: "sample-request-" + example,
    scope: { tenantId: "sample-tenant", projectId: "sample-project" },
    runId: "sample-run-" + example,
    manifestId: "a".repeat(64),
    ceilings: {
      cpuSeconds: 90,
      memoryBytes: 1073741824,
      wallSeconds: 300,
      artifactBytes: 67108864,
      gpuCount: 0,
      spendingMicros: "500000",
    },
    inputBytes: 128,
    maxInputBytes: 1048576,
    cpuSlots: 1,
    maxAttempts: 2,
    leaseSeconds: 60,
  });

  const queued = event("12:00:00", "queued", 0);
  const start = event("12:00:01", "preparing", 1);
  const training = event("12:00:02", "training", 1);
  const events: Event[] = [queued, start, training];
  const measurements = Measurements.parse({
    cpuSeconds: null,
    peakMemoryBytes: null,
    artifactBytes: null,
    costMicros: null,
  });
  let fence = 1;
  let leaseUntil: string | null = "2026-12-01T12:01:01.000Z";
  if (example === "retry-running") {
    measurements.cpuSeconds = 6;
    measurements.peakMemoryBytes = 134217728;
    events.push(event("12:00:07", "training", 1, "measurements_recorded"));
    events.push(event("12:01:03", "queued", 1, "lease_expired"));
    events.push(event("12:01:20", "preparing", 2));
    events.push(event("12:01:22", "evaluating", 2));
    fence = 3;
    leaseUntil = "2026-12-01T12:02:20.000Z";
  } else if (example === "resource-limit") {
    measurements.cpuSeconds = 9;
    measurements.peakMemoryBytes = 1073741825;
    measurements.costMicros = "0";
    events.push(event("12:00:12", "failed", 1, "resource_limit_exceeded"));
    fence = 2;
  } else {
    events.push(event("12:00:13", "cancel_requested", 1));
    if (example === "cancel-acknowledged") {
      events.push(event("12:00:16", "canceled", 1));
      fence = 2;
      leaseUntil = null;
    }
  }

  const latest = events[events.length - 1];
  return {
    spec,
    specDigest: await digest("job-spec", spec),
    stage: latest.stage,
    attempt: latest.attempt,
    fence,
    leaseUntil,
    startedAt: start.at,
    measurements,
    exposureReceiptIds: [],
    events,
  };
}
