import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { readWebConfig } from "../runtime-config.mjs";
import { forwardControlRequest } from "../src/lib/control-proxy.ts";

test("web config cannot silently embed localhost in production", () => {
  assert.throws(() => readWebConfig({}), /GEFI_MODE/);
  assert.throws(() => readWebConfig({ GEFI_MODE: "production" }), /API_INTERNAL_URL/);
  for (const url of ["http://localhost:8787", "http://127.0.0.1:8787", "http://[::1]:8787", "https://user:secret@api", "file:///api", "https://api/v1", "https://api?secret=1"]) {
    assert.throws(() => readWebConfig({ GEFI_MODE: "production", API_INTERNAL_URL: url }), /API_INTERNAL_URL/);
  }
  assert.equal(readWebConfig({ GEFI_MODE: "demo" }).apiUrl, "http://127.0.0.1:8787");
  assert.equal(readWebConfig({ GEFI_MODE: "production", API_INTERNAL_URL: "http://api:8787" }).apiUrl, "http://api:8787");
});

test("same-origin proxy uses runtime address, retains validation errors, and fails closed on outage", async () => {
  const server = createServer((request, response) => {
    assert.equal(request.url, "/v1/models?limit=2");
    assert.equal(request.headers.authorization, "Bearer test");
    assert.notEqual(request.headers.host, "browser.example");
    response.writeHead(400, { "content-type": "application/json" });
    response.end('{"error":"validation_failed"}');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = { GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` };
  const request = () => new Request("https://browser.example/api/control/v1/models?limit=2", { headers: { authorization: "Bearer test", host: "browser.example" } });
  try {
    const response = await forwardControlRequest(request(), ["v1", "models"], env);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "validation_failed" });
    assert.equal((await forwardControlRequest(request(), ["..", "models"], env)).status, 400);
    assert.equal((await forwardControlRequest(request(), ["v1", "models"], {})).status, 503);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  const unavailable = await forwardControlRequest(request(), ["v1", "models"], env);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: "control_api_unavailable" });
});
