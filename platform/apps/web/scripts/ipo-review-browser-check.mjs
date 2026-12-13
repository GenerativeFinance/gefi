// #143: WEB_TEST_URL=http://127.0.0.1:3289 node scripts/ipo-review-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3289";
const reader = "/evaluation/owner-reference";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const writes = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    await page.goto(origin + "/models/ipo-model", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Review recorded IPO scenarios" }).press("Enter");
    const table = page.getByRole("table", { name: "Recorded proceeds and funding status by indicative price" });
    const nav = page.getByRole("navigation", { name: "Recorded offering scenarios" });
    const receipt = page.getByRole("link", { name: "Open the pinned receipt for this scenario" });
    const cells = (name) => table.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) })
      .getByRole("cell").allTextContents();
    const current = nav.locator('a[aria-current="true"]');
    await table.waitFor();
    assert.equal(await current.innerText(), "Mixed primary and secondary offering");
    assert.match(await receipt.getAttribute("href"), /aed224694ee24cf739b28369f335daac94388579\/.*ipo-result-validation-v1-observed\.json$/);
    assert.deepEqual(await table.getByRole("columnheader").allTextContents(), ["Result", "Low · USD 0.10 per share", "High · USD 0.20 per share"]);
    assert.deepEqual(await cells("Primary gross"), ["USD 2.30", "USD 4.60"]);
    assert.deepEqual(await cells("Issuer net proceeds"), ["USD 2.09", "USD 4.23"]);
    assert.deepEqual(await cells("Secondary gross"), ["USD 1.20", "USD 2.40"]);
    assert.deepEqual(await cells("Selling-holder net proceeds"), ["USD 1.10", "USD 2.21"]);
    assert.match(await page.locator("body").innerText(), /Primary dilution at both indicative prices: 18\.7% \(exactly 23\/123/);

    async function open(name, id) {
      await nav.getByRole("link", { name }).press("Enter");
      await page.waitForURL((url) => url.searchParams.get("ipoScenario") === id);
      await page.getByRole("heading", { name, exact: true }).waitFor();
      assert.equal(await current.innerText(), name);
    }
    await open("Secondary-only sales", "secondary-only");
    assert.deepEqual(await cells("Issuer net proceeds"), ["USD −0.05", "USD −0.05"]);
    assert.deepEqual(await cells("Selling-holder net proceeds"), ["USD 1.10", "USD 2.21"]);
    assert.match(await page.locator("body").innerText(), /Primary dilution at both indicative prices: 0\.0%/);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await current.innerText(), "Secondary-only sales");
    assert.deepEqual(await cells("Primary gross"), ["USD 0.00", "USD 0.00"]);

    await open("Offering with unresolved funding", "separate-issuer-and-seller-fee-gaps");
    assert.deepEqual(await cells("Funding status"), ["Blocked · fees unfunded", "Blocked · fees unfunded"]);
    assert.deepEqual(await cells("Issuer funding gap"), ["USD 0.05", "USD 0.05"]);
    assert.deepEqual(await cells("Selling-holder fee gap"), ["USD 0.88", "USD 0.00"]);

    await open("Unresolved conversion terms", "fractional-conversion");
    await page.getByRole("heading", { name: "Proceeds and dilution unavailable" }).waitFor();
    assert.equal(await table.count(), 0);
    assert.match(await receipt.getAttribute("href"), /6625746095e8f4ce96f0085d9c2d002ed41f4d4f\/.*ipo-2026-12-04-observed\.json$/);
    await page.goBack();
    await page.waitForURL((url) => url.searchParams.get("ipoScenario") === "separate-issuer-and-seller-fee-gaps");
    await page.getByRole("heading", { name: "Offering with unresolved funding", exact: true }).waitFor();
    assert.equal(await current.innerText(), "Offering with unresolved funding");
    assert.deepEqual(await cells("Issuer funding gap"), ["USD 0.05", "USD 0.05"]);

    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `Horizontal overflow at ${width}px: ${scroll}/${client}`);
    await page.goto(origin + reader + "?ipoScenario=unknown", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Recorded scenario unavailable" }).waitFor();
    assert.equal(await table.count(), 0);
    assert.equal(await receipt.count(), 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    results.push({ width, prices: ["USD 0.10", "USD 0.20"], mixed: "exact receipt and proceeds",
      secondaryOnly: "held across reload", blocked: "distinct fee gaps", unresolved: "no output", unknown: "no substituted result", writes: 0 });
    await page.close();
  }
  console.log(JSON.stringify({ results }, null, 2));
} finally {
  await browser.close();
}
