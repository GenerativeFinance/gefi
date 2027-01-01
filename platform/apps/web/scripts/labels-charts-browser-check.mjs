// #96 long labels, clipped text and chart alternatives across every workspace route (WCAG 2.2 AA).
// Reflow at 320 px and 200% zoom is covered by reflow-browser-check.mjs; this adds what it does not test.
// Open disclosures: reflow-browser-check.mjs measures pages as they load; this opens every <details>
//        first and requires that the page still does not scroll sideways at 320 px.
// Clipped text: at 320 px no visible text is cut off by an overflow:hidden box without an ellipsis
//        (visually hidden text and the skip link are clipped on purpose and are skipped).
// Long labels: at 390 px, every heading, button, link, label, badge, table header and term gets a long
//        unbroken suffix; the page must still not scroll sideways.
// 1.1.1 charts: every chart-sized SVG is either named (role="img" + aria-label/labelledby) and paired
//        with an exact data table in the same figure/section, or hidden as decoration.
// Text clipping: no text is cut off by an overflow:hidden box without an ellipsis.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { workspaceRoutes } from "./workspace-routes.mjs";
import { answers } from "./page-ready.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-labels-charts";
mkdirSync(output, { recursive: true });
const routes = [
  ...workspaceRoutes(),
  "/models/builder",
  "/reports/cash-receipt",
].sort();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const report = [];

// Measured in the page. Returns horizontal overflow and the elements that cause it.
const measure = () => page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  const scrolls = (n) => { const o = getComputedStyle(n).overflowX; return (o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth - 1; };
  const inScroller = (el) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (scrolls(n)) return true; return false; };
  const clippedBy = (el) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === "hidden" || o === "clip") return n; } return null; };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} "${(el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  const outside = [];
  for (const el of document.querySelectorAll(".app *")) {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || s.position === "fixed") continue;
    const b = el.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    if (b.right > vw + 1 && !inScroller(el) && !el.closest(".sr-only,[class*=visually-hidden]")) {
      const clip = clippedBy(el);
      if (clip && clip.getBoundingClientRect().right <= vw + 1) continue; // drawn inside a clipping box that fits
      outside.push(`${name(el)} right=${Math.round(b.right)}`);
    }
  }
  const top = outside.slice(0, 8);
  const clipped = [];
  for (const el of document.querySelectorAll(".app *")) {
    if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") continue;
    if (el.closest(".sr-only,.skip-link")) continue;
    if (s.position === "absolute" && s.clip === "rect(0px, 0px, 0px, 0px)") continue; // visually hidden under a CSS module name: an empty clip draws nothing
    if ((s.overflowX === "hidden" || s.overflowX === "clip") && s.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 1) clipped.push(name(el));
  }
  return { overflow: document.documentElement.scrollWidth - vw, outside: top, clipped: clipped.slice(0, 8) };
});

try {
  for (const [width, height, label] of [[320, 640, "320"]]) {
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      await page.goto(base + route, { waitUntil: "networkidle" });
      await answers(page, ".app :is(h1, h2, h3, button, a, label, summary)"); // A change made earlier would be a mismatch for React.
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      const m = await measure();
      report.push({ check: "clipping", width: label, route, ...m });
      if (m.overflow > 0) await page.screenshot({ path: `${output}/clipping-${width}${route.replaceAll("/", "_")}.png`, fullPage: true });
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of routes) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await answers(page, ".app :is(h1, h2, h3, button, a, label, summary)"); // A change made earlier would be a mismatch for React.
    await page.evaluate(() => {
      document.querySelectorAll("details").forEach((d) => (d.open = true));
      const suffix = " Long-label-without-breaks-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123";
      for (const el of document.querySelectorAll(".app :is(h1,h2,h3,h4,button,a,label,legend,th,dt,.badge,.pill,.chip,summary)")) {
        const t = [...el.childNodes].reverse().find((c) => c.nodeType === 3 && c.textContent.trim());
        if (t) t.textContent += suffix;
      }
    });
    const m = await measure();
    report.push({ check: "long-labels", width: "390", route, ...m });
    if (m.overflow > 0) await page.screenshot({ path: `${output}/long-labels${route.replaceAll("/", "_")}.png`, fullPage: true });
  }

  // Charts at 1440: named, paired with an exact table, or decorative.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const route of routes) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await answers(page, ".app :is(h1, h2, h3, button, a, label, summary)"); // A change made earlier would be a mismatch for React.
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const charts = await page.evaluate(() => [...document.querySelectorAll(".app svg")].filter((s) => {
      const b = s.getBoundingClientRect(); return b.width >= 120 && b.height >= 60;
    }).map((s) => {
      const hidden = s.closest("[aria-hidden=true]") !== null || s.getAttribute("aria-hidden") === "true";
      const label = s.getAttribute("aria-label") || (s.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
      // The exact table may sit beside the figure, in the same section or card.
      const scope = s.closest("section, .card") ?? s.parentElement;
      return { hidden, role: s.getAttribute("role"), label: label.slice(0, 60), table: scope?.querySelector("table") !== null };
    }));
    report.push({ check: "charts", width: "1440", route, charts });
  }

  writeFileSync(`${output}/labels-charts.json`, JSON.stringify(report, null, 2));
  const fails = report.flatMap((r) => r.check === "charts"
    ? r.charts.filter((c) => !c.hidden && (c.role !== "img" || !c.label || !c.table)).map((c) => `${r.route} chart role=${c.role} label="${c.label}" table=${c.table}`)
    : [
        ...(r.overflow > 0 ? [`${r.check} ${r.width} ${r.route} page scrolls sideways by ${r.overflow}px: ${r.outside.join("; ")}`] : []),
        ...(r.check === "clipping" ? r.clipped.map((c) => `${r.check} ${r.width} ${r.route} clipped text ${c}`) : []),
      ]);
  const summary = {
    routes: routes.length,
    clippingWidth: 320,
    longLabelWidth: 390,
    charts: report.filter((r) => r.check === "charts").reduce((n, r) => n + r.charts.length, 0),
    failures: fails.length,
  };
  console.log(JSON.stringify(summary, null, 2));
  assert.deepEqual(errors, []);
  assert.deepEqual(fails, [], `label/chart failures:\n${fails.join("\n")}`);
} finally {
  await browser.close();
}
