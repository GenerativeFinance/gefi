import assert from "node:assert/strict";
import test from "node:test";
import { compareHistory, historyHref, parseHistoryLink, readExperimentHistory, readOlder } from "./experiment-history.ts";

const D = (letter) => letter.repeat(64);
const scope = { tenantId: "org-1", projectId: "PRJ-014" };
const AT = "2026-12-29T01:00:00.000Z";
const metric = (value, extra = {}) => ({ id: "error", value, unit: "EUR", denominator: 10, interval: null, ...extra });
const result = (name, extra = {}) => ({
  schemaVersion: "gefi.domain.v1", id: `result-${name}`, experimentId: "exp-1", experimentVersion: "v1", scope,
  wire: { schemaVersion: "gefi.contracts.v1", runId: `run-${name}`, status: "failed", reason: "above_limit", sourceRevision: "b".repeat(40) },
  attemptId: `attempt-${name}`, parentAttemptId: null, manifestId: D("a"), environmentDigest: D("c"), dataVersions: ["snap-1"],
  configurationDigest: D("d"), criteriaDigest: D("e"), metrics: [metric(2)], artifacts: [], suite: null, processExitCode: 0,
  startedAt: AT, completedAt: AT, states: { computation: "failed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
  limitations: ["Synthetic fixture."], ...extra,
});
const base = "/v1/projects/PRJ-014", list = `${base}/experiments/exp-1?limit=20`, link = { projectId: "PRJ-014", resultId: "result-a" };

async function withApi(routes, work) {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = url.replace("/api/control", "");
    calls.push([init.method ?? "GET", path]);
    const [status, body] = routes[path] ?? [404, { error: "not_found" }];
    return new Response(JSON.stringify(body), { status });
  };
  try { return [await work(), calls]; } finally { globalThis.fetch = original; }
}
const api = (rows, next = null, more = {}) => ({ "/v1/projects": [200, { organizationId: "org-1", projectIds: ["PRJ-014"] }],
  [`${base}/evidence/result-a`]: [200, result("a")], [list]: [200, { results: rows, next }], ...more });

test("the opened result names the experiment; nothing else is asked and nothing is written", async () => {
  const rows = [result("b"), result("a")];
  const [state, calls] = await withApi(api(rows), () => readExperimentHistory(link));
  assert.equal(state.kind, "history");
  assert.deepEqual(state.rows.map((row) => row.id), ["result-b", "result-a"]);
  assert.deepEqual(calls, [["GET", "/v1/projects"], ["GET", `${base}/evidence/result-a`], ["GET", list]]);
});

test("a malformed link asks nothing, and a link opens its own result", () => {
  for (const pair of [["PRJ-014", "../x"], [null, "result-a"], ["PRJ 014", "result-a"], ["PRJ-014", ""]]) assert.equal(parseHistoryLink(...pair), null);
  assert.equal(historyHref("PRJ-014", "result-a"), "/evidence/experiment?project=PRJ-014&result=result-a#experiment-history");
});

test("a closed project, a missing result and access that ends between two reads show no row", async () => {
  const closed = await withApi({ "/v1/projects": [200, { organizationId: "org-1", projectIds: [] }] }, () => readExperimentHistory(link));
  assert.equal(closed[0].kind, "no_current_access");
  assert.equal(closed[1].length, 1);
  const [missing] = await withApi(api([], null, { [`${base}/evidence/result-a`]: [404, { error: "not_found" }] }), () => readExperimentHistory(link));
  assert.equal(missing.kind, "not_found");
  const [ended] = await withApi(api([], null, { [list]: [404, { error: "not_found" }] }), () => readExperimentHistory(link));
  assert.deepEqual(Object.keys(ended).sort(), ["kind", "text"]);
  const [down] = await withApi(api([], null, { [list]: [503, { error: "evidence_integrity_unavailable" }] }), () => readExperimentHistory(link));
  assert.deepEqual(down, { kind: "unavailable", status: 503, code: "evidence_integrity_unavailable" });
});

