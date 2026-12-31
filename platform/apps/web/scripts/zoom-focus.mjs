// The steps of the zoom and focus checks (#96, #2332): one Chromium at a real page zoom, the reflow and long-label
// measures, and the walk through every Tab stop. zoom-focus-browser-check.mjs says what each step proves.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

export const ZOOMS = [100, 200, 400];
export const FOCUS_ZOOMS = new Set([100, 400]);
const MAX_STOPS = 400;

export const measure = (page) => page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  const scrolls = (n) => { const o = getComputedStyle(n).overflowX; return (o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth - 1; };
  const inScroller = (el) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (scrolls(n)) return true; return false; };
  const clippedBy = (el) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === "hidden" || o === "clip") return n; } return null; };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} "${(el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  const outside = [];
  for (const el of document.querySelectorAll(".app *")) {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || s.position === "fixed") continue;
    const b = el.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    if (b.right > vw + 1 && !inScroller(el) && !el.closest(".sr-only,[class*=visually-hidden]")) {
      const clip = clippedBy(el);
      if (clip && clip.getBoundingClientRect().right <= vw + 1) continue;
      outside.push(`${name(el)} right=${Math.round(b.right)}`);
    }
  }
  return { overflow: document.documentElement.scrollWidth - vw, outside: outside.slice(0, 5) };
});

export const lengthen = (page) => page.evaluate(() => {
  document.querySelectorAll("details").forEach((d) => (d.open = true));
  const suffix = " Long-label-without-breaks-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123";
  for (const el of document.querySelectorAll(".app :is(h1,h2,h3,h4,button,a,label,legend,th,dt,.badge,.pill,.chip,summary)")) {
    const t = [...el.childNodes].reverse().find((c) => c.nodeType === 3 && c.textContent.trim());
    if (t) t.textContent += suffix;
  }
});

// A page that focuses its own heading does so once React has started there. On a slow machine that is after the network has
// gone quiet, and a walk that began earlier would report the heading's next control as a missing skip link (#2332).
export const open = async (page, url) => {
  const response = await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => { const el = document.querySelector("main h1") ?? document.querySelector("main"); return el && Object.keys(el).some((key) => key.startsWith("__reactFiber$")); }, null, { timeout: 15_000 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestIdleCallback(done))));
  return response;
};

