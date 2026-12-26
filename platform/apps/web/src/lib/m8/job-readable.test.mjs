// #105: readable units keep unknown values unknown, never add a currency, and the next step follows the recorded stage.
import assert from "node:assert/strict";
import test from "node:test";
import { ceilingStatus, jobSummary, readableBytes, readableCostMicros, readableSeconds } from "./job-readable.ts";

test("bytes, seconds and cost are readable and null stays 'Not measured'", () => {
  assert.equal(readableBytes(134217728), "128 MiB");
  assert.equal(readableBytes(1073741825), "1.00 GiB");
  assert.equal(readableBytes(67108864), "64 MiB");
  assert.equal(readableBytes(0), "0 bytes");
  assert.equal(readableSeconds(6), "6 s");
  assert.equal(readableSeconds(300), "5 min");
  assert.equal(readableCostMicros("500000"), "0.5 units · currency not recorded");
  assert.equal(readableCostMicros("0"), "0 units · currency not recorded");
  assert.equal(readableCostMicros("12345678901234567890"), "12345678901234.56789 units · currency not recorded");
  for (const format of [readableBytes, readableSeconds, readableCostMicros]) assert.equal(format(null), "Not measured");
});

// Minimal recorded states in the shape of the job-history examples (the schema module itself needs a TS compiler).
const job = (stage, attempt, leaseUntil, reason = null) => ({
  stage, attempt, leaseUntil, outputReceiptId: null, spec: { maxAttempts: 2 },
  events: [{ stage, attempt, at: "2026-12-01T12:01:22.000Z", reason }],
});
// A canceled job is explained by its last two events, so these stubs carry the history the coordinator writes.
const history = (attempt, events, extra = {}) => {
  const recorded = events.map(([stage, eventAttempt, reason = null], index) => ({
    stage, attempt: eventAttempt, at: `2026-12-01T12:00:${String(index).padStart(2, "0")}.000Z`, reason,
  }));
  return { stage: recorded.at(-1).stage, attempt, leaseUntil: null, outputReceiptId: null, spec: { maxAttempts: 2 }, events: recorded, ...extra };
};
const examples = {
  "retry-running": job("evaluating", 2, "2026-12-01T12:02:20.000Z"),
  "cancel-requested": job("cancel_requested", 1, "2026-12-01T12:01:01.000Z"),
  "cancel-acknowledged": history(1, [["training", 1], ["cancel_requested", 1], ["canceled", 1]]),
  "cancel-recovered": history(1, [["training", 1], ["cancel_requested", 1], ["canceled", 1, "lease_expired"]]),
  "canceled-before-start": history(0, [["queued", 0], ["canceled", 0]]),
  "canceled-after-requeue": history(1, [["training", 1], ["queued", 1, "lease_expired"], ["canceled", 1]]),
  "completed-before-cancel": history(1, [["publishing", 1], ["completed", 1]], { outputReceiptId: "sample-receipt-1" }),
  redriven: history(1, [["queued", 0], ["queued", 0, "dispatch_redriven"], ["preparing", 1]], { leaseUntil: "2026-12-01T12:21:01.000Z" }),
  "resource-limit": job("failed", 1, "2026-12-01T12:01:01.000Z", "resource_limit_exceeded"),
};
const jobHistoryExample = async (key) => examples[key];

test("the next step and actor follow each recorded example", async () => {
  const running = jobSummary(await jobHistoryExample("retry-running"));
  assert.match(running.nextStep, /Attempt 2 of 2 is running; no attempts remain/);
  assert.equal(running.actor, "No one");
  const pending = jobSummary(await jobHistoryExample("cancel-requested"));
  assert.match(pending.nextStep, /Wait for the worker to acknowledge/);
  assert.match(pending.actor, /worker acknowledges/);
  const acknowledged = jobSummary(await jobHistoryExample("cancel-acknowledged"));
  assert.match(acknowledged.nextStep, /acknowledged/);
  const limit = jobSummary(await jobHistoryExample("resource-limit"));
  assert.match(limit.nextStep, /supervisor must confirm that execution stopped/);
  for (const summary of [running, pending, acknowledged, limit]) assert.match(summary.result, /^No result/);
});

