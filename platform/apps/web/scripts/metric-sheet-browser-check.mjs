// #96: shared metric display contract on /design-system at 1440, 1024, 390 and 320 px plus a 720 px stand-in
// for 200% zoom. Checks rates, analyst edit, exact inspection, six value states, chart/table equivalence,
// the same closing cash in the /reports export, keyboard focus, contrast and reflow.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-metric-sheet";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
const results = [];

// WCAG relative-luminance contrast between an element's text colour and the nearest opaque background behind it.
const contrastOf = (locator) =>
  locator.evaluate((el) => {
    const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let bg = el;
    while (bg && (rgb(getComputedStyle(bg).backgroundColor)[3] ?? 1) === 0) bg = bg.parentElement;
    const fg = lum(rgb(getComputedStyle(el).color));
    const back = lum(rgb(getComputedStyle(bg || document.body).backgroundColor));
    return Math.round(((Math.max(fg, back) + 0.05) / (Math.min(fg, back) + 0.05)) * 100) / 100;
  });

try {
  for (const width of [1440, 1024, 720, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/design-system");
    const sheet = page.getByTestId("metric-sheet");
    await sheet.waitFor();
    // Interact only once React has hydrated the field; typing earlier makes React discard the server markup.
    await page.waitForFunction(() => {
      const el = document.getElementById("metric-edit");
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    });

    // Stored fractions and what every view shows.
    const rate = async (id) => (await page.getByTestId(`rate-${id}`).locator("td").allInnerTexts()).map((t) => t.split("\n").at(-1));
    assert.deepEqual((await rate("A-03")).slice(0, 2), ["0.06", "6.00% per month"]);
    assert.deepEqual((await rate("A-04")).slice(0, 2), ["0.72", "72.00% of revenue"]);
    assert.deepEqual((await rate("A-06")).slice(0, 2), ["0.01", "1.00% per month"]);

    // Analyst edit by keyboard: invalid, then 2.5, then back to 3.
    const input = page.getByLabel("A-03 Revenue growth (% per month)");
    await input.focus();
    const outline = await input.evaluate((el) => getComputedStyle(el).outlineStyle);
    assert.notEqual(outline, "none", "the focused field has a visible outline");
    await page.keyboard.press("Control+A");
    await page.keyboard.type("abc");
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.match(await input.getAttribute("aria-describedby"), /metric-edit-error/);
    assert.match(await page.getByTestId("metric-edit-result").innerText(), /Nothing stored/);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("2.5");
    assert.equal(await page.getByTestId("metric-edit-result").innerText(), "Shown as 2.50% per month; stored as 0.025.");
    await page.keyboard.press("Control+A");
    await page.keyboard.type("3");
    assert.equal(await page.getByTestId("metric-edit-result").innerText(), "Shown as 3.00% per month; stored as 0.03.");

    // Engineer inspection opens with the keyboard.
    const summary = page.getByTestId("metric-inspect").locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    const inspected = JSON.parse(await page.getByTestId("metric-inspect").locator("pre").innerText());
    assert.deepEqual(inspected, { id: "A-03", unit: "%/month", representation: "fraction", value: 0.03 });

    // Six states.
    const card = async (key) => ({
      state: await page.getByTestId(`metric-${key}`).getAttribute("data-state"),
      value: await page.getByTestId(`metric-${key}-value`).innerText(),
    });
    const states = {};
    for (const key of ["measured", "zero", "stale", "missing", "failed", "restricted"]) states[key] = await card(key);
    assert.equal(states.measured.state, "measured");
    assert.match(states.measured.value, /^USD \d{1,3}(,\d{3})+$/);
    assert.deepEqual(states.zero, { state: "zero", value: "0.00% per month" });
    assert.equal(states.stale.state, "stale");
    assert.match(states.stale.value, /^\u2212USD \d{1,3}(,\d{3})+$/, "a negative closing balance keeps its sign before the currency");
    for (const key of ["missing", "failed", "restricted"]) assert.deepEqual(states[key], { state: key, value: "—" });

    // Chart and table read the same rows.
    const bars = await page.getByTestId("metric-chart").locator("svg g[data-value]").evaluateAll((g) => g.map((n) => Number(n.getAttribute("data-value"))));
    const tableRows = page.getByTestId("metric-chart-row");
    const tableValues = (await tableRows.evaluateAll((r) => r.map((n) => Number(n.getAttribute("data-value")))));
    assert.equal(bars.length, 8);
    assert.deepEqual(bars, tableValues);
    const lastText = await tableRows.last().locator("td").innerText();
    assert.equal(lastText, states.measured.value, "Dec 2028 table row equals the measured closing-cash card");

    // Contrast of the value and caption text as rendered.
    const contrast = {
      value: await contrastOf(page.getByTestId("metric-measured-value")),
      caption: await contrastOf(page.getByTestId("metric-measured").locator(".ks")),
      tableCell: await contrastOf(tableRows.first().locator("td")),
    };
    for (const [k, v] of Object.entries(contrast)) assert.ok(v >= 4.5, `${k} contrast ${v} below 4.5:1 at ${width}`);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at ${width}`);
    await sheet.screenshot({ path: `${output}/metric-sheet-${width}.png` });

    // The /reports export carries the same closing cash as the sheet.
    let exportClosing = null;
    if (width === 1440 || width === 390) {
      await page.goto(base + "/reports?model=MDL-0007&source=demo&run=RUN-2291");
      await page.getByRole("button", { name: "Preview JSON export" }).click();
      exportClosing = await page.getByTestId("export-closing").innerText();
      const digits = (s) => s.replace(/[^\d]/g, "");
      assert.equal(digits(exportClosing), digits(states.measured.value), `export ${exportClosing} vs sheet ${states.measured.value}`);
    }
    results.push({ width, states, contrast, overflow, exportClosing });
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/metric-sheet.json`, JSON.stringify({ results, errors }, null, 2));
  console.log(JSON.stringify({ ok: true, widths: results.map((r) => r.width), contrast: results[0].contrast, exportClosing: results[0].exportClosing, measured: results[0].states.measured.value }, null, 2));
} finally {
  await browser.close();
}
