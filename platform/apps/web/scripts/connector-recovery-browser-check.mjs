// Session 05 (#100): synthetic expired-credential journey on /data/connector-recovery.
// Keyboard recovery (re-authorise, expire again, open current version), no status
// carried across version changes, offline/superseded outcomes kept distinct,
// reload returns to the starting state, no writes or page errors.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/connector-recovery-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-connector-recovery";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];

const focused = (page) => page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim() ?? "" }));
const focusVisible = (page) => page.evaluate(() => {
  const s = getComputedStyle(document.activeElement);
  return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
});
async function tabTo(page, text, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if ((await focused(page)).text === text) {
      assert.ok(await focusVisible(page), `"${text}" shows a focus indicator`);
      return;
    }
  }
  assert.fail(`"${text}" is reachable by Tab`);
}

try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    const writes = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`); });
    const fixture = page.getByRole("region", { name: "Synthetic connector readiness" });
    const status = fixture.getByRole("status");
    const heading = fixture.getByRole("heading", { level: 3 });
    const select = fixture.getByRole("combobox", { name: "Synthetic dataset version" });

    // Entry from the static /data sample, by keyboard.
    await page.goto(base + "/data");
    // The static samples sit in a collapsed reference section; open it by keyboard. A keypress made while the
    // page is still hydrating can be lost, so wait for the network to settle and confirm the section opened.
    await page.waitForLoadState("networkidle");
    const reference = page.getByText("Original static M8 reference example · no live service observation", { exact: true });
    await reference.focus();
    await page.keyboard.press("Enter");
    await page.locator("details", { has: reference }).and(page.locator("details[open]")).waitFor();
    const entry = page.getByRole("link", { name: "Try the synthetic recovery fixture" });
    await entry.focus();
    assert.ok(await focusVisible(page), "entry link shows a focus indicator");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/data\/connector-recovery$/);
    await heading.filter({ hasText: "SYN-LEDGER v2: Credential expired" }).waitFor();
    assert.equal((await focused(page)).tag, "BODY", "no focus is moved on load");
    assert.match(await status.innerText(), /SYN-CN-A has expired[\s\S]*nothing is shown from cache[\s\S]*Execution: unavailable/);

    // Re-authorise and expire again by keyboard; focus follows the outcome.
    await tabTo(page, "Simulate custodian re-authorisation of SYN-CN-A");
    await page.keyboard.press("Enter");
    await heading.filter({ hasText: "SYN-LEDGER v2: Credential re-authorised (simulated)" }).waitFor();
    assert.match((await focused(page)).text, /^SYN-LEDGER v2: Credential re-authorised/);
    assert.match(await status.innerText(), /no grant, policy or roster entry changed/);
    await tabTo(page, "Simulate expiry of the SYN-CN-A credential again", 5);
    await page.keyboard.press("Enter");
    await heading.filter({ hasText: "SYN-LEDGER v2: Credential expired" }).waitFor();
    assert.match((await focused(page)).text, /^SYN-LEDGER v2: Credential expired/);
    await tabTo(page, "Simulate custodian re-authorisation of SYN-CN-A", 5);
    await page.keyboard.press("Enter");
    await heading.filter({ hasText: "Credential re-authorised" }).waitFor();

    // Version changes: the restored status never carries over.
    await select.focus();
    await select.selectOption("SYN-ARCHIVE@1");
    await heading.filter({ hasText: "SYN-ARCHIVE v1: Connector offline" }).waitFor();
    assert.equal(await fixture.getByText(/re-authorised|Credential expired/).count(), 0, "offline shows no credential outcome");
    assert.equal(await fixture.getByRole("button").count(), 0, "no re-authorise action for an offline connector");
    assert.match(await status.innerText(), /custodian must bring SYN-CN-B back online/, "offline guidance is inside the announced status");
    assert.equal((await focused(page)).tag, "SELECT", "choosing a version keeps focus on the selector");

    await select.selectOption("SYN-LEDGER@1");
    await heading.filter({ hasText: "SYN-LEDGER v1: Stale version" }).waitFor();
    assert.match(await status.innerText(), /Superseded by SYN-LEDGER v2[\s\S]*credential is not the blocker/);
    assert.equal(await fixture.getByRole("button", { name: /re-authorisation/ }).count(), 0);
    await tabTo(page, "Open the current version, SYN-LEDGER v2", 5);
    await page.keyboard.press("Enter");
    await heading.filter({ hasText: "SYN-LEDGER v2: Credential expired" }).waitFor();
    assert.equal(await select.inputValue(), "SYN-LEDGER@2");
    assert.match((await focused(page)).text, /^SYN-LEDGER v2: Credential expired/, "recovery moves focus to the new outcome");
    assert.equal(await fixture.getByText(/re-authorised \(simulated\)/).count(), 0, "earlier restoration is not reused");

    // Accessible names: the picker and every action are named; the outcome heading names the version.
    assert.equal(await fixture.getByRole("combobox", { name: "Synthetic dataset version" }).count(), 1);
    assert.equal(await fixture.getByRole("button", { name: "Simulate custodian re-authorisation of SYN-CN-A" }).count(), 1);
    assert.equal(await page.getByRole("region", { name: /SYN-LEDGER v2: Credential expired/ }).count(), 1, "outcome region is named by its heading");

    // Reload: nothing persisted.
    await fixture.getByRole("button", { name: "Simulate custodian re-authorisation of SYN-CN-A" }).click();
    await heading.filter({ hasText: "Credential re-authorised" }).waitFor();
    await page.reload();
    await heading.filter({ hasText: "SYN-LEDGER v2: Credential expired" }).waitFor();
    assert.equal(await select.inputValue(), "SYN-LEDGER@2");

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal overflow at ${width}`);
    await page.screenshot({ path: `${output}/connector-recovery-${width}.png`, fullPage: true });
    assert.deepEqual(writes, [], "no non-GET requests");
    assert.deepEqual(errors, [], "no page errors");
    observations.push({ width, flow: "entry link → expired → re-authorise → expire → re-authorise → offline → stale → open current (expired) → reload (expired)" });
    await context.close();
  }
} finally {
  await browser.close();
}
writeFileSync(`${output}/connector-recovery.json`, JSON.stringify({ base, observations }, null, 1) + "\n");
console.log(JSON.stringify({ widths: observations.map((o) => o.width), evidence: output }));
