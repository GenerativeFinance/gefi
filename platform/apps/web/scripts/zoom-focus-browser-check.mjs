// #96 browser zoom, keyboard focus order and long-label reflow across every workspace route.
// Zoom is Chromium's own page zoom (Settings › Appearance › Page zoom: the profile's default_zoom_level), not
// a narrower viewport: a 1280 × 1024 window at 100 %, 200 % and 400 % lays out at 1280, 640 and 320 CSS px
// with devicePixelRatio 1, 2 and 4, as a user's zoom does. For each route and zoom:
//   1. reflow: no sideways page scroll with every <details> open (scroll regions such as wide tables excepted);
//   2. long labels: every heading, button, link, label, badge, table header and term gets a long unbroken
//      suffix, and the page must still not scroll sideways;
//   3. focus order (100 % and 400 %, page as loaded): Tab from the top of the page until focus leaves it. The
//      first stop is the skip link (or, when the page focuses its own h1 in main on load, a stop inside main) and the skip link moves focus into main; no positive tabindex; each stop follows the
//      previous one in document order; each stop has a visible focus indicator, a non-zero box, and at least
//      part of it is on screen and not covered by another element (WCAG 2.4.11); no stop repeats (no trap),
//      except Tab moving between the sub-fields of one date or time input. On /data, opening another version by
//      keyboard must still move focus to that version's heading; on /reviews/cash (nested set) a keyboard Retry
//      must move focus to the recovery. An indicator drawn by a wrapper
//      through :focus-within (up to three levels up) counts.
// ZOOM_FOCUS_ROUTES=nested runs the same checks on every deeper workspace page (35 on main 7a6ce559).
//   GEFI_MODE=demo npx next start -p 3328
//   WEB_TEST_URL=http://127.0.0.1:3328 CHROMIUM_EXECUTABLE_PATH=... WEB_TEST_EVIDENCE=... node scripts/zoom-focus-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { workspaceRoutes } from "./workspace-routes.mjs";
import { checkReflow, FOCUS_ZOOMS, open, openZoomed, walkFocus, ZOOMS } from "./zoom-focus.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-zoom-focus";
mkdirSync(output, { recursive: true });
const workspace = new URL("../src/app/(workspace)/", import.meta.url);
const topLevel = [
  // A route group directory such as "(evidence-missing)" is not an address.
  ...workspaceRoutes(),
  "/models/builder",
  "/reports/cash-receipt",
].sort();
// ZOOM_FOCUS_ROUTES=nested: every deeper workspace page instead, with dynamic segments filled by a model and
// version that render (renewable-project-modeler offers every model view; v1 is a well-formed version id).
const PARAMS = { "[slug]": "renewable-project-modeler", "[versionId]": "v1", "[issue]": "82", "[deliveryId]": "DLV-0104" };
const nested = readdirSync(workspace, { recursive: true }).map(String).filter((file) => file.endsWith("page.tsx"))
  // Route groups are not part of the address; a catch-all ([...x]) exists only to answer "not found".
  .map((file) => `/${file.split(/[\\/]/).slice(0, -1).filter((part) => !part.startsWith("(")).map((part) => PARAMS[part] ?? part).join("/")}`)
  .filter((route) => route.split("/").length > 2 && !topLevel.includes(route) && !route.includes("[...")).sort();
const routes = process.env.ZOOM_FOCUS_ROUTES === "nested" ? nested : topLevel;
const failures = [];
const report = [];
const fail = (zoom, route, check, detail) => failures.push(`${zoom}% ${route} ${check}: ${detail}`);

for (const zoom of ZOOMS) {
  const { page, close } = await openZoomed(zoom);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "/home", { waitUntil: "networkidle" });
  const metrics = await page.evaluate(() => ({ cssWidth: window.innerWidth, dpr: window.devicePixelRatio, windowWidth: window.outerWidth }));
  assert.equal(metrics.cssWidth, Math.round(1280 * 100 / zoom), `${zoom}%: page zoom applied`);
  assert.equal(metrics.dpr, zoom / 100);

  for (const route of routes) {
    const row = { zoom: `${zoom}%`, cssWidth: metrics.cssWidth, route };
    const response = await open(page, base + route);
    assert.equal(response.status(), 200, `${route} is not a page`);

    if (FOCUS_ZOOMS.has(zoom)) {
      await walkFocus(page, { zoom, route, row, fail, reopen: () => open(page, base + route) });
      if (route === "/data") {
        // Choosing another version by keyboard still moves focus to that version's heading (focus on load does not).
        const select = page.locator("select[name=dataset]");
        await page.goto(base + route, { waitUntil: "networkidle" });
        const current = await select.inputValue();
        const other = (await select.locator("option").evaluateAll((options) => options.map((o) => o.value))).find((value) => value !== current);
        await select.focus();
        await select.selectOption(other);
        await page.getByRole("button", { name: "Open dataset version" }).focus();
        await page.keyboard.press("Enter");
        await page.waitForURL((url) => url.searchParams.get("dataset") === other);
        const focused = await page.waitForFunction(() => document.activeElement?.id === "h-selected-version", null, { timeout: 5000 }).then(() => true, () => false);
        if (!focused) fail(zoom, route, "selection-focus", "focus did not move to the newly selected version");
        row.selectionFocus = focused;
      }
      if (route === "/reviews/cash") {
        // Without an owner API the automatic read fails: the alert does not take focus on load (checked by the
        // walk above), but a keyboard Retry still moves focus to the recovery.
        await page.goto(base + route, { waitUntil: "networkidle" });
        const recovery = page.locator('[aria-label="Recovery"]');
        await recovery.waitFor();
        await recovery.getByRole("button").first().focus();
        await page.keyboard.press("Enter");
        const focused = await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Recovery", null, { timeout: 5000 }).then(() => true, () => false);
        if (!focused) fail(zoom, route, "recovery-focus", "a keyboard retry did not move focus to the recovery");
        row.recoveryFocus = focused;
      }
      await page.goto(base + route, { waitUntil: "networkidle" });
    }

    await checkReflow(page, { zoom, route, row, fail, shot: (name) => page.screenshot({ path: `${output}/${name}-${zoom}${route.replaceAll("/", "_")}.png`, fullPage: true }) });
    report.push(row);
  }
  if (errors.length) fail(zoom, "*", "page-errors", errors.slice(0, 3).join(" | "));
  await close();
}

writeFileSync(`${output}/zoom-focus-${process.env.ZOOM_FOCUS_ROUTES || "top-level"}.json`, JSON.stringify({ set: process.env.ZOOM_FOCUS_ROUTES || "top-level", routes: routes.length, zooms: ZOOMS, window: "1280x1024", report, failures }, null, 2));
console.table(report);
console.log(JSON.stringify({ combinations: report.length, focusWalks: report.filter((r) => r.stops !== undefined).length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
