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
    // omitRun: the owner's list no longer holds the run; refuseRun: its data terms ended; offline: the request fails; silent: it never ends.
    const served = { omitRun: false, refuseRun: false, offline: false, silent: false };
    await page.route(base + "/api/control/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      requested.push(pathname);
      if (served.offline) return route.abort();
      if (served.silent) return;
      const headers = { ...route.request().headers(), authorization: tokens.owner[0] };
      if (served.refuseRun && pathname === `/api/control/v1/financial/cash-runs/${run.runId}`)
        return route.fulfill({ status: 403, json: { error: "cash_use_not_authorized", artifactHandling: [] } });
      if (served.omitRun && pathname === "/api/control/v1/financial/cash-runs" && route.request().method() === "GET") {
        const response = await route.fetch({ headers });
        const body = await response.json();
        return route.fulfill({ response, json: { ...body, runs: body.runs.filter((item) => item.runId !== run.runId) } });
      }
      return route.continue({ headers });
    });
    const setVisibility = (value) => page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }, value);
    const transition = (type) => page.evaluate((name) => window.dispatchEvent(new PageTransitionEvent(name, { persisted: true })), type);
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

    // First date below zero, lowest and closing cash, read from the same bytes.
    const artifact = await (await call("owner", `/v1/financial/cash-runs/${run.runId}/artifact`)).json();
    const below = artifact.result.points.find((point) => BigInt(point.closingMinor) < 0n);
    const lowest = artifact.result.points.reduce((low, point) => BigInt(point.closingMinor) < BigInt(low.closingMinor) ? point : low);
    await region().getByTestId("cash-first-below-zero").getByText(below ? below.date : "None in this run", { exact: true }).waitFor();
    await region().getByTestId("cash-lowest").getByText(`First reached on ${lowest.date}`).waitFor();
    // The reference opens for the exact calculation version, in a new tab, and names no run or project.
    const reference = region().getByRole("link", { name: "Review and export reference for cashflow-1.0.0 (opens in a new tab)" });
    assert.equal(await reference.getAttribute("href"), "/learn?doc=cash-review#learning-reference-heading");
    assert.equal(await reference.getAttribute("target"), "_blank");
    journey.push(`tiles: first below zero ${below?.date ?? "none"}, lowest on ${lowest.date}, closing ${closing}; reference names no run or project`);

    // A run missing from the owner's list (older than the latest 100) still opens from its exact link.
    served.omitRun = true;
    await page.reload();
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    await region().getByTestId("run-outside-list").waitFor();
    assert.equal(await region().getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) }).count(), 0);
    served.omitRun = false;
    journey.push("run missing from the list → its link opens the same receipt and says it is not in the list");

    // Tab hidden and shown with access intact: figures covered, then the same run, the same text and the same focus.
    await page.reload();
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    const reason = region().getByLabel("Reason for review");
    await reason.fill("Half-written reason");
    await reason.focus();
    await setVisibility("hidden");
    assert.equal(await region().getByTestId("authorized-closing").isVisible(), false, "figures are covered while away");
    requested.length = 0;
    await setVisibility("visible");
    await region().getByTestId("authorized-closing").waitFor({ state: "visible" });
    assert.equal(await reason.inputValue(), "Half-written reason");
    assert.ok(await reason.evaluate((element) => element === document.activeElement), "focus returns to the field in use");
    assert.equal(await recovery().count(), 0);
    await page.waitForTimeout(500);
    const runReads = () => requested.filter((path) => path === `/api/control/v1/financial/cash-runs/${run.runId}`).length;
    assert.equal(runReads(), 1, "one check per return");
    // Back restore sends several events; they start one check.
    await transition("pagehide");
    assert.equal(await region().getByTestId("authorized-closing").isVisible(), false);
    requested.length = 0;
    await transition("pageshow");
    await setVisibility("visible");
    await region().getByTestId("authorized-closing").waitFor({ state: "visible" });
    await page.waitForTimeout(500);
    assert.equal(runReads(), 1, "one check per restore");
    assert.equal(await reason.inputValue(), "Half-written reason");
    journey.push("hidden → figures covered; shown or restored with Back → one access check, same run, text and focus kept");

    // No answer: still covered, nothing repeats by itself, and the reader can check again.
    await setVisibility("hidden");
    served.offline = true;
    await setVisibility("visible");
    const checkAgain = region().getByRole("button", { name: "Check access again" });
    await checkAgain.waitFor();
    requested.length = 0;
    await page.waitForTimeout(1000);
    assert.deepEqual(requested, [], "an unanswered check does not loop");
    assert.equal(await region().getByTestId("authorized-closing").isVisible(), false);
    served.offline = false;
    await checkAgain.press("Enter");
    await region().getByTestId("authorized-closing").waitFor({ state: "visible" });
    assert.equal(await reason.inputValue(), "Half-written reason");
    journey.push("no answer → stays covered without a loop; Check access again → same run and text");

    // A request that never ends stops by itself, so the reader is not left without a control.
    await setVisibility("hidden");
    served.silent = true;
    await setVisibility("visible");
    await checkAgain.waitFor({ timeout: 25_000 });
    assert.equal(await region().getByTestId("authorized-closing").isVisible(), false);
    served.silent = false;
    await checkAgain.press("Enter");
    await region().getByTestId("authorized-closing").waitFor({ state: "visible" });
    assert.equal(await reason.inputValue(), "Half-written reason");
    journey.push("an access check that never ends → stops, stays covered and can be repeated");

    // Leaving with the discard question open keeps the text and returns focus to the control that asked.
    const picker = region().getByLabel("Authorized project");
    await picker.focus();
    await picker.selectOption("");
    const question = page.getByRole("dialog", { name: "Discard the text you have not sent?" });
    await question.waitFor();
    await setVisibility("hidden");
    await setVisibility("visible");
    await region().getByTestId("authorized-closing").waitFor({ state: "visible" });
    assert.equal(await question.isVisible(), false);
    assert.equal(await reason.inputValue(), "Half-written reason");
    assert.ok(await picker.evaluate((element) => element === document.activeElement), "focus returns to the control that asked");
    journey.push("left with the discard question open → closed as keep, text and focus kept");

    // Only this run is refused: it goes, the project stays.
    await setVisibility("hidden");
    served.refuseRun = true;
    await setVisibility("visible");
    await recovery().getByRole("heading", { name: `Run ${run.runId} can no longer be shown to you` }).waitFor();
    assert.equal(await region().getByTestId("authorized-closing").count(), 0);
    assert.equal(await region().getByLabel("Authorized project").inputValue(), ids.project);
    assert.ok(await region().getByRole("list", { name: "Recorded runs" }).isVisible());
    served.refuseRun = false;
    journey.push("one run refused → that run and its text removed, project and run list kept");

    // Access revoked while away: figures and typed text are gone from the document, not only hidden.
    await page.goto(base + "/reviews/cash" + link.search);
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    await reason.fill("Must not survive");
    await setVisibility("hidden");
    await api.revokeGrant(ids.owner);
    await setVisibility("visible");
    await recovery().getByRole("heading", { name: "Access to this project is no longer granted" }).waitFor();
    assert.equal(await region().getByTestId("authorized-closing").count(), 0);
    assert.equal(await region().getByLabel("Reason for review").count(), 0);
    assert.equal(await region().getByRole("list", { name: "Recorded runs" }).count(), 0);
    assert.ok(!(await region().innerHTML()).includes(receiptSha));
    assert.ok(!(await recovery().evaluate((element) => element === document.activeElement)), "the automatic check takes no focus");
    // A second return adds nothing back.
    await setVisibility("hidden");
    await setVisibility("visible");
    await recovery().waitFor();
    assert.equal(await region().getByTestId("authorized-closing").count(), 0);
    await api.restoreGrant(ids.owner);
    journey.push("grant revoked while hidden → figures, run list and typed text removed; a second return shows nothing more");

    // Deep links to objects the owner does not list for this user: specific recovery, nothing shown.
    await page.goto(`${base}/reviews/cash?project=other-project&run=${run.runId}`);
    await expectRecovery("Project other-project is not available to you");
    await page.goto(`${base}/reviews/cash?project=${ids.project}&version=${ids.model}-v9`);
    await expectRecovery(`Model version ${ids.model}-v9 is not in this project's registry`);
    await page.goto(`${base}/reviews/cash?project=${ids.project}&version=${ids.versionId}&run=${missingRun}`);
    await expectRecovery(`Run ${missingRun} is not in this project's history`);
    // An unknown review of a real run: the run opens, no other review takes its place.
    await page.goto(`${base}/reviews/cash?project=${ids.project}&version=${ids.versionId}&run=${run.runId}&review=${missingRun}`);
    await recovery().getByRole("heading", { name: `Review ${missingRun} is not recorded for this run` }).waitFor();
    assert.equal(await region().getByTestId("review-status").count(), 0);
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

    await page.setViewportSize({ width: Math.min(width, 320), height: 900 });
    const narrow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(narrow <= 1, `page scrolls sideways by ${narrow}px at 320`);
    await page.setViewportSize({ width, height: 900 });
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
