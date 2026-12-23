// #96 / #112 shared reflow and scroll-region check across every workspace route.
//
// For each route at 1440, 1024, 720 (a 1440 px window at 200% zoom), 390 and 320 CSS px:
//   1. the page itself never scrolls horizontally (WCAG 1.4.10 reflow);
//   2. every element that does scroll horizontally is reachable by keyboard: it is itself a focusable, named region,
//      or (as axe's scrollable-region-focusable rule accepts) it contains focusable content such as tab links.
// Regions in components another open PR is changing are reported as `deferred` with that PR, not fixed here.
// It also proves keyboard scrolling on one dense table and that a long button label wraps at 320 px.
// Native browser zoom and assistive-technology speech are not exercised by this script.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-reflow";
mkdirSync(output, { recursive: true });

const ROUTES = [
  "/home", "/onboarding", "/programme", "/design-system", "/integration-review", "/admin",
  "/data", "/data/provider", "/data/connections", "/data/connector-recovery", "/data/rights", "/data/sharing", "/data/sharing/methods", "/data/sharing/aggregate-preview", "/data/sharing/grant", "/data/sharing/review", "/data/sharing/submission", "/data/sharing/grants", "/data/usage", "/data/market-data", "/data?dataset=DS-0131%401", "/data/provider-proposals", "/models", "/models/builder", "/scenarios", "/scenarios/observed",
  "/evaluation", "/evaluation/evidence", "/evaluation/owner-reference", "/evaluation/runway-reference",
  "/reviews", "/reviews/cash", "/reviews/record", "/governance", "/reports", "/reports/cash-receipt",
  "/evidence", "/evidence/experiment", "/evidence/proof-profile", "/federations",
  "/deployments", "/deployments/jobs", "/marketplace", "/portfolio", "/collaboration", "/funding", "/learn",
  // Service pages in the workspace shell (G01-S13).
  "/workspace", "/workspace/access", "/workspace/access/sign-in", "/workspace/models",
];
const VIEWPORTS = [
  { width: 1440, height: 900 }, { width: 1024, height: 768 }, { width: 720, height: 900, note: "200% of 1440" },
  { width: 390, height: 844 }, { width: 320, height: 800 },
];
// Unnamed scroll regions that live in files open PRs are rewriting. Keyed by route; value names the PR.
const DEFERRED = {
  "/evaluation": "#771, #898, #927, #949 (evaluation page)",
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
const failures = [];
const deferred = new Map();
let combinations = 0;

const inspect = () =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const scrollers = [];
    for (const el of document.querySelectorAll("main *")) {
      const style = getComputedStyle(el);
      if (!/(auto|scroll)/.test(style.overflowX) || el.clientWidth === 0) continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      if (el.tagName === "PRE" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") continue;
      const labelledby = el.getAttribute("aria-labelledby");
      const name = (el.getAttribute("aria-label") || (labelledby && document.getElementById(labelledby)?.textContent) || "").trim();
      scrollers.push({
        what: `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}`,
        name,
        focusable: el.tabIndex >= 0 && el.getAttribute("tabindex") !== null,
        // As in axe's scrollable-region-focusable rule: focusable content inside also makes every part reachable.
        hasFocusableContent: !!el.querySelector("a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex='-1'])"),
        widths: `${el.scrollWidth}/${el.clientWidth}`,
      });
    }
    return { pageWidth: doc.scrollWidth, viewport: doc.clientWidth, scrollers };
  });

try {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const route of ROUTES) {
      const response = await page.goto(base + route, { waitUntil: "networkidle" });
      assert.ok(response && response.status() < 400, `${route} responded ${response?.status()}`);
      combinations += 1;
      if (process.env.WEB_TEST_VERBOSE) console.error(viewport.width, route);
      const result = await inspect();
      if (result.pageWidth > result.viewport + 1)
        failures.push(`${route} @${viewport.width}: page scrolls horizontally (${result.pageWidth} > ${result.viewport})`);
      for (const region of result.scrollers) {
        if (region.focusable ? region.name : region.hasFocusableContent) continue;
        const problem = `${region.what} ${region.widths} ${region.focusable ? "focusable but unnamed" : "not keyboard reachable"}`;
        if (DEFERRED[route]) {
          const key = `${route} → ${DEFERRED[route]}`;
          deferred.set(key, (deferred.get(key) ?? new Set()).add(problem.replace(/ \d+\/\d+/, "")));
        } else failures.push(`${route} @${viewport.width}: ${problem}`);
      }
      if (viewport.width === 320 && ["/data", "/evidence", "/federations"].includes(route))
        await page.screenshot({ path: `${output}${route.replace(/\//g, "-")}-320.png`, fullPage: false });
    }
  }

  // Keyboard: on /evidence at 320 px, the first named table region that actually overflows takes focus and
  // the arrow keys reveal its hidden columns.
  await page.setViewportSize({ width: 320, height: 800 });
  // #101: the capability table renders for a selected run; open one so the dense table is present.
  await page.goto(base + "/evidence?run=CASH-SYN-RECORDED", { waitUntil: "networkidle" });
  const regionName = await page.evaluate(() => {
    const el = [...document.querySelectorAll('main [role="region"][tabindex="0"]')].find(
      (node) => node.checkVisibility() && node.scrollWidth > node.clientWidth + 40,
    );
    if (!el) return null;
    const id = el.getAttribute("aria-labelledby");
    return (el.getAttribute("aria-label") || (id && document.getElementById(id)?.textContent) || "").trim();
  });
  assert.ok(regionName, "an overflowing named table region exists on /evidence at 320 px");
  const table = page.getByRole("region", { name: regionName, exact: true });
  await table.focus();
  assert.equal(await table.evaluate((el) => el === document.activeElement), true, `${regionName} takes focus`);
  const outline = await table.evaluate((el) => getComputedStyle(el).outlineStyle);
  // Smooth scrolling settles asynchronously; keep pressing (bounded) until the hidden columns come into view.
  for (let i = 0; i < 40 && (await table.evaluate((el) => el.scrollLeft)) <= 100; i += 1) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(50);
  }
  const scrolled = await table.evaluate((el) => el.scrollLeft);
  assert.ok(scrolled > 100, `ArrowRight scrolls ${regionName} (scrollLeft ${scrolled})`);
  await page.screenshot({ path: `${output}-evidence-table-keyboard-320.png` });

  await page.goto(base + "/data", { waitUntil: "networkidle" });
  // A long button label wraps within the viewport rather than widening the page.
  const action = page.getByRole("link", { name: /Check MDL-0012 v0.5 readiness/ });
  const box = await action.boundingBox();
  assert.ok(box && box.x + box.width <= 320, `long action stays inside 320 px (right edge ${box && box.x + box.width})`);

  assert.deepEqual(errors, [], "no page errors");
  const report = {
    combinations,
    failures,
    deferred: Object.fromEntries([...deferred].map(([key, set]) => [key, [...set]])),
    keyboard: { route: "/evidence", region: regionName, focused: true, outline, scrollLeftAfterArrowRight: scrolled },
    notPerformed: ["native browser zoom (720 CSS px viewport stands in for 200%)", "assistive-technology speech output"],
  };
  writeFileSync(`${output}-report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  assert.deepEqual(failures, [], "every route reflows and every scroll region outside deferred files is focusable and named");
} finally {
  await browser.close();
}
