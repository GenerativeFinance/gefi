// #82 browser check of /workspace/models through the production web proxy (`next start` after `next build`) and a
// synthetic owner API. Identity is a bearer token the check injects per request: no browser login is provisioned.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/project-model-registry-browser-check.mjs
// Covers: signed out; open project/version and reload; deep links to an ungranted project and a missing version;
// a slow answer for the previous project after switching; unavailable and malformed answers with retry; an expired
// session mid-flow; offline; keyboard path; 1440/1024/390/320 px. G01-S08: a selected run kept as `run` in the
// address (loading, loaded, missing, unavailable, expired, removed grant, offline after load) and a browser-local run.
// Every upstream call is recorded; none may be a write.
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
// G01-S08 synthetic cash runs. RUN is listed in alpha for runway-v1; OTHER_PROJECT_RUN names project beta;
// UNLISTED_RUN is not in alpha's list.
const RUN = "3f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f";
const OTHER_PROJECT_RUN = "5f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f";
const UNLISTED_RUN = "6f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f";
let runMode = "normal";
let runDelay = 0;
let grants = ["alpha", "beta"];
const runRecord = (runId, projectId) => ({
  runId,
  manifest: { manifestId: "a".repeat(64), body: { scope: { projectId }, modelVersionId: "runway-v1", environmentDigest: "c".repeat(64),
    datasets: [{ datasetId: "billing-export", snapshotId: "snapshot-31", snapshotDigest: "d".repeat(64), policyDigest: "e".repeat(64) }] } },
  receipt: { id: "receipt-1", modelVersionId: "runway-v1", artifact: { sha256: "f".repeat(64), bytes: 2048 } },
  wire: { status: "passed" },
});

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
  if (request.url === "/v1/projects") return json(response, 200, { organizationId: identity.organizationId, projectIds: grants });
  if (request.url.startsWith("/v1/financial/cash-runs")) {
    if (runDelay) await wait(runDelay);
    if (runMode === "unavailable") return json(response, 503, { error: "cash_runs_unavailable" });
    if (runMode === "expired") return json(response, 401, { error: "unauthorized" });
    // A 409 on the record read alone: there is no record to label as stale.
    if (runMode === "conflict" && request.url === `/v1/financial/cash-runs/${RUN}`) return json(response, 409, { error: "conflict" });
    // A refused list with a record that answers not found: the access decision wins.
    if (runMode === "listRevoked") return request.url.includes("?") ? json(response, 403, { error: "permission_denied" }) : json(response, 404, { error: "not_found" });
    if (request.url === "/v1/financial/cash-runs?projectId=alpha")
      return json(response, 200, { runs: [RUN, OTHER_PROJECT_RUN].map((runId) => ({ runId, modelId: "7f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f", scenarioId: "8f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f", status: "passed" })) });
    if (request.url === `/v1/financial/cash-runs/${RUN}`) return json(response, 200, runRecord(RUN, "alpha"));
    if (request.url === `/v1/financial/cash-runs/${OTHER_PROJECT_RUN}`) return json(response, 200, runRecord(OTHER_PROJECT_RUN, "beta"));
    if (request.url === `/v1/financial/cash-runs/${UNLISTED_RUN}`) return json(response, 200, runRecord(UNLISTED_RUN, "alpha"));
    return json(response, 404, { error: "not_found" });
  }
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
// WEB_TEST_PORT pins the web server's port; otherwise a free port is used.
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
}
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
  // A browser-local run arms the workspace's unsaved-work warning; leaving the page is intended here.
  page.on("dialog", (dialog) => (dialog.type() === "beforeunload" ? dialog.accept() : dialog.dismiss()));
  const recoveryNav = page.getByRole("navigation", { name: "Model registry recovery" });
  const recovery = recoveryNav.getByRole("link", { name: "Review workspace access", exact: true });
  const publicCatalogue = page.getByRole("link", { name: "Browse the public model catalogue", exact: true });
  const status = page.getByTestId("registry-access-status");
  const select = page.getByRole("combobox", { name: "Authorized project" });
  const detail = page.getByTestId("registry-version");
  const versions = page.getByRole("table", { name: "Stored model versions" });
  const noPageScroll = async (label) => {
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `${label}: no horizontal page scroll (${scroll}/${client})`);
  };

  // Signed out: nothing about any project is requested.
  await page.goto(`${base}/workspace/models?project=alpha&version=runway-v1`);
  await status.filter({ hasText: "so you need to sign in" }).waitFor();
  assert.equal(calls.filter((c) => c.includes("model-registry")).length, 0);
  assert.equal(await detail.count(), 0);
  const signInLink = page.getByTestId("registry-signed-out").getByRole("link", { name: "Sign in through your organization" });
  assert.equal(await signInLink.getAttribute("href"),
    `/workspace/access/sign-in?${new URLSearchParams({ return: "/workspace/models?project=alpha&version=runway-v1" })}`);
  await page.getByTestId("registry-signed-out").filter({ hasText: "The list was cleared." }).waitFor();
  report.push("signed out: no registry request, no project data; sign-in link keeps the return address");

  // Open a project and an exact version; the URL holds both.
  token = "first";
  calls.length = 0;
  await page.goto(`${base}/workspace/models`);
  await status.filter({ hasText: "2 authorized projects" }).waitFor();
  await select.selectOption("alpha");
  await page.waitForURL(/\?project=alpha$/);
  await versions.getByRole("button").first().waitFor();
  assert.equal(await versions.getByRole("button").count(), 2);
  await page.getByTestId("registry-summary").filter({ hasText: "2 model versions in alpha" }).waitFor();
  assert.match(await versions.innerText(), /Unavailable: run list not loaded/);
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
  // The names of the two listed projects arrive beside the registry reads; nothing else is asked.
  for (let tries = 0; tries < 50 && calls.length < 6; tries += 1) await wait(100);
  assert.deepEqual(calls.sort(), ["GET /v1/auth/me", "GET /v1/projects", "GET /v1/projects/alpha/model-registry", "GET /v1/projects/alpha/model-registry/runway-v1",
    "GET /v1/projects/alpha/name", "GET /v1/projects/beta/name"].sort());
  report.push("reload: same project alpha and version runway-v1 reopened with 4 GETs and 2 name reads");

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
  assert.equal(await page.getByTestId("problem-denied").getByRole("link", { name: "Review workspace access" }).getAttribute("href"), "/workspace/access");
  assert.equal(calls.filter((c) => c.includes("gamma")).length, 0);
  assert.equal(await recovery.getAttribute("href"), "/workspace/access");
  assert.equal(await detail.count(), 0);
  // Deep link to a version that does not exist in a granted project.
  await page.goto(`${base}/workspace/models?project=alpha&version=missing`);
  await detail.getByTestId("problem-not_found").waitFor();
  await detail.getByTestId("problem-not_found").filter({ hasText: "cannot be used to confirm that something exists" }).waitFor();
  await detail.getByRole("button", { name: "Show the list" }).click();
  await page.waitForURL(/\?project=alpha$/);
  await page.goto(`${base}/workspace/models?project=a%2Fb`);
  await page.getByTestId("problem-invalid_identity").waitFor();
  await page.getByTestId("problem-invalid_identity").getByRole("button", { name: "Show the list" }).click();
  await page.waitForURL(`${base}/workspace/models`);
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
  await page.getByTestId("registry-empty").filter({ hasText: "This project has no model versions yet" }).waitFor();
  assert.equal(await page.getByTestId("registry-empty").getByRole("link", { name: "Open the demo workspace" }).getAttribute("href"), "/home");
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
  await status.filter({ hasText: "so you need to sign in" }).waitFor();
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
    reached = await page.evaluate(() => document.activeElement?.tagName === "BUTTON" && (document.activeElement.textContent?.includes("version 1.0.0") ?? false));
  }
  assert.ok(reached, "Tab reaches the first version");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  await page.keyboard.press("Enter");
  await page.waitForURL(/version=runway-v1$/);
  report.push(`keyboard: ArrowDown chose alpha, Tab reached version 1.0.0 (outline ${outline}), Enter opened it`);

  // Offline: no request, no version list shown as current; back online reads again.
  await page.goto(`${base}/workspace/models?project=alpha`);
  await versions.getByRole("button").first().waitFor();
  await context.setOffline(true);
  await page.getByTestId("problem-offline").filter({ hasText: "No cached version list is shown as current." }).waitFor();
  assert.equal(await versions.count(), 0);
  assert.equal(await page.getByTestId("problem-offline").getByRole("button", { name: "Try again" }).count(), 1);
  await context.setOffline(false);
  await versions.getByRole("button").first().waitFor();
  report.push("offline: list cleared with Try again; back online the list is read again");

  // G01-S08: a selected run kept in the address.
  const run = page.getByTestId("registry-run");
  const runStatus = page.getByTestId("run-status");
  const runUrl = `${base}/workspace/models?project=alpha&version=runway-v1&run=${RUN}`;
  runDelay = 800;
  await page.goto(runUrl);
  await runStatus.filter({ hasText: `Loading ${RUN}…` }).waitFor();
  assert.equal(await run.getByText("see the authorized cash review").count(), 0, "no figure while loading");
  await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
  runDelay = 0;
  await run.getByTestId("run-authoritative").filter({ hasText: `${RUN} read from project alpha` }).waitFor();
  assert.equal(await run.getByRole("link", { name: "Inspect authorized cash runs" }).getAttribute("href"),
    `/reviews/cash?project=alpha&version=runway-v1&run=${RUN}`);
  await page.reload();
  await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
  assert.equal(page.url(), runUrl);
  await page.screenshot({ path: `${output}/run-1440.png`, fullPage: true });
  report.push("run: Loading then loaded; run kept in the address across reload; figures handed to /reviews/cash");

  for (const [id, label] of [["0f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f", "404"], [UNLISTED_RUN, "unlisted"], [OTHER_PROJECT_RUN, "other project"]]) {
    await page.goto(`${base}/workspace/models?project=alpha&version=runway-v1&run=${id}`);
    await run.getByTestId("run-missing").filter({ hasText: "Not found in this project" }).waitFor();
    assert.equal(await run.getByText("see the authorized cash review").count(), 0, `${label}: no figure`);
  }
  await run.getByRole("button", { name: "Back to model versions" }).click();
  await page.waitForURL(/\?project=alpha&version=runway-v1$/);
  report.push("run: 404, unlisted and other-project runs all read 'Not found in this project' with no figure");

  runMode = "unavailable";
  await page.goto(runUrl);
  await run.getByTestId("run-unavailable").waitFor();
  const activeText = () => page.evaluate(() => [document.activeElement?.textContent?.trim(), document.activeElement?.id]);
  await run.getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  await runStatus.filter({ hasText: "Tried again: The run could not be read right now" }).waitFor();
  assert.equal((await activeText())[0], "Try again", "a failed retry keeps focus on Try again");
  runMode = "normal";
  await page.keyboard.press("Enter");
  await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === "registry-run-heading");
  assert.equal((await activeText())[1], "registry-run-heading", "a successful retry moves focus to the run, not the version");
  runMode = "expired";
  await page.getByRole("button", { name: "Check access again" }).click();
  await run.getByTestId("run-expired").filter({ hasText: "Your session has ended" }).waitFor();
  assert.equal(page.url(), runUrl);
  assert.equal(await versions.count(), 0);
  assert.match(await run.getByRole("link", { name: "Sign in through your organization" }).getAttribute("href"), /return=%2Fworkspace%2Fmodels%3Fproject%3Dalpha%26version%3Drunway-v1%26run%3D/);
  runMode = "normal";
  report.push("run: unavailable → Try again keeps focus while pending; 401 on the run read clears it and keeps project, version and run in the address");

  runMode = "conflict";
  await page.goto(runUrl);
  await run.getByTestId("run-stale").filter({ hasText: "This changed while loading" }).waitFor();
  assert.match(await run.getByTestId("run-stale").innerText(), /Nothing is shown for/);
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "run-stale");
  assert.equal(await run.getByText("see the authorized cash review").count(), 0, "409: no figure");
  await run.getByRole("button", { name: "Back to model versions" }).waitFor();
  runMode = "listRevoked";
  await page.goto(runUrl);
  await run.getByTestId("run-revoked").filter({ hasText: "Access to this was refused" }).waitFor();
  runMode = "normal";
  report.push("run: a 409 with no record explains it and offers Back to model versions; a refused list wins over a not-found record");

  await page.goto(runUrl);
  await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
  grants = ["beta"];
  await page.getByRole("button", { name: "Check access again" }).click();
  await run.getByTestId("run-revoked").filter({ hasText: "Access to this was refused" }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "run-revoked");
  assert.match(await run.getByTestId("run-revoked").innerText(), /removed after you opened the run/);
  grants = ["alpha", "beta"];
  report.push("run: grant removed on recheck clears the run and moves focus to the alert");

  await page.goto(runUrl);
  await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
  await context.setOffline(true);
  await run.getByText(/Loaded at \d\d:\d\d UTC · not rechecked/).waitFor();
  assert.equal(await run.getByRole("link", { name: "Inspect authorized cash runs" }).count(), 0);
  await context.setOffline(false);
  await run.getByRole("link", { name: "Inspect authorized cash runs" }).waitFor();
  report.push("run: offline after load keeps the identity marked not rechecked and disables the access-dependent link");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(runUrl);
    await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
    await noPageScroll(`run ${width}`);
    await page.goto(`${base}/workspace/models?project=alpha`);
    await versions.getByRole("button").first().waitFor();
    await noPageScroll(`list ${width}`);
    await page.screenshot({ path: `${output}/registry-list-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(runUrl);
  await runStatus.filter({ hasText: `${RUN} loaded` }).waitFor();
  await versions.getByRole("button", { name: /version 1\.1\.0/ }).click();
  await page.waitForURL(/\?project=alpha&version=runway-v2$/);
  report.push("run: 390/320 px without page scroll; changing the version drops run from the address");

  // Browser-local run: calculated in this tab, never a project run, gone after a new page load.
  token = null;
  await page.goto(`${base}/models/builder?model=MDL-0007&source=demo`);
  await page.locator("#draft-A-03").fill("3");
  await page.getByRole("button", { name: "Calculate local snapshot" }).click();
  const localId = await page.waitForFunction(() => document.body.innerText.match(/LOCAL-RUN-[0-9a-f-]{36}/)?.[0]).then((h) => h.jsonValue());
  await page.evaluate((href) => window.next.router.push(href), `/workspace/models?run=${localId}`);
  await run.getByTestId("run-local").filter({ hasText: `${localId} is not a project run` }).waitFor();
  const tiles = await run.getByRole("definition").allInnerTexts();
  for (const expected of ["20 months", "Sep 2028 (\u2212179,205 USD)", "\u2212927,715 USD", "\u22122,124,028 USD"])
    assert.ok(tiles.includes(expected), `local tile ${expected}: ${tiles}`);
  const toggle = run.getByRole("button", { name: "Exact values table" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.match(await run.getByRole("region", { name: "Exact values: month-end cash in 2028" }).innerText(), /Sep 2028\s+\u2212179,205/);
  assert.match(await run.getByRole("region", { name: `Runs for MDL-0007 v1.3 in this tab` }).innerText(), /Browser-local, not a project run/);
  assert.equal(await page.getByText("Authorized project run").count(), 0, "a local run is never labelled a project run");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await noPageScroll(`local run ${width}`);
  }
  await page.screenshot({ path: `${output}/local-run-320.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const fresh = await context.newPage();
  await fresh.goto(`${base}/workspace/models?run=${localId}`);
  await fresh.getByTestId("run-local-gone").filter({ hasText: `${localId} is not in this tab` }).waitFor();
  assert.equal(await fresh.getByTestId("run-local-gone").getByRole("link", { name: "Open the local sample" }).getAttribute("href"), "/models/builder?model=MDL-0007&source=demo");
  await fresh.close();
  token = "first";
  report.push("local run: words-first tiles match the calculator (20 months, Sep 2028 −179,205, −927,715, −2,124,028), exact values table, no page scroll at 390/320; a new page load says it is gone");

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
