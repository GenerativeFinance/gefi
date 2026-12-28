// Run with tsx against a disposable restore of the owner's valuation-runs.test.ts write database.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { chromium } from "playwright";

const owner = process.env.GEFI_VALUATION_OWNER_PLATFORM;
const database = process.env.GEFI_VALUATION_BROWSER_DATABASE_URL;
assert.ok(owner && database && new URL(database).pathname.endsWith("_test"), "set the owner platform checkout and disposable *_test database");
const load = path => import(pathToFileURL(resolve(owner, path)).href);
const fromDb = createRequire(resolve(owner, "packages/db/package.json"));
const postgres = fromDb("postgres");
const { postgresRepository } = await load("packages/db/src/repository.ts");
const { createApp } = await load("apps/api/src/index.ts");
const sql = postgres(database);
const repo = postgresRepository(database);
const org = "e4110000-0000-4000-8000-000000000001";
const subject = "github|8011";
const user = "e4110000-0000-4000-8000-000000000002";
const model = "e4110000-0000-4000-8000-000000000004";
const project = "valuation-fixture";
const version = "real-options-1_0_0";
const authorization = "Bearer gho_valuationBrowserFixture";
const api = createApp(repo, org, { mode: "authenticated", identityEnvironment: "dev", audience: "valuation-browser-fixture", verifyIdentity: async request => {
  if (request.headers.get("authorization") !== authorization) return { active: false };
  const iat = Math.floor(Date.now() / 1000);
  return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "valuation-browser-fixture", iat, exp: iat + 60 } };
} });

const server = createServer(async (incoming, outgoing) => {
  try {
    const response = await api.request(incoming.url, { method: incoming.method, headers: incoming.headers });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.destroy(error); }
});
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const webRequest = createRequire(import.meta.url);
const port = process.env.WEB_TEST_PORT ?? "39182";
const webUrl = `http://127.0.0.1:${port}`;
const versionUrl = `/workspace/models?project=${project}&version=${version}`;
const projectApi = `/v1/projects/${project}`;
const calls = [];
const report = [];
let next;
let browser;
let originalPermissions;
const updatePermissions = permissions => sql`update domain_project_grants set permissions=${sql.array(permissions)}
  where organization_id=${org} and project_id=${project} and user_id=${user} and revoked_at is null`;

