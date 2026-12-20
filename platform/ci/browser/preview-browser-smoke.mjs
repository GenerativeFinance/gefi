// #1230 step 1: one real interaction on a built preview, in a browser, with no credentials.
//
// The Pages HTTP smoke (platform/infra/pages/smoke.mjs) checks that files are served; it never runs them. This opens
// /home and checks content only the /home page renders (its "Home" heading and the typed workspace overview), then
// drives the shared workspace search: no status before typing, the "No matching pages" status after typing (only a
// hydrated page renders it), and the status gone again after clearing. The search lives in the shared shell, so it
// can work while the /home body is broken; the page-error check is what catches a /home chunk that throws.
//
// Error window: page errors and failed same-origin /_next/static scripts are collected from navigation until the
// final check, which runs after network idle (or a recorded 10 s timeout) plus a fixed 1 s settle period. Anything
// after that window is out of scope. `/ready` answering 503 (the demo contract) is not read and cannot fail it.
//
// It does this in three bounded passes (PASSES): a desktop viewport, a phone viewport (touch, 390 px wide, no
// horizontal scroll allowed), and keyboard only (the first Tab stop is the skip link, the search box is reached by Tab
// within MAX_TABS presses, typed into and cleared with the keyboard, and keeps focus). The only input is the fixed
// synthetic SYNTHETIC_QUERY; no account, fixture or private value is used. The whole run stops at DEADLINE_MS.
//
//   node platform/ci/browser/preview-browser-smoke.mjs http://127.0.0.1:8788 [evidence-dir]
//
// Exit 0 with a JSON summary on stdout; exit 1 naming the first failed assertion and its pass. Run it only in an
// unprivileged job (contents: read, no deployment or status credentials), never in pages-verify.yml.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const SYNTHETIC_QUERY = "zz-no-results";
export const DEADLINE_MS = 90_000;
export const STEP_TIMEOUT_MS = 15_000;
export const MAX_TABS = 12;
export const PASSES = Object.freeze([
  { name: "desktop", input: "pointer", context: { viewport: { width: 1280, height: 900 } } },
  { name: "phone", input: "pointer", context: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { name: "keyboard", input: "keyboard", context: { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" } },
]);

async function runPass(browser, origin, pass, result, check, evidence) {
  const context = await browser.newContext(pass.context);
  const page = await context.newPage();
  const started = performance.now();
  const before = result.assertions;
  try {
    page.on("pageerror", (error) => result.pageErrors.push(`${pass.name}: ${String(error.message ?? error).slice(0, 300)}`));
    const isScript = (url) => url.startsWith(`${origin}/_next/static/`) && new URL(url).pathname.endsWith(".js");
    page.on("requestfailed", (request) => {
      if (isScript(request.url())) result.failedScripts.push({ pass: pass.name, path: new URL(request.url()).pathname, error: request.failure()?.errorText });
    });
    page.on("response", (response) => {
      if (isScript(response.url()) && response.status() !== 200) {
        result.failedScripts.push({ pass: pass.name, path: new URL(response.url()).pathname, status: response.status() });
      }
    });

    const response = await page.goto(`${origin}/home`, { waitUntil: "load", timeout: STEP_TIMEOUT_MS });
    check(response?.status() === 200, `/home answered ${response?.status()}`);
    const main = page.getByRole("main");
    await main.waitFor({ timeout: STEP_TIMEOUT_MS });
    // While the page streams in, the loading fallback and the content can both carry id="workspace-main" for a moment
    // (observed on the built app, 15 Dec). Wait, bounded, for exactly one landmark that is not the loading state.
    const settled = await page.waitForFunction(() => {
      const found = document.querySelectorAll("#workspace-main");
      return found.length === 1 && !found[0].textContent.includes("Loading this page");
    }, null, { timeout: STEP_TIMEOUT_MS }).then(() => true, () => false);
    check(settled, `the workspace-main landmark is missing or never settled (${await page.locator("#workspace-main").count()} found)`);
    check(await main.getByRole("heading", { level: 1, name: "Home", exact: true }).count() === 1, "the /home heading is missing");
    check(await main.getByRole("region", { name: "Typed workspace overview" }).count() === 1, "the /home workspace overview is missing");
    const width = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(width[0] <= width[1], `the page scrolls sideways: content ${width[0]} px in a ${width[1]} px viewport`);
    const search = page.getByRole("searchbox", { name: "Find a workspace page" });
    await search.waitFor({ timeout: STEP_TIMEOUT_MS });
    const noMatch = page.getByRole("status").filter({ hasText: "No matching pages" });
    check(await noMatch.count() === 0, "a 'No matching pages' status was already shown before typing");

    if (pass.input === "keyboard") {
      const focused = () => page.evaluate(() => {
        const element = document.activeElement;
        return { label: element?.getAttribute("aria-label") ?? "", text: (element?.textContent ?? "").trim().slice(0, 60) };
      });
      await page.keyboard.press("Tab");
      const first = await focused();
      check(/skip to/i.test(first.text), `the first Tab stop is not a skip link: ${JSON.stringify(first)}`);
      let presses = 1;
      while (!(await search.evaluate((element) => element === document.activeElement)) && presses < MAX_TABS) {
        await page.keyboard.press("Tab");
        presses++;
      }
      check(await search.evaluate((element) => element === document.activeElement),
        `"Find a workspace page" was not reached within ${MAX_TABS} Tab presses`);
      result.tabsToSearch = presses;
      await page.keyboard.type(SYNTHETIC_QUERY);
      await noMatch.waitFor({ timeout: STEP_TIMEOUT_MS });
      check(await search.inputValue() === SYNTHETIC_QUERY, "typed text did not reach the search box");
      check(await noMatch.count() === 1, "typing did not render the 'No matching pages' status");
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Backspace");
      await noMatch.waitFor({ state: "detached", timeout: STEP_TIMEOUT_MS });
      check(await search.inputValue() === "" && await noMatch.count() === 0, "clearing the search did not remove its status");
      check(await search.evaluate((element) => element === document.activeElement), "focus left the search box while typing");
    } else {
      if (pass.context.hasTouch) await search.tap({ timeout: STEP_TIMEOUT_MS });
      await search.fill(SYNTHETIC_QUERY);
      await noMatch.waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
      check(await noMatch.count() === 1, "typing did not render the 'No matching pages' status");
      await search.fill("");
      await noMatch.waitFor({ state: "detached", timeout: STEP_TIMEOUT_MS });
      check(await search.inputValue() === "" && await noMatch.count() === 0, "clearing the search did not remove its status");
    }
    // Let late chunks settle before judging errors and failed scripts; record (do not hide) a network that never idles.
    result.networkIdle = await page.waitForLoadState("networkidle", { timeout: 10_000 }).then(() => true, () => false);
    await page.waitForTimeout(1_000);
    check(!result.pageErrors.some((line) => line.startsWith(`${pass.name}: `)), `uncaught page errors: ${JSON.stringify(result.pageErrors)}`);
    check(!result.failedScripts.some((item) => item.pass === pass.name), `scripts that did not load: ${JSON.stringify(result.failedScripts)}`);
    if (evidence) await page.screenshot({ path: `${evidence}/home-search-${pass.name}.png` });
  } finally {
    result.passes.push({ name: pass.name, viewport: pass.context.viewport, input: pass.input,
      assertions: result.assertions - before, ms: Math.round(performance.now() - started) });
    await context.close();
  }
}

export async function main(argv = process.argv) {
  const origin = new URL(argv[2] ?? "").origin;
  const evidence = argv[3];
  const started = performance.now();
  const result = { url: origin, query: SYNTHETIC_QUERY, assertions: 0, passes: [], pageErrors: [], failedScripts: [] };
  if (evidence) mkdirSync(evidence, { recursive: true });
  const check = (condition, message) => { assert.ok(condition, message); result.assertions++; };
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
  let failure = null;
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`deadline: the smoke did not finish within ${DEADLINE_MS} ms`)), DEADLINE_MS);
  });
  try {
    for (const pass of PASSES) {
      try {
        await Promise.race([runPass(browser, origin, pass, result, check, evidence), deadline]);
      } catch (error) {
        failure = `${pass.name}: ${String(error.message ?? error).split("\n")[0].slice(0, 500)}`;
        break;
      }
    }
  } finally {
    clearTimeout(timer);
    await browser.close();
  }
  result.ms = Math.round(performance.now() - started);
  result.passed = failure === null;
  if (failure) result.failure = failure;
  if (evidence) writeFileSync(`${evidence}/preview-browser-smoke.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  return failure ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
