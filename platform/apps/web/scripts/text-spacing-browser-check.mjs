// #96 text spacing (WCAG 2.2 AA 1.4.12) across every workspace route at 1440 and 390 px.
// The WCAG override is applied to every element: line height 1.5, paragraph spacing 2em,
// letter spacing 0.12em, word spacing 0.16em. Every <details> is opened first. Then:
//   - the page must not scroll sideways (content still reflows);
//   - no text may be cut off by a box that hides overflow, horizontally or vertically, unless the box
//     shows an ellipsis or a line clamp and keeps the full text in a title (the user can still get it).
// Visually hidden text (sr-only boxes, stacked-table header rows) and the skip link are clipped on purpose
// and are skipped.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-text-spacing";
mkdirSync(output, { recursive: true });
const routes = [
  ...readdirSync(new URL("../src/app/(workspace)/", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `/${d.name}`),
  "/models/builder",
  "/reports/cash-receipt",
].sort();
const SPACING = "*{line-height:1.5!important;letter-spacing:0.12em!important;word-spacing:0.16em!important}p{margin-bottom:2em!important}";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const report = [];

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      await page.goto(base + route, { waitUntil: "networkidle" });
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      await page.addStyleTag({ content: SPACING });
      await page.waitForTimeout(50);
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} "${(el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
        const hides = (v) => v === "hidden" || v === "clip";
        // Visually hidden on purpose (sr-only pattern: a 1×1 px box or a clip to nothing), e.g. the header row
        // of a table stacked into labelled cards at narrow widths. Screen readers still get it.
        const srOnly = (n) => { const s = getComputedStyle(n); const b = n.getBoundingClientRect(); return /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(s.clip) || s.clipPath === "inset(50%)" || (b.width <= 1 && b.height <= 1 && hides(s.overflowX)); };
        const clipped = [];
        // For each element that holds text, walk up to any ancestor that hides overflow and check whether the
        // text box extends past it.
        for (const el of document.querySelectorAll(".app *")) {
          if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
          if (el.closest(".sr-only,.skip-link,[aria-hidden=true]")) continue;
          { let hidden = false; for (let n = el; n && n !== document.body; n = n.parentElement) if (srOnly(n)) { hidden = true; break; } if (hidden) continue; }
          const s = getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden") continue;
          const range = document.createRange(); range.selectNodeContents(el);
          const t = range.getBoundingClientRect();
          if (t.width === 0 || t.height === 0) continue;
          for (let n = el; n && n !== document.body; n = n.parentElement) {
            const ns = getComputedStyle(n);
            const hx = hides(ns.overflowX), hy = hides(ns.overflowY);
            if (!hx && !hy) continue;
            const b = n.getBoundingClientRect();
            const outX = hx && (t.right > b.right + 1 || t.left < b.left - 1);
            const outY = hy && (t.bottom > b.bottom + 1 || t.top < b.top - 1);
            if (outX || outY) {
              const signalled = (ns.textOverflow === "ellipsis" || ns.webkitLineClamp !== "none") && (n.title || el.title || n.getAttribute("aria-label"));
              if (!signalled) clipped.push(`${name(el)} cut ${outX ? "sideways" : ""}${outX && outY ? "+" : ""}${outY ? "vertically" : ""} by ${name(n)}`);
            }
            break;
          }
        }
        return { overflow: document.documentElement.scrollWidth - vw, clipped: [...new Set(clipped)].slice(0, 10), clippedCount: new Set(clipped).size };
      });
      report.push({ width, route, ...r });
      if (r.overflow > 0 || r.clippedCount) await page.screenshot({ path: `${output}/spacing-${width}${route.replaceAll("/", "_")}.png`, fullPage: true });
    }
  }

  writeFileSync(`${output}/text-spacing.json`, JSON.stringify(report, null, 2));
  const fails = report.flatMap((r) => [
    ...(r.overflow > 0 ? [`${r.width} ${r.route} page scrolls sideways by ${r.overflow}px`] : []),
    ...r.clipped.map((c) => `${r.width} ${r.route} ${c}`),
  ]);
  console.log(JSON.stringify({ routes: routes.length, widths: [1440, 390], spacing: SPACING, failures: fails.length }, null, 2));
  assert.deepEqual(errors, []);
  assert.deepEqual(fails, [], `text spacing failures:\n${fails.join("\n")}`);
} finally {
  await browser.close();
}
