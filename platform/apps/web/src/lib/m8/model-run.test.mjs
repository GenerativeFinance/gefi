import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { csvCell, exactText, factDifferences, modelRunBody, openModelRun, readable, unitName, readModelContract, replayModelRun, resultFacts, shownOutput, startModelRun, tableCsv, tableRows } from "./model-run.ts";

const scope = { tenantId: "10000000-0000-4000-8000-000000000001", projectId: "alpha" }, versionId = "growth-equity-1_0_0";
const digest = letter => letter.repeat(64), signal = () => new AbortController().signal;
const context = { scope, versionId, modelId: "20000000-0000-4000-8000-000000000001", modelVersion: 1 };
const attempt = { id: "attempt-1", runId: digest("a"), manifestId: digest("b"), parentAttemptId: null, createdAt: "2026-12-27T10:00:00.000Z" };
const input = { currency: "USD", minorDigits: 2, openingCashMinor: "100" };

function answers(change = {}) {
  const stored = { runId: attempt.runId, attemptId: attempt.id, manifestId: attempt.manifestId, modelVersionId: versionId, output: { currency: "USD", minorDigits: 2, valueMinor: "150" }, ...change.artifact };
  const bytes = Buffer.from(JSON.stringify(stored)), sha256 = createHash("sha256").update(bytes).digest("hex");
  const receipt = { id: "receipt-1", scope, runId: attempt.runId, attemptId: attempt.id, manifestId: attempt.manifestId, modelVersionId: versionId, createdAt: attempt.createdAt,
    artifact: { id: "artifact-1", bytes: bytes.length, sha256, mediaType: "application/json" }, ...change.receipt };
  const run = { runId: attempt.runId, attempt, receipt, result: { wire: { runId: attempt.runId, status: "passed" }, attemptId: attempt.id, manifestId: attempt.manifestId }, replayed: false, ...change.run };
  return { bytes, sha256, receipt, run };
}
function serve(t, item, change = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push({ path, init });
    if (path.endsWith("/artifact")) return new Response(change.bytes ?? item.bytes, { headers: { "x-content-sha256": change.header ?? item.sha256 } });
    if (path.endsWith("/replays")) return Response.json(change.replay, { status: change.status ?? 200 });
    if (init?.method === "POST") return Response.json(change.body ?? item.run, { status: change.status ?? 201 });
    if (path.includes("/attempts/")) return Response.json({ attempt, receipts: [item.receipt], evidence: change.evidence === undefined ? { id: "evidence-1", status: "passed" } : change.evidence });
    return Response.json({ runId: attempt.runId, manifestId: attempt.manifestId, modelVersionId: versionId, input, ...change.stored });
  });
  return calls;
}

test("starts a run with one key and shows only the bytes its receipt names", async t => {
  const item = answers(), calls = serve(t, item), body = modelRunBody(context, input, 512 * 1024);
  const run = await startModelRun(context, body, "key-1", signal());
  assert.equal(run.ok && run.data.status, "passed");
  assert.deepEqual(run.data.output, { currency: "USD", minorDigits: 2, valueMinor: "150" });
  assert.deepEqual(run.data.input, input);
  assert.equal(calls[0].path, "/api/control/v1/projects/alpha/model-registry/growth-equity-1_0_0/runs");
  assert.equal(calls[0].init.headers["Idempotency-Key"], "key-1");
  assert.equal(JSON.parse(calls[0].init.body).proofRequired, false);
  assert.equal(modelRunBody(context, input, 10), null);
});

test("refuses an answer for another run, project or version, and altered bytes", async t => {
  const body = modelRunBody(context, input, 512 * 1024);
  for (const change of [{ run: { runId: digest("c") } }, { receipt: { scope: { ...scope, projectId: "beta" } } }, { receipt: { modelVersionId: "ipo-1_0_0" } }, { run: { receipt: null } }]) {
    serve(t, answers(change));
    assert.deepEqual(await startModelRun(context, body, "key-1", signal()), { ok: false, status: 502, code: "answer_mismatch" });
    t.mock.restoreAll();
  }
  const item = answers();
  serve(t, item, { bytes: Buffer.from(item.bytes.toString().replace("150", "950")) });
  const altered = await startModelRun(context, body, "key-1", signal());
  assert.deepEqual([altered.data.output, altered.data.bytes, altered.data.unread], [null, null, "artifact_mismatch"]);
  t.mock.restoreAll();
  serve(t, answers({ artifact: { attemptId: "attempt-2" } }));
  assert.equal((await startModelRun(context, body, "key-1", signal())).data.unread, "artifact_mismatch");
});

