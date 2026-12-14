// #82 browser check of /workspace/models through the production web proxy (`next start` after `next build`) and a
// synthetic owner API. Identity is a bearer token the check injects per request: no browser login is provisioned.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/project-model-registry-browser-check.mjs
// Covers: signed out; open project/version and reload; deep links to an ungranted project and a missing version;
// a slow answer for the previous project after switching; unavailable and malformed answers with retry; an expired
// session mid-flow; keyboard path; 1440/1024/390 px. Every upstream call is recorded; none may be a write.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { registry, version } from "./fixtures/project-model-registry.mjs";

const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-registry";
mkdirSync(output, { recursive: true });
const identity = { organizationId: "10000000-0000-4000-8000-000000000001", userId: "20000000-0000-4000-8000-000000000001", roles: ["analyst"] };
const viewer = { ...identity, userId: "20000000-0000-4000-8000-000000000002", roles: ["viewer"] };
const calls = [];
let mode = "normal";
let hold = null;

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}
const upstream = createServer(async (request, response) => {
  const token = request.headers.authorization;
  calls.push(`${request.method} ${request.url}`);
  if (token !== "Bearer first" && token !== "Bearer viewer") return json(response, 401, { error: "unauthorized" });
  if (request.method !== "GET") return json(response, 405, { error: "unexpected_write" });
  if (request.url === "/v1/auth/me") return json(response, 200, token === "Bearer viewer" ? viewer : identity);
  if (request.url === "/v1/projects") return json(response, 200, { organizationId: identity.organizationId, projectIds: ["alpha", "beta"] });
  const match = request.url.match(/^\/v1\/projects\/([^/?]+)\/model-registry(?:\/([^/?]+))?$/);
  if (!match) return json(response, 500, { error: "unexpected_path" });
  const [, project, versionId] = match;
  if (!["alpha", "beta"].includes(project)) return json(response, 403, { error: "permission_denied" });
  if (hold && hold.project === project) {
    const current = hold;
    hold = null;
    current.held.resolve();
    await current.release.promise;
    if (response.destroyed) return;
  }
  if (mode === "unavailable") return json(response, 503, { error: "model_registry_unavailable" });
  if (mode === "malformed") return json(response, 200, { definitions: [], versions: [{ id: "../escape" }], activations: [] });
  if (project === "beta") return versionId ? json(response, 404, { error: "not_found" }) : json(response, 200, registry([]));
  if (!versionId) return json(response, 200, registry(["runway-v1", "runway-v2"]));
  if (versionId === "runway-v1") return json(response, 200, version("runway-v1"));
  if (versionId === "runway-v2")
    return json(response, 200, version("runway-v2", {
      source: null, evidenceStatus: "unavailable",
      activations: [{ activationId: "act-2", capability: "deterministic", status: "revoked", reason: "activation_revoked", recordDigest: "f".repeat(64), createdAt: "2026-12-03T09:00:00.000Z" }],
      exactCash: { status: "blocked", reason: "accepted_implementation_evidence_unavailable" },
    }));
  return json(response, 404, { error: "not_found" });
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const reservation = reservePort().listen(0, "127.0.0.1");
await once(reservation, "listening");
const { port } = reservation.address();
await new Promise((resolve) => reservation.close(resolve));
const base = `http://127.0.0.1:${port}`;
const require = createRequire(import.meta.url);
const next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => (log += chunk));

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const report = [];
try {
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) {
    ready = await fetch(`${base}/workspace/models`).then((r) => r.ok, () => false);
    if (!ready) await wait(100);
  }
  assert.ok(ready, log);

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  let token = null;
  await context.route(/\/api\/(workspace\/access|control\/)/, (route) =>
    route.continue({ headers: { ...route.request().headers(), ...(token ? { authorization: `Bearer ${token}` } : {}) } }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const recovery = page.getByRole("link", { name: "Review workspace access", exact: true });
  const publicCatalogue = page.getByRole("link", { name: "Browse the public model catalogue", exact: true });
  const status = page.getByTestId("registry-access-status");
  const select = page.getByRole("combobox", { name: "Authorized project" });
  const detail = page.getByTestId("registry-version");
  const versions = page.getByRole("list", { name: "Stored model versions" });

  // Signed out: nothing about any project is requested.
  await page.goto(`${base}/workspace/models?project=alpha&version=runway-v1`);
  await status.filter({ hasText: "current browser session is required" }).waitFor();
  assert.equal(calls.filter((c) => c.includes("model-registry")).length, 0);
  assert.equal(await detail.count(), 0);
  report.push("signed out: no registry request, no project data");

  // Open a project and an exact version; the URL holds both.
  token = "first";
  calls.length = 0;
  await page.goto(`${base}/workspace/models`);
  await status.filter({ hasText: "2 authorized projects" }).waitFor();
  await select.selectOption("alpha");
  await page.waitForURL(/\?project=alpha$/);
  await versions.getByRole("button").first().waitFor();
  assert.equal(await versions.getByRole("button").count(), 2);
  await versions.getByRole("button", { name: /version 1\.0\.0/ }).click();
  await page.waitForURL(/\?project=alpha&version=runway-v1$/);
  await page.getByTestId("registry-evidence").filter({ hasText: "5b90ae9f00d1" }).waitFor();
  assert.match(await page.getByTestId("registry-exact-cash").innerText(), /Available \(deterministic_calendar_cash\)/);
  await page.screenshot({ path: `${output}/registry-detail-1440.png`, fullPage: true });

  // Reload reopens the same project and version after access is checked again.
  calls.length = 0;
  await page.reload();
  await page.getByTestId("registry-evidence").filter({ hasText: "5b90ae9f00d1" }).waitFor();
  assert.equal(await select.inputValue(), "alpha");
  assert.deepEqual(calls.sort(), ["GET /v1/auth/me", "GET /v1/projects", "GET /v1/projects/alpha/model-registry", "GET /v1/projects/alpha/model-registry/runway-v1"].sort());
  report.push("reload: same project alpha and version runway-v1 reopened with 4 GETs");

  // A version without bound evidence reports its blocked state and revoked activation, not a success.
  await versions.getByRole("button", { name: /version 1\.1\.0/ }).click();
  await page.getByTestId("registry-evidence").filter({ hasText: "Not bound" }).waitFor();
  assert.match(await page.getByTestId("registry-exact-cash").innerText(), /Blocked: accepted implementation evidence unavailable/);
  assert.match(await page.getByTestId("registry-activations").innerText(), /deterministic: revoked \(activation revoked\)/);
  // Back returns to the previous version.
  await page.goBack();
  await page.getByTestId("registry-evidence").filter({ hasText: "5b90ae9f00d1" }).waitFor();
  report.push("version switch and Back: runway-v2 blocked/revoked, Back restores runway-v1");

  // Deep link to a project outside the session's grants: refused without asking the registry.
  calls.length = 0;
  await page.goto(`${base}/workspace/models?project=gamma&version=runway-v1`);
  await page.getByTestId("problem-denied").filter({ hasText: "not among this session's current grants" }).waitFor();
  assert.equal(calls.filter((c) => c.includes("gamma")).length, 0);
  assert.equal(await recovery.getAttribute("href"), "/workspace/access");
  assert.equal(await detail.count(), 0);
  // Deep link to a version that does not exist in a granted project.
  await page.goto(`${base}/workspace/models?project=alpha&version=missing`);
  await detail.getByTestId("problem-not_found").waitFor();
  await detail.getByRole("button", { name: "Back to this project's versions" }).click();
  await page.waitForURL(/\?project=alpha$/);
  await page.goto(`${base}/workspace/models?project=a%2Fb`);
  await page.getByTestId("problem-invalid_identity").waitFor();
  report.push("deep links: ungranted gamma refused locally; missing version 404 with way back; malformed id rejected");

  // Switch projects while the previous project's answer is still in flight: the late answer is discarded.
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  hold = { project: "alpha", held, release };
  await page.goto(`${base}/workspace/models`);
  await status.filter({ hasText: "2 authorized projects" }).waitFor();
  await select.selectOption("alpha");
  await held.promise;
  await select.selectOption("beta");
  await page.getByTestId("registry-empty").waitFor();
  release.resolve();
  await wait(500);
  assert.equal(await versions.count(), 0, "alpha's late list must not replace beta");
  assert.match(await page.getByRole("heading", { level: 2, name: /Model versions/ }).innerText(), /beta/);
  report.push("stale answer: alpha's held response released after switching to beta was not shown");

  // Unavailable, then retry.
  mode = "unavailable";
  await select.selectOption("alpha");
  await page.getByTestId("problem-unavailable").waitFor();
  mode = "normal";
  await page.getByRole("button", { name: "Try again" }).click();
  await versions.getByRole("button").first().waitFor();
  // Malformed answer is not shown.
  mode = "malformed";
  await page.getByRole("button", { name: "Check access again" }).click();
  await page.getByTestId("problem-malformed").waitFor();
  assert.equal(await versions.count(), 0);
  mode = "normal";
  report.push("unavailable → retry recovered; malformed 200 refused");

  // Session expires mid-flow: project data is cleared.
  await page.goto(`${base}/workspace/models?project=alpha&version=runway-v1`);
  await page.getByTestId("registry-evidence").waitFor();
  token = "expired";
  await page.getByRole("button", { name: "Check access again" }).click();
  await status.filter({ hasText: "current browser session is required" }).waitFor();
  assert.equal(await detail.count(), 0);
  assert.equal(await versions.count(), 0);
  token = "first";
  report.push("expired session: version and list cleared");

  // Keyboard: choose the project from the keyboard, then Tab to a version and open it with Enter.
  await page.goto(`${base}/workspace/models`);
  await status.filter({ hasText: "2 authorized projects" }).waitFor();
  await select.focus();
  await page.keyboard.press("ArrowDown");
  await page.waitForURL(/\?project=alpha$/);
  await versions.getByRole("button").first().waitFor();
  let reached = false;
  for (let i = 0; i < 6 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => document.activeElement?.textContent?.includes("version 1.0.0") ?? false);
  }
  assert.ok(reached, "Tab reaches the first version");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  await page.keyboard.press("Enter");
  await page.waitForURL(/version=runway-v1$/);
  report.push(`keyboard: ArrowDown chose alpha, Tab reached version 1.0.0 (outline ${outline}), Enter opened it`);

  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/workspace/models?project=alpha&version=runway-v1`);
    await page.getByTestId("registry-evidence").filter({ hasText: "5b90ae9f00d1" }).waitFor();
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `${width}: no horizontal scroll (${scroll}/${client})`);
    await page.screenshot({ path: `${output}/registry-detail-${width}.png`, fullPage: true });
  }
  report.push("1024 and 390 px: detail fits without horizontal scroll");

  for (const [width, currentToken, role] of [[1440, "first", "analyst"], [1024, "first", "analyst"], [390, "viewer", "viewer"]]) {
    token = currentToken;
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/workspace/models?project=alpha&version=runway-v1`);
    await detail.waitFor();
    await page.reload();
    await detail.waitFor();
    assert.equal(await recovery.getAttribute("href"), "/workspace/access?project=alpha");
    assert.equal(await publicCatalogue.getAttribute("href"), "/explore/models");
    await recovery.press("Enter");
    await page.waitForURL(`${base}/workspace/access?project=alpha`);
    await page.getByRole("status").filter({ hasText: "Active project alpha" }).waitFor();
    assert.equal(await page.getByText(role, { exact: true }).count(), 1);
    assert.equal(await page.getByRole("link", { name: "Inspect project model versions" }).getAttribute("href"), "/workspace/models?project=alpha");

    await page.goto(`${base}/workspace/models`);
    await page.reload();
    await status.filter({ hasText: "2 authorized projects" }).waitFor();
    assert.equal(await recovery.getAttribute("href"), "/workspace/access");
    await recovery.press("Enter");
    await page.waitForURL(`${base}/workspace/access`);
    await page.getByRole("status").filter({ hasText: "Choose an authorized project" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Inspect project model versions" }).count(), 0);
    await publicCatalogue.press("Enter");
    await page.waitForURL(`${base}/explore/models`);
    await page.getByRole("heading", { name: "Find a model by the question it answers" }).waitFor();
    report.push(`${width}px ${role}: after reload, granted project retained; missing project reopens chooser; public catalogue is separate`);
  }

  assert.ok(calls.every((c) => c.startsWith("GET ")), "no write was sent upstream");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ base: "next start (production build) + synthetic owner API", report }, null, 2));
} finally {
  await browser.close();
  next.kill();
  upstream.close();
}
