// #96 connected example on /design-system: rates stored as fractions and shown as percentages,
// an analyst edit to 3% with the exact representation inspectable, one result feeding cards,
// chart and table, the six metric states, and the error/recovery path. 1440, 1024, 390 and 320 px.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { answers } from "./page-ready.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-design-system-metrics";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const results = [];
const section = page.locator('[data-testid="connected-metrics"]');
const text = async (sel) => (await section.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();
const chartValues = () => section.locator('[data-testid="cash-chart"] rect').evaluateAll((rs) => rs.map((r) => [r.dataset.month, r.dataset.value]));
const tableValues = () => section.locator('[data-testid="cash-table"] tbody tr').evaluateAll((rs) => rs.map((r) => [r.dataset.month, r.querySelector("[data-value]").dataset.value, r.querySelector("[data-value]").textContent]));

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/design-system");
    await section.scrollIntoViewIfNeeded();
    const rates = await section.locator("[data-rate]").evaluateAll((rs) => rs.map((r) => [r.dataset.rate, r.querySelector("[data-displayed]").textContent, r.querySelector("[data-stored]").textContent]));
    assert.deepEqual(rates, [["A-03", "6.00% per month", "0.06"], ["A-04", "72.00% of revenue", "0.72"], ["A-06", "1.00% per month", "0.01"]]);
    assert.equal(await section.getByLabel("Revenue growth (A-03), % per month").inputValue(), "6");
    assert.match(await text('[data-metric="closing"] .kv'), /^USD 1,196,313$/);
    assert.equal(await text('[data-metric="runway"] .kv'), "24+ months");
    assert.deepEqual(await section.locator("[data-state]").evaluateAll((s) => s.map((e) => e.dataset.state)), ["measured", "zero", "missing", "stale", "failed", "restricted"]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `page overflow ${overflow}px at ${width}`);
    const sectionOverflow = await section.evaluate((s) => s.scrollWidth - s.clientWidth);
    assert.ok(sectionOverflow <= 0, `section overflow ${sectionOverflow}px at ${width}`);
    await section.locator('[data-testid="cash-table"] > summary').click();
    const clipped = await section.locator("table").evaluateAll((ts) => ts.map((t) => t.scrollWidth - t.parentElement.clientWidth));
    assert.ok(clipped.every((c) => c <= 0), `a table needs sideways scrolling at ${width}: ${clipped}`);
    assert.ok(await section.locator('[data-rate="A-03"] [data-stored]').isVisible());
    await section.screenshot({ path: `${output}/connected-${width}.png` });
    results.push({ width, height, overflow, sectionOverflow, rates: rates.map((r) => r[1]).join(" | ") });
  }

  // Failure and recovery, keyboard only, at 390.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/design-system");
  const field = section.getByLabel("Revenue growth (A-03), % per month");
  await answers(page, "[data-testid=connected-metrics] input");
  await field.focus();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("3,5");
  await page.keyboard.press("Enter");
  const error = section.locator('[data-testid="growth-error"]');
  await error.waitFor();
  assert.match(await error.innerText(), /commas are not accepted/);
  assert.equal(await field.getAttribute("aria-invalid"), "true");
  assert.ok((await field.getAttribute("aria-describedby")).includes(await error.getAttribute("id")));
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-invalid")), "true", "focus stays on the invalid field");
  assert.match(await text('[data-metric="closing"] .kv'), /^USD 1,196,313$/, "an invalid entry changes nothing");
  const focusOutline = await field.evaluate((e) => getComputedStyle(e).outlineStyle);
  await page.screenshot({ path: `${output}/error-390.png` });
  results.push({ step: "invalid 3,5", error: await error.innerText(), focusOutline, closingUnchanged: true });

  await page.keyboard.press("Control+A");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector('[data-testid="growth-status"]')?.textContent.includes("3.00%"));
  assert.equal(await error.count(), 0);
  assert.equal(await field.getAttribute("aria-invalid"), null);
  const status = await text('[data-testid="growth-status"]');
  assert.equal(status, "Recalculated with 3.00% monthly revenue growth (stored 0.03). Closing cash USD −927,715; runway 20 months.");
  assert.equal(await section.locator('[data-rate="A-03"] [data-displayed]').innerText(), "3.00% per month");
  assert.equal(await section.locator('[data-rate="A-03"] [data-stored]').innerText(), "0.03");
  assert.equal(await text('[data-metric="closing"] .kv'), "USD −927,715");
  assert.equal(await text('[data-metric="runway"] .kv'), "20 months");

  // Engineer inspects the exact representation from the keyboard.
  const summary = section.locator('[data-testid="exact-representation"] > summary');
  await summary.focus();
  await page.keyboard.press("Enter");
  assert.equal(await section.locator('[data-exact="stored"]').innerText(), "0.03");
  assert.equal(await section.locator('[data-exact="binary64"]').innerText(), "0.029999999999999999");

  // Chart and table: the same 24 values; the table opens from the keyboard.
  const tableSummary = section.locator('[data-testid="cash-table"] > summary');
  await tableSummary.focus();
  await page.keyboard.press("Enter");
  const chart = await chartValues();
  const table = await tableValues();
  const tablePairs = table.map(([m, full]) => [m, full]);
  assert.equal(chart.length, 24);
  assert.deepEqual(chart, tablePairs);
  assert.ok(table.every(([, full, shown]) => full === `USD ${shown}`), "cell text is the same amount as the chart value");
  assert.deepEqual(chart[23], ["Dec 2028", "USD −927,715"]);
  assert.equal(await section.locator('[data-testid="cash-chart"] rect[fill="var(--bad)"]').count(), 4);
  assert.match(await section.locator('[data-testid="cash-chart"] desc').textContent(), /first goes below zero in Sep 2028/);
  const region = section.locator('[data-testid="cash-table"] [role="region"]');
  await region.focus();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "region");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `open table overflows at 390: ${overflow}`);
  await section.screenshot({ path: `${output}/edited-3pct-390.png` });
  results.push({ step: "edit 3", status, chartEqualsTable: true, negativeMonths: 4 });

  // Reset returns to the baseline.
  await section.getByRole("button", { name: "Reset to baseline" }).click();
  assert.equal(await field.inputValue(), "6");
  assert.equal(await text('[data-metric="closing"] .kv'), "USD 1,196,313");
  results.push({ step: "reset", closing: "USD 1,196,313" });

  // 200% zoom equivalent: 720 CSS px wide at deviceScaleFactor 2 is the 1440 viewport at 200%.
  const zoom = await browser.newPage({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  await zoom.goto(base + "/design-system");
  const zoomOverflow = await zoom.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(zoomOverflow <= 0, `overflow at 200% zoom: ${zoomOverflow}`);
  await zoom.close();
  results.push({ step: "200% zoom (720 CSS px)", overflow: zoomOverflow });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
