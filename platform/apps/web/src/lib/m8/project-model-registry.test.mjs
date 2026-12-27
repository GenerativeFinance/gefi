// #82: the registry adapter keeps each failure distinct and never shows an unverified or substituted resource.
import assert from "node:assert/strict";
import test from "node:test";
import { registry, version } from "../../../scripts/fixtures/project-model-registry.mjs";
import { FAILURE_DETAILS, FAILURE_MESSAGES, OFFLINE_MESSAGE, executionSummary, failureFor, isId, readProjectModelVersion, readProjectRegistry, registrySummary } from "./project-model-registry.ts";

const reply = (status, body) => async () => new Response(body === undefined ? null : JSON.stringify(body), { status });
const signal = () => new AbortController().signal;

test("a valid registry and version parse; the request is scoped to the project and version", async () => {
  const seen = [];
  const fetcher = async (path) => (seen.push(path), new Response(JSON.stringify(path.endsWith("/v2") ? version("v2") : registry(["v1", "v2"]))));
  const list = await readProjectRegistry("alpha", signal(), fetcher);
  assert.equal(list.kind, "ok");
  assert.deepEqual(list.data.versions.map((v) => v.id), ["v1", "v2"]);
  const detail = await readProjectModelVersion("alpha", "v2", signal(), fetcher);
  assert.equal(detail.kind, "ok");
  assert.deepEqual(seen, ["/api/control/v1/projects/alpha/model-registry", "/api/control/v1/projects/alpha/model-registry/v2"]);
});

test("each HTTP failure keeps its own meaning", async () => {
  for (const [status, kind] of [[401, "signed_out"], [403, "denied"], [404, "not_found"], [400, "invalid_identity"], [503, "unavailable"], [500, "unavailable"]]) {
    assert.equal(failureFor(status), kind);
    assert.deepEqual(await readProjectRegistry("alpha", signal(), reply(status, { error: "x" })), { kind, status });
  }
});

test("a 200 that breaks the contract is malformed, not shown", async () => {
  assert.equal((await readProjectRegistry("alpha", signal(), reply(200, { versions: "nope" }))).kind, "malformed");
  const bad = version("v1");
  bad.version.engine.sha256 = "not-a-digest";
  assert.equal((await readProjectModelVersion("alpha", "v1", signal(), reply(200, bad))).kind, "malformed");
});

test("a version answered under another id is refused", async () => {
  assert.deepEqual(await readProjectModelVersion("alpha", "v1", signal(), reply(200, version("v9"))), { kind: "malformed", status: 200 });
});

test("a network failure is unavailable, while an abort propagates so a stale read is dropped", async () => {
  assert.deepEqual(await readProjectRegistry("alpha", signal(), async () => { throw new TypeError("offline"); }), { kind: "unavailable", status: null });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(readProjectRegistry("alpha", controller.signal, async () => { throw new DOMException("aborted", "AbortError"); }));
});

test("identifiers that cannot be addressed are rejected before any request", () => {
  for (const id of ["alpha", "runway-v1", "A_9"]) assert.ok(isId(id));
  for (const id of ["", "a/b", "../x", "a b", null, "x".repeat(129)]) assert.equal(isId(id), false);
});

const executable = () => {
  const body = version("liquidation-1_0_0");
  body.execution = { status: "available", activationId: "act-1", activationDigest: "e".repeat(64),
    configuration: structuredClone(body.version.configuration), runtimeEnvironmentDigest: "f".repeat(64) };
  return body;
};

test("execution is not inferred from a legacy response's active activation or available cash", async () => {
  const result = await readProjectModelVersion("alpha", "v1", signal(), reply(200, version("v1")));
  assert.equal(result.kind, "ok");
  assert.equal(result.data.execution, undefined);
  assert.equal(executionSummary(result.data.execution).title, "Valuation execution not reported");
});

test("available execution retains the exact declaration and measured runtime environment without mutating input", async () => {
  const body = executable(), before = structuredClone(body);
  const result = await readProjectModelVersion("alpha", body.version.id, signal(), reply(200, body));
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.data.execution, body.execution);
  assert.match(executionSummary(result.data.execution).detail, /not a financial result or proof/);
  assert.deepEqual(body, before);
});

