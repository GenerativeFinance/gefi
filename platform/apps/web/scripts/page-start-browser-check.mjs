// A page must start on the HTML that the server sent. With the scripts already in the browser's cache, React can start
// before the last part of the page has arrived. It then restarted an element without going back to its place in the HTML,
// reported error 418 and built the whole page again (about 1 in 15 openings of /home). patches/next@15.5.29.patch holds
// the correction. The timing cannot be forced, so the check opens the pages many times.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3216").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-page-start";
const rounds = 30;
const pages = ["/home", "/explore/models/credit-oracle"];
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const opened = Object.fromEntries(pages.map((path) => [path, 0]));
const errors = [];
try {
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let round = 0; round < rounds; round += 1) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(`${new URL(page.url()).pathname}: ${String(error).slice(0, 160)}`));
      await page.goto(`${base}/privacy`);
      for (const path of pages) {
        const response = await page.goto(`${base}${path}`);
        assert.equal(response.status(), 200, path);
        await page.waitForFunction(() => [...document.querySelectorAll("main a")].some((link) => Object.keys(link).some((key) => key.startsWith("__react"))));
        opened[path] += 1;
      }
      await context.close();
    }
  }));
} finally {
  await browser.close();
}
writeFileSync(`${output}/result.json`, `${JSON.stringify({ opened, errors }, null, 2)}\n`);
assert.deepEqual(errors, [], "pages that did not start on the HTML of the server");
console.log(JSON.stringify({ opened, errors: 0 }));
