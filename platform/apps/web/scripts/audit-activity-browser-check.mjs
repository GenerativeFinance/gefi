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

/** The exact answer is one step away: it is not in the sentence, and opening Details shows it. */
const details = async (page, answer) => {
  const problem = page.getByTestId("audit-activity-problem");
  assert.doesNotMatch(await problem.innerText(), /HTTP \d|[a-z]+_[a-z]+/, "no code beside the sentence");
  await problem.locator("summary").filter({ hasText: /^Details$/ }).click();
  await problem.getByText(answer, { exact: true }).waitFor();
};

/** #1557: the limits section is the same in every state, asks the server for nothing and states no figure about hidden events. */
const limits = async (page) => {
  const section = page.getByTestId("audit-activity-limits");
  await section.getByRole("heading", { level: 2, name: "What this list can and cannot show", exact: true }).waitFor();
  const text = await section.innerText();
  for (const part of ["not shown to anyone here, including owners and administrators", "does not say how many events it left out", "does not show whether or when that was done",
    "only when it is compared with an earlier saved report", "does not show that every action was recorded", "with time-limited access can export the audit history on a separate page"]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /[a-f0-9]{64}|\b\d+ (hidden |withheld )?events?\b|\bsequence\b|\bintact\b/i);
  const held = await section.getByTestId("audit-activity-unavailable").getByRole("listitem").allInnerTexts();
  assert.deepEqual(held.map((item) => item.split(". ")[0]), ["Connect monitoring"]);
  assert.ok(held.every((item) => item.split(". ")[1]), "each missing function has a visible reason");
  assert.equal(await section.locator("button, input, select, form").count(), 0, "a missing function is text, not a control");
  const exports = section.getByRole("link", { name: "Open audit exports", exact: true });
  assert.equal(await exports.getAttribute("href"), "/admin/activity/exports");
  assert.ok((await exports.boundingBox()).height >= 44);
  for (const [name, file] of [["Read how the operator check works", "docs/security/audit-chain.md"], ["Read the export reference", "docs/financial/control-audit-handoff-reference.md"]]) {
    const link = section.getByRole("link", { name, exact: true });
    assert.ok((await link.getAttribute("href")).endsWith(`/platform/${file}`));
    assert.ok((await link.boundingBox()).height >= 44, name);
  }
};

try {
  await verifier("up");
  for (const width of [1440, 1024, 390, 320]) {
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
      await limits(page);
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
      await limits(page);
      await noOverflow(page, width);
      observed.push({ width, state: "empty", status: responses[0] });
      await context.close();
    }
    // 403 by role: a reviewer is refused by the server; this is a refusal, not empty or missing.
    {
      const { page, context, responses, area } = await open(width, "Bearer gho_FixtureReviewer");
      const problem = area.getByTestId("audit-activity-problem");
      await problem.getByRole("heading", { name: "Your role cannot read the activity feed" }).waitFor();
      assert.match(await problem.innerText(), /not a missing record or an empty feed/);
      await details(page, "HTTP 403 · permission_denied");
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
      await limits(page);
      await noOverflow(page, width);
      observed.push({ width, state: "forbidden-role-next-step", statuses: responses });
      await context.close();
    }
    // 403 by membership, and 401 without a credential.
    {
      const outsider = await open(width, "Bearer gho_FixtureOutsider");
      await outsider.area.getByRole("heading", { name: "You are not a member of this organization" }).waitFor();
      await details(outsider.page, "HTTP 403 · membership_required");
      await limits(outsider.page);
      observed.push({ width, state: "forbidden-membership", status: outsider.responses[0] });
      await outsider.context.close();
      const anonymous = await open(width, null);
      await anonymous.area.getByRole("heading", { name: "Sign in to read activity" }).waitFor();
      await details(anonymous.page, "HTTP 401 · unauthorized");
      const ways = anonymous.page.getByTestId("audit-activity-problem");
      assert.equal(await ways.getByRole("link", { name: "Check project access", exact: true }).getAttribute("href"), "/workspace/access");
      assert.equal(await ways.getByRole("link", { name: "Back to Administration", exact: true }).getAttribute("href"), "/admin");
      assert.equal(await ways.getByRole("button", { name: "Try again" }).count(), 0, "asking again cannot sign anyone in");
      await limits(anonymous.page);
      observed.push({ width, state: "unauthorized", status: anonymous.responses[0] });
      await anonymous.context.close();
    }
    // 503: identity verifier down. No events are shown; Try again (keyboard) recovers once it is back.
    {
      await verifier("down");
      const { page, context, responses, area } = await open(width, "Bearer gho_FixtureAnalyst");
      const problem = area.getByTestId("audit-activity-problem");
      await problem.getByRole("heading", { name: "Activity unavailable" }).waitFor();
      assert.match(await problem.innerText(), /identity service did not answer/);
      await details(page, "HTTP 503");
      assert.equal(await problem.getByRole("link", { name: "Back to Administration", exact: true }).getAttribute("href"), "/admin");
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
      await limits(page);
      await noOverflow(page, width);
      observed.push({ width, state: "unavailable-then-recovered", statuses: responses });
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), widths: [1440, 1024, 390, 320], observed, errors }));
} finally {
  await verifier("up").catch(() => {});
  await browser.close();
}
