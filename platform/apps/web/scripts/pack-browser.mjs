// Shared steps of the round pack browser checks: one Chromium page per person and width against the built web app, with
// that person's fixture credential added to each /api/control request, and no other request changed.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { people } from "./round-pack-fixture.mjs";

export const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
export const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-round-pack";
export const WIDTHS = [1440, 1024, 390, 320];

export async function openBrowser() {
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const errors = [];
  /** `intercept(route, request)` may answer a control request itself and return true. */
  async function person(name, width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    context.setDefaultTimeout(12_000);
    const page = await context.newPage();
    const seen = [];
    const state = { name, intercept: null, seen, page, context };
    page.on("pageerror", (error) => errors.push(`${name} ${width}: ${error}`));
    await context.route((url) => url.origin === base && (url.pathname.startsWith("/api/control/") || url.pathname === "/api/workspace/access"), async (route) => {
      const request = route.request();
      seen.push({ method: request.method(), path: new URL(request.url()).pathname.replace("/api/control", ""), key: request.headers()["idempotency-key"] });
      if (state.intercept && await state.intercept(route, request)) return;
      const headers = { ...request.headers() };
      if (state.name) headers.authorization = people[state.name].authorization;
      await route.continue({ headers });
    });
    return state;
  }
  return { browser, errors, person, close: async () => { await browser.close(); assert.deepEqual(errors, [], "page errors"); } };
}

/** No sideways page scroll, and no visible control outside the page or under 24 px. */
export async function checkLayout(page, label) {
  const found = await page.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const small = [...main.querySelectorAll("button, input, select, textarea, summary")].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && node.getAttribute("type") !== "checkbox" && node.getAttribute("type") !== "radio" && (box.height < 24 || box.width < 24);
    }).map((node) => node.outerHTML.slice(0, 80));
    const scrollers = (node) => { for (let up = node.parentElement; up; up = up.parentElement) if (["auto", "scroll"].includes(getComputedStyle(up).overflowX)) return true; return false; };
    const outside = [...main.querySelectorAll("*")].filter((node) => { const box = node.getBoundingClientRect(); return box.width > 1 && box.right > document.documentElement.clientWidth + 1 && !scrollers(node); })
      .map((node) => node.outerHTML.slice(0, 100)).slice(0, 5);
    return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, small, outside, h1: document.querySelectorAll("h1").length };
  });
  assert.deepEqual(found, { page: found.page <= 1 ? found.page : 0, small: [], outside: [], h1: 1 }, label);
}

export const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent ?? "");
/** Tabs to a control and presses it, as a keyboard user would; fails when it cannot be reached. */
export async function pressKey(page, locator, key = "Enter") {
  await locator.waitFor();
  for (let step = 0; step < 200; step++) {
    if (await locator.evaluate((node) => node === document.activeElement)) return page.keyboard.press(key);
    await page.keyboard.press("Tab");
  }
  throw new Error("not reachable by keyboard");
}
