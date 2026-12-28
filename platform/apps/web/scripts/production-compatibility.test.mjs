import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout } from "node:timers/promises";

const require = createRequire(import.meta.url);
let server;
let base;
let logs = "";

before(async () => {
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: { ...process.env, GEFI_MODE: "demo", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (data) => { logs += data; });
  server.stderr.on("data", (data) => { logs += data; });
  for (let attempt = 0; attempt < 150; attempt++) {
    if (server.exitCode !== null) throw new Error(logs);
    try {
      if ((await fetch(base, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch { /* Wait for the listener. */ }
    await setTimeout(200);
  }
  throw new Error(`Production Next server did not become ready: ${logs}`);
}, { timeout: 35_000 });

after(async () => {
  if (server && server.exitCode === null) {
    const closed = once(server, "exit");
    server.kill("SIGTERM");
    await closed;
  }
});

test("built application serves its connected pages", async () => {
  for (const path of [
    "/", "/workspace", "/models", "/federation", "/privacy",
    "/explore/models", "/explore/models?job=forecast-cash&availability=spec", "/explore/models/cash-flow-runway",
    "/explore/models/working-capital-forecaster", "/use-cases/forecast-cash-runway", "/resources",
    "/resources/methods/runway-calculation", "/pricing", "/about", "/contact", "/legal",
  ]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.match(await response.text(), /GeFi/);
  }
});

test("old catalogue slug redirects to the public runway page", async () => {
  const response = await fetch(`${base}/explore/models/startup-runway-tracker`, { redirect: "manual" });
  assert.equal(response.status, 308);
  assert.match(response.headers.get("location") ?? "", /\/explore\/models\/cash-flow-runway$/);
});

test("public runway slug redirects to the same model in the workspace, and only the page itself does", async () => {
  const response = await fetch(`${base}/models/cash-flow-runway`, { redirect: "manual" });
  assert.equal(response.status, 308);
  assert.match(response.headers.get("location") ?? "", /^(?:https?:\/\/[^/]+)?\/models\/startup-runway-tracker$/);
  assert.equal((await fetch(`${base}/models/cash-flow-runway/results`, { redirect: "manual" })).status, 404);
});

test("image optimizer handles a local image and rejects default-disallowed SVG", async () => {
  const image = await fetch(`${base}/_next/image?url=%2Ffavicon.ico&w=64&q=75`);
  assert.equal(image.status, 200);
  assert.match(image.headers.get("content-type"), /^image\//);
  assert.ok((await image.arrayBuffer()).byteLength > 0);
  const svg = await fetch(`${base}/_next/image?url=%2Fglobe.svg&w=64&q=75`);
  assert.equal(svg.status, 400);
});