test("keeps the service's own refusal", async t => {
  serve(t, answers(), { status: 409, body: { error: "valuation_activation_unavailable" } });
  assert.deepEqual(await startModelRun(context, "{\"input\":{}}", "key-1", signal()), { ok: false, status: 409, code: "valuation_activation_unavailable" });
});

test("reopens a stored run with its input, and shows no figures without the recorded outcome", async t => {
  const row = { runId: attempt.runId, attemptId: attempt.id, manifestId: attempt.manifestId }, item = answers();
  serve(t, item);
  const run = await openModelRun(scope, versionId, row, signal());
  assert.deepEqual([run.data.input, run.data.output.valueMinor, run.data.status], [input, "150", "passed"]);
  t.mock.restoreAll();
  serve(t, item, { evidence: null });
  assert.equal((await openModelRun(scope, versionId, row, signal())).code, "outcome_unavailable");
  t.mock.restoreAll();
  serve(t, item, { stored: { modelVersionId: "ipo-1_0_0" } });
  assert.equal((await openModelRun(scope, versionId, row, signal())).code, "answer_mismatch");
});

test("says why a model refused and which input it named, at once and when the run is opened again", async t => {
  const wire = { runId: attempt.runId, status: "failed", reason: "INVALID_AMOUNT" }, binding = { attemptId: attempt.id, manifestId: attempt.manifestId };
  const refused = limitations => ({ body: { ...answers().run, receipt: null, result: { wire, ...binding, limitations } } });
  serve(t, answers(), refused(["The model refused the input at periods.2.revenueMinor.", "Caller-supplied inputs only."]));
  const run = await startModelRun(context, modelRunBody(context, input, 1024), "key-1", signal());
  assert.deepEqual([run.data.status, run.data.reason, run.data.refusedAt, run.data.output], ["failed", "INVALID_AMOUNT", "periods.2.revenueMinor", null]);
  t.mock.restoreAll();
  serve(t, answers(), refused(["Caller-supplied inputs only."]));
  assert.equal((await startModelRun(context, modelRunBody(context, input, 1024), "key-1", signal())).data.refusedAt, null);
  t.mock.restoreAll();
  const row = { runId: attempt.runId, attemptId: attempt.id, manifestId: attempt.manifestId };
  serve(t, answers(), { evidence: { id: "evidence-1", status: "failed", reason: "INVALID_AMOUNT", refusedAt: "periods.2.revenueMinor" } });
  const again = await openModelRun(scope, versionId, row, signal());
  assert.deepEqual([again.data.status, again.data.reason, again.data.refusedAt], ["failed", "INVALID_AMOUNT", "periods.2.revenueMinor"]);
});

test("reads a replay that failed, and never one that claims a match it does not state", async t => {
  const replay = { mode: "exact_replay", status: "failed", reason: "output_digest_mismatch", manifestId: attempt.manifestId, outputMatch: false, outputDigest: digest("d") };
  serve(t, answers(), { status: 422, replay: { runId: attempt.runId, completedAt: attempt.createdAt, replay } });
  const failed = await replayModelRun(scope, versionId, attempt, "key-2", signal());
  assert.deepEqual([failed.ok, failed.data.status, failed.data.finished], [true, "failed", true]);
  t.mock.restoreAll();
  serve(t, answers(), { replay: { runId: attempt.runId, completedAt: attempt.createdAt, replay: { ...replay, status: "passed" } } });
  assert.equal((await replayModelRun(scope, versionId, attempt, "key-2", signal())).ok, false);
});

test("a contract for another version is not used", async () => {
  const served = { id: versionId, version: "growth-equity-1.0.0", execution: { status: "available" }, run: { maxRequestBytes: 1000 },
    contract: { contractVersion: "gefi.model-contract.v1", modelVersionId: versionId, modelDefinitionId: "model-growth", experimentId: "GF-M29", permittedUse: [], limitations: [],
      units: null, horizon: null, rounding: null, missingValues: null, dataRequirement: "undeclared", inputSchema: {}, validation: { refusalCodes: null, refusalNotes: null }, result: { tables: [] } } };
  const from = body => async () => Response.json(body);
  assert.equal((await readModelContract(scope, versionId, signal(), from(served))).kind, "ok");
  assert.equal((await readModelContract(scope, versionId, signal(), from({ ...served, contract: { ...served.contract, modelVersionId: "ipo-1_0_0" } }))).kind, "malformed");
});

