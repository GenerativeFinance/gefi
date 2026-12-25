// #82: reload and deep links for /reviews/cash against the real owner API on PostgreSQL.
// Identity: fixture bearer tokens injected per request (no provisioned login).
// 1. Create an empty database; 2. start the web app (GEFI_MODE=demo reaches the API at 127.0.0.1:8787);
// 3. GEFI_CASH_API_PORT=8787 pnpm --dir platform/apps/api exec tsx platform/apps/web/scripts/cash-review-link-browser-check.mjs
//    with GEFI_CASH_DATABASE_URL, GEFI_CASH_PYTHON (absolute) and WEB_TEST_URL.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { cashInput, ids, startAuthorizedCashApi, tokens } from "./authorized-cash-fixture.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-cash-review-link";
mkdirSync(output, { recursive: true });
const api = await startAuthorizedCashApi({ databaseUrl: process.env.GEFI_CASH_DATABASE_URL, python: process.env.GEFI_CASH_PYTHON });
const call = async (who, path, init = {}) => api.app.request(path, { ...init,
  headers: { authorization: tokens[who][0], "content-type": "application/json", ...(init.headers ?? {}) } });
const missingRun = "0f6a1c2e-1234-4abc-8def-0123456789ab";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const evidence = [];
try {
  for (const width of [1440, 390]) {
    const created = await call("owner", "/v1/financial/cash-runs", { method: "POST", headers: { "Idempotency-Key": `link-${width}` },
      body: JSON.stringify(cashInput) });
    assert.equal(created.status, 200, await created.clone().text());
    const run = await created.json();
    const receiptSha = run.receipt.artifact.sha256;
    const journey = [];

    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    const requested = [];
    await page.route(base + "/api/control/**", (route) => {
      requested.push(new URL(route.request().url()).pathname);
      return route.continue({ headers: { ...route.request().headers(), authorization: tokens.owner[0] } });
    });
    const region = () => page.getByRole("region", { name: "Authorized cash result review" });
    const recovery = () => page.getByRole("alert", { name: "Recovery" });
    const expectRecovery = async (title) => {
      await recovery().getByRole("heading", { name: title }).waitFor();
      assert.ok(await page.evaluate(() => document.activeElement === document.body), "a refused link does not take focus on page load (#96)");
      assert.equal(await region().getByTestId("authorized-closing").count(), 0, "no result is shown");
    };

    // Select by hand; the address follows the selection.
    await page.goto(base + "/reviews/cash");
    await region().getByLabel("Authorized project").selectOption(ids.project);
    await region().getByLabel("Returned model version").selectOption(ids.versionId);
    await region().getByRole("status").filter({ hasText: "Exact cash available" }).waitFor();
    const open = region().getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) });
    await open.focus();
    await page.keyboard.press("Enter");
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    const closing = await region().getByTestId("authorized-closing").textContent();
    const link = new URL(page.url());
    assert.deepEqual(Object.fromEntries(link.searchParams), { project: ids.project, version: ids.versionId, run: run.runId });
    journey.push(`selected by hand → address ${link.search}`);

    // Reload restores the same project, version and run, every part re-read from the owner.
    requested.length = 0;
    await page.reload();
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    assert.equal(await region().getByTestId("authorized-closing").textContent(), closing);
    assert.equal(await region().getByLabel("Authorized project").inputValue(), ids.project);
    assert.equal(await region().getByLabel("Returned model version").inputValue(), ids.versionId);
    for (const path of ["/api/control/v1/financial/cash-projects", `/api/control/v1/projects/${ids.project}/model-registry/${ids.versionId}`,
      `/api/control/v1/financial/cash-runs/${run.runId}`, `/api/control/v1/financial/cash-runs/${run.runId}/artifact`])
      assert.ok(requested.includes(path), `reload re-read ${path}`);
    journey.push(`reload reopened run ${run.runId} (closing ${closing}, receipt ${receiptSha.slice(0, 12)}…) after re-reading project list, version, run and artifact`);

    // Deep links to objects the owner does not list for this user: specific recovery, nothing shown.
    await page.goto(`${base}/reviews/cash?project=other-project&run=${run.runId}`);
    await expectRecovery("Project other-project is not available to you");
    await page.goto(`${base}/reviews/cash?project=${ids.project}&version=${ids.model}-v9`);
    await expectRecovery(`Model version ${ids.model}-v9 is not in this project's registry`);
    await page.goto(`${base}/reviews/cash?project=${ids.project}&version=${ids.versionId}&run=${missingRun}`);
    await expectRecovery(`Run ${missingRun} is not in this project's history`);
    journey.push("unlisted project, version and run each → their own recovery, announced without taking focus, no result shown");

    // A malformed link is refused before any run is requested.
    requested.length = 0;
    await page.goto(`${base}/reviews/cash?project=${ids.project}&run=not-a-run`);
    await expectRecovery("The link's run is not a valid identifier");
    assert.deepEqual(requested.filter((path) => path.includes("cash-runs")), []);
    journey.push("malformed run id → refused before any cash-run request");

    // Access removed between visits: the saved link shows no values.
    await api.revokeGrant(ids.owner);
    await page.goto(base + "/reviews/cash" + link.search);
    await recovery().waitFor();
    assert.equal(await region().getByTestId("authorized-closing").count(), 0);
    const revokedTitle = await recovery().getByRole("heading").textContent();
    await api.restoreGrant(ids.owner);
    journey.push(`grant revoked, saved link reopened → "${revokedTitle}", no values shown; grant restored`);

    // The restored grant reopens the same link.
    await page.goto(base + "/reviews/cash" + link.search);
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    journey.push("grant restored → saved link reopens the same run");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `page scrolls sideways by ${overflow}px at ${width}`);
    evidence.push({ width, runId: run.runId, journey });
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ identity: "fixture bearer tokens (no provisioned login)", evidence }, null, 2));
  console.log(JSON.stringify({ ok: true, evidence }, null, 2));
} finally {
  await browser.close();
  await api.close();
}
