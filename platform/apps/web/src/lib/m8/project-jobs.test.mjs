import assert from "node:assert/strict";
import test from "node:test";
import { cancelJob, cancelOutcome, eventText, readJob, readJobs } from "./project-jobs.ts";

const job = (change = {}) => ({ jobId: "job-1", projectId: "north", runId: "run-1", manifestId: "a".repeat(64), status: "running", stage: "evaluating", revision: 3,
  capacityHeld: true, attempt: 1, maxAttempts: 2, submittedAt: "2026-12-25T10:00:00.000Z", updatedAt: "2026-12-25T10:01:00.000Z", result: { status: "none" }, canCancel: true,
  history: [{ stage: "queued", at: "2026-12-25T10:00:00.000Z", reason: null, attempt: 0 }], ...change });
const signal = new AbortController().signal;
const answers = (...list) => {
  const calls = [];
  return { calls, fetcher: async (url, init) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    const next = list.shift();
    if (next instanceof Error) throw next;
    return Response.json(next.body, { status: next.status ?? 200 });
  } };
};

test("a job or list that names another project or job is refused", async () => {
  assert.equal((await readJob("north", "job-1", signal, answers({ body: job() }).fetcher)).kind, "ok");
  assert.equal((await readJob("north", "job-1", signal, answers({ body: job({ jobId: "job-2" }) }).fetcher)).kind, "malformed");
  assert.equal((await readJob("north", "job-1", signal, answers({ body: job({ projectId: "south" }) }).fetcher)).kind, "malformed");
  assert.equal((await readJobs("north", signal, answers({ body: { total: 1, jobs: [job({ projectId: "south" })] } }).fetcher)).kind, "malformed");
  assert.equal((await readJob("north", "job-1", signal, answers({ status: 404, body: { error: "not_found" } }).fetcher)).kind, "not_found");
});

test("a lost answer to a cancellation is settled by reading the job, and is never sent twice", async () => {
  const lost = answers(new TypeError("network"), { body: job({ status: "stopping", canCancel: false }) });
  const result = await cancelJob("north", "job-1", signal, lost.fetcher);
  assert.deepEqual(lost.calls, ["POST /api/control/v1/projects/north/jobs/job-1/cancellation", "GET /api/control/v1/projects/north/jobs/job-1"]);
  assert.equal(result.data.status, "stopping");
  assert.match(cancelOutcome(result.data, result.answerLost), /answer .* was lost.*stop was requested/);
  const refused = answers({ status: 403, body: { error: "permission_denied" } });
  assert.equal((await cancelJob("north", "job-1", signal, refused.fetcher)).kind, "denied");
  assert.equal(refused.calls.length, 1);
});

test("the outcome comes from the record: stopping is not stopped, and a finished job was not cancelled", () => {
  assert.equal(cancelOutcome({ status: "stopping" }), "The stop was requested.");
  assert.equal(cancelOutcome({ status: "canceled" }), "The job is stopped.");
  assert.match(cancelOutcome({ status: "completed" }), /already completed, so nothing was cancelled/);
  assert.match(cancelOutcome({ status: "running" }, true), /still running/);
  assert.equal(eventText({ stage: "queued", reason: "lease_expired" }), "queued (worker stopped answering)");
});
