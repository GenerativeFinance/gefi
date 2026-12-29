// #82 browser check of the runway panel on /workspace/models through the production web proxy (`next start` after
// `next build`) and a synthetic owner API that keeps runs by Idempotency-Key. No browser login is provisioned.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/runway-draft-browser-check.mjs
// Covers, at 1440/390/320 px: model choice; a run; the same request after a reload and after a tab switch gives the same
// run; one changed date marks the figures as not matching; discard; a second run; comparison kept on reload; a denied
// second receipt; a cut-off request with both recovery choices; warnings on the result, its receipt and saved history.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { fixture, scope, versionId } from "./fixtures/gfm38-workspace-runway.mjs";
import { modelId, runwayOwner } from "./fixtures/runway-draft-owner.mjs";

const evidence = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-runway-draft";
mkdirSync(evidence, { recursive: true });
let owner = runwayOwner();
const upstream = createServer(async (request, response) => {
  const send = (status, body, headers = { "content-type": "application/json" }) => {
    response.writeHead(status, headers);
    response.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  if (request.headers.authorization !== "Bearer runway") return send(401, { error: "unauthorized" });
  if (request.method === "GET") return send(...owner.get(request.url));
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (request.method !== "POST" || request.url !== `/v1/projects/${scope.projectId}/model-registry/${versionId}/runs`) return send(405, { error: "unexpected_write" });
  return send(...owner.post(request.headers["idempotency-key"], JSON.parse(Buffer.concat(chunks))));
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
}
const base = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => (log += chunk));

const report = [];
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) {
    ready = await fetch(`${base}/workspace/models`).then((r) => r.ok, () => false);
    if (!ready) await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  for (const width of [1440, 390, 320]) {
    owner = runwayOwner();
    const { state } = owner;
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.route(/\/api\/(workspace\/access|control\/)/, (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: "Bearer runway" } }));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const url = new URL("/workspace/models", base);
    url.search = new URLSearchParams({ project: scope.projectId, version: versionId });
    const panel = page.getByTestId("runway-run-panel"), result = page.getByTestId("runway-result"), draftStatus = page.getByTestId("runway-draft-status");
    const request = page.getByRole("textbox", { name: "Run request JSON" });
    const run = page.getByRole("button", { name: "Run runway projection" });
    const date = panel.getByLabel("Date", { exact: true });
    const dated = panel.getByLabel("Dated item", { exact: true });
    const fits = async (step) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${step} overflows at ${width}`);
    const focusInside = (locator) => locator.evaluate((node) => node === document.activeElement || node.contains(document.activeElement) || document.activeElement.contains(node) && document.activeElement !== document.body);
    const body = JSON.stringify(fixture().request, null, 2);

    // The page's own words, then a model chosen from the list.
    await page.goto(url.href);
    await panel.getByText("This page reopens a stored run, not a stored scenario.", { exact: false }).waitFor();
    assert.equal(await page.getByText("Read-only. Running or activating a model", { exact: false }).count(), 0);
    await panel.getByLabel("Workspace model for this run").selectOption(modelId);
    assert.deepEqual(JSON.parse(await request.inputValue()), { modelId, modelVersion: 1, input: {} });

    // An empty request gives an error that takes focus and sends nothing.
    await request.fill("");
    await run.click();
    await panel.getByRole("alert").waitFor();
    assert.ok(await focusInside(panel.getByRole("alert")));
    assert.equal(state.posts.length, 0);

    // First run, then the same request after a reload.
    await request.fill(body);
    await run.click();
    await result.getByText("New run result", { exact: true }).waitFor();
    assert.ok(await focusInside(result));
    await result.getByText("The model reported no warnings.", { exact: true }).waitFor();
    const first = state.runs[0];
    await fits("first result");
    const kept = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
    assert.match(kept, new RegExp(state.posts[0]));
    assert.doesNotMatch(kept, /openingCashMinor|amountMinor/);
    await page.reload();
    await panel.getByRole("link", { name: "Reopen your last run" }).waitFor();
    assert.equal(await request.inputValue(), "");
    await request.fill(body);
    await run.click();
    await result.getByText("Already submitted", { exact: true }).waitFor();
    await result.getByText(first.runId, { exact: true }).waitFor();
    assert.deepEqual([state.runs.length, new Set(state.posts).size], [1, 1]);

    // A tab switch keeps the typed request, reads the figures again and stores nothing.
    const visibility = (value) => page.evaluate((next) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => next });
      document.dispatchEvent(new Event("visibilitychange"));
    }, value);
    await visibility("hidden");
    await panel.waitFor({ state: "detached" });
    await visibility("visible");
    await result.getByText("Your last run, read again", { exact: true }).waitFor();
    assert.equal(await request.inputValue(), body);
    assert.equal(state.runs.length, 1);

    // One changed date marks the shown figures; discarding restores the request exactly.
    await dated.selectOption({ label: "Funding seed (500.00 USD)" });
    await date.fill("2026-03-10");
    await draftStatus.getByText("Draft not run. These figures are from run", { exact: false }).waitFor();
    assert.match(await draftStatus.innerText(), new RegExp(`${first.runId}.*Funding seed moves from 2026-02-10 to 2026-03-10\\. Nothing else changes\\.`, "s"));
    await fits("changed draft");
    await panel.getByRole("button", { name: "Discard change" }).click();
    assert.equal(await request.inputValue(), body);
    assert.equal((await draftStatus.innerText()).trim(), "");

    // The saved list, once open, picks up the next run without a page action.
    await page.getByLabel("Workspace model", { exact: true }).selectOption(modelId);
    const saved = page.getByRole("list", { name: "Saved valuation runs" }).getByRole("listitem");
    await saved.first().waitFor();
    assert.equal(await saved.count(), 1);
    await dated.selectOption({ label: "Funding seed (500.00 USD)" });
    await date.fill("2026-03-10");
    await run.click();
    await result.getByText("New run result", { exact: true }).waitFor();
    const second = state.runs[1];
    assert.notEqual(second.runId, first.runId);
    await saved.nth(1).waitFor();

    // Both runs side by side, kept by the address, with no difference once one is denied.
    await panel.getByRole("link", { name: "Compare with your previous run" }).click();
    const compare = page.getByTestId("runway-compare");
    const table = compare.getByRole("table");
    await table.waitFor();
    assert.ok(await focusInside(compare.getByRole("group")));
    for (const item of [first, second]) await table.getByText(item.runId, { exact: true }).waitFor();
    await fits("comparison");
    const compared = page.url();
    await page.reload();
    await table.getByText(first.runId, { exact: true }).waitFor();
    await result.getByText(second.runId, { exact: true }).waitFor();
    assert.equal(page.url(), compared);
    await page.screenshot({ path: join(evidence, `comparison-${width}.png`), fullPage: true });
    state.deniedReceipt = first.receipt.id;
    await page.reload();
    await compare.getByText("The second run could not be compared. No difference is shown.", { exact: true }).waitFor();
    assert.equal(await table.count(), 0);
    state.deniedReceipt = null;

    // A cut-off request: checking uses the same key, and only the person's choice makes a new one.
    await page.goto(url.href);
    const later = structuredClone(fixture().request);
    later.input.funding[0].date = "2026-03-20";
    await request.fill(JSON.stringify(later));
    state.cutNext = true;
    await run.click();
    const check = panel.getByRole("button", { name: "Check the same request again" }), fresh = panel.getByRole("button", { name: "Start a new attempt" });
    await check.waitFor();
    await fresh.waitFor();
    assert.ok(await focusInside(panel.getByRole("alert")));
    const cutKey = state.posts.at(-1);
    await check.click();
    await panel.getByText("valuation_request_cancelled", { exact: true }).waitFor();
    assert.equal(state.posts.at(-1), cutKey);
    assert.equal(state.runs.length, 3);
    await run.click();
    await panel.getByText("valuation_request_cancelled", { exact: true }).waitFor();
    assert.equal(state.runs.length, 3);
    await fits("recovery");
    await fresh.click();
    await result.getByText("New run result", { exact: true }).waitFor();
    assert.notEqual(state.posts.at(-1), cutKey);
    assert.equal(state.runs.length, 4);

    // A stored run whose receipt cannot be read is never offered as another run, and its key is kept.
    later.input.funding[0].date = "2026-03-25";
    await request.fill(JSON.stringify(later));
    state.deniedReceipt = "receipt-5";
    await run.click();
    await panel.getByText("The run is stored, but its result is not shown.", { exact: false }).waitFor();
    assert.ok(await focusInside(panel.getByRole("alert")));
    assert.equal(await fresh.count(), 0);
    state.deniedReceipt = null;
    await panel.getByRole("button", { name: "Retry receipt" }).click();
    await result.getByText("Your last run, read again", { exact: true }).waitFor();
    await run.click();
    await result.getByText("Already submitted", { exact: true }).waitFor();
    assert.equal(state.runs.length, 5);

    // A stored warning stays with the run: on the result, on its receipt and in saved history.
    await request.fill(JSON.stringify(fixture("staleAllowed").request));
    await run.click();
    const warning = "The source data was older than the age limit set for this run.";
    await page.getByTestId("runway-warnings").getByText(warning, { exact: false }).waitFor();
    await panel.getByRole("link", { name: "Reopen this exact receipt" }).click();
    await result.getByText("Reopened historical result", { exact: true }).waitFor();
    await page.getByTestId("runway-warnings").getByText(warning, { exact: false }).waitFor();
    await page.goto(url.href);
    await page.getByLabel("Workspace model", { exact: true }).selectOption(modelId);
    await page.getByRole("link", { name: `Open run ${state.runs.at(-1).runId}` }).click();
    await page.getByTestId("receipt-warnings").getByText(warning, { exact: true }).waitFor();
    await fits("history");
    await page.getByRole("link", { name: "Open the runway result" }).click();
    await result.getByText(state.runs.at(-1).runId, { exact: true }).waitFor();
    await page.getByRole("link", { name: `Open run ${second.runId}` }).click();
    await page.getByRole("link", { name: "Compare with the open run" }).click();
    await compare.getByText(/^(These runs cannot be compared|The open run closes|Both runs close)/).waitFor();
    await page.getByText("This run is being compared above.", { exact: true }).waitFor();

    // #2314: no current net burn is named and explained, without a month count, and goes away when the receipt may not be read.
    await page.goto(url.href);
    await request.fill(JSON.stringify(fixture("zeroBurn").request));
    await run.click();
    await result.getByText("No current net burn. Uses base recurring inputs.", { exact: false }).waitFor();
    const note = page.getByTestId("runway-outcome-note");
    assert.match((await note.allInnerTexts()).join(" "), /^Monthly payments are not above monthly receipts at the start, so no number of months can be calculated\. .* The dated projection does not reach zero cash before \d{4}-\d{2}-\d{2}\. It says nothing about later dates\.$/);
    await fits("no net burn");
    state.deniedReceipt = `receipt-${state.runs.length}`;
    await panel.getByRole("link", { name: "Reopen this exact receipt" }).click();
    await panel.getByRole("alert").waitFor();
    assert.deepEqual([await note.count(), await result.count()], [0, 0]);
    state.deniedReceipt = null;

    assert.deepEqual(errors, []);
    report.push({ width, stored: state.runs.length, submitted: state.posts.length, distinctKeys: new Set(state.posts).size });
    await context.close();
  }
} finally {
  await browser?.close();
  next.kill();
  upstream.close();
}
writeFileSync(join(evidence, "runway-draft.json"), JSON.stringify(report, null, 2) + "\n");
process.stdout.write(JSON.stringify(report, null, 2) + "\n");
