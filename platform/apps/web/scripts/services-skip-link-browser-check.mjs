// The (services) pages /workspace, /workspace/access and /workspace/models use the
// workspace shell with a service header (G01-S13). Its first Tab stop must be a visible "Skip to workspace content"
// link, and Enter on it must leave the next Tab inside main (WCAG 2.4.1). The header shows the page's own access
// answer: in demo mode with no session that is "Signed out" and "No project selected"; the sidebar marks the
// page's own entry, or "Projects" where it has none, the logo is "Workspace home", the old "M8 workspace" link is gone and nothing scrolls sideways.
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
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    for (const route of routes) {
      const label = `${route} @ ${width}px`;
      await page.goto(base + route, { waitUntil: "networkidle" });
      // Tab from the state the page settles in after loading: no route may move focus on load, or a keyboard reader's
      // first Tab skips the skip link (it did on /workspace/models, which focused its signed-out status).
      await page.waitForTimeout(500);
      await page.keyboard.press("Tab");
      const first = await page.evaluate(() => {
        const el = document.activeElement, box = el?.getBoundingClientRect();
        return { text: el?.textContent?.trim(), href: el?.getAttribute("href"), visible: Boolean(box && box.width > 1 && box.height > 1 && box.top >= 0 && box.left >= 0 && box.right <= innerWidth) };
      });
      assert.deepEqual(first, { text: "Skip to workspace content", href: "#workspace-main", visible: true }, `${label}: first Tab stop`);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.id === "workspace-main");
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => Boolean(document.activeElement?.closest("main") && document.activeElement.id !== "main"));
      assert.ok(inside, `${label}: the Tab after the skip link lands inside main`);
      const header = page.locator("header.top");
      assert.equal(await header.getByRole("link", { name: "Workspace home" }).count(), 1, `${label}: logo name`);
      await header.getByText("Signed out", { exact: true }).waitFor({ timeout: 15_000 });
      assert.equal(await header.getByText("No project selected", { exact: true }).count(), 1, `${label}: project context`);
      assert.equal(await page.getByText("M8 workspace").count(), 0, `${label}: no old header`);
      assert.equal(await page.getByText(/Demo fixture/).count(), 0, `${label}: no demo provenance on an owner-API page`);
      assert.equal(await page.getByText(/Model builder/).count(), 0, `${label}: no demo perspective on an owner-API page`);
      const current = page.getByRole("navigation", { name: "Workspace navigation", includeHidden: true }).locator('[aria-current="page"]');
      assert.equal(await current.count(), 1, `${label}: one current entry`);
      assert.equal((await current.textContent()).trim(), route === "/workspace/models" ? "Authorized models" : "Projects", `${label}: its own entry, or Projects`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no horizontal scroll`);
      passed.push(label);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`Services skip link passed: ${passed.join(", ")}`);
