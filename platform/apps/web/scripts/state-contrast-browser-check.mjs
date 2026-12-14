// #96 contrast in interaction states and in charts, across every workspace route (WCAG 2.2 AA).
// contrast-browser-check.mjs measures each page at rest; this measures what it does not:
// 1.4.3 hover and pressed: every enabled button, link, tab and segment is hovered, then pressed with the
//        mouse released off the control (so nothing fires); its text must keep 4.5:1 (3:1 large) against
//        what is actually behind it. Controls that look alike are measured once per route.
// 1.4.11 charts: every stroke and opaque fill in a chart-sized SVG (series lines, bars, markers) keeps 3:1
//        against the chart background. Translucent area fills (opacity < 0.5) are bands behind a line and
//        are not required to meet 3:1 on their own.
// 1.4.1 charts: two or more series in one chart must differ by more than colour (dash pattern or marker).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-state-contrast";
mkdirSync(output, { recursive: true });
const routes = [
  ...readdirSync(new URL("../src/app/(workspace)/", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `/${d.name}`),
  "/models/builder",
  "/reports/cash-receipt",
].sort();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const report = [];

// Installed in the page once per navigation: colour maths shared by both checks.
const helpers = () => {
  const parse = (c) => { const m = c && c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const q = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: q[0], g: q[1], b: q[2], a: q.length > 3 ? q[3] : 1 }; };
  const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
  const page0 = parse(getComputedStyle(document.querySelector(".app") ?? document.body).backgroundColor) ?? { r: 11, g: 14, b: 26, a: 1 };
  const bgOf = (el) => { const L = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { L.push(c); if (c.a >= 1) break; } } let acc = { ...page0, a: 1 }; for (const l of L.reverse()) acc = over(l, acc); return acc; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
  const rgb = (c) => `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
  window.__sc = { parse, over, bgOf, ratio, rgb };
};

const CONTROLS = ".app :is(button, a[href], [role=tab], [role=button], summary, .seg span, .otabs span):not([disabled],[aria-disabled=true])";

try {
  for (const route of routes) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    await page.evaluate(helpers);

    // Pick one control per look: same tag, classes, colours and size class.
    const picks = await page.evaluate((sel) => {
      const seen = new Set();
      const out = [];
      document.querySelectorAll(sel).forEach((el, i) => {
        const s = getComputedStyle(el); const b = el.getBoundingClientRect();
        if (b.width < 4 || b.height < 4 || s.visibility === "hidden" || !(el.textContent || "").trim() || el.closest("[aria-hidden=true],.sr-only,.skip-link,[inert]")) return;
        const key = [el.tagName, el.className, s.color, s.backgroundColor, s.fontSize, s.fontWeight, el.closest(".top,.side,.mbar") ? "chrome" : ""].join("|");
        if (seen.has(key)) return;
        seen.add(key); el.setAttribute("data-sc", String(i)); out.push(String(i));
      });
      return out;
    }, CONTROLS);

    const states = [];
    for (const id of picks) {
      const loc = page.locator(`[data-sc="${id}"]`);
      try { await loc.scrollIntoViewIfNeeded({ timeout: 2000 }); } catch { continue; }
      const box = await loc.boundingBox();
      if (!box) continue;
      for (const state of ["hover", "pressed"]) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        if (state === "pressed") await page.mouse.down();
        const r = await loc.evaluate((el, state) => {
          const { parse, over, bgOf, ratio, rgb } = window.__sc;
          // Measure the element's own text, or its first text-bearing child.
          let t = el; if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) t = [...el.querySelectorAll("*")].find((c) => [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) ?? el;
          const s = getComputedStyle(t); const fg = parse(s.color); if (!fg) return null;
          const bg = bgOf(t); const cr = ratio(over(fg, bg), bg);
          const size = parseFloat(s.fontSize); const large = size >= 24 || (Number(s.fontWeight) >= 700 && size >= 18.66);
          return { state, text: el.textContent.trim().replace(/\s+/g, " ").slice(0, 40), cls: String(el.className).slice(0, 40), color: rgb(over(fg, bg)), bg: rgb(bg), ratio: cr, need: large ? 3 : 4.5 };
        }, state);
        if (state === "pressed") { await page.mouse.move(2, 2); await page.mouse.up(); }
        if (r) states.push(r);
      }
      // A press released off-target must not navigate or open anything.
      if (new URL(page.url()).pathname !== route) { await page.goto(base + route, { waitUntil: "networkidle" }); await page.evaluate(helpers); }
    }
    await page.mouse.move(2, 2);

    const charts = await page.evaluate(() => {
      const { parse, over, bgOf, ratio, rgb } = window.__sc ?? {};
      if (!parse) return [];
      return [...document.querySelectorAll(".app svg")].filter((s) => { const b = s.getBoundingClientRect(); return b.width >= 120 && b.height >= 60 && !s.closest("[aria-hidden=true]") && s.getAttribute("aria-hidden") !== "true"; }).map((svg) => {
        const bg = bgOf(svg);
        const marks = [];
        const series = new Map();
        for (const el of svg.querySelectorAll("polyline, line, path, rect, circle, polygon")) {
          const s = getComputedStyle(el);
          const opacity = Number(s.opacity) * Number(s.strokeOpacity || 1);
          const stroke = s.stroke !== "none" && parseFloat(s.strokeWidth) > 0 ? parse(s.stroke) : null;
          const fill = s.fill !== "none" ? parse(s.fill) : null;
          const fillOpacity = Number(s.opacity) * Number(s.fillOpacity || 1);
          if (stroke && opacity >= 0.5) {
            const c = { ...stroke, a: stroke.a * opacity };
            marks.push({ kind: `${el.tagName} stroke`, color: rgb(over(c, bg)), ratio: ratio(over(c, bg), bg) });
            if (el.tagName === "polyline" || el.tagName === "path") { const k = rgb(over(c, bg)); series.set(k, (series.get(k) ?? new Set()).add(s.strokeDasharray)); }
          }
          // A line or polyline has no area, so its (default black) fill is never drawn.
          if (fill && fillOpacity >= 0.5 && !["line", "polyline"].includes(el.tagName)) { const c = { ...fill, a: fill.a * fillOpacity }; marks.push({ kind: `${el.tagName} fill`, color: rgb(over(c, bg)), ratio: ratio(over(c, bg), bg) }); }
        }
        const dashes = [...series.values()].map((d) => [...d].join(","));
        const lines = [...svg.querySelectorAll("polyline, path")].map((el) => getComputedStyle(el).strokeDasharray);
        const label = svg.getAttribute("aria-label") || (svg.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
        return { label: label.slice(0, 60), bg: rgb(bg), marks, seriesColours: series.size, distinctDashes: new Set(lines).size, lines: lines.length };
      });
    });
    report.push({ route, controls: picks.length, states, charts });
  }

  writeFileSync(`${output}/state-contrast.json`, JSON.stringify(report, null, 2));
  const fails = report.flatMap((r) => [
    ...r.states.filter((s) => s.ratio < s.need).map((s) => `${r.route} ${s.state} ${s.ratio}:1 "${s.text}" .${s.cls} ${s.color} on ${s.bg}`),
    ...r.charts.flatMap((c) => [
      ...c.marks.filter((m) => m.ratio < 3).map((m) => `${r.route} chart "${c.label}" ${m.kind} ${m.ratio}:1 ${m.color} on ${c.bg}`),
      ...(c.lines > 1 && c.distinctDashes < Math.min(c.lines, c.seriesColours) ? [`${r.route} chart "${c.label}" ${c.seriesColours} line colours but ${c.distinctDashes} dash patterns`] : []),
    ]),
  ]);
  const uniq = [...new Set(fails)];
  const summary = {
    routes: routes.length,
    controlsMeasured: report.reduce((n, r) => n + r.controls, 0),
    stateSamples: report.reduce((n, r) => n + r.states.length, 0),
    charts: report.reduce((n, r) => n + r.charts.length, 0),
    chartMarks: report.reduce((n, r) => n + r.charts.reduce((m, c) => m + c.marks.length, 0), 0),
    failures: uniq.length,
  };
  console.log(JSON.stringify(summary, null, 2));
  assert.deepEqual(errors, []);
  assert.deepEqual(uniq, [], `state/chart contrast failures:\n${uniq.join("\n")}`);
} finally {
  await browser.close();
}