test("writes values for reading without losing a digit", () => {
  const usd = { currency: "USD", minorDigits: 2 };
  assert.deepEqual([readable("cashMinor", "-123456789012345678", usd), readable("cashMinor", "5", usd), readable("cashMinor", "1500", null), readable("ratePpm", 52500, usd), readable("ratePpm", -5, usd)],
    ["−1,234,567,890,123,456.78 USD", "0.05 USD", "1,500 minor units", "5.25%", "−0.0005%"]);
  assert.deepEqual([readable("dscr", { status: "finite", numerator: "5", denominator: "4" }, usd), readable("dscr", { status: "no_debt", numerator: null, denominator: null }, usd), readable("x", null, usd), exactText({ numerator: 1, denominator: 3 })],
    ["5/4 (about 1.25)", "No debt", "No value", "1/3"]);
  // A price of 100 cents never reads as 100 dollars.
  assert.deepEqual([readable("conversionPriceExactMinorPerShare", { numerator: "100", denominator: "1" }, usd), readable("payoutExactMinor", { numerator: "1", denominator: "2" }, usd)],
    ["100 minor units", "1/2 (about 0.5) minor units"]);
});

test("exports every row of a table, with its parent, and no formula", () => {
  const output = { groups: [{ id: "a", rows: [{ on: "2027-01-01", valueMinor: "-5", note: "=1+1" }] }, { id: "b", rows: [{ on: "2028-01-01", valueMinor: null, note: "x,\"y\"" }] }], total: "7", codes: ["p", "q"] };
  const table = { path: "groups[].rows[]", axis: { field: "on", kind: "date" }, fields: ["on", "valueMinor", "note"].map(name => ({ name, kind: "text", unit: null })) };
  assert.deepEqual(tableRows(table, output).map(row => row.group), ["groups a", "groups b"]);
  assert.equal(tableCsv(table, output), "parent,on,valueMinor,note\r\ngroups a,2027-01-01,-5,'=1+1\r\ngroups b,2028-01-01,,\"x,\"\"y\"\"\"\r\n");
  assert.deepEqual([csvCell("-1/3"), csvCell("-cmd"), csvCell("@x")], ["-1/3", "'-cmd", "'@x"]);
  assert.deepEqual(resultFacts(output).map(fact => [fact.path, fact.value]), [["total", "7"], ["codes", "p, q"]]);
  assert.deepEqual(factDifferences({ total: "9223372036854775807", same: 1 }, { total: "9223372036854775806", same: 1 }).map(row => row.change), ["-1"]);
});

test("a list of ratios is one single value and shows in a comparison", () => {
  const ratios = (...tops) => ({ coverage: tops.map(top => ({ numerator: top, denominator: "2" })), rows: [{ a: "1" }] });
  assert.deepEqual(resultFacts(ratios("1", "3")), [{ path: "coverage", name: "coverage", value: "1/2, 3/2" }]);
  assert.deepEqual(factDifferences(ratios("1"), ratios("5")).map(row => [row.before, row.after]), [["1/2", "5/2"]]);
});

test("shows the exact ratio of a value sent with its rounded number, and leaves the echoed inputs to the form", () => {
  const half = { numerator: "1", denominator: "2" };
  assert.deepEqual(shownOutput({ input: { a: 1 }, spread: { exact: half, value: 0.5 }, rows: [{ level: { exact: half, value: 0.5 }, gone: null }], own: { exact: "yes", value: 1 } }),
    { spread: half, rows: [{ level: half, gone: null }], own: { exact: "yes", value: 1 } });
});

test("a value inside a group of a row takes the group's unit only when it has none itself", () => {
  const names = [["free.closingMinor", "currency_minor"], ["calledMinor.min", "currency_minor"], ["calledMinor.nonzeroCount", null]].map(([name, unit]) => unitName({ name, unit }));
  assert.deepEqual(names, ["free.closingMinor", "calledMinor", "calledMinor.nonzeroCount"]);
  assert.deepEqual(names.map((name) => readable(name, "1500", { currency: "USD", minorDigits: 2 })), ["15.00 USD", "15.00 USD", "1500"]);
});
