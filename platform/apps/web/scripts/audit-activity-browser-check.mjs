// #112 / #83: /admin/activity shows what GET /v1/audit returns for each synthetic identity, through the real web relay
// and the real API handler (audit-activity-fixture-server.mts). The check only sets the request credential; it never
// edits a response. States: entry from /admin by keyboard, allowed, empty, 403 (role, with a permitted next step; membership), 401,
// 503 with retry recovery.
//   API_INTERNAL_URL=http://127.0.0.1:4402 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3360 FIXTURE_URL=http://127.0.0.1:4402 node scripts/audit-activity-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3360";
const fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4402";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-audit-activity";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observed = [];
const verifier = (state) => fetch(`${fixture}/__fixture/verifier/${state}`, { method: "POST" });

async function open(width, token) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
  const responses = [];
  // Only the credential is set; the relay and the server answer unaltered.
  await page.route(`${base}/api/control/v1/audit`, (route) =>
    route.continue({ headers: { ...route.request().headers(), ...(token ? { authorization: token } : {}) } }));
  page.on("response", (response) => {
    if (response.url().endsWith("/api/control/v1/audit")) responses.push(response.status());
  });
  await page.goto(`${base}/admin/activity`, { waitUntil: "networkidle" });
  return { page, context, responses, area: page.getByTestId("audit-activity") };
}

const noOverflow = async (page, width) => {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(scroll <= client + 1, `${width}: no horizontal page scroll (${scroll} > ${client})`);
};

