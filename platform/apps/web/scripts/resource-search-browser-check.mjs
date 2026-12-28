// #1534 first step: the /resources search returns the published method pages, and questions about cash turning
// negative find the runway method and reference.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/resource-search-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.goto(base + "/resources", { waitUntil: "networkidle" });
    const section = page.getByRole("region", { name: "Search published resources" });
    const box = section.getByRole("searchbox", { name: "Search guides, methods and references" });
    const count = section.getByRole("status");
    const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}: no page overflow`);
    const all = await count.innerText();
    await noOverflow();

    for (const query of ["cash turns negative", "When did cash first turn negative?", "first shortfall"]) {
      await box.fill(query);
      await section.getByRole("link", { name: "How the runway calculation works" }).waitFor();
      await section.getByRole("link", { name: "Read a cash-flow calculation" }).waitFor();
      await noOverflow();
    }
    await box.fill("GF-M06");
    await page.waitForFunction(() => document.activeElement?.value === "GF-M06");
    const credit = section.getByRole("link", { name: "How to evaluate a credit default model" });
    assert.equal(await credit.getAttribute("href"), "/resources/methods/credit-oracle");

    await box.fill("nonesuch guide 9182");
    await section.getByText("No published resources match this search.", { exact: false }).waitFor();
    assert.equal(await count.innerText(), "0 published resources found");
    await section.getByRole("button", { name: "Clear resource search" }).click();
    assert.ok(await box.evaluate((el) => el === document.activeElement), "clear returns focus to the search");
    assert.equal(await count.innerText(), all);
    assert.equal(new URL(page.url()).search, "", "the query is not kept in the address");

    // Every method result opens a page with the same title.
    if (width === 1440) for (const href of await section.locator('a[href^="/resources/methods/"]').evaluateAll((links) => links.map((a) => [a.getAttribute("href"), a.textContent]))) {
      const response = await page.goto(base + href[0]);
      assert.equal(response.status(), 200, href[0]);
      assert.equal((await page.getByRole("heading", { level: 1 }).innerText()).trim(), href[1]);
    }
    results.push({ width, all });
    await page.close();
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
