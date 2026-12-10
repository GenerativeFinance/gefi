import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { forwardControlRequest } from "../control-proxy.ts";

const id = "00000000-0000-4000-8000-000000000077";
const path = ["v1", "generative", "drafts", id, "exports"];
const env = { GEFI_MODE: "demo", API_INTERNAL_URL: "http://control.test" };
const draftDigest = "a".repeat(64);
const body = JSON.stringify({ id, digest: draftDigest, exportScope: { recipientSubject: "github|1403" }, status: "draft", watermark: "DRAFT" });
const byteDigest = createHash("sha256").update(body).digest("hex");
const filename = `attachment; filename="gefi-document-${id}-${draftDigest}.json"`;
const request = () => new Request(`http://web.test/api/control/${path.join("/")}`, { method: "POST",
  headers: { authorization: "Bearer gho_fixture", "content-type": "application/json" },
  body: JSON.stringify({ recipientSubject: "github|1403", approvedOnly: false }) });
const headers = { "content-type": "application/json; charset=UTF-8", "content-disposition": filename,
  "x-content-sha256": byteDigest, etag: `"sha256-${byteDigest}"` };

test("memo export proxy preserves selected filename, exact scoped JSON bytes and byte digest", async (t) => {
  let called;
  t.mock.method(globalThis, "fetch", async (url, init) => { called = { url: String(url), init }; return new Response(body, { headers }); });
  const response = await forwardControlRequest(request(), path, env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), body);
  assert.equal(response.headers.get("content-disposition"), filename);
  assert.equal(response.headers.get("x-content-sha256"), byteDigest);
  assert.equal(response.headers.get("etag"), `"sha256-${byteDigest}"`);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(called.url, `http://control.test/${path.join("/")}`);
  assert.equal(called.init.headers.get("authorization"), "Bearer gho_fixture");
  assert.deepEqual(JSON.parse(Buffer.from(called.init.body).toString()), { recipientSubject: "github|1403", approvedOnly: false });
});

test("memo proxy withholds malformed, foreign-revision or unbound attachment headers", async (t) => {
  for (const change of [
    { "content-disposition": filename.replace(id, "00000000-0000-4000-8000-000000000099") },
    { "content-disposition": 'attachment; filename="arbitrary.html"' },
    { "x-content-sha256": "invalid" },
    { "content-type": "text/html" },
  ]) {
    const mocked = t.mock.method(globalThis, "fetch", async () => new Response(body, { headers: { ...headers, ...change } }));
    const response = await forwardControlRequest(request(), path, env);
    assert.equal(response.headers.has("content-disposition"), false);
    mocked.mock.restore();
  }
});

test("denial/unavailability and other operations cannot become memo attachments", async (t) => {
  for (const status of [403, 409, 503]) {
    const mocked = t.mock.method(globalThis, "fetch", async () => new Response('{"error":"fixture_unavailable"}', { status, headers }));
    const response = await forwardControlRequest(request(), path, env);
    assert.equal(response.status, status);
    assert.equal(response.headers.has("content-disposition"), false);
    assert.equal(response.headers.has("x-content-sha256"), false);
    mocked.mock.restore();
  }
  t.mock.method(globalThis, "fetch", async () => new Response(body, { headers }));
  const response = await forwardControlRequest(request(), ["v1", "generative", "drafts", id], env);
  assert.equal(response.headers.has("content-disposition"), false);
});
