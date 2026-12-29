import assert from "node:assert/strict";
import test from "node:test";
import { bytesText, costText, readJobMeasurements, secondsText } from "./job-observations.ts";

const at = "2026-12-25T10:00:00.000Z", AUTHORITY = "evidence_only_no_acceptance_or_executionStopped_authority";
const record = (attempt, sequence, change = {}, execution = {}) => ({
  execution: { tenant_id: "00000000-0000-4000-8000-000000000001", project_id: "north", job_id: "job-1", attempt_id: `try-${attempt}`, worker_subject: `worker-${attempt}`, fence: attempt, ...execution },
  observationSequence: sequence, event: "worker_ready", earlyRejection: null, pid: 41, keyContextId: "key", nativeOperationWallSeconds: null,
  observedProcessPeakRssBytes: null, wait4ResidentLifetimePeakRssBytes: null, recordedAt: at, recordedBy: "someone", recordDigest: "d", ...change });
const row = (attempt, observations = [], summary = {}, change = {}) => ({ attemptId: `try-${attempt}`, attempt, workerSubject: `worker-${attempt}`, fence: attempt, reservedAt: at, observations,
  summary: { processes: {}, peakObservedRssBytes: null, perAttemptCpuSeconds: null, costMicros: null, gpuUsage: null, ...summary }, ...change });
const read = async (body, status = 200) => { const calls = []; const result = await readJobMeasurements("north", "job-1", new AbortController().signal,
  async (url, init) => { calls.push(`${init.method ?? "GET"} ${url}`); return Response.json(body, { status }); }); return { ...result, calls }; };
const list = (...attempts) => ({ jobId: "job-1", authority: AUTHORITY, attempts });
const kind = async body => (await read(body)).kind;

test("attempts and events are put in order, and a retry stays separate", async () => {
  const { kind, data, calls } = await read(list(row(2, []), row(1, [
    record(1, 7, { event: "supervisor_shutdown", wait4ResidentLifetimePeakRssBytes: 300 }), record(1, 2, { event: "native_operation_observed", nativeOperationWallSeconds: 1.25, observedProcessPeakRssBytes: 500 }), record(1, 0)],
  { peakObservedRssBytes: 500, processes: { "41:key": { residentLifetimeUserCpuSeconds: 0, residentLifetimeSystemCpuSeconds: null } } })));
  assert.equal(kind, "ok");
  assert.deepEqual(calls, ["GET /api/control/v1/projects/north/jobs/job-1/observations"]);
  assert.deepEqual(data.map(one => [one.attempt, one.peakBytes, one.events.map(event => event.text)]),
    [[1, 500, ["Worker ready", "Calculation observed, took 1.25 s", "Worker shutdown observed"]], [2, null, []]]);
  assert.deepEqual(data[0].processes, [{ user: 0, system: null }]);
  // Nothing about the worker, the process or the recorder reaches the page.
  assert.doesNotMatch(JSON.stringify(data), /worker-|try-|someone|41|key/);
});

test("a record under the wrong project, job, attempt, worker or fence is refused with the whole answer", async () => {
  assert.equal(await kind(list(row(1, [record(1, 0)]))), "ok");
  for (const wrong of [{ project_id: "south" }, { job_id: "job-2" }, { attempt_id: "try-2" }, { worker_subject: "worker-2" }, { fence: 2 }])
    assert.equal(await kind(list(row(1, [record(1, 0, {}, wrong)]))), "malformed", JSON.stringify(wrong));
  assert.equal(await kind({ ...list(), jobId: "job-2" }), "malformed");
});

test("an unknown authority, a repeated attempt or event, a wrong peak and an unknown event are refused", async () => {
  assert.equal(await kind({ ...list(), authority: "execution_stopped" }), "malformed");
  assert.equal(await kind(list(row(1), row(1))), "malformed");
  assert.equal(await kind(list(row(1), row(2, [], {}, { attemptId: "try-1" }))), "malformed");
  assert.equal(await kind(list(row(1, [record(1, 3), record(1, 3)]))), "malformed");
  assert.equal(await kind(list(row(1, [record(1, 0, { observedProcessPeakRssBytes: 10 })], { peakObservedRssBytes: 11 }))), "malformed");
  assert.equal(await kind(list(row(1, [record(1, 0, { event: "accepted" })]))), "malformed");
  assert.equal(await kind(list(row(1, [], { gpuUsage: 3 }))), "malformed");
});

test("refusals keep their own meaning", async () => {
  for (const [status, expected] of [[401, "signed_out"], [403, "denied"], [404, "not_found"], [503, "unavailable"]]) assert.equal((await read({ error: "x" }, status)).kind, expected);
});

test("a missing measurement is not zero", () => {
  assert.deepEqual([bytesText(null), secondsText(null), costText(null)], ["Not available", "Not available", "Not available"]);
  assert.deepEqual([bytesText(0), secondsText(0), costText(0)], ["0 bytes", "0 s", "0 millionths, currency not stated"]);
  assert.equal(bytesText(13_107_200), "12.5 MiB (13,107,200 bytes)");
});
