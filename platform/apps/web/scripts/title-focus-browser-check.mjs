// A page title that takes the focus when its page opens: it shows no ring, because it is not a control, and it leaves a
// reader alone who has reached a control, or has scrolled, before the page was ready. One address for each part of the code that does it.
//   WEB_TEST_URL=http://127.0.0.1:3220 CHROMIUM_EXECUTABLE_PATH=... node scripts/title-focus-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3220";
// `empty`: nothing stands on this page until its scripts run, so no reader can be on a control before that.
const PAGES = [
  { path: "/explore/models/fund-cash-flow-modeler", name: "public model page" },
  { path: "/explore/models/no-such-model", name: "public page for an unknown model", empty: true },
  { path: "/models/fund-cash-flow-modeler/results", name: "results of a model" },
  { path: "/learn/paths", name: "learning paths" },
  { path: "/marketplace/developers", name: "marketplace" },
  { path: "/models/no-such-model", name: "workspace page for an unknown model", empty: true },
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const checked = [];
const focused = (page) => page.evaluate(() => {
  const at = document.activeElement, style = getComputedStyle(at);
  return { tag: at.tagName, ring: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 };
});

try {
  for (const { path, name, empty } of PAGES) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${path}: ${error.message}`));
    await page.goto(base + path);
    await page.waitForFunction(() => document.activeElement?.tagName === "H1");
    assert.deepEqual(await focused(page), { tag: "H1", ring: false }, `${name}: the title has the focus and no ring`);
    await page.keyboard.press("Tab");
    const next = await focused(page);
    assert.notEqual(next.tag, "H1", `${name}: Tab leaves the title`);
    assert.equal(next.ring, true, `${name}: the next control shows its ring`);

    // The same page while its scripts are still on their way, and a reader who has already moved to the first link.
    if (!empty) {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.route(/\/_next\/static\/.*\.js/, async (route) => { await held; await route.continue(); });
      await page.goto(base + path, { waitUntil: "commit" });
      await page.locator('h1[tabindex="-1"]').waitFor(); // the page itself, not the loading state that it replaces
      const skip = page.locator('a[href^="#"]').first();
      await skip.focus();
      release();
      await page.locator("h1").evaluate(async (el) => { while (!Object.keys(el).some((key) => key.startsWith("__react"))) await new Promise(requestAnimationFrame); });
      await page.waitForTimeout(300);
      assert.ok(await skip.evaluate((el) => el === document.activeElement), `${name}: the title leaves the reader on the link they have reached`);
      await page.unrouteAll({ behavior: "wait" });

      // And a reader who has already scrolled: the page does not jump back to the top under their finger.
      let start;
      const waiting = new Promise((resolve) => (start = resolve));
      await page.route(/\/_next\/static\/.*\.js/, async (route) => { await waiting; await route.continue(); });
      await page.setViewportSize({ width: 390, height: 500 });
      await page.goto(base + path, { waitUntil: "commit" });
      await page.locator('h1[tabindex="-1"]').waitFor();
      await page.waitForFunction(() => { scrollTo({ top: 300, behavior: "instant" }); return scrollY === 300; });
      start();
      await page.waitForFunction(() => document.activeElement?.tagName === "H1");
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => scrollY), 300, `${name}: the page stays where the reader has scrolled to`);
    }
    checked.push(name);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, checked }, null, 2));
} finally {
  await browser.close();
}
