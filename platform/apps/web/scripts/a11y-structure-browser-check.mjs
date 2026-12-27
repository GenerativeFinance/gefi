// #96 the automated part of a screen-reader pass, across every workspace route at 1440 and 390 px with every
// <details> open. It reads what assistive technology would be given, not what is drawn:
//   1. references: every id named by aria-labelledby, aria-describedby, aria-controls, aria-owns,
//      aria-errormessage, aria-activedescendant and <label for> exists; every id on the page is unique;
//   2. names: every visible, enabled control (button, link, input, select, textarea, summary and ARIA widget
//      roles) has a non-empty accessible name, and every role="region", <section aria-*>, <nav> and <aside>
//      that is repeated on a page is named;
//   3. headings: exactly one h1, and no heading level is skipped going down (h2 → h4);
//   4. landmarks: one main;
//   5. images: every <img> has alt, and every SVG with role="img" has a name.
// The accessible name is approximated (aria-labelledby, aria-label, label elements, title, alt, text content,
// placeholder for fields). A real screen-reader pass with assistive technology is still needed.
// Defects in components another open PR is changing are reported as deferred to that PR, not failed.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-a11y-structure";
mkdirSync(output, { recursive: true });
// A folder is an address only where it holds a page: /community has none, so its pages (/community/groups) stand in.
// A route group directory such as "(evidence-missing)" and a [parameter] are not addresses.
const workspace = new URL("../src/app/(workspace)/", import.meta.url);
const pagesUnder = (path) => {
  const entries = readdirSync(new URL(`${path}/`, workspace), { withFileTypes: true });
  if (entries.some((e) => e.name === "page.tsx")) return [`/${path}`];
  return entries.filter((e) => e.isDirectory() && !/^[([]/.test(e.name)).flatMap((e) => pagesUnder(`${path}/${e.name}`));
};
const routes = [
  ...readdirSync(workspace, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("(")).flatMap((d) => pagesUnder(d.name)),
  "/models/builder",
  "/reports/cash-receipt",
].sort();
// Elements matching these selectors belong to components another open PR is rewriting. FinancialJourney has no
// wrapper of its own, so its assumption fields and its review findings list are matched directly.
const DEFERRED = {};

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const report = [];

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      const response = await page.goto(base + route, { waitUntil: "networkidle" });
      assert.equal(response.status(), 200, `${route} is not a page`);
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      const r = await page.evaluate((deferred) => {
        const found = [];
        const where = (el) => {
          for (const [selector, pr] of Object.entries(deferred)) if (el.closest(selector)) return pr;
          return null;
        };
        const tag = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} "${(el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 36)}"`;
        const add = (kind, el, detail) => found.push({ kind, el: tag(el), detail, deferred: where(el) });
        const hidden = (el) => { if (el.closest("[hidden],[aria-hidden=true],[inert]")) return true; const s = getComputedStyle(el); return s.display === "none" || s.visibility === "hidden"; };
        const root = document.querySelector(".app") ?? document.body;

        // 1. references and unique ids
        const ids = new Map();
        for (const el of document.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
        for (const [id, n] of ids) if (n > 1 && id) add("duplicate-id", document.getElementById(id), `id "${id}" used ${n} times`);
        for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls", "aria-owns", "aria-errormessage", "aria-activedescendant"]) {
          for (const el of root.querySelectorAll(`[${attr}]`)) {
            if (hidden(el)) continue;
            for (const id of el.getAttribute(attr).split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) add("missing-reference", el, `${attr} → "${id}" does not exist`);
          }
        }
        for (const el of root.querySelectorAll("label[for]")) if (!document.getElementById(el.htmlFor)) add("missing-reference", el, `label for → "${el.htmlFor}" does not exist`);

        // 2. accessible names (approximation of the accname algorithm)
        const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
        const nameOf = (el) => {
          const lb = el.getAttribute("aria-labelledby");
          if (lb) { const t = lb.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(textOf).join(" ").trim(); if (t) return t; }
          const al = el.getAttribute("aria-label"); if (al && al.trim()) return al.trim();
          if (el.labels && el.labels.length) { const t = [...el.labels].map(textOf).join(" ").trim(); if (t) return t; }
          if (el.tagName === "IMG") return el.getAttribute("alt") ?? "";
          if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) {
            if (["submit", "button", "reset"].includes(el.type)) return el.value || "";
            return el.getAttribute("title") || el.getAttribute("placeholder") || "";
          }
          const own = [...el.childNodes].map((c) => c.nodeType === 3 ? c.textContent : c.nodeType === 1 && !c.closest("[aria-hidden=true]") ? (c.tagName === "IMG" ? c.getAttribute("alt") ?? "" : c.tagName.toLowerCase() === "svg" ? (c.getAttribute("aria-label") ?? "") : (c.getAttribute("aria-label") || c.textContent)) : "").join(" ").replace(/\s+/g, " ").trim();
          return own || el.getAttribute("title") || "";
        };
        const CONTROLS = "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=menuitem], [role=option], [role=combobox], [role=slider], [role=spinbutton], [role=textbox], [role=searchbox]";
        let controls = 0;
        for (const el of root.querySelectorAll(CONTROLS)) {
          if (hidden(el) || el.disabled) continue;
          controls++;
          if (!nameOf(el)) add("no-name", el, `${el.getAttribute("role") || el.tagName.toLowerCase()} has no accessible name`);
        }
        for (const el of root.querySelectorAll("img")) if (!hidden(el) && !el.hasAttribute("alt")) add("no-alt", el, "img has no alt");
        for (const el of root.querySelectorAll("svg[role=img]")) if (!hidden(el) && !nameOf(el)) add("no-name", el, "svg role=img has no name");
        // Repeated landmarks/regions must be told apart by name.
        const groups = new Map();
        for (const el of root.querySelectorAll("nav, aside, [role=region], [role=navigation], [role=complementary], [role=search], form[aria-label], form[aria-labelledby]")) {
          if (hidden(el)) continue;
          const role = el.getAttribute("role") || el.tagName.toLowerCase();
          groups.set(role, [...(groups.get(role) ?? []), el]);
          if (role === "region" && !nameOf(el)) add("no-name", el, "role=region has no name");
        }
        for (const [role, els] of groups) if (els.length > 1) for (const el of els) if (!el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")) add("unnamed-landmark", el, `one of ${els.length} ${role} landmarks has no name`);

        // 3. headings
        const hs = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]")].filter((h) => !hidden(h));
        const level = (h) => Number(h.getAttribute("aria-level") || h.tagName.slice(1));
        const h1 = hs.filter((h) => level(h) === 1);
        if (h1.length !== 1) add("h1-count", document.body, `${h1.length} h1 elements: ${h1.map((h) => `"${textOf(h).slice(0, 30)}"`).join(", ")}`);
        let prev = 0;
        for (const h of hs) { const l = level(h); if (prev && l > prev + 1) add("skipped-heading", h, `h${prev} → h${l}`); prev = l; }

        // 4. landmarks
        const mains = [...document.querySelectorAll("main, [role=main]")].filter((m) => !hidden(m));
        if (mains.length !== 1) add("main-count", document.body, `${mains.length} main landmarks`);

        return { controls, headings: hs.length, found };
      }, DEFERRED);
      report.push({ width, route, ...r });
    }
  }

  writeFileSync(`${output}/a11y-structure.json`, JSON.stringify(report, null, 2));
  const line = (r, f) => `${r.width} ${r.route} ${f.kind}: ${f.detail} at ${f.el}`;
  const fails = [...new Set(report.flatMap((r) => r.found.filter((f) => !f.deferred).map((f) => line(r, f))))];
  const deferred = [...new Set(report.flatMap((r) => r.found.filter((f) => f.deferred).map((f) => `${line(r, f)} → ${f.deferred}`)))];
  console.log(JSON.stringify({
    routes: routes.length,
    widths: [1440, 390],
    controlsNamed: report.reduce((n, r) => n + r.controls, 0),
    headings: report.reduce((n, r) => n + r.headings, 0),
    deferred,
    failures: fails.length,
  }, null, 2));
  assert.deepEqual(errors, []);
  assert.deepEqual(fails, [], `accessibility structure failures:\n${fails.join("\n")}`);
} finally {
  await browser.close();
}
