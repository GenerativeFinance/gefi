// #96 / #112 shared reflow and scroll-region check across every workspace route.
//
// For each route at 1440, 1024, 720 (a 1440 px window at 200% zoom), 390 and 320 CSS px:
//   1. the page itself never scrolls horizontally (WCAG 1.4.10 reflow);
//   2. every element that does scroll horizontally is reachable by keyboard: it is itself a focusable, named region,
//      or (as axe's scrollable-region-focusable rule accepts) it contains focusable content such as tab links.
// Regions in components another open PR is changing are reported as `deferred` with that PR, not fixed here.
// At 390 px, a phone, it also holds two size floors inside the workspace shell: visible text is 12 px or more on
// screen, and a control is 24 px or more each way (WCAG 2.5.8; a link inside a sentence is exempt there).
// It also proves keyboard scrolling on one dense table and that a long button label wraps at 320 px.
// Native browser zoom and assistive-technology speech are not exercised by this script.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-reflow";
mkdirSync(output, { recursive: true });

const ROUTES = [
  "/home", "/onboarding", "/programme", "/design-system", "/design-system/exact-values", "/integration-review", "/admin", "/admin/activity",
  "/data", "/data/provider", "/data/connections", "/data/connector-recovery", "/data/rights", "/data/sharing", "/data/sharing/methods", "/data/sharing/aggregate-preview", "/data/sharing/grant", "/data/sharing/review", "/data/sharing/submission", "/data/sharing/grants", "/data/usage", "/data/market-data", "/data?dataset=DS-0131%401", "/data/provider-proposals", "/models", "/models/builder", "/scenarios", "/scenarios/observed",
  "/evaluation", "/evaluation/data-coverage", "/evaluation/evidence", "/evaluation/owner-reference", "/evaluation/runway-reference",
  "/reviews", "/reviews/cash", "/reviews/record", "/governance", "/reports", "/reports/cash-receipt",
  "/evidence", "/evidence/experiment", "/evidence/proof-profile", "/federations",
  "/deployments", "/deployments/jobs", "/deployments/jobs/mine", "/marketplace", "/portfolio", "/collaboration", "/funding", "/learn",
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

// Sizes below a floor that are known and still open. Reported with the regions above, not passed over.
const DEFERRED_SIZES = {
  "/programme": "#1993 (programme page): the links on issue numbers are 22 px wide",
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

const undersized = () =>
  page.evaluate(() => {
    const shell = document.querySelector(".app");
    if (!shell) return [];
    const shown = (el) => {
      const box = el.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && el.checkVisibility({ visibilityProperty: true });
    };
    const found = new Set();
    const texts = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const el = node.parentElement, words = node.data.trim();
      if (!words || el.closest("script, style, option") || !shown(el)) continue;
      const scale = el.closest("svg") ? Math.abs(el.getScreenCTM().a) : 1;
      const size = parseFloat(getComputedStyle(el).fontSize) * scale;
      if (size < 11.95) found.add(`text at ${size.toFixed(1)} px: ${words.slice(0, 40)}`);
    }
    const controls = "a[href], button, summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab]";
    for (const el of shell.querySelectorAll(controls)) {
      if (!shown(el)) continue;
      // The label of a check box or an option is part of its target.
      const target = (el.matches("[type=checkbox], [type=radio]") && el.labels?.[0]) || el;
      const { width, height } = target.getBoundingClientRect();
      if (width >= 23.95 && height >= 23.95) continue;
      const block = el.closest("p, li, td, th, dd, dt, caption, label") ?? el.parentElement;
      const around = block.innerText.replace(el.innerText, "").replace(/[^\p{L}\p{N}]/gu, "");
      if (getComputedStyle(el).display === "inline" && around.length > 3) continue;
      const name = (el.innerText || el.getAttribute("aria-label") || el.tagName).trim().replace(/\s+/g, " ");
      found.add(`target of ${Math.round(width)} x ${Math.round(height)} px: ${name.slice(0, 40)}`);
    }
    return [...found];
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
      if (viewport.width === 390) {
        const small = await undersized();
        if (small.length && DEFERRED_SIZES[route]) deferred.set(`${route} → ${DEFERRED_SIZES[route]}`, new Set(small));
        else failures.push(...small.map((problem) => `${route} @390: ${problem}`));
        // A page list moves the keyboard as well as the view, so every section it names takes focus.
        const deaf = await page.evaluate(() => [...document.querySelectorAll('nav[aria-label="On this page"] a[href^="#"]')]
          .filter((link) => !document.getElementById(link.hash.slice(1))?.matches("[tabindex], a[href], button, summary, input, select, textarea"))
          .map((link) => link.hash));
        failures.push(...new Set(deaf.map((hash) => `${route}: the page list names ${hash}, which does not take focus`)));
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
  assert.deepEqual(failures, [], "every route reflows, every scroll region outside deferred files is focusable and named, and text and targets keep their floors");
} finally {
  await browser.close();
}
