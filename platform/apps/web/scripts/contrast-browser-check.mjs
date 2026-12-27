// #96 contrast check across every workspace route (WCAG 2.2 AA).
// 1.4.3 text: every visible text element against its composited background, 4.5:1 (3:1 when large).
// 1.4.11 non-text: every enabled text field and select shows a 3:1 boundary (its border or its fill;
//        a field drawn inside a wrapper such as the top-bar search is measured by that wrapper).
// 2.4.7/1.4.11 focus: the focus outline of the first focusable control on each route, 3:1 against the page.
// Disabled controls are listed but do not fail: WCAG exempts inactive components.
// CONTRAST_ROUTES=nested and CONTRAST_WIDTHS widen the run; the defaults are unchanged.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { workspaceRoutes } from "./workspace-routes.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-contrast";
mkdirSync(output, { recursive: true });
const workspace = new URL("../src/app/(workspace)/", import.meta.url);
const topLevel = [
  ...workspaceRoutes(),
  "/models/builder",
  "/reports/cash-receipt",
].sort();
// CONTRAST_ROUTES=nested: every deeper workspace page, dynamic segments filled with a model and version that render.
const PARAMS = { "[slug]": "renewable-project-modeler", "[versionId]": "v1" };
const nested = readdirSync(workspace, { recursive: true }).map(String).filter((file) => file.endsWith("page.tsx"))
  .map((file) => `/${file.split(/[\\/]/).slice(0, -1).map((part) => PARAMS[part] ?? part).join("/")}`)
  .filter((route) => route.split("/").length > 2 && !topLevel.includes(route)).sort();
const routes = process.env.CONTRAST_ROUTES === "nested" ? nested : topLevel;
// CONTRAST_WIDTHS="1440,1100,…": widths to measure (default 1440 and 390); height 900, or 844 below 700 px.
const widths = (process.env.CONTRAST_WIDTHS || "1440,390").split(",").map(Number).filter((w) => w > 0).map((w) => [w, w < 700 ? 844 : 900]);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const report = [];

try {
  for (const [width, height] of widths) {
  await page.setViewportSize({ width, height });
  for (const route of routes) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const r = await page.evaluate(() => {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const q = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: q[0], g: q[1], b: q[2], a: q.length > 3 ? q[3] : 1 }; };
      const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
      const page0 = parse(getComputedStyle(document.querySelector(".app") ?? document.body).backgroundColor) ?? { r: 11, g: 14, b: 26, a: 1 };
      const bgOf = (el) => { const L = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { L.push(c); if (c.a >= 1) break; } } let acc = { ...page0, a: 1 }; for (const l of L.reverse()) acc = over(l, acc); return acc; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
      const rgb = (c) => `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
      const visible = (el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && b.width > 0 && b.height > 0 && Number(s.opacity) > 0 && !el.closest("[aria-hidden=true],svg"); };
      const inactive = (el) => el.closest("[disabled],[aria-disabled=true],fieldset:disabled") !== null;

      const text = [];
      const seen = new Set();
      const walker = document.createTreeWalker(document.querySelector(".app") ?? document.body, NodeFilter.SHOW_TEXT);
      let checked = 0;
      while (walker.nextNode()) {
        const el = walker.currentNode.parentElement;
        if (!walker.currentNode.textContent.trim() || !el || seen.has(el) || !visible(el)) continue;
        seen.add(el);
        const s = getComputedStyle(el);
        const fg0 = parse(s.color); if (!fg0) continue;
        checked++;
        const bg = bgOf(el); const cr = ratio(over(fg0, bg), bg);
        const size = parseFloat(s.fontSize); const large = size >= 24 || (Number(s.fontWeight) >= 700 && size >= 18.66);
        if (cr < (large ? 3 : 4.5)) text.push({ text: walker.currentNode.textContent.trim().slice(0, 48), color: s.color, bg: rgb(bg), ratio: cr, inactive: inactive(el) });
      }

      const controls = [];
      let fields = 0;
      for (const el of document.querySelectorAll("input:not([type=hidden],[type=checkbox],[type=radio],[type=file],[type=range],[type=color]), select, textarea")) {
        if (!visible(el)) continue;
        fields++;
        const box = el.closest(".srch") ?? el; // a field drawn inside a wrapper is bounded by the wrapper
        const s = getComputedStyle(box);
        const around = bgOf(box.parentElement); const fill = bgOf(box);
        const border = parse(s.borderTopColor); const width = parseFloat(s.borderTopWidth);
        const best = Math.max(border && width > 0 ? ratio(over(border, around), around) : 0, ratio(fill, around));
        if (best < 3) controls.push({ field: el.getAttribute("aria-label") || el.labels?.[0]?.textContent.trim().slice(0, 40) || el.name || el.tagName, border: border && width > 0 ? rgb(over(border, around)) : "none", around: rgb(around), ratio: best, inactive: inactive(el) });
      }
      return { checked, text, fields, controls, pageBg: rgb(page0) };
    });

    // Focus indicator: first focusable control reached by Tab.
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement; if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); const q = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: q[0], g: q[1], b: q[2], a: q[3] ?? 1 }; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      // Blend translucent layers down to the first opaque one: a 14% tint over the dark page is not a light panel.
      const layers = [];
      for (let n = el.parentElement; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) layers.push(c); if (c.a >= 1) break; }
      let bg = { r: 11, g: 14, b: 26 };
      for (const l of layers.reverse()) bg = { r: l.r * l.a + bg.r * (1 - l.a), g: l.g * l.a + bg.g * (1 - l.a), b: l.b * l.a + bg.b * (1 - l.a) };
      const o = parse(s.outlineColor); const [x, y] = [lum(o), lum(bg)].sort((m, n) => n - m);
      return { element: (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 40), outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`, ratio: Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100 };
    });
    report.push({ width, route, ...r, focus });
  }
  }

  writeFileSync(`${output}/contrast${process.env.CONTRAST_ROUTES === "nested" ? "-nested" : ""}.json`, JSON.stringify(report, null, 2));
  const fails = report.flatMap((r) => [
    ...r.text.filter((t) => !t.inactive).map((t) => `${r.width} ${r.route} text ${t.ratio}:1 "${t.text}" ${t.color} on ${t.bg}`),
    ...r.controls.filter((c) => !c.inactive).map((c) => `${r.width} ${r.route} field ${c.ratio}:1 "${c.field}" border ${c.border} on ${c.around}`),
    ...(r.focus && (r.focus.outline.startsWith("none") || r.focus.ratio < 3) ? [`${r.width} ${r.route} focus ${r.focus.ratio}:1 on "${r.focus.element}" (${r.focus.outline})`] : []),
  ]);
  const summary = {
    routes: routes.length,
    widths: widths.map(([width]) => width),
    textElements: report.reduce((n, r) => n + r.checked, 0),
    fields: report.reduce((n, r) => n + r.fields, 0),
    inactiveBelowAA: report.reduce((n, r) => n + r.text.filter((t) => t.inactive).length + r.controls.filter((c) => c.inactive).length, 0),
    minFocusRatio: Math.min(...report.filter((r) => r.focus).map((r) => r.focus.ratio)),
    failures: fails.length,
  };
  console.log(JSON.stringify(summary, null, 2));
  assert.deepEqual(fails, [], `contrast failures:\n${fails.join("\n")}`);
} finally {
  await browser.close();
}
