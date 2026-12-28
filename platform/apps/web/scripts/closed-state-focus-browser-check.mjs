// Pages that open one stored thing, when the service does not answer: a freshly loaded page starts at the skip link, and
// after "Try again" the focus is on the message, because the button that had it is gone. The app runs without a service.
//   WEB_TEST_URL=http://127.0.0.1:3220 CHROMIUM_EXECUTABLE_PATH=... node scripts/closed-state-focus-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3220";
const project = "11111111-1111-4111-8111-111111111111", run = "22222222-2222-4222-8222-222222222222";
const PATHS = ["/venture-round-pack", `/venture-round-pack?project=${project}&setup=1`, `/workspace/runs?project=${project}&run=${run}`, "/workspace/runs", "/reviews/bundle"];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
let retried = 0;
try {
  for (const path of PATHS) for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } }), at = `${path} ${width}px`;
    const focused = () => page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim(), skip: document.activeElement?.classList.contains("skip-link") }));
    await page.goto(base + path, { waitUntil: "networkidle" });
    const message = page.locator('main [role="alert"] h2').first();
    await message.waitFor();
    assert.equal((await focused()).tag, "BODY", `${at}: a loaded page moves no focus`);
    await page.keyboard.press("Tab");
    assert.equal((await focused()).skip, true, `${at}: the skip link is the first stop`);
    const again = page.locator("main").getByRole("button", { name: "Try again", exact: true });
    if (await again.count()) {
      await again.focus();
      await page.keyboard.press("Enter");
      const title = await message.textContent();
      await page.waitForFunction((text) => document.activeElement?.tagName === "H2" && document.activeElement.textContent === text, title, { timeout: 5000 });
      retried += 1;
    }
    await page.close();
  }
  assert.ok(retried >= 4, `"Try again" was pressed on ${retried} pages`);
  console.log(`closed-state focus: ${PATHS.length} addresses at two widths passed, "Try again" pressed ${retried} times`);
} finally { await browser.close(); }
