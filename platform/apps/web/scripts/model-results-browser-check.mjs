// G02-S06 / S07 / S08 / S16: result-kind labels, registry results columns, typed results answers by record type,
// and the honest "this page cannot open saved runs" state. Each route at 1440, 390 and 320 CSS px; the page never
// scrolls sideways. Run against a production server: WEB_TEST_URL=http://localhost:3235.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import "./ts-extension-hook.mjs";

const { RECORDED_REFERENCES } = await import("../src/lib/m8/model-results.ts");

const base = process.env.WEB_TEST_URL || "http://localhost:3235";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const results = [];
const reflows = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url());
const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent ?? "");
// S07/S08 keyboard: opening results moves focus to the page h1.
const h1Focused = (page) => page.waitForFunction(() => document.activeElement?.tagName === "H1");

try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", error => errors.push({ width, error: String(error) }));
    const row = { width };

    // S08 calculator: explicit link, no redirect.
    let response = await page.goto(base + "/models/startup-runway-tracker/results");
    assert.equal(response.status(), 200);
    await page.getByRole("heading", { name: "Cash-flow & runway results open on the selected run" }).waitFor();
    assert.ok(page.url().endsWith("/models/startup-runway-tracker/results"), "no redirect");
    assert.equal(await page.getByRole("link", { name: "Open the selected result" }).getAttribute("href"), "/models/builder?model=MDL-0007&source=demo&run=RUN-2291");
    assert.equal(await page.locator("main [data-result-kind]").first().textContent(), "Demo fixture");
    assert.match(await page.locator("main").innerText(), /\+1,196,313 USD/);
    assert.equal(await page.getByRole("heading", { level: 1 }).getAttribute("aria-describedby"), "result-kind-label");
    // GF-M38 and the MDL-0007 calculator are not presented as one model.
    const calculator = await page.locator("main").innerText();
    assert.match(calculator, /demo calculator\. It is not the GF-M38 model, and no mapping between them is verified/);
    assert.doesNotMatch(calculator, /repository name of/);
    assert.equal(await page.getByRole("link", { name: "Read how MDL-0007 v1.3 is calculated" }).getAttribute("href"), "/resources/methods/runway-calculation#mdl-0007-v1-3");
    await h1Focused(page);
    await reflows(page);
    row.calculator = "explicit link";

    // S08 sample: no run control.
    await page.goto(base + "/models/credit-oracle/results");
    await page.getByRole("heading", { name: "A sample evaluation, not your results" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Open the sample evaluation" }).getAttribute("href"), "/evaluation#h-pred");
    assert.equal(await page.getByRole("button", { name: /run|calculate/i }).count(), 0);
    await h1Focused(page);
    await page.keyboard.press("Tab");
    assert.equal(await focusedText(page), "Open the sample evaluation");
    await reflows(page);
    row.sample = "EVAL-0440 link";

    // S08 specification: 200 with "none exist", the guide opens with its five labels and a named table region.
    response = await page.goto(base + "/models/fund-cash-flow-modeler/results");
    assert.equal(response.status(), 200);
    await page.getByRole("heading", { name: "No results for a research specification" }).waitFor();
    assert.match(await page.locator("main").innerText(), /Fund Cash-Flow Modeler \(GF-M39\) is a research definition/);
    assert.equal(await page.locator("main [data-result-kind]").first().textContent(), "Research specification · no result");
    await h1Focused(page);
    await page.keyboard.press("Tab");
    assert.equal(await focusedText(page), "Open the runway result");
    await page.locator("#result-kinds summary").click();
    assert.equal(await page.locator("#result-kinds article").count(), 5);
    await page.getByRole("region", { name: "Label behaviour across the journey" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Check saved runs, Authorized run" }).count(), 1);
    await reflows(page);
    row.specification = "200, none exist";

    // S08 specification with recorded reference outputs: points to them, never claims none exist.
    await page.goto(base + "/models/vc-method-valuation/results");
    await page.getByRole("heading", { name: "Recorded valuation cases · no run of yours" }).waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /none exist|no result\b|nothing has been run/i);
    assert.equal(await page.locator("main [data-result-kind]").first().textContent(), "Research specification");
    assert.equal(await page.getByRole("link", { name: "Open the recorded valuation cases" }).getAttribute("href"), "/models/vc-method-valuation#vc-result-heading");
    await reflows(page);
    // A registered study with its own page is one link away, and the model page's button says so before it is opened.
    await page.goto(base + "/models/multifactor-ranking-engine");
    await page.getByRole("link", { name: "Model results: Recorded ranking study · no run of yours" }).click();
    await page.getByRole("heading", { name: "Recorded ranking study · no run of yours" }).waitFor();
    await page.getByRole("link", { name: "Open the recorded ranking study" }).click();
    await page.waitForURL("**/evaluation/ranking-backtest#ranking-outcome");
    row.reference = "recorded outputs link";

    // S08 run not resolved: alert, focus on its heading, nothing substituted.
    await page.goto(base + "/models/startup-runway-tracker/results?run=RUN-9999");
    await page.getByRole("alert").filter({ hasText: "Run not resolved" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "unresolved-heading");
    assert.equal(await page.getByRole("link", { name: "Open the selected result" }).count(), 0);
    await page.keyboard.press("Tab");
    assert.equal(await focusedText(page), "Check saved runs");
    await reflows(page);
    row.unresolved = "alert, focused";

    // S16 this page cannot open saved runs: no figures, no authorized label.
    await page.goto(base + "/models/startup-runway-tracker/results?source=persisted&run=RUN-2301");
    await page.getByRole("alert").filter({ hasText: "This page cannot open saved runs" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "saved-runs-heading");
    await page.keyboard.press("Tab");
    assert.equal(await focusedText(page), "Open the demo result");
    const text = await page.locator("main").innerText();
    assert.doesNotMatch(text, /1,196,313|Authorized run · saved/);
    assert.match(text, /RUN-2301/);
    assert.doesNotMatch(text, /Saved (models, assumptions and )?runs (are )?not connected/i);
    assert.match(text, /You need access to the project\. They are a different calculation from the MDL-0007 demo/);
    assert.equal(await page.getByRole("link", { name: "Open authorized cash runs" }).getAttribute("href"), "/reviews/cash", "the run ID is not passed on");
    await page.keyboard.press("Tab");
    assert.equal(await focusedText(page), "Open authorized cash runs");
    await reflows(page);
    await page.getByRole("region", { name: "Behaviour table: browser-local run and authorized run" }).waitFor();
    await page.goto(base + "/models/startup-runway-tracker/results?source=persisted&run=" + encodeURIComponent("<b>x</b>"));
    assert.doesNotMatch(await page.locator("main").innerText(), /<b>x<\/b>/);
    await reflows(page);
    row.savedRuns = "cannot open here, no figures";

    // Unknown slug stays a 404.
    response = await page.goto(base + "/models/unknown-model-0000/results");
    assert.equal(response.status(), 404);
    row.unknown = 404;

    // S07 registry columns.
    await page.goto(base + "/models");
    await page.getByRole("link", { name: "Open results for Credit Oracle", exact: true }).waitFor();
    await page.getByRole("columnheader", { name: "Result kind" }).waitFor();
    await reflows(page);
    await page.goto(base + "/models?source=demo");
    await page.getByRole("link", { name: "Open results for Atlas cash-flow & runway" }).waitFor();
    assert.match(await page.locator("main").innerText(), /Runway narrative explainer is unavailable — this model cannot be calculated in the demo workspace/);
    await page.getByRole("heading", { name: "What you can open" }).waitFor();
    await reflows(page);
    await page.goto(base + "/models?source=persisted");
    await page.getByRole("status").filter({ hasText: "Persisted registry unavailable" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Check saved runs" }).getAttribute("href"), "/models/startup-runway-tracker/results?source=persisted");
    assert.equal(await page.getByRole("link", { name: "Open authorized models" }).getAttribute("href"), "/workspace/models");
    await reflows(page);
    row.registry = "columns, named actions";
    // Every recorded address leads to its heading, with the profile or scenario it names. The answers do not depend on the width.
    if (width === 1440) {
      for (const [slug, reference] of Object.entries(RECORDED_REFERENCES)) {
        // Another heading of the page that is already open gives no new answer.
        response = await page.goto(base + reference.href);
        if (response) assert.equal(response.status(), 200, `${slug}: ${reference.href}`);
        const { hash } = new URL(reference.href, base);
        if (!hash) continue;
        const target = page.locator(`[id="${hash.slice(1)}"]`);
        await target.waitFor();
        assert.equal(await target.count(), 1, `${slug}: one target for ${hash}`);
      }
      row.recorded = `${Object.keys(RECORDED_REFERENCES).length} addresses, each with its heading`;
    }
    results.push(row);
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.table(results);
console.log(`model-results: ${results.length} viewports passed`);
