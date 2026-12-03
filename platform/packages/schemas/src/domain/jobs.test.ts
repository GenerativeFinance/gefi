import { expect, it } from "vitest";
import { JobCoordinator, type JobState } from "./jobs";
import example from "../../../../domain/examples/job-spec.v1.json";
import { DOMAIN_VERSION } from "./common";
import { admission, createdAt, manifestBody } from "./fixtures";
const spec = { schemaVersion: DOMAIN_VERSION, id: "job-1", idempotencyKey: "request-1", scope: manifestBody.scope, runId: "run-1", manifestId: "a".repeat(64), ceilings: { ...manifestBody.ceilings, wallSeconds: 60 }, inputBytes: 5, maxInputBytes: 10, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 5 };
const later = (seconds: number) => new Date(Date.parse(createdAt) + seconds * 1000).toISOString();
const coordinator = (committed = false) => new JobCoordinator({ cpuSlots: 1, memoryBytes: 2048, gpuCount: 0 }, () => committed);
it("bounds admission and capacity reservations and makes admission idempotent", async () => {
  const jobs = coordinator(); await jobs.admit(admission, spec, createdAt);
  expect((await jobs.admit(admission, spec, createdAt)).stage).toBe("queued");
  await expect(jobs.admit(admission, { ...spec, inputBytes: 11 }, createdAt)).rejects.toThrow("capacity_or_input_limit");
  await expect(jobs.admit(admission, { ...spec, inputBytes: 6 }, createdAt)).rejects.toThrow("idempotency_conflict");
  await jobs.admit(admission, { ...spec, id: "job-2", idempotencyKey: "request-2" }, createdAt);
  jobs.reserve(admission, spec.id, createdAt);
  expect(() => jobs.reserve(admission, "job-2", createdAt)).toThrow("capacity_reserved");
});
it("recovers a worker crash with fenced retry and preserves incurred exposure/cost", async () => {
  const jobs = coordinator(); await jobs.admit(admission, spec, createdAt); const worker = jobs.reserve(admission, spec.id, createdAt);
  jobs.measure(admission, spec.id, worker.fence, { cpuSeconds: 0.1, peakMemoryBytes: null, artifactBytes: null, costMicros: "0" }, ["exposure-1"], later(1));
  jobs.recover(admission, spec.id, later(6)); const retry = jobs.reserve(admission, spec.id, later(6));
  expect(retry.attempt).toBe(2); expect(retry.measurements.cpuSeconds).toBe(0.1); expect(retry.exposureReceiptIds).toEqual(["exposure-1"]);
  expect(() => jobs.advance(admission, spec.id, worker.fence, "training", later(7))).toThrow("stale_worker_lease");
});
it("requires cancellation acknowledgement and never accepts late output", async () => {
  const jobs = coordinator(true); await jobs.admit(admission, spec, createdAt); const worker = jobs.reserve(admission, spec.id, createdAt);
  expect(jobs.cancel(admission, spec.id, later(1)).stage).toBe("cancel_requested");
  expect(() => jobs.advance(admission, spec.id, worker.fence, "training", later(2))).toThrow("invalid_job_transition");
  expect(jobs.acknowledgeCancel(admission, spec.id, worker.fence, later(2)).stage).toBe("canceled");
});
it("fails measured overruns and keeps unknown measurements null", async () => {
  const jobs = coordinator(); await jobs.admit(admission, spec, createdAt); const worker = jobs.reserve(admission, spec.id, createdAt);
  expect(worker.measurements.peakMemoryBytes).toBeNull();
  const result = jobs.measure(admission, spec.id, worker.fence, { cpuSeconds: 2, peakMemoryBytes: null, artifactBytes: null, costMicros: null }, [], later(1));
  expect(result.stage).toBe("failed"); expect(result.events.at(-1)?.reason).toBe("resource_limit_exceeded");
  expect(() => jobs.get({ ...admission, tenantId: "tenant-b" }, spec.id)).toThrow("not_found");
});
it("requires a trusted committed output receipt to complete", async () => {
  const jobs = coordinator(); await jobs.admit(admission, spec, createdAt); const worker = jobs.reserve(admission, spec.id, createdAt);
  jobs.advance(admission, spec.id, worker.fence, "evaluating", later(1)); jobs.advance(admission, spec.id, worker.fence, "publishing", later(2));
  expect(() => jobs.advance(admission, spec.id, worker.fence, "completed", later(3), "receipt-1")).toThrow("output_not_committed");
});

it("recovers a retained lease after a coordinator is recreated", async () => {
  const states = new Map<string, JobState>();
  const create = () => new JobCoordinator({ cpuSlots: 1, memoryBytes: 2048, gpuCount: 0 }, () => false, states);
  const first = create();
  await Promise.all([first.admit(admission, example, createdAt), first.admit(admission, example, createdAt)]);
  const lease = first.reserve(admission, example.id, createdAt);
  const restarted = create();
  expect(restarted.get(admission, example.id).events.map(({ stage }) => stage)).toEqual(["queued", "preparing"]);
  expect(restarted.recover(admission, example.id, later(6)).stage).toBe("queued");
  const retry = restarted.reserve(admission, example.id, later(6));
  expect(retry.fence).toBeGreaterThan(lease.fence);
  expect(() => first.advance(admission, example.id, lease.fence, "evaluating", later(7))).toThrow("stale_worker_lease");
});

it("commits one completion and preserves the accepted output across cancellation", async () => {
  const jobs = coordinator(true);
  await jobs.admit(admission, spec, createdAt);
  const { fence } = jobs.reserve(admission, spec.id, createdAt);
  jobs.advance(admission, spec.id, fence, "evaluating", later(1));
  jobs.advance(admission, spec.id, fence, "publishing", later(2));
  const done = jobs.advance(admission, spec.id, fence, "completed", later(3), "receipt-1");
  expect(done.outputReceiptId).toBe("receipt-1");
  expect(() => jobs.advance(admission, spec.id, fence, "completed", later(3), "receipt-2")).toThrow("stale_worker_lease");
  expect(jobs.cancel(admission, spec.id, later(4))).toEqual(done);
});

it("rejects completion when cancellation wins during receipt lookup", async () => {
  const jobs: JobCoordinator = new JobCoordinator({ cpuSlots: 1, memoryBytes: 2048, gpuCount: 0 }, () => {
    jobs.cancel(admission, spec.id, later(3));
    return true;
  });
  await jobs.admit(admission, spec, createdAt);
  const { fence } = jobs.reserve(admission, spec.id, createdAt);
  jobs.advance(admission, spec.id, fence, "evaluating", later(1));
  jobs.advance(admission, spec.id, fence, "publishing", later(2));
  expect(() => jobs.advance(admission, spec.id, fence, "completed", later(3), "receipt-1")).toThrow("job_changed_during_completion");
  const canceled = jobs.cancel(admission, spec.id, later(4));
  expect(canceled.outputReceiptId).toBeNull();
  expect(canceled.events.filter(({ stage }) => stage === "cancel_requested")).toHaveLength(1);
});