try {
  await verifier("up");
  for (const width of [1440, 1024, 390]) {
    // Entry: /admin links to the reader by name, and following that link by keyboard opens it.
    {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
      await page.goto(`${base}/admin`, { waitUntil: "networkidle" });
      const entry = page.getByRole("navigation", { name: "Administration next steps" }).getByRole("link", { name: "Read organization activity", exact: true });
      assert.equal(await entry.getAttribute("href"), "/admin/activity");
      await entry.focus();
      await Promise.all([page.waitForURL(`${base}/admin/activity`), page.keyboard.press("Enter")]);
      await page.getByRole("heading", { level: 1, name: "Organization activity" }).waitFor();
      observed.push({ width, state: "entry-from-admin" });
      await context.close();
    }
    // Allowed: the analyst gets exactly the three events its grants allow, oldest first, despite 150 newer hidden events.
    {
      const { page, context, responses, area } = await open(width, "Bearer gho_FixtureAnalyst");
      await area.getByTestId("audit-activity-status").filter({ hasText: "3 events you can view." }).waitFor();
      const rows = await area.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.trim())));
      assert.deepEqual(rows.map((r) => r[1]), ["model.created", "governance.review.requested", "calculation.completed"]);
      assert.ok(rows.every((r) => !/billing|cash_run/.test(r.join(" "))));
      assert.match(await area.innerText(), /at most the 100 newest events your current access allows, oldest first/);
      assert.match(await area.innerText(), /not the complete history/);
      // #112: only returned fields. Times are machine-readable and identical to the server value; no invented source/actor names.
      const times = await area.locator("tbody time").evaluateAll((ts) => ts.map((t) => [t.getAttribute("datetime"), t.textContent]));
      assert.equal(times.length, 3);
      assert.ok(times.every(([attr, text]) => attr === text && !Number.isNaN(Date.parse(attr))));
      assert.match(await area.getByTestId("audit-activity-fields").innerText(), /does not return actor names or which service recorded an event/);
      assert.doesNotMatch(await area.locator("tbody").innerText(), /\bSystem\b/);
      const table = area.getByRole("region", { name: "Activity events returned for your access, oldest first" });
      await table.focus();
      assert.equal(await table.evaluate((el) => el === document.activeElement), true);
      assert.deepEqual(responses, [200]);
      await noOverflow(page, width);
      await page.screenshot({ path: `${output}/allowed-${width}.png` });
      observed.push({ width, state: "allowed", status: responses[0], events: rows.length });
      await context.close();
    }
    // Empty: a viewer with no grants. The server returns [] and the page says so without implying no activity happened.
    {
      const { page, context, responses, area } = await open(width, "Bearer gho_FixtureViewer");
      await area.getByTestId("audit-activity-status").filter({ hasText: "No activity you can view." }).waitFor();
      assert.match(await area.innerText(), /Events may exist that you cannot see/);
      assert.equal(await area.locator("table").count(), 0);
      assert.deepEqual(responses, [200]);
      await noOverflow(page, width);
      observed.push({ width, state: "empty", status: responses[0] });
      await context.close();
    }
    // 403 by role: a reviewer is refused by the server; this is a refusal, not empty or missing.
    {
      const { page, context, responses, area } = await open(width, "Bearer gho_FixtureReviewer");
      const problem = area.getByTestId("audit-activity-problem");
      await problem.getByRole("heading", { name: "Your role cannot read the activity feed" }).waitFor();
      assert.match(await problem.innerText(), /HTTP 403 · permission_denied/);
      assert.match(await problem.innerText(), /not a missing record or an empty feed/);
      assert.equal(await problem.getByRole("button").count(), 0);
      // #112: the denied reviewer gets a permitted next step, reachable by keyboard, that opens the review reader.
      const next = problem.getByRole("link", { name: "Read a review record you are assigned to", exact: true });
      assert.equal(await next.getAttribute("href"), "/reviews/record");
      await next.focus();
      await Promise.all([page.waitForURL(`${base}/reviews/record`), page.keyboard.press("Enter")]);
      await page.getByRole("heading", { level: 1, name: "Read a submitted review" }).waitFor();
      await page.goBack({ waitUntil: "networkidle" });
      await problem.getByRole("heading", { name: "Your role cannot read the activity feed" }).waitFor();
      assert.equal(await area.locator("table").count(), 0);
      assert.doesNotMatch(await area.innerText(), /No activity you can view/);
      assert.deepEqual(responses, [403, 403]);
      await noOverflow(page, width);
      observed.push({ width, state: "forbidden-role-next-step", statuses: responses });
      await context.close();
    }
    // 403 by membership, and 401 without a credential.
    {
      const outsider = await open(width, "Bearer gho_FixtureOutsider");
      await outsider.area.getByRole("heading", { name: "You are not a member of this organization" }).waitFor();
      assert.match(await outsider.area.innerText(), /HTTP 403 · membership_required/);
      observed.push({ width, state: "forbidden-membership", status: outsider.responses[0] });
      await outsider.context.close();
      const anonymous = await open(width, null);
      await anonymous.area.getByRole("heading", { name: "Sign in to read activity" }).waitFor();
      assert.match(await anonymous.area.innerText(), /HTTP 401 · unauthorized/);
      observed.push({ width, state: "unauthorized", status: anonymous.responses[0] });
      await anonymous.context.close();
    }
    // 503: identity verifier down. No events are shown; Try again (keyboard) recovers once it is back.
    {
      await verifier("down");
      const { page, context, responses, area } = await open(width, "Bearer gho_FixtureAnalyst");
      const problem = area.getByTestId("audit-activity-problem");
      await problem.getByRole("heading", { name: "Activity unavailable" }).waitFor();
      assert.match(await problem.innerText(), /identity service did not answer[\s\S]*HTTP 503/);
      assert.equal(await area.locator("table").count(), 0);
      const retry = problem.getByRole("button", { name: "Try again" });
      await retry.focus();
      await page.keyboard.press("Enter");
      await problem.getByRole("heading", { name: "Activity unavailable" }).waitFor();
      await verifier("up");
      await retry.focus();
      await page.keyboard.press("Enter");
      await area.getByTestId("audit-activity-status").filter({ hasText: "3 events you can view." }).waitFor();
      assert.equal(await area.getByRole("heading", { name: "Organization activity you can view" }).evaluate((el) => el === document.activeElement), true);
      assert.deepEqual(responses, [503, 503, 200]);
      await noOverflow(page, width);
      observed.push({ width, state: "unavailable-then-recovered", statuses: responses });
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), widths: [1440, 1024, 390], observed, errors }));
} finally {
  await verifier("up").catch(() => {});
  await browser.close();
}
