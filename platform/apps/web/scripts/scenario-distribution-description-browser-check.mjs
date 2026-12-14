// WEB_TEST_URL=http://127.0.0.1:3217 node scripts/scenario-distribution-description-browser-check.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const url = new URL("/scenarios", process.env.WEB_TEST_URL || "http://127.0.0.1:3217");
const reference = JSON.parse(readFileSync(new URL("../public/scenario-reference.json", import.meta.url)));
const truncated = structuredClone(reference);
truncated.record.output.paths.pop();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let incomplete = true;
    await page.route("**/scenario-reference.json", route => incomplete
      ? route.fulfill({ json: truncated })
      : route.continue());
    await page.goto(url.href);
    const referenceRegion = page.getByRole("region", { name: "Recorded synthetic reference · independent of the request draft" });
    const description = referenceRegion.getByRole("region", { name: "Closing-cash distribution in the retained window" });
    await referenceRegion.getByRole("alert").getByText(/complete verified path set and reporting window/).waitFor();
    assert.equal(await description.count(), 0);
    assert.equal(await referenceRegion.getByRole("link", { name: "Download recorded public reference" }).count(), 0);

    incomplete = false;
    const retry = referenceRegion.getByRole("button", { name: "Retry recorded reference" });
    await retry.focus();
    await retry.press("Enter");
    await description.getByText(/In 2025-12, closing cash ranges from 110,015.28 USD to 140,114.31 USD/).waitFor();
    const chart = referenceRegion.getByRole("img", { name: /3 retained synthetic paths.*6 monthly periods.*2025-07 to 2025-12/ });
    assert.equal(await chart.getAttribute("aria-describedby"), "retained-distribution-summary");

    // Changing the editor scopes a draft and leaves the recorded source's horizon intact.
    await page.getByLabel("Horizon (monthly periods)").fill("2");
    assert.match(await description.innerText(), /110,015.28 USD to 140,114.31 USD/);
    assert.equal(await chart.count(), 1);

    const alternative = description.getByRole("link", { name: "Go to exact recorded path values" });
    await alternative.focus();
    assert.notEqual(await alternative.evaluate(node => getComputedStyle(node).outlineStyle), "none");
    await alternative.press("Enter");
    const table = referenceRegion.getByRole("region", { name: "Exact recorded scenario path" });
    await page.waitForFunction(() => document.activeElement?.id === "recorded-scenario-table");
    assert.match(await table.locator("caption").innerText(), /Path 1 of 3.*6 monthly periods.*2025-07 to 2025-12/);
    const rows = await table.locator("tbody tr").all();
    assert.equal(rows.length, 6);
    assert.match(await rows[5].innerText(), /124,176.61 USD/);
    await referenceRegion.getByRole("combobox", { name: "Recorded path to inspect" }).press("End");
    assert.match(await table.locator("caption").innerText(), /Path 3 of 3/);
    assert.match(await table.locator("tbody tr").last().innerText(), /140,114.31 USD/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    assert.deepEqual(errors, []);
    results.push({ width, retainedPaths: 3, reportingMonths: 6, truncatedWithheld: true, tableFocused: true });
    await page.close();
  }
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
