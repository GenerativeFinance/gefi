// #108 scenario comparison report on /reports, the type the builder starts on. Success: the builder cites the base and comparison
// runs selected on the page at pinned model, assumption and origin versions, generates a preview with
// the comparison headline and changed inputs, downloads it and prints it. Failure and recovery:
// changing the page selection marks the preview stale and withholds the download until the draft is
// restarted on the new pair; a run that is not in the tab and a same-run pair block generation with
// their reasons. Keyboard only. 1440, 1024 and 390 px.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-report-builder-scenario";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const rb = page.getByTestId("report-builder");
const exportState = () => rb.getByTestId("rb-export").getAttribute("data-state");
const download = rb.getByRole("button", { name: "Download preview (JSON)" });
const scenarioRadio = rb.getByRole("radio", { name: /Scenario comparison report/ });
const active = () => page.evaluate(() => document.activeElement?.closest("[data-testid]")?.dataset.testid ?? document.activeElement?.tagName);
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, " ");
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function press(locator, key = "Enter") {
  await locator.focus();
  await page.keyboard.press(key);
}
const results = [];

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/reports?run=RUN-2291&compare=RUN-2292");
    await rb.scrollIntoViewIfNeeded();

    // The template is chosen already and cites the pair selected above, in order.
    assert.equal(await scenarioRadio.isChecked(), true);
    assert.match(await text(scenarioRadio.locator("xpath=..")), /RUN-2291 against RUN-2292, the runs selected above/);
    const sources = rb.getByTestId("rb-sources");
    // Another type and back, by keyboard: a new draft each time, without the old purpose, and with the selected pair again.
    const evidenceRadio = rb.getByRole("radio", { name: /^Model evidence report/ });
    await rb.getByLabel("Purpose (required)").fill("Written for the first draft");
    await press(evidenceRadio, "Space");
    assert.equal(await evidenceRadio.isChecked(), true);
    assert.equal(await sources.locator('[data-source="RUN-2291"]').count(), 0, "a model evidence report cites no run of the pair");
    assert.equal(await rb.getByLabel("Purpose (required)").inputValue(), "");
    await press(scenarioRadio, "Space");
    assert.equal(await scenarioRadio.isChecked(), true);
    assert.equal(await rb.getByLabel("Purpose (required)").inputValue(), "");
    assert.match(await text(sources.locator('[data-source="RUN-2291"]')), /Base RUN-2291 · Cash-flow run · Baseline scenario \(MDL-0007 v1\.3 · ASM-0007 v4 · demo fixture\)/);
    assert.match(await text(sources.locator('[data-source="RUN-2292"]')), /Comparison RUN-2292 · Cash-flow run · Downside \(user-defined\) scenario \(MDL-0007 v1\.3 · ASM-0007 v4 \+ A-03 override · demo fixture\)/);
    assert.equal(await sources.getByRole("checkbox").count(), 0, "cited runs are fixed by the page selection");
    assert.equal(await rb.getByRole("button", { name: "Simulate a source change" }).count(), 0);

    // Blocked without a purpose; focus moves to the issue summary.
    await press(rb.getByRole("button", { name: "Generate preview" }));
    assert.match(await text(rb.getByTestId("rb-issues")), /One item needs attention: Say what decision or audience/);
    assert.equal(await active(), "rb-issues");
    assert.equal(await exportState(), "blocked");

    // Success.
    await rb.getByLabel("Purpose (required)").fill("Brief the credit committee on downside runway");
    await press(rb.getByRole("button", { name: "Generate preview" }));
    await rb.getByTestId("rb-preview").waitFor();
    assert.equal(await exportState(), "ready");
    assert.equal(await active(), "rb-preview", "focus moves to the preview heading");
    const comparison = await text(rb.getByTestId("rb-comparison"));
    assert.match(comparison, /^Base RUN-2291 closes Dec 2028 USD 2,643,025 higher than comparison RUN-2292\. Closing-cash difference USD 2,643,025 Convention base closing cash minus comparison closing cash, Dec 2028, USD/);
    assert.match(comparison, /Changed inputs Revenue growth: Base 6% per month · Comparison 2% per month$/);
    // Each run's own result, and the one-dollar rounding difference said once where the two readings meet.
    assert.match(await text(rb.getByTestId("rb-results")),
      /^Result Base · RUN-2291 Comparison · RUN-2292 Closing cash, Dec 2028 \(USD\) 1,196,313 −1,446,713 Runway \(full months\) 24\+ 19 First month below zero None through Dec 2028 Aug 2028$/);
    const preview = await text(rb.getByTestId("rb-preview"));
    // Each cited run keeps its role in the preview and its print, not only in the builder.
    assert.match(preview, /Base RUN-2291 · Cash-flow run · MDL-0007 v1\.3 · ASM-0007 v4 · demo fixture/);
    assert.match(preview, /Comparison RUN-2292 · Cash-flow run · MDL-0007 v1\.3 · ASM-0007 v4 \+ A-03 override · demo fixture/);
    assert.equal(preview.split("Subtracting the two rounded closing figures gives +2,643,026 USD instead.").length, 2, "one rounding note");
    const [file] = await Promise.all([page.waitForEvent("download"), press(download)]);
    const saved = `${output}/scenario-comparison-${width}.json`;
    await file.saveAs(saved);
    const json = JSON.parse(readFileSync(saved, "utf8"));
    assert.deepEqual(json.sources.map((s) => s.id), ["RUN-2291", "RUN-2292"]);
    assert.equal(json.comparison.base, "RUN-2291");
    assert.equal(json.comparison.comparison, "RUN-2292");
    assert.deepEqual(json.comparison.changedInputs.map((c) => c.id), ["A-03"]);
    assert.equal(typeof json.comparison.closingDifferenceUsd, "number");
    assert.deepEqual(json.comparison.runs.map((r) => [r.runId, Math.round(r.closingUsd), r.runwayMonths, r.firstMonthBelowZero]),
      [["RUN-2291", 1196313, "24+", null], ["RUN-2292", -1446713, "19", "Aug 2028"]]);

    // Reload: the same address rebuilds the same pinned runs and period.
    const pinned = () => rb.getByTestId("rb-preview").locator("dl dt").evaluateAll((terms) =>
      Object.fromEntries(terms.filter((term) => ["Period", "Sources"].includes(term.textContent)).map((term) => [term.textContent, term.nextElementSibling.textContent])));
    const beforeReload = await pinned();
    assert.match(beforeReload.Period, /Monthly horizon of the two cited runs/);
    assert.equal(beforeReload.Period, json.period, "the file and the preview state the same period");
    assert.match(json.period, /^Jan 2027–Dec 2028 \(24 periods\) · /);
    await page.reload();
    await rb.scrollIntoViewIfNeeded();
    assert.equal(await scenarioRadio.isChecked(), true);
    await rb.getByLabel("Purpose (required)").fill("Brief the credit committee on downside runway");
    await press(rb.getByRole("button", { name: "Generate preview" }));
    await rb.getByTestId("rb-preview").waitFor();
    assert.equal(await exportState(), "ready");
    assert.deepEqual(await pinned(), beforeReload, "runs and period stay pinned after reload");

    // Print shows the comparison with its cited runs.
    await page.emulateMedia({ media: "print" });
    assert.equal(await rb.getByTestId("rb-comparison").isVisible(), true);
    await page.screenshot({ path: `${output}/scenario-print-${width}.png`, fullPage: true });
    await page.emulateMedia({ media: "screen" });

    // Change the page selection: the preview stays readable, is marked stale and loses its download.
    await page.getByLabel("Selected immutable demo run").selectOption("DEMO-UPSIDE-08");
    await page.waitForURL(/run=DEMO-UPSIDE-08/);
    await rb.getByTestId("rb-stale").waitFor();
    assert.equal(await exportState(), "stale");
    assert.equal(await download.count(), 0, "no download for a superseded comparison");
    assert.match(await text(rb.getByTestId("rb-stale")), /now selects DEMO-UPSIDE-08 against RUN-2292\. This preview still cites RUN-2291 against RUN-2292\./);
    assert.match(await text(rb.locator("#rb-preview-h")), /· superseded$/);
    const restart = rb.getByRole("button", { name: "Start a comparison of DEMO-UPSIDE-08 against RUN-2292" });
    await press(restart);
    assert.equal(await exportState(), "blocked", "the restarted draft needs its purpose again");
    assert.match(await text(rb.getByTestId("rb-export")), /Still needed: a purpose\.$/);
    assert.equal(await rb.getByTestId("rb-selection-moved").count(), 0);
    assert.match(await text(rb.getByTestId("rb-sources").locator('[data-source="DEMO-UPSIDE-08"]')), /^Base DEMO-UPSIDE-08/);
    await rb.getByLabel("Purpose (required)").fill("Upside against downside");
    await press(rb.getByRole("button", { name: "Generate preview" }));
    assert.equal(await exportState(), "ready");
    assert.match(await text(rb.getByTestId("rb-comparison")), /^Base DEMO-UPSIDE-08 closes .* than comparison RUN-2292\./);
    assert.ok((await overflow()) <= 0, `no horizontal page overflow at ${width}px`);
    await page.screenshot({ path: `${output}/scenario-ready-${width}.png`, fullPage: true });

    // Before a preview exists there is nothing to supersede: the draft follows the selection and keeps what was typed.
    await page.goto(base + "/reports?run=RUN-2291&compare=RUN-2292");
    await rb.getByLabel("Purpose (required)").fill("Follow the selection");
    await page.getByLabel("Selected immutable demo run").selectOption("DEMO-UPSIDE-08");
    await page.waitForURL(/run=DEMO-UPSIDE-08/);
    await rb.getByTestId("rb-sources").locator('[data-source="DEMO-UPSIDE-08"]').waitFor();
    assert.equal(await rb.getByTestId("rb-selection-moved").count(), 0);
    assert.equal(await rb.getByLabel("Purpose (required)").inputValue(), "Follow the selection");

    // A run that is not in this tab blocks generation and names the reload limit.
    await page.goto(base + "/reports?run=RUN-2291&compare=RUN-9999");
    await rb.scrollIntoViewIfNeeded();
    assert.equal(await scenarioRadio.isChecked(), true);
    assert.match(await text(rb.getByTestId("rb-sources").locator('[data-source="RUN-9999"]')), /Comparison RUN-9999 · Cash-flow run · Run not found Missing/);
    await rb.getByLabel("Purpose (required)").fill("Missing run");
    await press(rb.getByRole("button", { name: "Generate preview" }));
    assert.match(await text(rb.getByTestId("rb-issues")), /RUN-9999 \(cash-flow run\) no longer exists: Browser-local runs are cleared on reload/);
    assert.equal(await exportState(), "blocked");
    assert.equal(await rb.getByTestId("rb-preview").count(), 0);

    // The same run on both sides blocks with the comparison's own reason.
    await page.goto(base + "/reports?run=RUN-2291&compare=RUN-2291");
    await rb.scrollIntoViewIfNeeded();
    assert.equal(await scenarioRadio.isChecked(), true);
    await rb.getByLabel("Purpose (required)").fill("Same run");
    await press(rb.getByRole("button", { name: "Generate preview" }));
    assert.match(await text(rb.getByTestId("rb-issues")), /Base and comparison are both RUN-2291\. A comparison report needs two different runs\./);
    assert.equal(await exportState(), "blocked");
    results.push({ width, ok: true });
  }
  assert.deepEqual(errors, [], "no page or console errors");
  console.log(JSON.stringify({ ok: true, results, output }, null, 2));
} finally {
  await browser.close();
}
