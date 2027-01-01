// #96 / #103: a link from another workspace page to a #fragment lands on that fragment, as a direct load of the same URL
// does. Pages behind loading.tsx render their target after Next.js has scrolled, so without Shell's landing step the
// page opened at the top with focus on <body>. Demo data only.
//   GEFI_MODE=demo next build && next start -p 3360; then
//   WEB_TEST_URL=http://127.0.0.1:3360 CHROMIUM_EXECUTABLE_PATH=... node scripts/fragment-landing-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { answers } from "./page-ready.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3360";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const cases = [
  ["/reports", "Open the period-by-period comparison", "comparison-table"],
  ["/reviews", "Open the period-by-period comparison", "comparison-table"],
  ["/evaluation/model-classes", "GF-M38 recorded result", "m38-heading"],
  ["/evaluation/model-classes", "ENG-28 recorded result", "eng28-heading"],
];
const errors = [];
const landed = (page, id) => page.waitForFunction((id) => {
  const target = document.getElementById(id);
  if (!target) return false;
  const box = target.getBoundingClientRect();
  return box.top >= -2 && box.top < innerHeight && document.activeElement === target;
}, id, { timeout: 10000 });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
    for (const [from, name, id] of cases) {
      await page.goto(base + from, { waitUntil: "networkidle" });
      const link = page.getByRole("link", { name, exact: true }).first();
      assert.ok((await link.getAttribute("href")).endsWith(`#${id}`), `${from}: ${name} targets #${id}`);
      // Keyboard activation of the real link, then the target is in view and focused.
      await answers(page, `a[href$="#${id}"]`);
      await link.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.hash === `#${id}`);
      await landed(page, id).catch(() => assert.fail(`${width}: ${from} → #${id} did not land in view with focus`));
      // Back returns to the page the link was on, without being pulled to the fragment again.
      await page.goBack();
      await page.waitForURL((url) => url.pathname === from && !url.hash);
    }
    await page.close();
    console.log(`fragment landing passed at ${width}px (${cases.length} links)`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
