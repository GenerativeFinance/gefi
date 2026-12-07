// #112: separate moderation, security and support casework on /admin at 1440, 1024 and 390 px.
// Keyboard only for actions; each action moves focus to that case's result. Includes a directory failure and retry.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-admin-casework";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
const requests = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("console", (m) => { if (m.type() === "error" && /hydrat|#418|#423/i.test(m.text())) errors.push(m.text()); });
page.on("request", (request) => {
  if (request.method() !== "GET") requests.push(`${request.method()} ${request.url()}`);
});
const checks = [];

try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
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
    checks.push({ width, steps, log });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((r) => !/\/_next\//.test(r)), []);
  writeFileSync(`${output}/admin-casework.json`, JSON.stringify({ checks, errors, requests }, null, 2));
  console.log(JSON.stringify({ ok: true, widths: checks.map((c) => c.width), steps: checks[0].steps }, null, 2));
} finally {
  await browser.close();
}