test("rows of another project, organization or experiment refuse the whole answer", async () => {
  const forged = [{ scope: { ...scope, projectId: "PRJ-001" } }, { scope: { ...scope, tenantId: "org-2" } }, { experimentId: "exp-2" }];
  for (const extra of forged) {
    const [state] = await withApi(api([result("a"), result("b", extra)]), () => readExperimentHistory(link));
    assert.deepEqual(state, { kind: "unavailable", status: 502, code: "history_identity_mismatch" });
  }
  for (const extra of [{ id: "result-z" }, { scope: { ...scope, tenantId: "org-2" } }]) {
    const [state] = await withApi(api([result("a")], null, { [`${base}/evidence/result-a`]: [200, result("a", extra)] }), () => readExperimentHistory(link));
    assert.equal(state.code, "result_identity_mismatch");
  }
  const [changed] = await withApi(api([result("a", { limitations: ["Another text."] })]), () => readExperimentHistory(link));
  assert.equal(changed.code, "history_record_mismatch");
  const [twice] = await withApi(api([result("b"), result("b")]), () => readExperimentHistory(link));
  assert.equal(twice.code, "history_page_mismatch");
  const [cursor] = await withApi(api([result("b"), result("a")], "result-x"), () => readExperimentHistory(link));
  assert.equal(cursor.code, "history_page_mismatch");
});

test("older results are added in service order, and a refusal replaces everything", async () => {
  const [first] = await withApi(api([result("c"), result("b")], "result-b"), () => readExperimentHistory(link));
  assert.equal(first.next, "result-b");
  const older = `${list}&after=result-b`;
  const [all] = await withApi({ [older]: [200, { results: [result("a")], next: null }] }, () => readOlder(first));
  assert.deepEqual([all.rows.map((row) => row.id), all.next], [["result-c", "result-b", "result-a"], null]);
  const [gone] = await withApi({ [older]: [404, { error: "not_found" }] }, () => readOlder(first));
  assert.equal(gone.kind, "not_found");
  assert.equal(gone.rows, undefined);
  const [loop] = await withApi({ [older]: [200, { results: [result("c")], next: null }] }, () => readOlder(first));
  assert.equal(loop.code, "history_page_mismatch");
});

test("equal records give a difference and no better one", () => {
  assert.deepEqual(compareHistory(result("a"), result("b", { metrics: [metric(1.7)] })),
    { ok: true, metrics: [{ id: "error", unit: "EUR", denominator: 10, first: 2, second: 1.7, difference: -0.3 }] });
});

test("anything that changes what a number means gives a reason and no difference", () => {
  const cases = [
    [{ experimentVersion: "v2" }, /versions differ/], [{ criteriaDigest: D("f") }, /same name/], [{ dataVersions: ["snap-2"] }, /data versions/],
    [{ configurationDigest: D("f") }, /Currency, horizon/], [{ manifestId: D("f") }, /manifest/], [{ environmentDigest: D("f") }, /environment/],
    [{ metrics: [metric(1, { unit: "USD" })] }, /different units/], [{ metrics: [metric(1, { denominator: 11 })] }, /different counts/],
    [{ metrics: [metric(1, { denominator: null })] }, /different counts/], [{ metrics: [metric(null)] }, /no value/], [{ metrics: [] }, /no measurements/],
    [{ metrics: [metric(1), metric(1, { id: "extra" })] }, /same measurements/], [{ metrics: [metric(1, { id: "extra" })] }, /same measurements/],
    [{ attemptId: "attempt-a" }, /two different attempts/], [{ experimentId: "exp-2" }, /different experiments/],
    [{ scope: { ...scope, projectId: "PRJ-001" } }, /different experiments or projects/],
  ];
  for (const [extra, reason] of cases) for (const pair of [[result("a"), result("b", extra)], [result("b", extra), result("a")]]) {
    const answer = compareHistory(...pair);
    assert.equal(answer.ok, false);
    assert.match(answer.reason, reason);
    assert.equal(answer.metrics, undefined);
  }
});