test("a canceled job says how it stopped, from its recorded events only", async () => {
  const sentence = async (key) => jobSummary(await jobHistoryExample(key)).nextStep;
  assert.equal(await sentence("cancel-acknowledged"), "None. The worker acknowledged the cancellation.");
  const recovered = await sentence("cancel-recovered");
  assert.match(recovered, /worker did not acknowledge/);
  assert.match(recovered, /supervisor confirmed that execution stopped when it recovered the job after the lease expired/);
  const beforeStart = await sentence("canceled-before-start");
  assert.match(beforeStart, /canceled before any attempt started, so no worker was involved/);
  // Attempt 1 with no lease (queued again by recovery) is also canceled at once: attempt 0 is not the test.
  const requeued = await sentence("canceled-after-requeue");
  assert.match(requeued, /canceled while no attempt was running \(after attempt 1 had ended\), so no worker had to stop/);
  for (const text of [recovered, beforeStart, requeued]) assert.doesNotMatch(text, /worker acknowledged/);
  // A single-event or unexplained history claims nothing about how the stop was confirmed.
  assert.match(jobSummary(job("canceled", 1, null)).nextStep, /do not say how the stop was confirmed/);
  assert.match(
    jobSummary(history(1, [["cancel_requested", 1], ["canceled", 1, "unknown_reason"]])).nextStep,
    /do not say how the stop was confirmed/,
  );
  // An immediate cancellation carries no reason; a canceled event with any other reason is not explained.
  assert.match(
    jobSummary(history(0, [["queued", 0], ["canceled", 0, "unknown_reason"]])).nextStep,
    /do not say how the stop was confirmed/,
  );
  for (const key of ["cancel-acknowledged", "cancel-recovered", "canceled-before-start", "canceled-after-requeue"])
    assert.equal(jobSummary(await jobHistoryExample(key)).actor, "No one");
});

test("a completed job says a later stop request changes nothing; a redriven job reads as a normal attempt", async () => {
  const completed = jobSummary(await jobHistoryExample("completed-before-cancel"));
  assert.match(completed.result, /^Output receipt sample-receipt-1 is recorded/);
  assert.match(completed.nextStep, /stop request made after completion changes nothing and is not recorded in the job's events/);
  assert.equal(completed.actor, "A reviewer");
  // The durable coordinator keeps the receipt id outside the job state: a completed job without one is not "no result".
  const unnamed = jobSummary(history(1, [["publishing", 1], ["completed", 1]]));
  assert.match(unnamed.result, /^The job completed, which the coordinator accepts only with a committed output receipt, but this snapshot does not name that receipt/);
  assert.doesNotMatch(unnamed.result, /has not recorded an output receipt/);
  assert.match(unnamed.nextStep, /stop request made after completion changes nothing/);
  const redriven = jobSummary(await jobHistoryExample("redriven"));
  assert.match(redriven.nextStep, /Attempt 1 of 2 is running; 1 more attempt remains/);
  assert.match(redriven.result, /^No result/);
});

test("every coordinator event reason has a plain label and the samples cover the new paths", async () => {
  const { readFile } = await import("node:fs/promises");
  const view = await readFile(new URL("../../components/m8/job-history.tsx", import.meta.url), "utf8");
  for (const reason of ["lease_expired", "resource_limit_exceeded", "wall_limit_exceeded", "measurements_recorded", "dispatch_redriven", "lease_renewed"])
    assert.ok(view.includes(`case "${reason}":`), reason);
  assert.match(view, /Sent again by an authorised person after the dispatch deadline passed/);
  assert.match(view, /Lease renewed by the worker's heartbeat/);
  const { jobHistoryExamples } = await import("./job-history-examples.ts");
  assert.deepEqual(Object.keys(jobHistoryExamples), [
    "retry-running", "cancel-requested", "cancel-acknowledged", "cancel-recovered",
    "canceled-before-start", "completed-before-cancel", "redriven", "resource-limit",
  ]);
  assert.equal(jobHistoryExamples["cancel-acknowledged"], "Cancellation acknowledged");
  const preview = await readFile(new URL("./job-history-preview.ts", import.meta.url), "utf8");
  for (const key of ["cancel-recovered", "canceled-before-start", "completed-before-cancel", "redriven"])
    assert.ok(preview.includes(`example === "${key}"`), key);
  // A sample that named a receipt would be refused by the review and evidence context pages.
  assert.doesNotMatch(preview, /outputReceiptId/);
});

test("an overrun hidden by rounding is still reported exactly", () => {
  assert.equal(parseFloat(readableBytes(1073741825)), parseFloat(readableBytes(1073741824)));
  assert.equal(ceilingStatus(1073741825, 1073741824, "bytes"), "Over by 1 byte");
  assert.equal(ceilingStatus("0", "500000", "micro-units"), "Within ceiling");
  assert.equal(ceilingStatus(null, 300, "s"), "Not measured");
});
