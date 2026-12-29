import assert from "node:assert/strict";
import { test } from "node:test";
import { RunwayRequestError } from "./runway-run.ts";
import { runwayAttempts, runwayReadProblem, runwayRequestDigest, runwaySubmitProblem, submitRunway } from "./runway-submission.ts";

const scope = (userId) => ({ tenantId: "org", userId, projectId: "alpha", versionId: "runway-1_0_0" });
function storage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
const counter = () => { let n = 0; return () => `key-${++n}`; };
const body = JSON.stringify({ input: { cash: { openingCashMinor: "987654321" } }, modelId: "m" });

test("the same request reuses its key after a reload and only a chosen new attempt changes it", async () => {
  const store = storage(), keys = counter(), digest = await runwayRequestDigest(body);
  const first = runwayAttempts(scope("reload"), store, keys).begin(digest);
  assert.deepEqual([first.attempt.key, first.reused, first.attempt.status], ["key-1", false, "sent"]);
  const reloaded = runwayAttempts(scope("reload"), store, keys);
  const again = reloaded.begin(digest);
  assert.deepEqual([again.attempt.key, again.reused], ["key-1", true]);
  assert.equal(reloaded.begin(await runwayRequestDigest(body + " ")).attempt.key, "key-2");
  assert.equal(reloaded.begin(digest).attempt.key, "key-1", "returning to an earlier request finds its own key");
  assert.equal(reloaded.begin(digest, true).attempt.key, "key-3");
  assert.equal(reloaded.begin(digest).attempt.key, "key-3");
});

test("storage holds the key, digest, status and receipt ID and never the inputs", async () => {
  const store = storage(), attempts = runwayAttempts(scope("inputs"), store, counter());
  const { attempt } = attempts.begin(await runwayRequestDigest(body));
  attempts.settle(attempt.key, "receipt-one");
  const [[, saved]] = store.values;
  assert.doesNotMatch(saved, /987654321|openingCashMinor/);
  assert.deepEqual(Object.keys(JSON.parse(saved)[0]).sort(), ["digest", "key", "receiptId", "status"]);
  assert.equal(attempts.lastStored().receiptId, "receipt-one");
});

test("an attempt without a result keeps its key, and a refused first request can be dropped", async () => {
  const attempts = runwayAttempts(scope("settle"), storage(), counter());
  const { attempt } = attempts.begin(await runwayRequestDigest(body));
  attempts.settle(attempt.key, null);
  assert.deepEqual([attempts.last().status, attempts.last().receiptId, attempts.lastStored()], ["no_result", null, null]);
  attempts.drop(attempt.key);
  assert.equal(attempts.last(), null);
});

test("organizations, users, projects and versions never share a key", async () => {
  const store = storage(), keys = counter(), digest = await runwayRequestDigest(body);
  const base = scope("one");
  for (const other of [base, { ...base, tenantId: "other" }, { ...base, userId: "two" }, { ...base, projectId: "beta" }, { ...base, versionId: "runway-2" }])
    assert.equal(runwayAttempts(other, store, keys).begin(digest).reused, false);
  assert.equal(store.values.size, 5);
});

test("refused, missing or damaged storage still keeps the key while the page is open", async () => {
  const digest = await runwayRequestDigest(body);
  const refuse = () => { throw new Error("blocked"); };
  for (const [name, store] of [["blocked", { getItem: refuse, setItem: refuse }], ["absent", null],
    ["damaged", { getItem: () => "{not json", setItem() {} }]]) {
    const keys = counter();
    const first = runwayAttempts(scope(name), store, keys).begin(digest);
    assert.equal(runwayAttempts(scope(name), store, keys).begin(digest).attempt.key, first.attempt.key, name);
  }
  const forged = { getItem: () => JSON.stringify([null, { key: "x", digest: "short", status: "stored", receiptId: null }]), setItem() {} };
  assert.equal(runwayAttempts(scope("forged"), forged).last(), null);
});

test("each refusal says what to do, and only an unknown outcome offers both choices", () => {
  for (const status of [0, 499, 502, 503, 504]) assert.equal(runwaySubmitProblem(status, "control_api_unavailable").retry, "same_or_new");
  assert.equal(runwaySubmitProblem(409, "idempotency_conflict").retry, "new");
  const texts = ["idempotency_conflict", "valuation_model_revision_changed", "valuation_activation_unavailable", "dataset_input_mismatch", "model_version_suspended", "model_use_not_current"]
    .map((code) => runwaySubmitProblem(409, code).text);
  assert.equal(new Set(texts).size, 6);
  for (const status of [400, 401, 403, 404, 413]) assert.equal(runwaySubmitProblem(status, "").retry, null);
  assert.notEqual(runwayReadProblem(403), runwayReadProblem(502));
});

const refuse = (status, code) => async () => { throw new RunwayRequestError(status, code); };

test("a refused new attempt gives back the key of the earlier unconfirmed request", async () => {
  const attempts = runwayAttempts(scope("give-back"), storage(), counter()), digest = await runwayRequestDigest(body);
  assert.equal((await submitRunway(attempts, digest, false, refuse(503, "control_api_unavailable"))).refused, false);
  const before = attempts.last();
  const refused = await submitRunway(attempts, digest, true, refuse(401, "unauthorized"));
  assert.equal(refused.refused, true);
  assert.match(refused.problem.text, /may already be stored/);
  assert.deepEqual(attempts.last(), before);
  let sent;
  await submitRunway(attempts, digest, false, async (key) => { sent = key; return { receipt: { id: "receipt-one" } }; });
  assert.equal(sent, before.key, "running it again finds the first request, not a second run");
  assert.equal(attempts.lastStored().receiptId, "receipt-one");
});

test("a refused check keeps its key and says the earlier send may be stored; a refused first request leaves nothing", async () => {
  const attempts = runwayAttempts(scope("check"), storage(), counter()), digest = await runwayRequestDigest(body);
  const first = await submitRunway(attempts, digest, false, refuse(409, "valuation_model_revision_changed"));
  assert.doesNotMatch(first.problem.text, /may already be stored/);
  assert.equal(attempts.last(), null);
  await submitRunway(attempts, digest, false, async () => { throw new TypeError("network"); });
  const { key } = attempts.last();
  const checked = await submitRunway(attempts, digest, false, refuse(409, "valuation_model_revision_changed"));
  assert.match(checked.problem.text, /may already be stored/);
  assert.equal(attempts.last().key, key);
});

test("an attempt stored without a receipt is settled as no result", async () => {
  const attempts = runwayAttempts(scope("empty"), storage(), counter());
  assert.equal((await submitRunway(attempts, await runwayRequestDigest(body), false, async () => ({ receipt: null }))).kind, "answered");
  assert.equal(attempts.last().status, "no_result");
});
