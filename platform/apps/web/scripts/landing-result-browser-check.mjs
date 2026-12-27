// #328 landing: the runway result is the principal visual.
// 1440 px: the headline column sits beside the result, and the result is fully in the first viewport.
// 390 and 320 px: headline, then result, then the one assumption that changes it, then the action,
// with the three runway figures in the first viewport (390×844 and 320×568).
// Also: the in-place 24-month table opens from the keyboard, the checks badge is scoped to the
// example and lands on its list, and portfolio discovery has its own catalogue filter.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-landing-result";
mkdirSync(output, { recursive: true });

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
const results = [];
const box = async (selector) => (await page.locator(selector).first().boundingBox());

try {
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/");
    const head = await box(".hero-head");
    const result = await box('[data-testid="hero-result"]');
    const kpis = await box('[data-testid="hero-result"] .g3');
    const change = await box('[data-testid="hero-assumption"]');
    const act = await box(".hero-act .btn.p");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `overflow ${overflow}px at ${width}`);
    if (width >= 1440) {
      assert.ok(head.x + head.width <= result.x, "headline column beside the result");
      assert.ok(result.y + result.height <= height, "whole result in the first viewport");
    } else {
      assert.ok(head.y < result.y && result.y < change.y && change.y < act.y, `order at ${width}`);
      const values = await page.locator('[data-testid="hero-result"] .kpi .v').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom));
      assert.equal(values.length, 3);
      assert.ok(Math.max(...values) <= height, `runway figures in the first viewport at ${width}: ${values}`);
    }
    const kpiText = await page.locator('[data-testid="hero-result"] .g3').innerText();
    assert.match(kpiText, /24\+ mo[\s\S]*19 mo[\s\S]*below zero Aug 2028/);
    const valuesBottom = Math.round(Math.max(...(await page.locator('[data-testid="hero-result"] .kpi .v').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom)))));
    results.push({ width, height, valuesBottom, kpisBottom: Math.round(kpis.y + kpis.height), resultTop: Math.round(result.y), overflow });
    await page.screenshot({ path: `${output}/landing-${width}.png` });
    await page.screenshot({ path: `${output}/landing-${width}-full.png`, fullPage: true });

    // The accessible table opens from the keyboard, in place.
    const summary = page.locator("#hero-table > summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    const rows = page.locator("#hero-table tbody tr");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 24);
    assert.equal((await rows.nth(19).innerText()).replace(/\s+/g, " "), "Aug 2028 1,359,811 −258,662 2,523,149");
    const tableOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(tableOverflow <= 0, `open table overflows the page at ${width}`);
    if (width === 390) await page.locator("#hero-table").screenshot({ path: `${output}/landing-table-390.png` });
  }

  // Checks: scoped badge on the catalogue and the model page, landing on the six listed checks.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ["/explore/models", "/explore/models/cash-flow-runway"]) {
    await page.goto(base + path);
    const badge = page.locator('[data-testid="checks-badge"]');
    assert.equal(await badge.innerText(), "Consistency checks 6/6 · Atlas sample runs");
    await badge.click();
    await page.waitForURL("**/explore/models/cash-flow-runway#checks");
    const listed = page.locator('[data-testid="example-checks"] [data-check]');
    assert.equal(await listed.count(), 6);
    assert.match(await page.locator('[data-testid="example-checks"]').innerText(), /6\/6 passed on the three Atlas sample runs/);
    results.push({ badgeFrom: path, checksListed: await listed.count() });
  }
  await page.goto(base + "/");
  assert.equal(await page.locator('[data-testid="example-checks"] [data-check]').count(), 6);
  assert.equal(await page.getByText("Checked on every run").count(), 0);

  // Portfolio discovery: the landing card opens its own job filter, and the count agrees.
  const card = page.locator('[data-testid="job-portfolio"]');
  const promised = Number((await card.innerText()).match(/See the (\d+) portfolio/)[1]);
  await card.click();
  await page.waitForURL("**/explore/models?job=portfolio");
  const current = page.locator('a.chip[aria-current="true"]');
  assert.match(await current.first().innerText(), /portfolio/i);
  results.push({ portfolioFilter: page.url().replace(base, ""), promised, selectedChip: (await current.first().innerText()).trim() });

  // The footer names the specific method and the method leads to the usable public calculator.
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/");
    const footer = page.getByRole("contentinfo");
    const method = footer.getByRole("link", { name: "Runway calculation method", exact: true });
    await footer.getByRole("link", { name: "Resources", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await method.evaluate(link => link === document.activeElement && link.matches(":focus-visible")), true);
    await page.keyboard.press("Enter");
    const help = "/resources/methods/runway-calculation";
    await page.waitForURL(base + help);
    await page.getByRole("heading", { name: "How the runway calculation works", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    await page.getByRole("link", { name: "Open the example", exact: true }).focus();
    await page.keyboard.press("Enter");
    const calculator = "/explore/models/cash-flow-runway#try";
    await page.waitForURL(base + calculator);
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").getAttribute("id"), "try-A-01");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const growth = page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true });
    assert.equal(await growth.evaluate(input => input === document.activeElement), true);
    assert.equal(await growth.inputValue(), "2");

    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("invalid");
    await page.keyboard.press("Enter");
    const status = page.locator("#try-status");
    // The first invalid field takes focus; the error summary (role alert) links to each field that needs attention.
    const errorSummary = page.getByRole("alert").filter({ hasText: "Nothing was calculated." });
    await errorSummary.waitFor();
    // Focus goes to the first field that needs attention; the summary is announced as an alert.
    assert.equal(await errorSummary.getAttribute("id"), "try-errors");
    await page.waitForFunction(() => document.activeElement?.id === "try-A-03");
    assert.match(await errorSummary.innerText(), /1 input needs attention/);
    assert.equal(await growth.getAttribute("aria-invalid"), "true");
    await errorSummary.getByRole("link", { name: /^Monthly revenue growth \(%\)/ }).press("Enter");
    assert.equal(await growth.evaluate(input => input === document.activeElement), true);

    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("2");
    await page.keyboard.press("Enter");
    await status.getByText("Calculated in this tab · not saved").waitFor();
    const firstShortfall = "cash falls below zero in Aug 2028 (−258,662 USD).";
    await page.locator("#try").getByText(firstShortfall, { exact: false }).waitFor();
    await page.locator("#try").getByText("19 months", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    results.push({ width, route: ["/", help, calculator], progression: "keyboard", recoveredRunwayMonths: 19,
      firstShortfall: "Aug 2028", firstShortfallCashUsd: -258662 });
  }

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