test("revoked, superseded and mismatched activation claims cannot render available execution", async () => {
  for (const change of [
    (b) => { b.activations[0].status = "revoked"; },
    (b) => { b.activations[0].status = "blocked"; b.activations[0].reason = "superseded_by_later_attempt"; },
    (b) => { b.execution.activationId = "someone-elses-activation"; },
    (b) => { b.execution.activationDigest = "a".repeat(64); },
    (b) => { b.activations[0].capability = "prediction"; },
  ]) {
    const body = executable(); change(body);
    assert.equal((await readProjectModelVersion("alpha", body.version.id, signal(), reply(200, body))).kind, "malformed");
  }
});

test("every declaration identity field must match; missing or malformed execution never claims availability", async () => {
  for (const change of [
    (b) => { b.execution.configuration.sha256 = "a".repeat(64); },
    (b) => { b.execution.configuration.id = "other-declaration"; },
    (b) => { b.execution.configuration.bytes += 1; },
    (b) => { b.execution.configuration.mediaType = "text/plain"; },
    (b) => { b.execution.runtimeEnvironmentDigest = "invalid"; },
    (b) => { delete b.execution.activationDigest; },
    (b) => { b.execution = null; },
  ]) {
    const body = executable(); change(body);
    assert.equal((await readProjectModelVersion("alpha", body.version.id, signal(), reply(200, body))).kind, "malformed");
  }
});

test("actual service blocks remain distinct from unauthorized reads and preserve unknown reasons", async () => {
  for (const reason of ["valuation_runtime_unavailable", "valuation_activation_unavailable", "valuation_version_binding_mismatch", "valuation_version_unsupported", "model_version_suspended", "model_use_not_current", "future_service_block"]) {
    const body = version("liquidation-1_0_0", { execution: { status: "blocked", reason } });
    const result = await readProjectModelVersion("alpha", body.version.id, signal(), reply(200, body));
    assert.equal(result.kind, "ok");
    assert.deepEqual(result.data.execution, { status: "blocked", reason });
    assert.equal(executionSummary(result.data.execution).title, "Valuation execution blocked");
  }
  assert.equal((await readProjectModelVersion("alpha", "liquidation-1_0_0", signal(), reply(403, executable()))).kind, "denied");
});

test("G01-S07: every failure has a second sentence; the first line is unchanged", () => {
  assert.deepEqual(Object.keys(FAILURE_DETAILS).sort(), Object.keys(FAILURE_MESSAGES).sort());
  assert.equal(FAILURE_DETAILS.signed_out, "The list was cleared.");
  assert.match(FAILURE_DETAILS.not_found, /cannot be used to confirm that something exists/);
  assert.equal(OFFLINE_MESSAGE.title, "You are offline");
});

test("G01-S07: the registry summary counts returned rows and never reports what the registry did not return", () => {
  const summary = registrySummary(registry(["runway-v1", "runway-v2"]), "alpha");
  assert.equal(summary.count, 2);
  assert.equal(summary.statusLine, "2 model versions in alpha");
  assert.deepEqual(summary.rows.map((row) => [row.id, row.version, row.name]),
    [["runway-v1", "1.0.0", "GF-M38 Cash flow and runway"], ["runway-v2", "1.1.0", "GF-M38 Cash flow and runway"]]);
  for (const row of summary.rows)
    for (const cell of [row.status, row.assumptions, row.runs]) {
      assert.equal(cell.value, "\u2014");
      assert.ok(cell.reason.length > 0);
    }
  assert.equal(summary.rows[0].runs.reason, "Unavailable: run list not loaded");
  assert.equal(summary.latest.value, "\u2014");
  const one = registrySummary({ definitions: [], versions: [{ id: "x", definitionId: "unknown-def", version: "2.0.0" }] }, "beta");
  assert.equal(one.statusLine, "1 model version in beta");
  assert.equal(one.rows[0].name, "unknown-def");
});

test("G01-S07: an empty answer is a real zero", () => {
  const summary = registrySummary(registry([]), "beta");
  assert.equal(summary.count, 0);
  assert.equal(summary.statusLine, "0 model versions in beta");
  assert.deepEqual(summary.rows, []);
});
