// #112 / #83: an open /admin/activity page never keeps showing events after the caller's account or scope changes.
// Runs against audit-activity-pg-fixture-server.mts (real GET /v1/audit over PostgreSQL) through the real web relay.
// The check sets only the request credential and flips fixture controls; it never edits a response. Leaving and
// returning to the tab is driven by the document's own visibilitychange event, the same signal the workspace access
// panel and model registry already use.
//   API_INTERNAL_URL=http://127.0.0.1:4403 next start --port 3361; then
//   WEB_TEST_URL=http://127.0.0.1:3361 FIXTURE_URL=http://127.0.0.1:4403 node scripts/audit-activity-scope-change-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3361";
const fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4403";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const control = (path) => fetch(`${fixture}/__fixture/${path}`, { method: "POST" }).then((r) => assert.equal(r.status, 200));
const serverFeed = async (token) => {
  const response = await fetch(`${fixture}/v1/audit`, { headers: { authorization: token } });
  return response.ok ? (await response.json()).items.map((item) => item.id) : response.status;
};
const errors = [];
const observed = [];

async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
  const caller = { token: "Bearer gho_FixtureAnalyst" };
  await page.route(`${base}/api/control/v1/audit`, (route) =>
    route.continue({ headers: { ...route.request().headers(), authorization: caller.token } }));
  await page.goto(`${base}/admin/activity`, { waitUntil: "networkidle" });
  return { page, context, caller, area: page.getByTestId("audit-activity") };
}

const shownIds = (area) => area.locator("tbody tr").evaluateAll((rows) => rows.map((row) => row.dataset.eventId));
const setVisibility = (page, state) => page.evaluate((value) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
  document.dispatchEvent(new Event("visibilitychange"));
}, state);
const status = (area) => area.getByTestId("audit-activity-status");

try {
  for (const width of [1440, 1024, 390]) {
    await control("verifier/up");
    await control("grant/restore");
    const { page, context, caller, area } = await open(width);
    await status(area).filter({ hasText: "4 events you can view." }).waitFor();
    assert.deepEqual(await shownIds(area), await serverFeed(caller.token));

    // Scope change: the analyst loses project alpha while the page is open in another tab.
    await setVisibility(page, "hidden");
    assert.equal(await area.locator("table").count(), 0, `${width}: rows are cleared while the tab is hidden`);
    await control("grant/revoke");
    await setVisibility(page, "visible");
    await status(area).filter({ hasText: "2 events you can view." }).waitFor();
    assert.deepEqual(await shownIds(area), await serverFeed(caller.token));
    observed.push({ width, state: "scope-narrowed", rows: 2 });

    // Account change to a viewer: the server answers [] and none of the analyst's rows remain.
    await setVisibility(page, "hidden");
    caller.token = "Bearer gho_FixtureViewer";
    await setVisibility(page, "visible");
    await status(area).filter({ hasText: "No activity you can view." }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    observed.push({ width, state: "account-changed-empty" });

    // Account change to a reviewer: a refusal, not an empty feed and not the previous rows.
    await setVisibility(page, "hidden");
    caller.token = "Bearer gho_FixtureReviewer";
    await setVisibility(page, "visible");
    await area.getByTestId("audit-activity-problem").getByRole("heading", { name: "Your role cannot read the activity feed" }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    observed.push({ width, state: "account-changed-refused" });

    // Back to the analyst with the verifier down: unavailable, no rows from before.
    await setVisibility(page, "hidden");
    caller.token = "Bearer gho_FixtureAnalyst";
    await control("grant/restore");
    await control("verifier/down");
    await setVisibility(page, "visible");
    await area.getByTestId("audit-activity-problem").getByRole("heading", { name: "Activity unavailable" }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    await control("verifier/up");
    await area.getByRole("button", { name: "Try again" }).focus();
    await page.keyboard.press("Enter");
    await status(area).filter({ hasText: "4 events you can view." }).waitFor();
    assert.deepEqual(await shownIds(area), await serverFeed(caller.token));
    observed.push({ width, state: "unavailable-then-recovered" });

    // Leaving the page and coming back with Back (bfcache or not) re-reads instead of restoring the old rows.
    await page.goto(`${base}/admin`, { waitUntil: "networkidle" });
    caller.token = "Bearer gho_FixtureViewer";
    await page.goBack({ waitUntil: "networkidle" });
    await status(area).filter({ hasText: "No activity you can view." }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    observed.push({ width, state: "back-navigation-reread" });
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), widths: [1440, 1024, 390], observed, errors }));
} finally {
  await control("verifier/up").catch(() => {});
  await control("grant/restore").catch(() => {});
  await browser.close();
}
