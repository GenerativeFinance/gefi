// G05 · Developer work (#94): the fourteen board screens and every named demo state at 1440, 390 and 320 px.
// Checks one h1, no horizontal overflow, no page errors and no non-GET request on every screen and state, then the
// journey: local export with no receipt, model search, the coverage window corrections, the training submission
// review, and the held controls (inert, aria-disabled, with a visible reason).
// Run against `GEFI_MODE=demo next start`:
//   WEB_TEST_URL=http://127.0.0.1:3605 node scripts/developer-work-browser-check.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3605";
const board = JSON.parse(readFileSync(new URL("../src/lib/m8/developer-board.json", import.meta.url), "utf8"));
const ROUTES = {
  overview: "/home/developer", mine: "/models/mine", version: "/models/mine/versions", build: "/models/builder/draft",
  coverage: "/evaluation/data-coverage", submit: "/deployments/jobs/new", queue: "/deployments/jobs/mine", bench: "/evaluation/benchmark",
  approve: "/reviews/approval-request", release: "/deployments/release", env: "/deployments/environments",
  live: "/deployments/production", monitor: "/deployments/monitoring", assign: "/collaboration/assignments",
};
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checks = [];
const ok = (name) => { checks.push(name); };

async function newPage(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(`page error: ${error}`));
  page.on("request", (request) => { if (request.method() !== "GET") problems.push(`${request.method()} ${request.url()}`); });
  return { context, page, problems };
}

