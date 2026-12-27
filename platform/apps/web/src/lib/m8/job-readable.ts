// #105: readable job measurements and the operator's next step, derived only from the recorded JobState.
// Raw values stay available to the page; nothing here estimates a missing measurement or invents a currency.
import type { JobState } from "@gefi/schemas/domain/jobs";

const BINARY = ["bytes", "KiB", "MiB", "GiB", "TiB"] as const;

export function readableBytes(value: number | null): string {
  if (value === null) return "Not measured";
  let unit = 0;
  let scaled = value;
  while (scaled >= 1024 && unit < BINARY.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || Number.isInteger(scaled) ? 0 : scaled < 10 ? 2 : 1;
  return `${scaled.toFixed(digits)} ${BINARY[unit]}`;
}

export function readableSeconds(value: number | null): string {
  if (value === null) return "Not measured";
  if (value < 60) return `${value} s`;
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

/** The contract records cost in micros of an unstated currency, so no currency symbol or conversion is shown. */
export function readableCostMicros(value: string | null): string {
  if (value === null) return "Not measured";
  const micros = BigInt(value);
  const whole = micros / 1_000_000n;
  const fraction = (micros % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${whole}${fraction ? "." + fraction : ""} units · currency not recorded`;
}

const RUNNING = new Set(["preparing", "training", "proving", "verifying", "evaluating", "publishing"]);

export interface JobSummary {
  /** Can the run's financial result be used? */
  result: string;
  nextStep: string;
  /** Who must act, or "No one" when the job needs nothing. */
  actor: string;
}

/**
 * How a canceled job stopped, read from its last two recorded events only (the coordinator writes no other trace):
 * recovery ends a requested stop with reason lease_expired, a worker's acknowledgement follows cancel_requested with
 * no reason, and a job holding no lease (never started, or queued again after recovery) is canceled at once.
 */
function canceledSentence(job: JobState): string {
  const last = job.events.at(-1);
  const previous = job.events.at(-2);
  if (last?.stage !== "canceled" || !previous)
    return "None. The job is canceled; its recorded events do not say how the stop was confirmed.";
  if (last.reason === "lease_expired")
    return "None. The worker did not acknowledge the stop request. The supervisor confirmed that execution stopped when it recovered the job after the lease expired.";
  if (previous.stage === "cancel_requested")
    return last.reason === null
      ? "None. The worker acknowledged the cancellation."
      : "None. The job is canceled; its recorded events do not say how the stop was confirmed.";
  // The coordinator cancels a job that holds no lease with no reason; anything else is not explained here.
  if (last.reason !== null) return "None. The job is canceled; its recorded events do not say how the stop was confirmed.";
  return job.attempt === 0
    ? "None. The job was canceled before any attempt started, so no worker was involved."
    : `None. The job was canceled while no attempt was running (after attempt ${job.attempt} had ended), so no worker had to stop.`;
}

export function jobSummary(job: JobState): JobSummary {
  const remaining = job.spec.maxAttempts - job.attempt;
  const last = job.events.at(-1);
  const result = job.outputReceiptId
    ? `Output receipt ${job.outputReceiptId} is recorded; review its evidence before using the result.`
    : job.stage === "completed"
      ? // The durable coordinator completes a job only against a committed receipt but keeps its id outside the job state.
        "The job completed, which the coordinator accepts only with a committed output receipt, but this snapshot does not name that receipt, so nothing from it can be used from this page."
      : "No result: this job has not recorded an output receipt, so nothing from it can be used.";
  if (job.stage === "cancel_requested")
    return {
      result,
      nextStep: `Wait for the worker to acknowledge the cancellation.${job.leaseUntil ? ` If it does not, the supervisor can recover the job after the lease expires at ${job.leaseUntil}.` : ""} Nothing in this browser can stop execution.`,
      actor: "The job's worker acknowledges; the supervisor recovers an unacknowledged job",
    };
  if (job.stage === "canceled") return { result, nextStep: canceledSentence(job), actor: "No one" };
  if (job.stage === "failed")
    return job.leaseUntil
      ? {
          result,
          nextStep: `The job failed (${last?.reason?.replaceAll("_", " ") ?? "no reason recorded"}) while still holding a lease. Before any retry, the supervisor must confirm that execution stopped.`,
          actor: "The supervisor",
        }
      : { result, nextStep: "The job failed and holds no lease. A new request is needed to run again.", actor: "The requester" };
  if (job.stage === "completed")
    return {
      result,
      nextStep: "Review the recorded output where its receipt is held before using it. A stop request made after completion changes nothing and is not recorded in the job's events.",
      actor: "A reviewer",
    };
  if (RUNNING.has(job.stage) || job.stage === "queued")
    return {
      result,
      nextStep: `None yet. Attempt ${job.attempt} of ${job.spec.maxAttempts} is ${job.stage === "queued" ? "queued" : "running"}; ${remaining > 0 ? `${remaining} more attempt${remaining === 1 ? " remains" : "s remain"} if it fails.` : "no attempts remain if it fails."}`,
      actor: "No one",
    };
  return { result, nextStep: "Unknown stage.", actor: "Unknown" };
}

/** Compares exactly (bigint), so an overrun of one byte is never hidden by rounding in the readable columns. */
export function ceilingStatus(measured: number | string | null, ceiling: number | string, unit: string): string {
  if (measured === null) return "Not measured";
  const over = BigInt(measured) - BigInt(ceiling);
  return over > 0n ? `Over by ${over} ${over === 1n && unit.endsWith("s") ? unit.slice(0, -1) : unit}` : "Within ceiling";
}
