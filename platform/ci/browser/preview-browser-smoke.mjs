// #1230 step 1: one real interaction on a built preview, in a browser, with no credentials.
//
// The Pages HTTP smoke (platform/infra/pages/smoke.mjs) checks that files are served; it never runs them. This opens
// /home, waits for the workspace `main` landmark, types in "Find a workspace page" and waits for the "No matching
// pages" status, which only a hydrated page renders. It fails on any uncaught page error and on any same-origin
// /_next/static script that does not load, so a script that throws while loading, or a missing chunk, fails here even
// when the HTTP smoke passes. `/ready` answering 503 (the demo contract) is not read and cannot fail it.
//
//   node platform/ci/browser/preview-browser-smoke.mjs http://127.0.0.1:8788 [evidence-dir]
//
// Exit 0 with a JSON summary on stdout; exit 1 naming the first failed assertion. Run it only in an unprivileged job
// (contents: read, no deployment or status credentials), never in pages-verify.yml.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const origin = new URL(process.argv[2] ?? "").origin;
const evidence = process.argv[3];
const started = performance.now();
const result = { url: origin, assertions: 0, pageErrors: [], failedScripts: [], steps: [] };
if (evidence) mkdirSync(evidence, { recursive: true });
const check = (condition, message) => { assert.ok(condition, message); result.assertions++; };

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
let failure = null;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (error) => result.pageErrors.push(String(error.message ?? error).slice(0, 300)));
  const isScript = (url) => url.startsWith(`${origin}/_next/static/`) && new URL(url).pathname.endsWith(".js");
  page.on("requestfailed", (request) => {
    if (isScript(request.url())) result.failedScripts.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText });
  });
  page.on("response", (response) => {
    if (isScript(response.url()) && response.status() !== 200) {
      result.failedScripts.push({ path: new URL(response.url()).pathname, status: response.status() });
    }
  });

  const response = await page.goto(`${origin}/home`, { waitUntil: "load" });
  check(response?.status() === 200, `/home answered ${response?.status()}`);
  result.steps.push("loaded /home");
  await page.getByRole("main").waitFor({ timeout: 15_000 });
  check(await page.locator("#workspace-main").count() === 1, "the workspace-main landmark is missing");
  result.steps.push("main landmark present");
  const search = page.getByRole("searchbox", { name: "Find a workspace page" });
  await search.waitFor({ timeout: 15_000 });
  await search.fill("zz-no-results");
  await page.getByRole("status").filter({ hasText: "No matching pages" }).waitFor({ timeout: 15_000 });
  check(true, "unreachable");
  result.steps.push("search rendered 'No matching pages' (hydrated)");
  await search.fill("");
  check(await search.inputValue() === "", "the search box did not clear");
  // Let late chunks settle before judging errors and failed scripts.
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  check(result.pageErrors.length === 0, `uncaught page errors: ${JSON.stringify(result.pageErrors)}`);
  check(result.failedScripts.length === 0, `scripts that did not load: ${JSON.stringify(result.failedScripts)}`);
  if (evidence) await page.screenshot({ path: `${evidence}/home-search.png` });
} catch (error) {
  failure = String(error.message ?? error).split("\n")[0].slice(0, 500);
} finally {
  await browser.close();
}
result.ms = Math.round(performance.now() - started);
result.passed = failure === null;
if (failure) result.failure = failure;
if (evidence) writeFileSync(`${evidence}/preview-browser-smoke.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
process.exit(failure ? 1 : 0);
