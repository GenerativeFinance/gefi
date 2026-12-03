import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const body = '{"closingMinor":"9007199254740993"}\n';
const digest = createHash("sha256").update(body).digest("hex");
const { promise: received, resolve: receive } = Promise.withResolvers();
const { promise: disconnected, resolve: disconnect } = Promise.withResolvers();
let closed = false;
const upstream = createServer((request, response) => {
  const receipt = {
    "content-type": "application/json",
    "x-content-sha256": digest,
    etag: `"sha256-${digest}"`,
  };
  if (request.url.includes("/old/")) {
    response.once("close", () => {
      closed = true;
      disconnect();
    });
    receive();
    return;
  }
  if (request.headers.authorization === "Bearer expired-fixture") {
    response.writeHead(401, { "content-type": "application/json" });
    response.end('{"error":"unauthorized"}');
  } else if (request.headers.authorization === "Bearer revoked-fixture") {
    response.writeHead(403, { "content-type": "application/json" });
    response.end('{"error":"project_permission_required"}');
  } else {
    response.writeHead(
      request.headers.authorization === "Bearer allowed-fixture" ? 200 : 401,
      receipt,
    );
    response.end(body);
  }
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const reservation = reservePort().listen(0, "127.0.0.1");
await once(reservation, "listening");
const { port } = reservation.address();
await new Promise((resolve) => reservation.close(resolve));
const base = "http://127.0.0.1:" + port;
let log = "";
const next = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: {
      ...process.env,
      GEFI_MODE: "demo",
      API_INTERNAL_URL: "http://127.0.0.1:" + upstream.address().port,
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
next.stdout.on("data", (chunk) => {
  log += chunk;
});
next.stderr.on("data", (chunk) => {
  log += chunk;
});

let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (next.exitCode !== null) break;
    try {
      if ((await fetch(base, { signal: AbortSignal.timeout(700) })).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Continue until the web listener is ready. */
    }
    await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto(base + "/workspace");
  const results = await page.evaluate(async () => {
    const list = [];
    for (const authorization of [
      "expired-fixture",
      "revoked-fixture",
      "allowed-fixture",
    ]) {
      const r = await fetch(
        "/api/control/v1/financial/cash-runs/current/artifact",
        {
          headers: { authorization: "Bearer " + authorization },
        },
      );
      list.push({
        status: r.status,
        digest: r.headers.get("x-content-sha256"),
        etag: r.headers.get("etag"),
        cache: r.headers.get("cache-control"),
        body: await r.text(),
      });
    }
    return list;
  });
  assert.deepEqual(
    results.map((x) => x.status),
    [401, 403, 200],
  );
  assert.deepEqual(
    results.map((x) => x.digest),
    [null, null, digest],
  );
  assert.equal(results[2].etag, `"sha256-${digest}"`);
  assert.equal(results[2].body, body);
  assert.ok(results.every((x) => x.cache === "no-store"));
  await page.evaluate(() => {
    globalThis.fixtureController = new AbortController();
    globalThis.fixtureOutcome = fetch(
      "/api/control/v1/financial/cash-runs/old/artifact",
      {
        signal: globalThis.fixtureController.signal,
      },
    ).catch((error) => error.name);
  });
  await Promise.race([
    received,
    wait(2000).then(() => {
      throw new Error("Slow request never reached the upstream fixture");
    }),
  ]);
  await page.evaluate(() => globalThis.fixtureController.abort());
  assert.equal(
    await page.evaluate(() => globalThis.fixtureOutcome),
    "AbortError",
  );
  await Promise.race([disconnected, wait(2000)]);
  assert.ok(closed, "Browser cancellation did not reach the upstream request");
  assert.equal(
    await page.evaluate(
      async () =>
        (
          await fetch("/api/control/v1/financial/cash-runs/current/artifact", {
            headers: { authorization: "Bearer allowed-fixture" },
          })
        ).status,
    ),
    200,
  );
  console.log(
    JSON.stringify({
      browser: browser.version(),
      transport: "actual production Next route and local HTTP fixture",
      statuses: results.map((x) => x.status),
      digest,
      byteLength: Buffer.byteLength(body),
      upstreamCancellation: closed,
      safeRetry: true,
    }),
  );
} finally {
  await browser?.close();
  upstream.closeAllConnections();
  await new Promise((resolve) => upstream.close(resolve));
  if (next.exitCode === null) {
    const exit = once(next, "exit");
    next.kill("SIGTERM");
    const deadline = setTimeout(() => next.kill("SIGKILL"), 3000);
    try {
      await exit;
    } finally {
      clearTimeout(deadline);
    }
  }
}
