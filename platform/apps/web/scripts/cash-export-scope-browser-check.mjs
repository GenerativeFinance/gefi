// Build the web app first. This script starts a disposable owner fixture and the real Next control proxy.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";

const fixture = (name) => readFileSync(new URL(`fixtures/cash-receipt/${name}.json`, import.meta.url));
const run = JSON.parse(fixture("baseline-run"));
const bytes = fixture("baseline-artifact");
const document = JSON.parse(bytes);
const digest = createHash("sha256").update(bytes).digest("hex");
assert.equal(digest, run.receipt.artifact.sha256);
const projectId = run.input.projectId;
const runPath = `/v1/financial/cash-runs/${run.runId}`;
const reviewId = "10000000-0000-4000-8000-000000000005";
const reviewPath = `${runPath}/reviews/${reviewId}`;
const bindingDigest = "a".repeat(64);
const review = {
  reviewId, projectId, runId: run.runId, bindingDigest, binding: { artifact: { sha256: digest } },
  reviewerIds: ["10000000-0000-4000-8000-000000000006"], reason: "Fixture board review", effectiveStatus: "approved",
  decisions: [{ reviewerId: "10000000-0000-4000-8000-000000000006", decision: "approve", reason: "Fixture approval", counted: true }],
  export: { uri: `${reviewPath}/export`, sha256: digest },
};
let mode = "available";
let exportRequests = 0;
const upstream = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  function json(value, status = 200) {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  }
  if (req.method !== "GET") return json({ error: "fixture_read_only" }, 405);
  if (path.endsWith("/cash-projects")) return json({ projectIds: [projectId] });
  if (path.endsWith("/model-registry")) return json({ versions: [], definitions: [] });
  if (path.endsWith("/contexts")) return json({ contexts: [] });
  if (path.endsWith("/cash-runs")) return json({ runs: [{
    runId: run.runId, modelId: run.input.modelId, scenarioId: run.input.scenarioId, status: run.wire.status,
  }] });
  if (path === runPath) return json({ ...run, artifact: { ...run.artifact, mediaType: run.receipt.artifact.mediaType } });
  if (path === `${runPath}/reviews`) return json({ reviews: [{ reviewId, effectiveStatus: "approved", createdAt: "2026-12-05T00:00:00Z" }] });
  if (path === reviewPath) {
    if (mode === "policy-changed") return json({ error: "cash_use_not_authorized" }, 403);
    return json({ ...review, export: mode === "unavailable" ? null : review.export });
  }
  if (path === `${runPath}/artifact` || path === review.export.uri) {
    const headers = { "content-type": "application/json", "x-content-sha256": digest };
    if (path === review.export.uri) {
      exportRequests++;
      headers["x-gefi-cash-run"] = run.runId;
      headers["x-gefi-cash-review"] = reviewId;
      headers["x-gefi-review-binding"] = mode === "wrong-binding" ? "b".repeat(64) : bindingDigest;
      if (mode === "change-policy-after-export") mode = "policy-changed";
    }
    res.writeHead(200, headers);
    return res.end(bytes);
  }
  return json({ error: "not_found" }, 404);
});
await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
const reservation = createServer();
await new Promise(resolve => reservation.listen(0, "127.0.0.1", resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const base = `http://127.0.0.1:${port}`;
const require = createRequire(import.meta.url);
const next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}` },
  stdio: "inherit",
});
/** Focus moves just after the text appears, so wait for it. It must arrive within the page's timeout. */
async function focused(region) {
  const handle = await region.elementHandle();
  await region.page().waitForFunction(node => node === window.document.activeElement, handle);
  assert.ok(await region.evaluate(node => node === window.document.activeElement));
}

let browser;
try {
  for (let attempt = 0; attempt < 40; attempt++) {
    const ready = await fetch(`${base}/reviews/cash`).catch(() => null);
    if (ready?.ok) break;
    await wait(250);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const steps = [];
  for (const width of [1440, 1024, 390]) {
    mode = "available";
    exportRequests = 0;
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    page.setDefaultTimeout(8_000);
    const downloads = [];
    const errors = [];
    page.on("download", download => downloads.push(download));
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${base}/reviews/cash`);
    const projectPicker = page.getByLabel("Authorized project");
    await projectPicker.locator("option", { hasText: projectId }).waitFor({ state: "attached" });
    await projectPicker.selectOption(projectId);
    const open = page.getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) });
    await open.click();
    const section = page.getByRole("region", { name: "Review of this result" });
    const download = section.getByRole("button", { name: "Download approved bytes" });
    await download.waitFor();
    assert.match(await section.innerText(), new RegExp(`Project ${projectId}.*run ${run.runId}.*model version 1`));
    await section.getByText(/separate supporting-evidence export is unavailable/i).waitFor();
    const contents = page.getByTestId("privacy-contents");
    for (const field of Object.keys(document)) await contents.getByText(new RegExp(`^${field}:`)).waitFor();
    const [saved] = await Promise.all([page.waitForEvent("download"), download.press("Enter")]);
    const downloaded = readFileSync(await saved.path());
    assert.deepEqual(downloaded, bytes);
    assert.equal(downloads.length, 1);
    assert.equal(exportRequests, 1);
    assert.match(saved.suggestedFilename(), new RegExp(run.runId));

    mode = "unavailable";
    await open.click();
    await section.getByText(/supplied no matching export contract/).waitFor();
    assert.equal(await download.count(), 0);
    assert.equal(exportRequests, 1);

    mode = "wrong-binding";
    await open.click();
    await download.press("Enter");
    const recovery = page.getByRole("alert", { name: "Recovery" });
    await recovery.getByText("Download scope could not be confirmed").waitFor();
    await focused(recovery);
    assert.equal(downloads.length, 1);

    mode = "change-policy-after-export";
    await download.press("Enter");
    await recovery.getByText("Access to this result is no longer granted").waitFor();
    await recovery.getByText(/cash_use_not_authorized/).waitFor();
    assert.equal(await section.count(), 0);
    assert.equal(downloads.length, 1);
    assert.equal(exportRequests, 3);
    await focused(recovery);
    assert.deepEqual(errors, []);
    steps.push({ width, bytes: downloaded.length, sha256: digest, unavailableGETs: 0, refusedDownloads: 2 });
    await page.close();
  }
  console.log(JSON.stringify(steps));
} finally {
  await browser?.close();
  if (next.exitCode === null) {
    next.kill();
    await once(next, "exit");
  }
  upstream.closeAllConnections();
  await new Promise(resolve => upstream.close(resolve));
}