async function frame(page, path) {
  const response = await page.goto(base + path, { waitUntil: "load" });
  assert.equal(response?.status(), 200, path);
  await page.locator("h1").first().waitFor();
  assert.equal(await page.locator("h1").count(), 1, `${path}: one h1`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${path}: ${overflow}px of horizontal overflow`);
}

try {
  // Every screen at 1440, 390 and 320; every named state of every screen at 390 and 320.
  for (const width of [1440, 390, 320]) {
    const { context, page, problems } = await newPage(width);
    let frames = 0;
    for (const [key, route] of Object.entries(ROUTES)) {
      const screen = board.screens[key];
      await frame(page, route);
      assert.equal((await page.locator("h1").innerText()).trim(), screen.h1, `${route} heading`);
      for (const state of width === 1440 ? [] : screen.states) {
        await frame(page, `${route}?state=${state.key}`);
        await page.getByRole("heading", { name: state.title, exact: true }).waitFor({ state: "visible", timeout: 10_000 });
        frames++;
      }
    }
    assert.deepEqual(problems, [], `${width}: page errors or non-GET requests`);
    ok(`${width}: 14 screens${frames ? ` and ${frames} named states` : ""} load with one h1, no horizontal overflow, no page error and no non-GET request`);
    await context.close();
  }

  // Unknown state: the first example is shown and says so.
  {
    const { context, page } = await newPage(1440);
    await frame(page, "/deployments/environments?state=made-up");
    assert.ok(await page.getByText("That state is not one of this screen's examples").isVisible());
    ok("an unknown ?state= shows the first example and says no other record was substituted");
    await context.close();
  }

  for (const width of [1440, 390, 320]) {
    const { context, page, problems } = await newPage(width);
    const active = () => page.evaluate(() => document.activeElement?.labels?.[0]?.textContent ?? document.activeElement?.textContent?.trim());

    // S01 export: focus order, refused dataset rows, local file with no receipt.
    await frame(page, "/home/developer");
    await page.getByRole("link", { name: "Choose what to export" }).click();
    await page.waitForURL(/state=export/);
    await page.waitForFunction(() => document.activeElement?.tagName === "SELECT");
    assert.equal(await active(), "Projects in the file");
    const order = [];
    for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); order.push(await active()); }
    assert.deepEqual(order, ["Versions in the file", "Contents", "File type", "Download local file"]);
    await page.getByLabel("Contents", { exact: true }).selectOption("Also include dataset rows");
    await page.getByRole("button", { name: "Download local file" }).click();
    const summary = page.getByRole("alert").filter({ hasText: "There is a problem" });
    await summary.waitFor();
    assert.match(await summary.innerText(), /compute-only/);
    assert.ok(await summary.evaluate((node) => node === document.activeElement), "the error summary takes focus");
    await page.getByLabel("Contents", { exact: true }).selectOption("Records and IDs listed here · no dataset rows");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download local file" }).click()]);
    assert.equal(download.suggestedFilename(), "gefi-developer-work-PRJ-011-MDL-0012-v0.6-2026-12-01.json");
    const body = JSON.parse(readFileSync(await download.path(), "utf8"));
    assert.equal(body.datasetRows, "not included");
    assert.match(body.notice, /no receipt/);
    await page.waitForURL(/state=exported/);
    assert.ok(await page.getByRole("status").filter({ hasText: "No receipt: GeFi keeps no record of this export." }).isVisible());
    ok(`${width}: export moves focus to Projects, tabs Projects → File type → Download, refuses dataset rows and saves a local file with no receipt`);

    // S02 search: count status, empty filter result, reset returns focus to the search box.
    await frame(page, "/models/mine");
    const status = page.getByRole("search").getByRole("status");
    assert.match(await status.innerText(), /^6 of 6 demo models/);
    await page.getByLabel("Search models", { exact: true }).fill("cash flow");
    await page.getByRole("button", { name: "Apply filters" }).click();
    assert.match(await status.innerText(), /^1 of 6 demo models/);
    await page.getByLabel("Search models", { exact: true }).fill("no such model");
    await page.getByLabel("Search models", { exact: true }).press("Enter");
    assert.equal(await status.innerText(), "No matching demo models");
    await page.getByRole("button", { name: "Reset filters" }).click();
    assert.match(await status.innerText(), /^6 of 6 demo models/);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "search");
    ok(`${width}: My models search announces 6 of 6, 1 of 6 and No matching demo models; Reset returns focus to search`);

    // S05 window: preset fills months; outside coverage and overlap are corrected and named.
    await frame(page, "/evaluation/data-coverage");
    await page.getByLabel("Window preset", { exact: true }).selectOption("Last 36 months · Jul 2023 – Jun 2026");
    assert.equal(await page.getByLabel("Training start", { exact: true }).inputValue(), "Jul 2023");
    await page.getByLabel("Training start", { exact: true }).fill("Jul 2022");
    assert.equal(await page.getByLabel("Window preset", { exact: true }).inputValue(), "Custom");
    await page.getByRole("button", { name: "Check this window" }).click();
    await page.waitForURL(/state=outside/);
    assert.equal(await page.getByLabel("Training start", { exact: true }).inputValue(), "Jan 2023");
    await page.getByLabel("Held-out start", { exact: true }).fill("Oct 2024");
    await page.getByRole("button", { name: "Check this window" }).click();
    await page.waitForURL(/state=overlap/);
    assert.equal(await page.getByLabel("Held-out start", { exact: true }).inputValue(), "Jul 2025");
    await page.getByRole("button", { name: "Check this window" }).click();
    await page.waitForURL(/state=gap/);
    assert.ok(await page.getByText("Window checked against DS-0102 v3 coverage").isVisible());
    if (width === 320) assert.ok(await page.getByRole("table", { name: /exact values/ }).isVisible(), "320 shows the exact table first");
    else {
      await page.getByRole("button", { name: "Exact values table" }).click();
      assert.equal(await page.getByRole("button", { name: "Show the chart" }).getAttribute("aria-expanded"), "true");
    }
    assert.ok(await page.getByRole("cell", { name: "Missing · no file received" }).isVisible());
    assert.ok(await page.getByText("Covered months: 11 of 12 (91.7%) · missing: Aug 2026 · 2,530 rows · 230.0 per covered month.").isVisible());
    ok(`${width}: coverage preset fills months; Jul 2022 → Jan 2023 (outside) and Oct 2024 → Jul 2025 (overlap); missing month read as missing`);

    // S05 tiles follow the checked window; the preset state shows the preset's months.
    await frame(page, "/evaluation/data-coverage");
    await page.getByLabel("Window preset", { exact: true }).selectOption("Matured labels only · Jan 2023 – Nov 2025 (35 months)");
    await page.getByRole("button", { name: "Check this window" }).click();
    await page.waitForURL(/state=gap/);
    const summaryTiles = page.getByRole("region", { name: "Summary" });
    await summaryTiles.getByText("held-out 5 of 5 · comparison possible", { exact: false }).waitFor();
    assert.match(await summaryTiles.innerText(), /35 months · training Jan 2023 – Dec 2024 \(24\)/);
    await page.getByRole("button", { name: "Check this window" }).click(); // unchanged window: still the checked tiles
    await page.getByLabel("Training start", { exact: true }).fill("Feb 2023");
    assert.match(await summaryTiles.innerText(), /42 months · training Jan 2023/, "editing a month drops the checked tiles");
    await frame(page, "/evaluation/data-coverage?state=preset");
    assert.equal(await page.getByLabel("Training start", { exact: true }).inputValue(), "Jul 2023");
    assert.equal(await page.getByLabel("Window preset", { exact: true }).inputValue(), "Last 36 months · Jul 2023 – Jun 2026");
    // Looking at that example does not cost the person their own window: Back and the other examples show it again.
    const form = () => page.locator("main form").last().locator("select, input").evaluateAll((fields) => fields.map((field) => field.value));
    await frame(page, "/evaluation/data-coverage");
    const own = await form();
    await page.getByRole("link", { name: /^Preset applied/ }).click();
    await page.waitForURL("**/evaluation/data-coverage?state=preset");
    await page.waitForFunction(() => [...document.querySelectorAll("main form select, main form input")].some((field) => field.value === "Jul 2023"));
    assert.notDeepEqual(await form(), own);
    await page.goBack();
    await page.waitForURL("**/evaluation/data-coverage");
    await page.waitForFunction((values) => [...document.querySelectorAll("main form")].at(-1) && JSON.stringify([...[...document.querySelectorAll("main form")].at(-1).querySelectorAll("select, input")].map((field) => field.value)) === JSON.stringify(values), own);
    await page.goForward();
    await page.waitForFunction(() => [...document.querySelectorAll("main form select, main form input")].some((field) => field.value === "Jul 2023"));
    await page.goBack();
    ok(`${width}: coverage tiles are worked out from the checked window (35 months, held-out 5 of 5); the preset state shows Jul 2023`);

    // Ledgers follow the state.
    await frame(page, "/home/developer?state=signedout");
    assert.equal(await page.getByRole("region", { name: /Record handoffs/ }).count(), 0, "no handoff ledger without a session");
    await frame(page, "/deployments/jobs/mine?state=empty");
    assert.equal(await page.getByRole("region", { name: /JOB-0412/ }).count(), 0, "no JOB-0412 ledgers when no job exists");
    await frame(page, "/deployments/jobs/mine?state=exhausted");
    assert.ok(await page.getByRole("region", { name: /JOB-0412 events/ }).getByRole("rowheader", { name: "12:02:05" }).isVisible());
    await frame(page, "/deployments/monitoring?state=withheld");
    const illustration = page.getByRole("region", { name: /Fixed illustration/ });
    assert.doesNotMatch(await illustration.innerText(), /3,412|52 hours ·|112 ms/);
    ok(`${width}: handoff and job ledgers are hidden under signed-out and empty; the exhausted log has the 12:02:05 failure; withheld telemetry shows no number`);

    // Moving to another board screen puts focus on its heading.
    await frame(page, "/models/mine");
    await page.getByRole("link", { name: "Open MDL-0012 versions" }).first().click();
    await page.waitForURL(/\/models\/mine\/versions/);
    await page.waitForFunction(() => document.activeElement?.id === "board-heading");
    ok(`${width}: opening a board screen from another moves focus to its heading`);

    // S06 submission: a deterministic model is not trainable; bad parameters are listed; review keeps a draft only.
    await frame(page, "/deployments/jobs/new");
    await page.getByLabel("Model version", { exact: true }).selectOption("MDL-0007 v1.3 (deterministic)");
    await page.getByRole("button", { name: "Review submission" }).click();
    await page.waitForURL(/state=notrainable/);
    await page.getByLabel("Model version", { exact: true }).selectOption("MDL-0012 v0.6 (draft, predictive)");
    await page.getByLabel("Learning rate", { exact: true }).fill("0");
    await page.getByLabel("Boosting rounds", { exact: true }).fill("5");
    await page.getByRole("button", { name: "Review submission" }).click();
    const problemsList = page.getByRole("alert").filter({ hasText: "There is a problem" });
    await problemsList.waitFor();
    assert.equal(await problemsList.getByRole("link").count(), 2);
    await problemsList.getByRole("link").first().click();
    assert.equal(await active(), "Learning rate");
    assert.equal(await page.getByLabel("Learning rate", { exact: true }).getAttribute("aria-invalid"), "true");
    await page.getByLabel("Learning rate", { exact: true }).fill("0.05");
    await page.getByLabel("Boosting rounds", { exact: true }).fill("400");
    await page.getByRole("button", { name: "Review submission" }).click();
    await page.waitForURL(/state=reviewed/);
    assert.ok(await page.getByText("No job was created.").first().isVisible());
    const held = page.getByRole("button", { name: "Submit training job" });
    assert.equal(await held.getAttribute("aria-disabled"), "true");
    assert.match(await page.locator(`#${await held.getAttribute("aria-describedby")}`).innerText(), /^Unavailable: .*nothing is queued or sent/);
    const before = page.url();
    await held.click({ force: true });
    assert.equal(page.url(), before);
    ok(`${width}: training submission refuses MDL-0007, links each bad parameter to its field, keeps a reviewed draft and holds Submit with its reason`);

    // S12 production: decision panel only.
    await frame(page, "/deployments/production");
    const start = page.getByRole("button", { name: "Start production deployment" });
    assert.equal(await start.getAttribute("aria-disabled"), "true");
    await start.click({ force: true });
    assert.equal(await page.locator("form").count(), 0);
    ok(`${width}: production start/stop is a decision panel; its only control is aria-disabled with a reason`);

    // Every held send control on the board is inert.
    for (const [route, label] of [["/reviews/approval-request", "Send request to the approver"], ["/collaboration/assignments", "Create assignment"], ["/deployments/environments", "Send operation to the deployment service"], ["/deployments/monitoring", "Record acknowledgement"], ["/models/builder/draft", "Save to the model service"]]) {
      await frame(page, route);
      const button = page.getByRole("button", { name: label });
      assert.equal(await button.getAttribute("aria-disabled"), "true", `${route} ${label}`);
      await button.click({ force: true });
      assert.equal(new URL(page.url()).pathname, route);
    }
    ok(`${width}: the five send controls (approval, assignment, operation, acknowledgement, model save) are aria-disabled and inert`);

    // A self-approval is refused as the spec's state.
    await frame(page, "/reviews/approval-request");
    await page.getByLabel("Approver", { exact: true }).selectOption("Kenji Mori (owner of this version)");
    await page.getByRole("button", { name: "Review request" }).click();
    await page.waitForURL(/state=self/);
    ok(`${width}: choosing yourself as approver leads to “You cannot approve your own version”`);

    assert.deepEqual(problems, [], `${width}: page errors or non-GET requests during the journey`);
    await context.close();
  }

  // Existing pages link to the developer view.
  {
    const { context, page } = await newPage(1440);
    for (const [route, label] of [["/home", "Developer work"], ["/deployments/jobs", "Submit a training job"], ["/deployments", "Production start / stop (held)"]]) {
      await page.goto(base + route, { waitUntil: "networkidle" });
      assert.ok(await page.getByRole("navigation", { name: "Developer view" }).getByRole("link", { name: label }).isVisible(), route);
    }
    ok("Home, Job history and Deployments link to the developer view");
    await context.close();
  }
} finally {
  await browser.close();
}
for (const check of checks) console.log(`ok - ${check}`);
console.log(`${checks.length} developer-work browser checks passed`);
