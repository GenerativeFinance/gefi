import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

// #108: opening Reports from the sidebar after calculating a run must not silently show a
// different result. The page names the run it shows and offers the tab's latest run.
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-report-continuity";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const checks = [];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("dialog", (dialog) => dialog.accept());

    // No local run yet: the sidebar destination shows the baseline without a continuity notice.
    await page.goto(base + "/reports");
    await page.getByTestId("selected-closing").first().waitFor();
    assert.equal(await page.getByTestId("report-continuity").count(), 0);

    // Open the builder from the sidebar, so this bare /reports entry stays in the tab history.
    const sidebar = page.getByRole("navigation", { name: "Workspace navigation" });
    const openSidebar = async () => { if (width < 700) await page.getByRole("button", { name: "Workspace navigation" }).click(); };
    await openSidebar();
    await sidebar.getByRole("link", { name: /Model builder|Builder/ }).first().click();
    await page.waitForURL(/\/models\/builder/);

    // Calculate the 3% growth case in the builder.
    const growth = page.getByRole("region", { name: "Connected financial demo" }).getByLabel(/Revenue growth · A-03/);
    await growth.fill("3");
    await growth.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    const runId = new URL(page.url()).searchParams.get("run");

    // Sidebar Reports carries the exact run, so the report shows it without a notice.
    await openSidebar();
    await sidebar.getByRole("link", { name: "Reports" }).click();
    await page.waitForURL(new RegExp(`/reports\\?.*run=${runId}`));
    assert.equal((await page.getByTestId("selected-closing").first().textContent()).trim(), "−927,715");
    assert.equal(await page.getByTestId("report-continuity").count(), 0, "no notice when the sidebar names the run");

    // Back to the earlier bare /reports entry: the baseline is named and the tab's latest run offered.
    await page.goBack();
    await page.waitForURL(/\/models\/builder\?.*run=LOCAL-RUN-/);
    await page.goBack();
    await page.waitForURL(/\/models\/builder$/);
    await page.goBack();
    await page.waitForURL(/\/reports$/);
    const notice = page.getByTestId("report-continuity");
    await notice.getByTestId("where-to-store").getByRole("link", { name: "Venture round pack" }).waitFor();
    await notice.waitFor();
    const text = await notice.innerText();
    assert.match(text, /demo baseline RUN-2291, not your latest run/);
    assert.match(text, /Your latest run in this browser tab is Custom 3% growth/);
    assert.equal(text.split(runId).length, 2, "the notice gives the exact ID once");
    await notice.getByRole("button", { name: `Copy ID ${runId}` }).waitFor();
    assert.match(text, /USD −927,715/);
    assert.match(text, /20 months of runway/);
    await page.screenshot({ path: `${output}/notice-${width}.png`, fullPage: false });

    // Keyboard: focus the offered report link and open it.
    const open = notice.getByRole("link", { name: "Open the report for Custom 3% growth" });
    await open.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(new RegExp(`run=${runId}`));
    assert.equal((await page.getByTestId("selected-closing").first().textContent()).trim(), "−927,715");
    assert.equal(await page.getByTestId("report-continuity").count(), 0, "no notice once the run is named");

    // The local lookup and Back keep the run (the 4 December reproduction).
    await page.getByRole("link", { name: "Inspect a local cash receipt" }).click();
    await page.waitForURL(/\/reports\/cash-receipt$/);
    await page.goBack();
    await page.waitForURL(new RegExp(`run=${runId}`));
    assert.equal((await page.getByTestId("selected-closing").first().textContent()).trim(), "−927,715");
    checks.push({ width, runId, notice: "baseline named, latest run offered", reopened: "−927,715", lookupBack: "kept" });
    await page.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ checks, pageErrors: errors.length }, null, 2));
  console.log(JSON.stringify({ checks, pageErrors: errors.length, evidence: output }));
} finally {
  await browser.close();
}
