// #102 readback: the public landing → demo workspace Home → Federations path, by keyboard only, at 1440, 1024 and
// 390 px. On 6 December this path showed /federations wider than the viewport (1779 px at 1440, 1550 at 1024) because
// a public status style leaked into the workspace. Each step records the URL, the document and viewport widths and the
// number of Tab presses (Federations sits in the collapsed "Advanced operations" group); /federations also records the computed white-space of every readiness blocker.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/federation-path-readback-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-federation-path";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const readback = [];

async function tabTo(page, target, name, limit = 200) {
  for (let presses = 0; presses <= limit; presses += 1) {
    if (await target.evaluate((node) => node === document.activeElement).catch(() => false)) {
      const outline = await target.evaluate((node) => getComputedStyle(node).outlineStyle);
      assert.notEqual(outline, "none", `${name}: visible focus`);
      return { presses, outline };
    }
    await page.keyboard.press("Tab");
  }
  assert.fail(`Tab did not reach ${name} within ${limit} presses`);
}
const widths = (page) => page.evaluate(() => ({
  url: location.pathname + location.search,
  documentWidth: document.documentElement.scrollWidth,
  viewportWidth: document.documentElement.clientWidth,
}));

try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // The landing page asks whether this browser has a session; signed out, the browser logs that one 401 itself.
    const signedOut = (m) => /status of 401 /.test(m.text()) && new URL(m.location().url).pathname === "/api/workspace/access";
    page.on("console", (m) => m.type() === "error" && !signedOut(m) && errors.push(m.text()));
    const steps = [];

    // 1. Public landing → "Open the demo workspace".
    await page.goto(base + "/", { waitUntil: "networkidle" });
    const open = page.getByText("Want to see the team workspace first?").getByRole("link", { name: "Open the demo workspace" });
    const toOpen = await tabTo(page, open, "Open the demo workspace");
    steps.push({ step: "landing", ...(await widths(page)), tabs: toOpen.presses, focusOutline: toOpen.outline });
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/home$/);
    await page.waitForLoadState("networkidle");

    // 2. Home → Federations through the workspace navigation (behind its toggle on narrow screens).
    const home = await widths(page);
    let tabs = 0;
    const toggle = page.getByRole("button", { name: "Workspace navigation" });
    if (await toggle.isVisible()) {
      tabs += (await tabTo(page, toggle, "Workspace navigation toggle")).presses;
      await page.keyboard.press("Enter");
    }
    // Federations is a specialist area inside the collapsed "Advanced operations" group (#94).
    const nav = page.getByRole("navigation", { name: "Workspace navigation" });
    const group = nav.locator("details.advanced-navigation > summary").filter({ hasText: "Advanced operations" });
    tabs += (await tabTo(page, group, "Advanced operations group")).presses;
    await page.keyboard.press("Enter");
    const link = nav.getByRole("link", { name: "Federations", exact: true });
    const toLink = await tabTo(page, link, "Federations link");
    steps.push({ step: "home", ...home, tabs: tabs + toLink.presses, focusOutline: toLink.outline });
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/federations(\?|$)/);
    await page.getByTestId("federation-readiness").waitFor();
    await page.waitForLoadState("networkidle");

    // 3. Federations: the page fits and every blocker wraps.
    const fed = await widths(page);
    const blockers = await page.getByTestId("federation-blockers").locator("li").evaluateAll((items) =>
      items.map((li) => ({ kind: li.dataset.kind, whiteSpace: getComputedStyle(li).whiteSpace,
        overflows: li.scrollWidth > li.clientWidth + 1 })));
    const nowrap = await page.evaluate(() =>
      [...document.querySelectorAll("main p, main li")].filter((el) => getComputedStyle(el).whiteSpace === "nowrap"
        && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length);
    steps.push({ step: "federations", ...fed, blockers, nowrapEscapingViewport: nowrap });
    await page.screenshot({ path: `${output}/path-federations-${width}.jpg`, type: "jpeg", quality: 60, fullPage: width === 390 });

    for (const s of steps) assert.ok(s.documentWidth <= s.viewportWidth + 1, `${width}px ${s.step}: document ${s.documentWidth} > viewport ${s.viewportWidth}`);
    assert.ok(blockers.length >= 1, "blockers are listed");
    for (const b of blockers) {
      assert.equal(b.whiteSpace, "normal", `${width}px blocker ${b.kind} wraps`);
      assert.equal(b.overflows, false, `${width}px blocker ${b.kind} stays inside its box`);
    }
    assert.equal(nowrap, 0, `${width}px: no unwrapped paragraph escapes the viewport`);
    assert.deepEqual(errors, [], `${width}px: no page or console errors`);
    readback.push({ width, steps, errors });
    await context.close();
  }
  writeFileSync(`${output}/path-readback.json`, JSON.stringify({ base, readback }, null, 2) + "\n");
  console.log(JSON.stringify({ ok: true, widths: readback.map((r) => r.width), output }, null, 2));
} finally {
  await browser.close();
}
