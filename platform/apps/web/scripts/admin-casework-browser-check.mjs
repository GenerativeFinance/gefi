// #112: separate moderation, security and support casework on /admin at 1440, 1024 and 390 px.
// Keyboard only for actions; each action moves focus to that case's result. Includes a directory failure and retry.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { ADMIN_SERVICE_ABILITIES } from "../src/lib/m8/admin-service-notes.ts";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-admin-casework";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const requests = [];
async function newPage(width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (m) => { if (m.type() === "error" && /hydrat|#418|#423/i.test(m.text())) errors.push(m.text()); });
  page.on("request", (request) => {
    if (request.method() !== "GET" || new URL(request.url()).pathname.endsWith("/v1/audit"))
      requests.push(`${request.method()} ${request.url()}`);
  });
  return page;
}
const checks = [];

async function verifySupportDetail(width) {
  const page = await newPage(width);
  const root = page.getByTestId("admin-casework");
  const detail = root.getByTestId("case-SUP-0118");
  const timeline = detail.getByTestId("timeline-SUP-0118");
  const actions = detail.getByRole("group", { name: "Actions for SUP-0118" });
  const focused = (id) => page.waitForFunction((value) => document.activeElement?.id === value, id);
  const actor = root.getByLabel("Act as (demo perspective)");
  const back = root.getByRole("link", { name: "Back to case queues" });
  const press = async (control, key = "Enter") => {
    await control.focus();
    await page.keyboard.press(key);
  };
  const expectCase = async (entries, actionNames) => {
    await page.waitForURL(url => url.pathname === "/admin" && url.searchParams.get("case") === "SUP-0118");
    await root.getByRole("heading", { name: "Support case SUP-0118", exact: true }).waitFor();
    await detail.waitFor();
    for (const resource of ["FR-118", "guest-7731"]) await detail.getByText(resource, { exact: true }).waitFor();
    assert.deepEqual(await timeline.getByRole("listitem").allInnerTexts(), entries);
    assert.deepEqual(await actions.getByRole("button").allTextContents(), actionNames);
    assert.equal(await root.getByTestId("case-SUP-0120").count(), 0);
  };
  const initialTimeline = ["1 Dec 2026, 08:30 UTC · Request opened in-app"];
  const openActions = ["Check the requester's effective access", "Ask the project owner to decide"];

  await page.goto(base + "/admin?case=SUP-9999");
  await root.getByRole("heading", { name: "Case unavailable" }).waitFor();
  await focused("ac-title");
  assert.equal(await detail.count(), 0);
  await page.keyboard.press("Tab");
  assert.ok(await back.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Enter");
  await focused("ac-open-support");
  await page.keyboard.press("Enter");
  await root.getByRole("heading", { name: "Support case SUP-0118", exact: true }).waitFor();
  await focused("ac-title");
  await expectCase(initialTimeline, openActions);

  await press(actor, "End");
  await root.getByText(/^Case restricted for this demo perspective/).waitFor();
  assert.equal(await detail.count(), 0);
  await page.reload();
  await root.getByText(/^Case restricted for this demo perspective/).waitFor();
  assert.equal(await detail.count(), 0);
  await focused("ac-title");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await focused("ac-actor");
  await page.keyboard.press("Home");
  await expectCase(initialTimeline, openActions);

  const directory = root.getByLabel("Simulate the directory being unavailable");
  const result = detail.getByTestId("result-SUP-0118");
  await press(directory, "Space");
  await press(actions.getByRole("button", { name: openActions[0], exact: true }));
  assert.equal(await result.getAttribute("data-outcome"), "service_unavailable");
  assert.ok(await result.evaluate(el => document.activeElement === el));
  await expectCase(initialTimeline, openActions);
  await press(directory, "Space");
  await press(detail.getByRole("button", { name: `Retry: ${openActions[0]}`, exact: true }));
  assert.equal(await result.getAttribute("data-outcome"), "done");
  assert.match(await result.innerText(), /no grant on FR-118.*cannot grant it/);
  assert.ok(await result.evaluate(el => document.activeElement === el));
  const completedTimeline = [...initialTimeline, "This tab · Kenji Mori explained the effective access: no FR-118 grant"];
  await expectCase(completedTimeline, []);

  await press(detail.getByRole("link", { name: "Federated round" }));
  await page.waitForURL("**/federations");
  await page.goBack();
  await expectCase(completedTimeline, []);
  await page.reload();
  await focused("ac-title");
  await expectCase(completedTimeline, []);
  await page.keyboard.press("Tab");
  assert.ok(await back.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Enter");
  await focused("ac-open-support");
  await page.keyboard.press("Enter");
  await expectCase(completedTimeline, []);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `support detail scrolls sideways by ${overflow}px at ${width}`);
  await page.close();
  return { caseId: "SUP-0118", resourceIds: ["FR-118", "guest-7731"], initialTimeline, completedTimeline, openActions,
    recovery: ["unknown-case", "restricted-after-reload", "directory-unavailable", "retry", "resource-back", "reload", "queue-return"] };
}

/** Restarting discards every step taken in this tab, so the page says that it happened. */
async function verifyRestart() {
  const page = await newPage(390);
  await page.goto(`${base}/admin`);
  const root = page.getByTestId("admin-casework");
  const done = root.getByText("All sample cases are back at their start, and the simulation log is empty.");
  await root.getByRole("button", { name: "Restart all sample cases" }).focus();
  assert.equal(await done.count(), 0);
  await page.keyboard.press("Enter");
  await done.waitFor();
  await page.close();
}

// A page opened by a link to a case moves focus to that case. A reader who is on a control by then, because the page's
// scripts came late, stays there: the next key still reaches that control.
async function verifyEarlyFocus() {
  const page = await newPage(1440);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => { await held; await route.continue(); });
  await page.goto(`${base}/admin?case=SUP-0118`, { waitUntil: "commit" });
  const again = page.locator("#service-readiness").getByRole("button", { name: "Read again" });
  await again.focus();
  release();
  const actor = page.getByTestId("admin-casework").getByLabel("Act as (demo perspective)");
  await actor.evaluate(async (el) => { while (el.disabled || !Object.keys(el).some((key) => key.startsWith("__react"))) await new Promise(requestAnimationFrame); });
  await page.waitForTimeout(300);
  assert.ok(await again.evaluate((el) => document.activeElement === el), "the case does not take the focus from a control the reader is on");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.searchParams.has("reading") && url.searchParams.get("case") === "SUP-0118");
  await page.waitForFunction(() => document.activeElement?.id === "service-readiness-result");
  await page.close();
}

// S8-G3, S8-G5, S9-G1 and the /admin wording: the read-only sections above the casework, at 320 px and at 640 px
// (1280 px at 200% zoom). The service reading is made by the web server, so the browser sends no request for it.
// Set WEB_TEST_READINESS_STATE to require one state, for example reported_ready with the API in demo mode,
// unreachable with the API stopped, or relay_not_configured without a service address.
const READINESS_STATES = ["reported_ready", "reported_not_ready", "dependencies_not_reported", "relay_not_configured", "unreachable", "cancelled", "invalid"];
async function verifyAdminReaders(width) {
  const page = await newPage(width);
  await page.goto(`${base}/admin?case=SUP-0118`);
  const readiness = page.locator("#service-readiness");
  const result = page.getByTestId("service-readiness-result");
  await result.waitFor();
  const state = await result.getAttribute("data-state");
  assert.ok(READINESS_STATES.includes(state), `known readiness state, got ${state}`);
  if (process.env.WEB_TEST_READINESS_STATE) assert.equal(state, process.env.WEB_TEST_READINESS_STATE);
  const readinessText = await readiness.innerText();
  assert.match(readinessText, /not a history, not an alert/);
  assert.match(readinessText, /Read at \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}:\d{2} UTC\./);
  assert.doesNotMatch(readinessText, /healthy|uptime|complian|certif/i);
  const reported = state === "reported_ready" || state === "reported_not_ready";
  assert.equal(await readiness.getByRole("table").count(), reported ? 2 : 0);
  if (reported) {
    assert.match(await page.getByTestId("service-readiness-production").innerText(), /false[\s\S]*Not production ready/);
    for (const name of ["postgres", "quant", "verifier"])
      assert.match(await page.getByTestId(`service-readiness-${name}`).innerText(), /\b(ready|unavailable|not_configured|not_configured_demo)\b/);
    assert.equal(await readiness.locator("tbody th[scope=row]").count(), await readiness.locator("tbody tr").count());
  }
  assert.equal(await page.getByTestId("service-readiness-claim").count(), reported || state === "dependencies_not_reported" ? 1 : 0);
  // One control. It reads again, keeps the selected case and moves focus to the new result.
  assert.deepEqual(await readiness.getByRole("button").allTextContents(), ["Read again"]);
  const again = readiness.getByRole("button", { name: "Read again" });
  assert.ok((await again.boundingBox()).height >= 44, "Read again is at least 44 px high");
  const firstTime = await page.getByTestId("service-readiness-time").locator("time").getAttribute("datetime");
  await again.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === "/admin" && url.searchParams.has("reading") && url.searchParams.get("case") === "SUP-0118");
  await page.waitForFunction(() => document.activeElement?.id === "service-readiness-result");
  await page.waitForFunction((before) => document.querySelector('[data-testid="service-readiness-time"] time')?.getAttribute("datetime") !== before, firstTime);
  await page.getByTestId("case-SUP-0118").waitFor();

  // AI assistance gate: a statement, tables and lists. No control of any kind.
  const gate = page.getByTestId("assistant-gate");
  assert.match(await page.getByTestId("assistant-gate-state").innerText(), /AI assistance is off\. No page and no service route of GeFi can call a language model\./);
  assert.equal(await gate.locator("button, input, select, textarea, form, [role=button], [role=switch]").count(), 0);
  assert.equal(await page.getByTestId("assistant-gate-unavailable").count(), 0, "the committed gate record is readable");
  assert.match(await page.getByTestId("assistant-gate-answer").innerText(), /A well-formed request is blocked today, because no approval is recorded\..*the work can still be done by hand/);
  const withheld = await page.getByTestId("assistant-gate-withheld").getByRole("listitem").allInnerTexts();
  assert.equal(withheld.length, 6);
  for (const line of withheld) assert.match(line, /^[A-Z][a-z ]+: \S.+\.$/, `withheld action states its reason: ${line}`);
  assert.match(await page.getByTestId("assistant-gate-cases").innerText(), /18 cases[\s\S]*12 cases[\s\S]*No run of these cases is recorded/);
  assert.doesNotMatch(await gate.innerText(), /\d+ passed|certif|complian|validated/i);
  const summary = gate.locator("summary");
  assert.ok((await summary.boundingBox()).height >= 44);
  await summary.focus();
  await page.keyboard.press("Enter");
  // The answers and names of the code are in the list just opened, not in the sentences above it.
  const codes = await page.getByTestId("assistant-gate-codes").innerText();
  assert.match(codes, /blocked, reason no_approval, manual path available/);
  assert.equal(codes.match(/Never allowed: .*?\. /)[0].match(/\(\w+\)/g).length, 6);
  assert.equal(await gate.locator("details tbody tr").count(), 30);
  assert.equal(await gate.locator("details tbody th[scope=row]").count(), 30);
  assert.equal(await page.getByTestId("assistant-gate-unavailable-list").getByRole("listitem").count(), 4);
  assert.equal(await gate.getByRole("link", { name: "Calculate without AI" }).getAttribute("href"), "/models/builder");

  // Administration wording and the budget note.
  assert.equal(await page.getByTestId("admin-service-abilities").getByRole("listitem").count(), ADMIN_SERVICE_ABILITIES.length);
  // The actions read in words; the service routes are in the closed source records below them.
  assert.doesNotMatch(await page.getByTestId("admin-service-abilities").innerText(), /\/v1\//);
  const routes = page.getByTestId("admin-service-routes");
  await routes.locator("summary").focus();
  await page.keyboard.press("Enter");
  assert.equal(await routes.getByRole("listitem").count(), ADMIN_SERVICE_ABILITIES.length);
  assert.match(await routes.innerText(), /GET \/v1\/members/);
  const none = await page.getByTestId("admin-no-service").getByRole("listitem").allInnerTexts();
  assert.equal(none.length, 6);
  for (const line of none) assert.match(line, /: unavailable\. \S/);
  const budget = page.getByTestId("admin-budget");
  const budgetText = await budget.innerText();
  assert.match(budgetText, /Budget, allowance, reservations and a usage statement are not available/);
  assert.match(budgetText, /GeFi calculates neither of them today, and counsel has not reviewed them/);
  assert.doesNotMatch(budgetText, /[$€£]|\bUSD\b|\d\s?%/);
  assert.equal(await budget.locator("button, input, select, meter, progress, form").count(), 0);
  assert.equal(await budget.getByRole("link").getAttribute("href"), "/marketplace/billing");
  const main = await page.locator("main").innerText();
  assert.doesNotMatch(main, /Account changes and administrative writes remain unavailable|require their own authorized service interfaces/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at ${width}`);
  await readiness.screenshot({ path: `${output}/readiness-${width}.png` });
  await gate.screenshot({ path: `${output}/assistant-gate-${width}.png` });
  await page.close();
  return { width, state };
}

try {
  for (const width of [1440, 1024, 390]) {
    const page = await newPage(width);
    await page.goto(base + "/admin");
    const root = page.getByTestId("admin-casework");
    await root.waitFor();
    // Wait for hydration before using controls.
    await page.waitForFunction(() => {
      const el = document.getElementById("ac-actor");
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    });
    const actor = page.getByLabel("Act as (demo perspective)");
    const as = async (id) => { await actor.focus(); await actor.selectOption(id); };
    const press = async (caseId, name) => {
      const button = page.getByTestId(`case-${caseId}`).getByRole("button", { name, exact: true });
      await button.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((id) => document.activeElement?.getAttribute("data-testid") === `result-${id}`, caseId);
      const result = page.getByTestId(`result-${caseId}`);
      return { outcome: await result.getAttribute("data-outcome"), message: await result.innerText() };
    };
    const status = (id) => page.getByTestId(`status-${id}`).innerText();
    const steps = [];
    const expect = async (caseId, name, outcome) => {
      const r = await press(caseId, name);
      assert.equal(r.outcome, outcome, `${caseId} ${name}: ${r.message}`);
      steps.push(`${caseId}:${outcome}`);
      return r;
    };

    // Queues are separate; moderation points model and dataset decisions to Governance.
    for (const q of ["moderation", "security", "support"]) await root.getByTestId(`queue-${q}`).waitFor();
    assert.match(await root.getByTestId("queue-moderation").innerText(), /Public community content only[\s\S]*Governance/);
    assert.equal(await root.getByTestId("queue-moderation").getByRole("link", { name: "Governance" }).getAttribute("href"), "/governance");
    assert.match(await page.getByTestId("case-SEC-0004").innerText(), /RPT-0012[\s\S]*DS-0102[\s\S]*PRJ-011/);
    // The demo perspective is distinct from current access.
    assert.match(await root.innerText(), /It is not your access/);
    assert.equal(await page.locator("#ac-actor").evaluate((el) => !!el.closest('[data-testid="admin-casework"]')), true);

    // Moderation: wrong role, missing reason, author appeal, same-moderator refusal, different moderator restores.
    await as("sam");
    await expect("MOD-0031", "Hide with reason", "no_permission");
    await as("kenji");
    await expect("MOD-0031", "Hide with reason", "reason_required");
    const reason = page.getByLabel("Reason shown to the author");
    await reason.focus();
    await reason.selectOption("performance_claim");
    await expect("MOD-0031", "Hide with reason", "done");
    assert.match(await status("MOD-0031"), /Hidden/);
    await expect("MOD-0031", "Appeal the decision", "not_author");
    await as("author");
    await expect("MOD-0031", "Appeal the decision", "done");
    await as("kenji");
    await expect("MOD-0031", "Restore the post", "same_admin");
    await as("ana");
    const restored = await expect("MOD-0031", "Restore the post", "done");
    assert.match(restored.message, /No notice was delivered/);
    assert.match(await status("MOD-0031"), /Restored after appeal/);

    // Security: stale case conflict, directory unavailable, retry recovers, then a proposal that changes nothing.
    await as("sam");
    await expect("SEC-0004", "Propose a 7-day suspension", "conflict");
    const dir = page.getByLabel("Simulate the directory being unavailable");
    await dir.focus();
    await page.keyboard.press("Space");
    await expect("SEC-0004", "Review the latest account state", "service_unavailable");
    const retry = page.getByTestId("case-SEC-0004").getByRole("button", { name: /^Retry:/ });
    await retry.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "result-SEC-0004");
    assert.equal(await page.getByTestId("result-SEC-0004").getAttribute("data-outcome"), "service_unavailable");
    await dir.focus();
    await page.keyboard.press("Space");
    await retry.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector('[data-testid="result-SEC-0004"]')?.getAttribute("data-outcome") === "done");
    steps.push("SEC-0004:retry-done");
    const proposed = await expect("SEC-0004", "Propose a 7-day suspension", "done");
    assert.match(proposed.message, /No account was suspended/);
    await page.getByTestId("case-SEC-0004").getByText(/^Timeline/).click();
    assert.match(await page.getByTestId("timeline-SEC-0004").innerText(), /changed by Kenji Mori[\s\S]*proposed a 7-day suspension/);

    // Support: no permission, access explained not granted, claim routed, deletion unavailable.
    await as("viewer");
    await expect("SUP-0118", "Check the requester's effective access", "no_permission");
    await as("kenji");
    const explained = await expect("SUP-0118", "Check the requester's effective access", "done");
    assert.match(explained.message, /cannot grant/);
    await expect("SUP-0120", "Route to model claim review", "done");
    await expect("SUP-0123", "Delete the profile data", "not_available");
    await expect("SUP-0123", "Start the identity check", "done");
    const del = await expect("SUP-0123", "Delete the profile data", "not_available");
    assert.match(del.message, /nothing was deleted/);

    const casework = await root.innerText();
    assert.doesNotMatch(casework, /\b(email sent|has been deleted|identity verified)\b|(?<!No account )was suspended/i);
    await root.getByText(/^Simulation log/).click();
    const log = await page.getByTestId("casework-log").locator("li").allInnerTexts();
    assert.equal(log.length, steps.length + 1);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at ${width}`);
    const clipped = await root.evaluate((el) =>
      [...el.querySelectorAll("button, select, label")].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent.slice(0, 40)),
    );
    assert.deepEqual(clipped, [], `clipped controls at ${width}`);
    await root.screenshot({ path: `${output}/casework-${width}.png` });
    await page.close();
    const supportDetail = await verifySupportDetail(width);
    checks.push({ width, steps, log, supportDetail });
  }
  await verifyRestart();
  await verifyEarlyFocus();
  const readers = [];
  for (const width of [320, 640]) readers.push(await verifyAdminReaders(width));
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((r) => !/\/_next\//.test(r)), []);
  writeFileSync(`${output}/admin-casework.json`, JSON.stringify({ checks, readers, errors, requests }, null, 2));
  console.log(JSON.stringify({ ok: true, widths: checks.map((c) => c.width), steps: checks[0].steps,
    supportDetail: checks[0].supportDetail, readers }, null, 2));
} finally {
  await browser.close();
}
