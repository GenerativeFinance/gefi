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
const examples = {
  "retry-running": job("evaluating", 2, "2026-12-01T12:02:20.000Z"),
  "cancel-requested": job("cancel_requested", 1, "2026-12-01T12:01:01.000Z"),
  "cancel-acknowledged": job("canceled", 1, null),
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

test("an overrun hidden by rounding is still reported exactly", () => {
  assert.equal(parseFloat(readableBytes(1073741825)), parseFloat(readableBytes(1073741824)));
  assert.equal(ceilingStatus(1073741825, 1073741824, "bytes"), "Over by 1 byte");
  assert.equal(ceilingStatus("0", "500000", "micro-units"), "Within ceiling");
  assert.equal(ceilingStatus(null, 300, "s"), "Not measured");
});
