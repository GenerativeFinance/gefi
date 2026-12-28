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

const access = { API_ACCESS_CLIENT_ID: "fixture-id.access", API_ACCESS_CLIENT_SECRET: "fixture-access-secret" };

test("the API access token needs both halves and HTTPS, and its value is never in an error (#1283)", () => {
  const base = { GEFI_MODE: "staging", API_INTERNAL_URL: "https://api.staging.example" };
  assert.deepEqual(readWebConfig({ ...base, ...access }).apiHeaders,
    { "cf-access-client-id": "fixture-id.access", "cf-access-client-secret": "fixture-access-secret" });
  assert.equal("apiHeaders" in readWebConfig(base), false);
  for (const change of [{ API_ACCESS_CLIENT_ID: undefined }, { API_ACCESS_CLIENT_SECRET: undefined }, { API_ACCESS_CLIENT_ID: "" },
    { API_ACCESS_CLIENT_ID: "two\nlines" }, { API_INTERNAL_URL: "http://api.staging.example" }]) {
    assert.throws(() => readWebConfig({ ...base, ...access, ...change }),
      (error) => /API_ACCESS_CLIENT_SECRET/.test(error.message) && !error.message.includes("fixture"));
  }
});

test("only this server's own access token reaches the API, and a sign-in redirect is refused (#1283)", async (t) => {
  const env = { GEFI_MODE: "staging", API_INTERNAL_URL: "https://api.staging.example", ...access };
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    sent.push([String(url), options.headers, options.redirect]);
    return Response.json({ ok: true }, { headers: { "set-cookie": "CF_Authorization=fixture", "cf-access-client-secret": "echo" } });
  });
  const forged = new Request("https://web.example/api/control/v1/models", { headers: { "CF-Access-Client-Secret": "forged", "CF-Access-Client-Id": "forged" } });
  const response = await forwardControlRequest(forged, ["v1", "models"], env);
  assert.equal(response.status, 200);
  assert.deepEqual([...response.headers.keys()].sort(), ["cache-control", "content-type"]);
  await forwardControlRequest(forged, ["v1", "models"], { ...env, API_ACCESS_CLIENT_ID: undefined, API_ACCESS_CLIENT_SECRET: undefined });
  assert.equal(sent[0][0], "https://api.staging.example/v1/models");
  assert.equal(sent[0][1].get("cf-access-client-secret"), "fixture-access-secret");
  assert.equal(sent[0][1].get("cf-access-client-id"), "fixture-id.access");
  assert.equal(sent[0][2], "error");
  assert.equal(sent[1][1].has("cf-access-client-secret") || sent[1][1].has("cf-access-client-id"), false);
});

test("each mode is accepted explicitly; staging, like production, needs a non-loopback API address (#1293)", () => {
  assert.deepEqual(readWebConfig({ GEFI_MODE: "demo" }), { mode: "demo", apiUrl: "http://127.0.0.1:8787" });
  assert.deepEqual(readWebConfig({ GEFI_MODE: "staging", API_INTERNAL_URL: "https://api.staging.example" }),
    { mode: "staging", apiUrl: "https://api.staging.example" });
  assert.deepEqual(readWebConfig({ GEFI_MODE: "production", API_INTERNAL_URL: "http://api:8787" }), { mode: "production", apiUrl: "http://api:8787" });
  for (const mode of [undefined, "", "Staging", "pilot", "prod", "demo "]) {
    assert.throws(() => readWebConfig({ GEFI_MODE: mode, API_INTERNAL_URL: "https://api.example" }), /GEFI_MODE must explicitly be demo, staging or production/);
  }
  assert.throws(() => readWebConfig({ GEFI_MODE: "staging" }), /API_INTERNAL_URL is required in staging/);
  for (const url of ["http://localhost:8787", "http://api.localhost", "http://127.0.0.1:8787", "http://[::1]:8787", "http://0.0.0.0:8787", "http://[::]:8787"]) {
    assert.throws(() => readWebConfig({ GEFI_MODE: "staging", API_INTERNAL_URL: url }), /loopback or wildcard address in staging/);
  }
  for (const url of ["https://user:secret@api", "file:///api", "https://api/v1", "https://api?secret=1", "not a url"]) {
    assert.throws(() => readWebConfig({ GEFI_MODE: "staging", API_INTERNAL_URL: url }), /API_INTERNAL_URL/);
  }
});

