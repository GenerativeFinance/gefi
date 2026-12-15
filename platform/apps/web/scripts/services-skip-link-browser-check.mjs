// The (services) pages /workspace, /workspace/access, /workspace/access/sign-in and /workspace/models use the
// workspace shell with a service header (G01-S13). Its first Tab stop must be a visible "Skip to workspace content"
// link, and Enter on it must leave the next Tab inside main (WCAG 2.4.1). The header shows the page's own access
// answer: in demo mode with no session that is "Signed out" and "No project selected"; "Projects" is the current
// sidebar entry, the logo is "Workspace home", the old "M8 workspace" link is gone and nothing scrolls sideways.
//   GEFI_MODE=demo npx next start -p 3328
//   WEB_TEST_URL=http://127.0.0.1:3328 CHROMIUM_EXECUTABLE_PATH=... node scripts/services-skip-link-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328";
// /federation redirects to /federations, which uses the workspace shell and its own skip link.
const routes = ["/workspace", "/workspace/access", "/workspace/access/sign-in", "/workspace/models"];
const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {});
const passed = [];
try {
  for (const width of [1440, 390, 320]) {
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
      const projects = page.getByRole("navigation", { name: "Workspace navigation", includeHidden: true }).getByRole("link", { name: "Projects", includeHidden: true });
      assert.equal(await projects.getAttribute("aria-current"), "page", `${label}: Projects is current`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no horizontal scroll`);
      passed.push(label);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`Services skip link passed: ${passed.join(", ")}`);
