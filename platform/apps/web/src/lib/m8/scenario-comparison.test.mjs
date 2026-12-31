import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, test } from "node:test";
import { canonical } from "@gefi/schemas/domain/common";
import { changedInput, changesFor, comparisonErrorText, comparisonReason, listComparisons, readComparison, readSlot, resumeComparison, saveComparison } from "./scenario-comparison.ts";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const signal = new AbortController().signal, scope = { projectId: "p", tenantId: "t" }, hash = text => createHash("sha256").update(text).digest("hex");
const input = { currency: "USD", openingCashMinor: "100", churnPpm: 5, periods: [{ leads: 1 }, { leads: 2 }] }, ID = "11111111-1111-4111-8111-111111111111";
const slot = (id, more = {}) => ({ id, name: id, changes: [], inputSha256: hash(canonical(input)), attempt: 1, state: "pending", reason: null, run: null, ...more });
const saved = { id: ID, projectId: "p", name: "Plan", versionId: "v", modelId: "m", modelVersion: 1, revision: 2, input, slots: [slot("base"), slot("s1")], stale: null, complete: false, mayResume: true, updatedAt: "2026-12-31T00:00:00.000Z" };
/** Answers each request in turn, and keeps what was asked. */
const serve = (...answers) => { const asked = []; globalThis.fetch = async (url, init = {}) => { asked.push({ url, method: init.method ?? "GET", key: init.headers?.["Idempotency-Key"], body: init.body && JSON.parse(init.body) });
  const { status = 200, body } = answers.length > 1 ? answers.shift() : answers[0]; return new Response(JSON.stringify(body), { status }); }; return asked; };

test("a scenario is the base with its values replaced, and nothing else", () => {
  assert.deepEqual(changedInput(input, [{ path: "periods.1.leads", value: 9 }]), { ...input, periods: [{ leads: 1 }, { leads: 9 }] });
  assert.equal(input.periods[1].leads, 2, "the base stays");
  for (const path of ["missing", "periods.2.leads", "constructor.name", "currency.length"]) assert.equal(changedInput(input, [{ path, value: 1 }]), null, path);
  assert.deepEqual(changesFor(input, { ...input, churnPpm: 7 }, ["churnPpm"]), [{ path: "churnPpm", value: 7 }]);
  assert.equal(changesFor(input, { ...input, churnPpm: 7, currency: "EUR" }, ["churnPpm"]), null, "another value changed too");
  assert.equal(changesFor(input, input, ["periods"]), null, "a list is no single value");
});

test("an answer for another project, version or comparison is not shown", async () => {
  serve({ body: saved });
  assert.equal((await readComparison(scope, "v", ID, signal)).data.revision, 2);
  for (const other of [{ projectId: "q" }, { versionId: "w" }, { id: "22222222-2222-4222-8222-222222222222" }]) {
    serve({ body: { ...saved, ...other } });
    assert.equal((await readComparison(scope, "v", ID, signal)).code, "answer_mismatch");
  }
});

test("saving sends the plan with its key, and resuming names the revision", async () => {
  const plan = { name: "Plan", versionId: "v", modelId: "m", modelVersion: 1, input, variants: [] }, path = "/api/control/v1/projects/p/scenario-comparisons";
  const asked = serve({ body: saved });
  await saveComparison(scope, plan, null, "k1", signal);
  await saveComparison(scope, plan, { id: ID, revision: 2 }, "k2", signal);
  await resumeComparison(scope, saved, false, signal);
  assert.deepEqual(asked, [{ url: path, method: "POST", key: "k1", body: plan }, { url: `${path}/${ID}/revisions`, method: "POST", key: "k2", body: { expectedRevision: 2, plan } },
    { url: `${path}/${ID}/resumptions`, method: "POST", key: undefined, body: { revision: 2, retryFailed: false } }]);
});

test("the list keeps this version's comparisons and counts the ones that cannot be shown", async () => {
  const item = { id: ID, name: "Plan", versionId: "v", modelId: "m", revision: 1, scenarios: 2, createdBy: "u", updatedAt: "2026-12-31" };
  serve({ body: { comparisons: [item, { ...item, versionId: "w" }, { id: ID, unavailable: "comparison_history_changed" }] } });
  assert.deepEqual((await listComparisons(scope, "v", signal)).data, { saved: [{ id: ID, name: "Plan", revision: 1, scenarios: 2, updatedAt: "2026-12-31" }], unreadable: 1 });
});

test("figures come only from the exact recorded run", async () => {
  const [runId, manifestId] = ["a", "b"].map(letter => letter.repeat(64)), at = "2026-12-31T00:00:00.000Z";
  const attempt = { id: "a1", runId, manifestId, parentAttemptId: null, createdAt: at }, run = { runId, attemptId: "a1", manifestId, status: "failed", receiptId: null, artifactSha256: null };
  const kept = { runId, manifestId, modelVersionId: "v", input }, evidence = { attempt, receipts: [], evidence: { status: "failed", reason: "SOME_REASON" } };
  const answer = (first = kept, second = evidence) => { globalThis.fetch = async url => new Response(JSON.stringify(url.includes("/attempts/") ? second : first)); };
  answer();
  const item = slot("s1", { state: "failed", reason: "SOME_REASON", run }), good = await readSlot(scope, "v", item, signal);
  assert.equal(good.run.runId, runId);
  assert.equal(good.missing, "No result. Some reason");
  for (const [first, second, changed] of [[{ ...kept, input: { ...input, churnPpm: 6 } }], [{ ...kept, input: null }], [kept, { ...evidence, evidence: { status: "blocked", reason: "x" } }], [kept, evidence, { ...item, run: { ...run, artifactSha256: "c".repeat(64) } }]]) {
    answer(first, second);
    const wrong = await readSlot(scope, "v", changed ?? item, signal);
    assert.deepEqual([wrong.run, wrong.failure.code], [null, "answer_mismatch"]);
  }
  globalThis.fetch = async () => new Response('{"error":"forbidden"}', { status: 403 });
  assert.match((await readSlot(scope, "v", item, signal)).missing, /^Not shown\. This session may not/);
  globalThis.fetch = () => assert.fail("a scenario without a run asks for nothing");
  assert.equal((await readSlot(scope, "v", slot("s1"), signal)).missing, "Not run yet");
});

test("every reason has words, and an unknown one is still said", () => {
  assert.match(comparisonErrorText({ status: 409, code: "comparison_revision_changed" }), /newer revision/);
  assert.match(comparisonErrorText({ status: 401, code: "x" }), /session has ended/);
  assert.equal(comparisonReason("MISSING_POOL_OUTCOME"), "Missing pool outcome");
});
