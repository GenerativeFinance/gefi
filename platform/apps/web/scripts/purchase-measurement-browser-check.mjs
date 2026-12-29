import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const out = process.env.WEB_TEST_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    const posts = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
    await page.goto(base + "/models/purchase-price-allocation");
    await page.getByRole("link", { name: "Review recorded purchase price allocation" }).press("Enter");
    await page.getByRole("navigation", { name: "Purchase allocation studies" })
      .getByRole("link", { name: "Measurement-period adjustments" }).press("Enter");
    const comparison = page.getByTestId("ppa-measurement-comparison");
    const amounts = comparison.getByRole("table", { name: "Versioned goodwill bridge · USD" });
    const revision = page.getByTestId("ppa-selected-revision");
    const money = name => amounts.getByRole("row", { name: new RegExp(name, "i") })
      .locator("td").evaluateAll(cells => cells.map(cell => cell.dataset.minor));
    const text = async locator => (await locator.innerText()).replace(/\s+/g, " ").trim();
    await amounts.waitFor();
    assert.match(await text(comparison), /purchase-allocation-1\.0\.0 · USD.*2026-01-01/);
    assert.match(await text(comparison), /Effective valuation date for both records: 2026-01-01/);
    assert.match(await text(comparison), /Contingent consideration:.*USD 0\.10.*Technology:.*USD 1\.50.*Deferred tax:.*USD 0\.20/);
    assert.match(await text(amounts), /Original · Provisional Source r1 2026-02-12 Revised · Review required Source r2 2026-04-30/);
    assert.deepEqual(await money("^Measurement total"), ["170", "180", "10"]);
    assert.deepEqual(await money("^Identifiable net assets"), ["70", "200", "130"]);
    assert.deepEqual(await money("^Signed residual"), ["100", "-20", "-120"]);
    assert.deepEqual(await amounts.getByRole("row", { name: /^Signed residual/ }).locator("td").allTextContents(),
      ["1.00", "−0.20", "−1.20"]);
    assert.deepEqual(await money("^Goodwill"), ["100", "0", "-100"]);
    assert.deepEqual(await money("^Bargain amount for review"), ["0", "20", "20"]);
    assert.deepEqual(await money("^Allocation reconciliation residual"), ["0", "0", "0"]);
    assert.match(await text(comparison), /Signed residual change USD −1\.20.*reconciles exactly.*Bargain amount requires accounting review/);
    assert.match(await text(revision), /technology-allocation-v2 Revises technology-allocation-v1.*r2.*2026-04-30/);
    const revisedSha = await revision.locator("dd").nth(-3).innerText();
    assert.match(revisedSha, /^[a-f0-9]{64}$/);
    if (out) await comparison.screenshot({ path: join(out, `bridge-${width}.png`) });

    const earlier = page.getByRole("link", { name: "Original provisional source", exact: true });
    await earlier.press("Enter");
    await page.waitForURL(/revision=technology-allocation-v1/);
    await revision.locator("dd").first().getByText("technology-allocation-v1", { exact: true }).waitFor();
    assert.match(await text(revision), /synthetic-technology-allocation-schedule · r1 Effective valuation date 2026-01-01 Source release date 2026-02-12/);
    assert.notEqual(await revision.locator("dd").nth(-3).innerText(), revisedSha);
    await page.reload();
    await revision.locator("dd").first().getByText("technology-allocation-v1", { exact: true }).waitFor();
    assert.match(await text(revision), /^Allocation revision technology-allocation-v1.*2026-02-12/);
    assert.deepEqual(await money("^Signed residual"), ["100", "-20", "-120"]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0);

    await comparison.getByRole("link", { name: "Open the retained original allocation" }).press("Enter");
    const original = page.getByRole("region", { name: "Purchase allocation case" });
    await original.getByRole("heading", { name: "reference allocation", exact: true }).waitFor();
    assert.match(await text(original), /Provisional · Valuation date 2026-01-01 · USD.*Goodwill 1\.00 USD \(100 minor units\)/);
    if (width === 1440) {
      await page.goto(base + "/evaluation/owner-reference?profile=purchase-price-allocation&view=measurement-period&revision=unknown");
      await page.getByText("That allocation revision is unavailable. Select one of the retained sources above.").waitFor();
      assert.deepEqual(await money("^Goodwill"), ["100", "0", "-100"]);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(posts, []);
    results.push({ width, signedResidual: ["100", "-20", "-120"], originalReopened: true, submissions: posts.length });
    await page.close();
  }
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
