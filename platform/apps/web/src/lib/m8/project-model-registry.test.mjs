// #82: the registry adapter keeps each failure distinct and never shows an unverified or substituted resource.
import assert from "node:assert/strict";
import test from "node:test";
import { registry, version } from "../../../scripts/fixtures/project-model-registry.mjs";
import { failureFor, isId, readProjectModelVersion, readProjectRegistry } from "./project-model-registry.ts";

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