// One Tab stop, described in the page.
export const stop = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return { end: true };
  window.__stops ??= new WeakMap();
  window.__count ??= 0;
  let key = window.__stops.get(el);
  const repeat = key !== undefined;
  if (!repeat) { key = ++window.__count; window.__stops.set(el, key); }
  const prev = window.__prev;
  const backward = Boolean(prev && prev !== el && prev.isConnected && (prev.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING));
  // A page that starts on its heading is walked from the middle. After the last control the browser may go straight to
  // the first one. That is the end of the walk only when no control that can take focus follows the previous stop.
  const wrapped = backward && ![...document.querySelectorAll("a[href],button,input,select,textarea,summary,[tabindex]")].some((n) =>
    n.tabIndex >= 0 && !n.matches(":disabled") && !n.closest("[inert]") && n.checkVisibility({ visibilityProperty: true }) && !prev.contains(n) && (prev.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING));
  window.__prev = el;
  const r = el.getBoundingClientRect();
  // The indicator may be drawn by a wrapper through :focus-within (the workspace search field does this).
  const drawn = (n) => { const c = getComputedStyle(n); return (c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0) || (c.boxShadow && c.boxShadow !== "none"); };
  let ringed = drawn(el);
  for (let n = el.parentElement, i = 0; !ringed && n && i < 3; n = n.parentElement, i++) ringed = n.matches(":focus-within") && drawn(n);
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  // Sampled inside the part of the box that is on screen: a region taller than the window shows only a slice of itself.
  const left = Math.max(r.left, 0), top = Math.max(r.top, 0), width = Math.min(r.right, vw) - left, height = Math.min(r.bottom, vh) - top;
  const points = width <= 0 || height <= 0 ? [] : [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5], [0.5, 0.1], [0.5, 0.9]]
    .map(([fx, fy]) => [left + width * fx, top + height * fy])
    .filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh);
  const seen = points.some(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit && (hit === el || el.contains(hit) || hit.contains(el)); });
  const label = `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""} "${(el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  return { key, repeat, backward, wrapped, label, positive: el.tabIndex > 0, size: r.width > 0 && r.height > 0, indicator: ringed, seen, segmented: el.matches("input[type=date],input[type=time],input[type=datetime-local],input[type=month],input[type=week]"),
    skip: el.classList.contains("skip-link"), inMain: Boolean(el.closest("main")) };
});

/** A 1280 x 1024 window at Chromium's own page zoom. `close` also removes its profile. */
export async function openZoomed(zoom) {
  const profile = mkdtempSync(join(tmpdir(), `gefi-zoom-${zoom}-`));
  mkdirSync(join(profile, "Default"));
  writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ partition: { default_zoom_level: { x: Math.log(zoom / 100) / Math.log(1.2) } } }));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, headless: true, viewport: null, args: ["--window-size=1280,1024"],
  });
  return { context, page: context.pages()[0] ?? await context.newPage(), close: async () => { await context.close(); rmSync(profile, { recursive: true, force: true }); } };
}

/** Walks every Tab stop of the page that is open, then its skip link. `reopen` loads the same page again. */
export async function walkFocus(page, { zoom, route, row, fail, reopen }) {
  // A page may move focus to its own h1 inside main on load (the workspace not-found page, #999, does this on
  // purpose). That also bypasses the navigation, so the walk then starts there and its first stop must be in main.
  const loadFocus = await page.evaluate(() => { const el = document.activeElement; return el?.tagName === "H1" && el.closest("main") ? `h1 "${el.textContent.trim().slice(0, 40)}"` : "body"; });
  row.loadFocus = loadFocus;
  if (loadFocus === "body") await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  await page.evaluate(() => { delete window.__prev; });
  const stops = [];
  for (let i = 0; i < MAX_STOPS; i++) {
    await page.keyboard.press("Tab");
    const s = await stop(page);
    if (s.repeat && s.segmented && stops.at(-1)?.key === s.key) continue; // date fields: Tab moves between sub-fields
    if (s.end || s.repeat) { if (s.repeat && s.key !== 1) fail(zoom, route, "focus-trap", `returned to stop ${s.key} ${s.label}`); break; }
    if (s.wrapped && s.skip && loadFocus !== "body") break;
    stops.push(s);
    if (i === 0 && loadFocus === "body" && !s.skip) fail(zoom, route, "skip-link", `first stop is ${s.label}`);
    if (i === 0 && loadFocus !== "body" && !s.inMain) fail(zoom, route, "skip-link", `focus starts on ${loadFocus} but the first stop leaves main: ${s.label}`);
    if (s.positive) fail(zoom, route, "positive-tabindex", s.label);
    if (s.backward) fail(zoom, route, "order", `${s.label} comes before the previous stop in the document`);
    if (!s.size) fail(zoom, route, "invisible-target", s.label);
    else if (!s.indicator) fail(zoom, route, "focus-indicator", s.label);
    else if (!s.seen) fail(zoom, route, "focus-obscured", s.label);
    if (i === MAX_STOPS - 1) fail(zoom, route, "focus-walk", `still inside the page after ${MAX_STOPS} stops`);
  }
  row.stops = stops.length;
  // The skip link moves focus into main.
  await reopen();
  if (loadFocus === "body") {
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press("Tab");
  } else await page.locator(".skip-link").first().focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const inMain = await page.evaluate(() => Boolean(document.activeElement?.closest("main")));
  if (!inMain) fail(zoom, route, "skip-link", "the next Tab after the skip link is not inside main");
  row.skipToMain = inMain;
}

/** No sideways page scroll with every section open, and none with long labels. `shot(name)` keeps a picture of a failure. */
export async function checkReflow(page, { zoom, route, row, fail, shot }) {
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  const reflow = await measure(page);
  if (reflow.overflow > 0) { fail(zoom, route, "reflow", `${reflow.overflow}px · ${reflow.outside.join("; ")}`); await shot("reflow"); }
  await lengthen(page);
  const longLabels = await measure(page);
  if (longLabels.overflow > 0) { fail(zoom, route, "long-labels", `${longLabels.overflow}px · ${longLabels.outside.join("; ")}`); await shot("long-labels"); }
  row.reflow = reflow.overflow;
  row.longLabels = longLabels.overflow;
}
