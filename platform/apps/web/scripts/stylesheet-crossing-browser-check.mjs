// #95: after client navigation between the public site and the workspace both stylesheets stay loaded. Every page
// reached by crossing must render exactly as when loaded directly. Compares computed styles of every element at
// 1440, 1024 and 390 px, for public → workspace and for workspace → public, using real in-app links to cross.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-stylesheet-crossing";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];

const workspace = ["/home", "/models/builder?source=demo&model=MDL-0007", "/reports", "/data", "/evidence", "/governance", "/learn", "/marketplace", "/admin", "/funding", "/federations", "/design-system"];
const publicRoutes = ["/", "/explore", "/pricing", "/about", "/use-cases", "/resources", "/privacy", "/legal", "/contact"];
const PROPS = ["display", "position", "color", "backgroundColor", "fontSize", "fontWeight", "fontFamily", "padding", "margin", "borderTopWidth", "borderTopColor", "borderRadius", "minHeight", "whiteSpace", "gap", "lineHeight", "textDecorationLine"];

const snapshot = (page) =>
  page.evaluate((props) => {
    // Only the visible area root: after crossing, Next keeps extra hidden siblings in <body>, which would shift indexes.
    const roots = [...document.querySelectorAll(".app, .site")].filter((e) => e.getClientRects().length > 0);
    if (roots.length !== 1) return { pageWidth: 0, viewport: 0, sheets: 0, styles: [`roots:${roots.length}`] };
    const els = [roots[0], ...roots[0].querySelectorAll("*")].filter((e) => !["SCRIPT", "STYLE", "LINK", "META", "svg", "path"].includes(e.tagName));
    return {
      pageWidth: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
      sheets: document.styleSheets.length,
      styles: els.map((e) => {
        const c = getComputedStyle(e);
        return `${e.tagName}.${e.getAttribute("class") ?? ""}|${props.map((p) => c[p]).join("|")}`;
      }),
    };
  }, PROPS);

async function settle(page) {
  await page.waitForLoadState("networkidle");
  // Let the router commit and late client effects settle.
  await page.waitForTimeout(400);
}

/** Client-side navigation through the App Router, as an in-app link does. */
async function push(page, route) {
  await page.evaluate((r) => window.next.router.push(r), route);
  const path = route.split("?")[0];
  await page.waitForURL((u) => u.pathname === path);
  await settle(page);
}

/** Cross areas with a real link of the current page; hidden menu links are activated with element.click(). */
async function crossVia(page, href) {
  const link = page.locator(`a[href="${href}"]`).first();
  assert.ok(await link.count(), `no link to ${href} on ${page.url()}`);
  await link.evaluate((a) => a.click());
  await page.waitForURL((u) => u.pathname === href);
  await settle(page);
}

function compare(direct, crossed, label, failures) {
  if (crossed.pageWidth > crossed.viewport) failures.push(`${label}: scrolls sideways (${crossed.pageWidth} > ${crossed.viewport})`);
  if (direct.styles.length !== crossed.styles.length) {
    failures.push(`${label}: ${direct.styles.length} elements directly, ${crossed.styles.length} after crossing`);
    return 0;
  }
  let differing = 0;
  direct.styles.forEach((d, i) => {
    const c = crossed.styles[i];
    if (d === c) return;
    differing++;
    if (differing <= 3) {
      const a = d.split("|"), b = c.split("|");
      const props = PROPS.map((p, j) => (a[j + 1] !== b[j + 1] ? `${p} ${a[j + 1]} → ${b[j + 1]}` : null)).filter(Boolean);
      failures.push(`${label}: ${a[0].slice(0, 60)} ${props.join("; ")}`);
    }
  });
  return differing;
}

const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (e) => errors.push(String(e)));
    const direct = {};
    for (const r of [...workspace, ...publicRoutes]) {
      await page.goto(base + r);
      await settle(page);
      direct[r] = await snapshot(page);
    }
    const failures = [];
    let compared = 0;
    let differing = 0;

    // Public → workspace: start on the landing page, enter through its link to /home, then move around.
    await page.goto(base + "/");
    await settle(page);
    await crossVia(page, "/home");
    for (const r of workspace) {
      if (r !== "/home") await push(page, r);
      const s = await snapshot(page);
      assert.ok(s.sheets > direct[r].sheets, `public stylesheet is retained on ${r}`);
      differing += compare(direct[r], s, `${width} public→${r}`, failures);
      compared++;
    }
    // Workspace → public: leave through the shell's link to the public site, then visit every public page.
    await crossVia(page, "/");
    for (const r of publicRoutes) {
      if (r !== "/") await push(page, r);
      differing += compare(direct[r], await snapshot(page), `${width} workspace→${r}`, failures);
      compared++;
    }
    if (width === 390) await page.screenshot({ path: `${output}/public-after-workspace-${width}.png`, fullPage: false });
    results.push({ width, compared, differing, failures });
    await page.close();
  }
  writeFileSync(`${output}/stylesheet-crossing.json`, JSON.stringify({ results, errors }, null, 2));
  const failures = results.flatMap((r) => r.failures);
  assert.deepEqual(failures, [], failures.join("\n"));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, results: results.map(({ width, compared, differing }) => ({ width, compared, differing })) }, null, 2));
} finally {
  await browser.close();
}
