// The pages that keep records through the owner API share one shell: the sidebar marks the page that is open, the header names
// who is signed in (never the demo organisation), an ended session offers sign-in back to the same address, a failed read
// can be tried again, and the chosen project stays in the address for a link, a reload and Back.
// Every /api answer here is synthetic and given by this script; no service is asked.
//   GEFI_MODE=demo npx next start -p 3328
//   WEB_TEST_URL=http://127.0.0.1:3328 CHROMIUM_EXECUTABLE_PATH=... node scripts/service-shell-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328", shots = process.env.WEB_TEST_EVIDENCE;
if (shots) mkdirSync(shots, { recursive: true });
const PAGES = [["/workspace/models", "Authorized models"], ["/workspace/model-uses", "Models in use"], ["/data/uploads", "Files for a dataset"], ["/workspace/datasets", "Run with a dataset"],
  ["/workspace/runs", "Run record"], ["/venture-round-pack", "Venture round pack"], ["/reviews/cash", "Authorized cash review"], ["/reviews/bundle", "Evidence review"], ["/workspace/jobs", "Project jobs"],
  ["/reports/institutional", "Board and risk reports"], ["/funding/applications", "Funding applications"], ["/governance/controls", "Control register"],
  ["/workspace/access/people", "Organisation people"], ["/admin/access", "Access changes and reviews"], ["/admin/activity", "Activity"], ["/admin/activity/exports", "Audit exports"],
  // These have no entry of their own.
  ["/reviews/record", "Reviews"], ["/reports/documents", "Reports"], ["/reports/scenario-narratives", "Reports"]];
const CHOOSERS = ["/data/uploads", "/reports/institutional", "/funding/applications", "/governance/controls"];
const USER = "20000000-0000-4000-8000-000000000001", ONE = "PRJ-SYN-1", TWO = "PRJ-SYN-2";
const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {});

/** `state.answer`: "in" (two projects, every other record refused with 503), "ended" or "down". */
async function open(viewport, state) {
  const page = await browser.newPage({ viewport });
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (state.answer === "ended") return json(route, 401, { error: "session_revoked" });
    if (state.answer === "down") return json(route, 503, { error: "control_api_unavailable" });
    if (path === "/api/workspace/access") return json(route, 200, { userId: USER, organizationId: "10000000-0000-4000-8000-000000000001", projectIds: [ONE, TWO], roles: ["analyst"] });
    if (path.endsWith("/v1/projects") || path.endsWith("/v1/financial/cash-projects")) return json(route, 200, { organizationId: "10000000-0000-4000-8000-000000000001", projectIds: [ONE, TWO] });
    return json(route, 503, { error: "control_api_unavailable" });
  });
  page.setDefaultTimeout(15_000);
  return page;
}
const header = page => page.locator("header.top");
const back = address => `/workspace/access/sign-in?${new URLSearchParams({ return: address })}`;

async function shell(width) {
  {
    const state = { answer: "ended" }, page = await open({ width, height: 900 }, state);
    for (const [route, label] of PAGES) {
      const at = `${route} @ ${width}px`;
      await page.goto(base + route);
      await header(page).getByText("Signed out", { exact: true }).waitFor({ timeout: 15_000 });
      const nav = page.getByRole("navigation", { name: "Workspace navigation", includeHidden: true });
      assert.deepEqual(await nav.locator('[aria-current="page"]').allInnerTexts().then(all => all.map(text => text.trim())), [label], `${at}: the open page is marked, and only it`);
      assert.equal(await header(page).getByText(/Northwind|Demo p/).count(), 0, `${at}: no demo organisation, person or perspective`);
      assert.equal(await header(page).getByRole("link", { name: "Sign in through your organization" }).first().getAttribute("href"), back(route), `${at}: sign-in returns here`);
      assert.equal(await page.locator("main").count(), 1, `${at}: one main`);
      assert.equal(await page.locator("h1").count(), 1, `${at}: one h1`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}: no sideways scroll`);
      if (shots) await page.screenshot({ path: `${shots}/${route.slice(1).replaceAll("/", "-")}-${width}.png`, fullPage: true });
    }
    await page.close();
  }
}

async function projects() {
  const state = { answer: "in" }, page = await open({ width: 1280, height: 900 }, state);
  for (const route of CHOOSERS) {
    const select = page.locator("main select").first(), address = () => new URL(page.url()).searchParams.get("project");
    await page.goto(`${base}${route}?project=${TWO}`);
    await page.waitForFunction(id => document.querySelector("main select")?.value === id, TWO);
    await header(page).getByText(TWO, { exact: true }).first().waitFor();
    await select.selectOption(ONE);
    await page.waitForFunction(id => new URLSearchParams(location.search).get("project") === id, ONE);
    await page.reload();
    await page.waitForFunction(id => document.querySelector("main select")?.value === id, ONE);
    await page.goBack();
    await page.waitForFunction(id => document.querySelector("main select")?.value === id, TWO);
    assert.equal(address(), TWO, `${route}: Back opens the earlier project`);
    await page.goto(`${base}${route}?project=PRJ-NOT-MINE`);
    await page.getByText("The project in the address is not one you can open now.").waitFor();
    assert.equal(await select.inputValue(), "", `${route}: a project that is not listed is never chosen`);
    assert.equal(await header(page).getByText("PRJ-NOT-MINE").count(), 0, `${route}: nor named in the header`);
  }
  await page.goto(`${base}/workspace/jobs`);
  await page.getByRole("navigation", { name: "Choose a project" }).getByRole("link", { name: TWO }).click();
  await page.waitForURL(`**/workspace/jobs?project=${TWO}`);
  await page.close();
}

async function recovery() {
  const state = { answer: "down" }, page = await open({ width: 1280, height: 900 }, state), alert = page.locator('main [role="alert"]');
  for (const route of [...CHOOSERS, "/workspace/jobs", "/admin/access", "/admin/activity/exports"]) {
    state.answer = "down";
    await page.goto(base + route);
    const retry = alert.getByRole("button", { name: "Try again" });
    await retry.first().waitFor();
    state.answer = "ended";
    await retry.first().focus();
    await page.keyboard.press("Enter");
    const signIn = alert.getByRole("link", { name: "Sign in through your organization" });
    await signIn.first().waitFor();
    assert.equal(await signIn.first().getAttribute("href"), back(route), `${route}: sign-in returns here`);
  }
  await page.close();
}

try {
  await Promise.all([shell(1440), shell(320), projects(), recovery()]);
} finally {
  await browser.close();
}
console.log(`Service shell passed: ${PAGES.length} pages at two widths, ${CHOOSERS.length} project choosers, seven recoveries.`);