test("same-origin proxy uses runtime address, retains validation errors, and fails closed on outage", async () => {
  const server = createServer((request, response) => {
    assert.equal(request.url, "/v1/models?limit=2");
    assert.equal(request.headers.authorization, "Bearer test");
    assert.equal(request.headers["x-gefi-tool-source"], "Board plan v2");
    assert.notEqual(request.headers.host, "browser.example");
    response.writeHead(400, { "content-type": "application/json" });
    response.end('{"error":"validation_failed"}');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = { GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` };
  const request = () => new Request("https://browser.example/api/control/v1/models?limit=2", { headers: { authorization: "Bearer test", host: "browser.example", "X-GeFi-Tool-Source": "Board plan v2" } });
  try {
    const response = await forwardControlRequest(request(), ["v1", "models"], env);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "validation_failed" });
    assert.equal((await forwardControlRequest(request(), ["..", "models"], env)).status, 400);
    for (const unconfiguredEnv of [{}, { GEFI_MODE: "demo", API_INTERNAL_URL: "https://user:fixture-config-secret@api" }]) {
      const unconfigured = await forwardControlRequest(request(), ["v1", "models"], unconfiguredEnv);
      assert.equal(unconfigured.status, 503);
      assert.deepEqual(await unconfigured.json(), { error: "runtime_not_configured" });
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  const unavailable = await forwardControlRequest(request(), ["v1", "models"], env);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: "control_api_unavailable" });
});

test("cash artifact responses preserve exact bytes and digest across the proxy", async () => {
  const bytes = Buffer.from('{"closingMinor":"9007199254740993"}\n');
  const { createHash } = await import("node:crypto");
  const digest = createHash("sha256").update(bytes).digest("hex");
  const etag = `"sha256-${digest}"`;
  const server = createServer((request, response) => {
    const mode = request.headers.authorization;
    const headers = {
      "content-type": "application/json",
      "x-content-sha256": mode === "Bearer invalid" ? "invalid" : digest,
      "etag": mode === "Bearer mismatched" ? '"other"' : etag,
      "cache-control": "public",
      "set-cookie": "upstream=excluded",
    };
    response.writeHead(mode === "Bearer revoked" ? 403 : mode === "Bearer expired" ? 401 : 200, headers);
    response.end(bytes);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const env = { GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` };
  const path = ["v1", "financial", "cash-runs", "run-1", "artifact"];
  try {
    const load = mode => forwardControlRequest(new Request("https://browser.example/api/control/" + path.join("/"), {
      headers: {authorization: "Bearer " + mode},
    }), path, env);
    const response = await load("allowed");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-content-sha256"), digest);
    assert.equal(response.headers.get("etag"), etag);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    for (const [mode, expected] of [["invalid", 200], ["mismatched", 200], ["revoked", 403], ["expired", 401]]) {
      const result = await load(mode);
      assert.equal(result.status, expected);
      assert.equal(result.headers.get("etag"), null);
      assert.equal(result.headers.get("x-content-sha256"), mode === "mismatched" ? digest : null);
      assert.equal(result.headers.get("cache-control"), "no-store");
      await result.arrayBuffer();
    }
    assert.equal((await load("allowed")).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test("aborting a control read closes the upstream request and allows a new read", { timeout: 4000 }, async () => {
  const { promise: started, resolve: start } = Promise.withResolvers();
  const { promise: closed, resolve: close } = Promise.withResolvers();
  const server = createServer((request, response) => {
    if (request.url.endsWith("/second")) {
      response.end("current result");
      return;
    }
    response.once("close", close);
    start();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const env = { GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` };
  const controller = new AbortController();
  try {
    const request = new Request("https://browser.example/api/control/v1/first", {signal:controller.signal});
    const pending = forwardControlRequest(request, ["v1", "first"], env);
    await started;
    controller.abort();
    const response = await pending;
    assert.equal(response.status, 499);
    assert.deepEqual(await response.json(), {error:"control_request_cancelled"});
    await closed;
    const retry = await forwardControlRequest(new Request("https://browser.example/api/control/v1/second"), ["v1", "second"], env);
    assert.equal(await retry.text(), "current result");
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test("control proxy stops an oversized body stream and keeps the error private (#1524)", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  let reads = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      reads += 1;
      if (reads < 4) controller.enqueue(new Uint8Array(524_288));
      else controller.close();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const request = new Request("https://browser.example/api/control/v1/models", {
    method: "POST", headers: { "content-type": "application/json" }, body, duplex: "half",
  });
  const response = await forwardControlRequest(request, ["v1", "models"], { GEFI_MODE: "demo" });
  assert.equal(response.status, 413);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: "request_too_large" });
  assert.equal(reads, 3);
  assert.equal(cancelled, true);
  assert.equal(fetch.mock.callCount(), 0);
});

test("control proxy forwards an exactly bounded streamed request unchanged (#1524)", async (t) => {
  const body = Uint8Array.from({ length: 1_048_576 }, (_, index) => index % 251);
  const fetch = t.mock.method(globalThis, "fetch", async (_target, options) => {
    assert.deepEqual(new Uint8Array(options.body), body);
    return new Response("accepted");
  });
  const request = new Request("https://browser.example/api/control/v1/models", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": String(body.byteLength) },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(body.subarray(0, 31));
        controller.enqueue(body.subarray(31));
        controller.close();
      },
    }),
    duplex: "half",
  });
  const response = await forwardControlRequest(request, ["v1", "models"], { GEFI_MODE: "demo" });
  assert.equal(await response.text(), "accepted");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(fetch.mock.callCount(), 1);
});

test("control proxy cancels a pending body read when the request is aborted (#1524)", { timeout: 1500 }, async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const abort = new AbortController();
  let started;
  const reading = new Promise(resolve => { started = resolve; });
  let cancelled = false;
  const request = new Request("https://browser.example/api/control/v1/models", {
    method: "POST", signal: abort.signal, duplex: "half",
    body: new ReadableStream({
      pull() { started(); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 }),
  });
  const response = forwardControlRequest(request, ["v1", "models"], { GEFI_MODE: "demo" });
  await reading;
  abort.abort();
  assert.equal((await response).status, 499);
  assert.equal(cancelled, true);
  assert.equal(fetch.mock.callCount(), 0);
});
