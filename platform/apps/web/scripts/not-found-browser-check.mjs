// #96: an address that matches no route answers 404 with one main landmark, one h1 and working ways back.
//   GEFI_MODE=demo npx next start -p 3328; WEB_TEST_URL=http://127.0.0.1:3328 node scripts/not-found-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328";
const evidence = process.env.WEB_TEST_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const DESTINATIONS = ["/", "/explore/models", "/home", "/contact"];

try {
  for (const width of [1440, 1024, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    for (const path of ["/no-such-page", "/community", "/trust/none"]) {
      const response = await page.goto(base + path);
      assert.equal(response.status(), 404, path);
      assert.equal(await page.locator("main").count(), 1, `${path} main`);
      assert.deepEqual(await page.locator("h1").allInnerTexts(), ["Page not found"]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} overflow at ${width}`);
    }
    if (evidence) await page.screenshot({ path: `${evidence}/not-found-${width}.png` });
    // Keyboard only: each link takes focus in order, and Enter opens a page that exists.
    for (const [index, href] of DESTINATIONS.entries()) {
      await page.goto(`${base}/no-such-page`, { waitUntil: "networkidle" });
      for (let i = 0; i <= index; i += 1) await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute("href")), href);
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none");
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === href);
      await page.locator("h1").first().waitFor();
      assert.equal((await page.request.get(base + href)).status(), 200, href);
    }
    // A workspace route that names a missing object keeps its own page.
    await page.goto(`${base}/models/no-such-model`);
    assert.equal(await page.locator('[data-missing="route"]').count(), 0);
    await context.close();
    console.log(`not-found passed at ${width}px`);
  }
} finally {
  await browser.close();
}