try {
  const query = await sql`select permissions from domain_project_grants where organization_id=${org} and project_id=${project} and user_id=${user} and revoked_at is null`;
  originalPermissions = query[0]?.permissions;
  assert.ok(originalPermissions?.includes("datasets:read"), "restore the combined #734 valuation fixture first");
  const call = (path, init = {}) => api.request(path, { ...init, headers: { authorization, "content-type": "application/json" } });
  const versionRead = await call(`${projectApi}/model-registry/${version}`);
  assert.equal(versionRead.status, 200);
  assert.equal((await versionRead.json()).execution.reason, "valuation_runtime_unavailable");
  const history = await call(`${projectApi}/model-registry/${version}/runs?modelId=${model}`);
  assert.equal(history.status, 200);
  const { runs } = await history.json();
  const earlier = runs.find(row => row.scenarioId && row.revision.used.modelVersion === 2);
  const later = runs.find(row => row.scenarioId === earlier?.scenarioId && row.revision.used.modelVersion === 3);
  assert.ok(earlier && later);
  assert.equal(earlier.revision.current.snapshotDigest, later.revision.used.snapshotDigest);
  const loaded = await call(`${projectApi}/attempts/${earlier.attemptId}`);
  assert.equal(loaded.status, 200);
  const { receipts: [receipt] } = await loaded.json();
  const latest = await call(`${projectApi}/attempts/${later.attemptId}`);
  assert.equal(latest.status, 200);
  const { receipts: [latestReceipt] } = await latest.json();
  assert.notEqual(latestReceipt.id, receipt.id);
  const artifact = await call(`${projectApi}/receipts/${receipt.id}/artifact`);
  assert.equal(artifact.status, 200);
  const expectedBytes = Buffer.from(await artifact.arrayBuffer());
  assert.equal(digest(expectedBytes), receipt.artifact.sha256);
  const empty = await call(`/v1/models/${model}/scenarios`, { method: "POST", body: JSON.stringify({ name: "Browser fixture without runs" }) });
  assert.equal(empty.status, 201);
  const emptyScenario = (await empty.json()).id;

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  next = spawn(process.execPath, [webRequest.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port], {
    cwd: new URL("..", import.meta.url), env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let nextLog = "";
  for (const stream of [next.stdout, next.stderr]) stream.on("data", chunk => { nextLog += chunk; });
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) {
    ready = await fetch(webUrl + versionUrl).then(response => response.ok, () => false);
    if (!ready) await wait(100);
  }
  assert.ok(ready, nextLog);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, headless: true });
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    try {
      const errors = [];
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(String(error)));
      await context.route(/\/api\/(workspace\/access|control\/)/, route => {
        calls.push({ url: new URL(route.request().url()), method: route.request().method() });
        return route.continue({ headers: { ...route.request().headers(), authorization } });
      });
      const opened = page.getByRole("region", { name: "Retained valuation run" });
      await page.goto(webUrl + versionUrl);
      await page.getByText("valuation_runtime_unavailable", { exact: true }).waitFor();
      await page.getByLabel("Workspace model").selectOption(model);
      const open = page.getByRole("link", { name: `Open run ${earlier.runId}` });
      await open.focus();
      await page.keyboard.press("Enter");
      await opened.getByText(earlier.revision.used.snapshotDigest, { exact: true }).waitFor();
      const link = page.url();
      assert.equal(new URL(link).searchParams.get("run"), earlier.runId);
      for (const identity of [earlier.scenarioId, earlier.attemptId, earlier.manifestId, receipt.id, receipt.artifact.sha256,
        later.revision.used.snapshotDigest]) await opened.getByText(identity, { exact: true }).waitFor();
      const heading = opened.getByRole("heading", { name: "Retained valuation run" });
      await page.waitForFunction(() => document.activeElement?.id === "valuation-run-heading");
      assert.equal(await heading.count(), 1);
      await opened.getByRole("link", { name: "View scenario history" }).click();
      await page.waitForURL(url => url.searchParams.get("scenario") === earlier.scenarioId);
      const saved = page.getByRole("list", { name: "Saved valuation runs" });
      await saved.getByRole("link", { name: `Open run ${earlier.runId}` }).waitFor();
      await saved.getByRole("link", { name: `Open run ${later.runId}` }).waitFor();
      assert.equal(await saved.getByRole("link").count(), 2);
      assert.equal(new URL(page.url()).searchParams.get("scenario"), earlier.scenarioId);
      await saved.getByRole("link", { name: `Open run ${later.runId}` }).click();
      await opened.getByText(latestReceipt.id, { exact: true }).waitFor();
      for (const identity of [later.scenarioId, later.attemptId, later.manifestId, later.revision.used.snapshotDigest])
        await opened.getByText(identity, { exact: true }).waitFor();
      assert.equal(await opened.getByText(receipt.id, { exact: true }).count(), 0);
      assert.equal(await opened.getByText(earlier.revision.used.snapshotDigest, { exact: true }).count(), 0);
      assert.equal(await opened.getByText("Current workspace revision", { exact: true }).count(), 0);
      await page.goBack();
      await page.waitForURL(url => url.searchParams.get("scenario") === earlier.scenarioId && !url.searchParams.has("run"));
      await saved.getByRole("link", { name: `Open run ${earlier.runId}` }).waitFor();
      assert.equal(await opened.count(), 0);
      await page.goto(link);
      await opened.getByText(receipt.id, { exact: true }).waitFor();
      const requestCount = calls.length;
      await page.reload();
      await opened.getByText(receipt.id, { exact: true }).waitFor();
      for (const path of ["/api/workspace/access", `/api/control${projectApi}/model-registry/${version}/runs`,
        `/api/control${projectApi}/runs/${earlier.runId}`, `/api/control${projectApi}/attempts/${earlier.attemptId}`])
        assert.ok(calls.slice(requestCount).some(call => call.url.pathname === path), `reload re-read ${path}`);
      const [download] = await Promise.all([page.waitForEvent("download"), opened.getByRole("button", { name: "Download verified artifact" }).click()]);
      const file = await readFile(await download.path());
      assert.ok(file.equals(expectedBytes));
      assert.equal(digest(file), receipt.artifact.sha256);

      // History remains permitted while a scoped dataset-backed artifact can be refused on a later request.
      await updatePermissions(originalPermissions.filter(permission => permission !== "datasets:read"));
      const downloads = [];
      page.on("download", download => downloads.push(download));
      await opened.getByRole("button", { name: "Download verified artifact" }).click();
      await opened.getByRole("status").filter({ hasText: "does not have permission" }).waitFor();
      assert.equal(downloads.length, 0);
      await updatePermissions(originalPermissions.filter(permission => permission !== "runs:read"));
      await page.reload();
      await page.getByRole("alert").filter({ hasText: "unavailable in the selected history" }).waitFor();
      assert.equal(await opened.count(), 0);
      await updatePermissions(originalPermissions);
      await page.getByRole("button", { name: "Retry valuation history" }).click();
      await opened.getByText(receipt.id, { exact: true }).waitFor();

      await page.goto(`${webUrl}${versionUrl}&model=${model}&scenario=${emptyScenario}`);
      await page.getByText("No saved valuations for this selection.").waitFor();
      const beforeWrongScenario = calls.length;
      await page.goto(`${link}&scenario=${emptyScenario}`);
      await page.getByRole("alert").filter({ hasText: "unavailable in the selected history" }).waitFor();
      assert.equal(await opened.count(), 0);
      const deniedPaths = calls.slice(beforeWrongScenario).map(call => call.url);
      assert.ok(deniedPaths.some(url => url.pathname.endsWith("/runs") && url.searchParams.get("scenarioId") === emptyScenario));
      assert.ok(deniedPaths.every(url => !url.pathname.includes(`/runs/${earlier.runId}`) && !url.pathname.includes(`/attempts/${earlier.attemptId}`)));
      await page.goto(`${webUrl}${versionUrl}&model=${model}&run=${"f".repeat(64)}`);
      await page.getByRole("alert").filter({ hasText: "unavailable in the selected history" }).waitFor();
      assert.equal(await opened.count(), 0);
      const beforeInvalid = calls.length;
      await page.goto(`${webUrl}${versionUrl}&model=${model}&run=invalid`);
      await page.getByRole("alert").filter({ hasText: "invalid model, scenario or run identifier" }).waitFor();
      assert.ok(calls.slice(beforeInvalid).every(call => !call.url.pathname.endsWith("/runs")));
      await page.goto(link);
      await opened.getByText(receipt.id, { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(errors, []);
      report.push({ width, link: new URL(link).search, scenario: earlier.scenarioId, attempt: earlier.attemptId, manifest: earlier.manifestId,
        receipt: receipt.id, newerReceipt: latestReceipt.id, bytes: file.byteLength, sha256: digest(file), producer: "valuation_runtime_unavailable",
        checks: ["keyboard open and focus", "used and current revisions", "scenario history", "newer run and Back to scenario list",
          "direct link and reload", "actual exact download", "artifact permission revoked", "history permission revoked and retried",
          "empty history", "known run with wrong scenario withheld", "missing and malformed run", "no horizontal overflow"] });
    } finally { await context.close(); }
  }
  assert.ok(calls.every(call => call.method === "GET"));
  console.log(JSON.stringify({ identity: "fixture bearer", report }, null, 2));
} finally {
  if (originalPermissions) await updatePermissions(originalPermissions);
  await browser?.close();
  if (next?.exitCode === null && next.signalCode === null) {
    next.kill("SIGTERM");
    await once(next, "exit");
  }
  server.close();
  await Promise.all([sql.end(), repo.close()]);
}
