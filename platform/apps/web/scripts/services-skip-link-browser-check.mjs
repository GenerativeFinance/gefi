// The (services) layout (/workspace, /workspace/access, /workspace/models) puts the site header's links
// before main. Its first Tab stop must be a visible "Skip to content" link, and Enter on it must leave the next Tab
// inside main (WCAG 2.4.1), as the public and workspace layouts already do.
//   GEFI_MODE=demo npx next start -p 3328
//   WEB_TEST_URL=http://127.0.0.1:3328 CHROMIUM_EXECUTABLE_PATH=... node scripts/services-skip-link-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328";
// /federation redirects to /federations, which uses the workspace shell and its own skip link.
const routes = ["/workspace", "/workspace/access", "/workspace/models"];
const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {});
const passed = [];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    for (const route of routes) {
      const label = `${route} @ ${width}px`;
      await page.goto(base + route, { waitUntil: "networkidle" });
      // Start from the top of the document: a page may move focus on load (the registry focuses its project picker).
      await page.evaluate(() => { const body = document.body; body.setAttribute("tabindex", "-1"); body.focus(); body.removeAttribute("tabindex"); });
      await page.keyboard.press("Tab");
      const first = await page.evaluate(() => {
        const el = document.activeElement, box = el?.getBoundingClientRect();
        return { text: el?.textContent?.trim(), href: el?.getAttribute("href"), visible: Boolean(box && box.width > 1 && box.height > 1 && box.top >= 0 && box.left >= 0 && box.right <= innerWidth) };
      });
      assert.deepEqual(first, { text: "Skip to content", href: "#main", visible: true }, `${label}: first Tab stop`);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.id === "main");
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => Boolean(document.activeElement?.closest("main") && document.activeElement.id !== "main"));
      assert.ok(inside, `${label}: the Tab after the skip link lands inside main`);
      passed.push(label);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`Services skip link passed: ${passed.join(", ")}`);
