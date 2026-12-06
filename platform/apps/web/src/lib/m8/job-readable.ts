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

export function jobSummary(job: JobState): JobSummary {
  const remaining = job.spec.maxAttempts - job.attempt;
  const last = job.events.at(-1);
  const result = job.outputReceiptId
    ? `Output receipt ${job.outputReceiptId} is recorded; review its evidence before using the result.`
    : "No result: this job has not recorded an output receipt, so nothing from it can be used.";
  if (job.stage === "cancel_requested")
    return {
      result,
      nextStep: `Wait for the worker to acknowledge the cancellation.${job.leaseUntil ? ` If it does not, the supervisor can recover the job after the lease expires at ${job.leaseUntil}.` : ""} Nothing in this browser can stop execution.`,
      actor: "The job's worker acknowledges; the supervisor recovers an unacknowledged job",
    };
  if (job.stage === "canceled")
    return { result, nextStep: "None. The worker acknowledged the cancellation.", actor: "No one" };
  if (job.stage === "failed")
    return job.leaseUntil
      ? {
          result,
          nextStep: `The job failed (${last?.reason?.replaceAll("_", " ") ?? "no reason recorded"}) while still holding a lease. Before any retry, the supervisor must confirm that execution stopped.`,
          actor: "The supervisor",
        }
      : { result, nextStep: "The job failed and holds no lease. A new request is needed to run again.", actor: "The requester" };
  if (job.stage === "completed") return { result, nextStep: "Review the recorded output before using it.", actor: "A reviewer" };
  if (RUNNING.has(job.stage) || job.stage === "queued")
    return {
      result,
      nextStep: `None yet. Attempt ${job.attempt} of ${job.spec.maxAttempts} is ${job.stage === "queued" ? "queued" : "running"}; ${remaining > 0 ? `${remaining} more attempt${remaining === 1 ? "" : "s"} remain if it fails.` : "no attempts remain if it fails."}`,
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
