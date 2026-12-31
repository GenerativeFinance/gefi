// #106 demo licence on /marketplace: entitlement, execution and capital as three separate
// answers. Success: discovery → evidence → demo trial → research workspace. Failure and recovery:
// a refused second trial (MDL-0012), a licensed version that cannot run (MDL-0009), pause,
// cancel at period end and expiry. 1440, 1024, 390 and 320 px; keyboard-led at 390.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-demo-licence";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const results = [];
const region = page.getByRole("region", { name: "Connected module demo" });
const licence = region.locator('[data-testid="demo-licence"]');
const outcome = licence.locator('[data-testid="licence-result"]');
const text = async (id) => (await licence.locator(`[data-testid="${id}"]`).innerText()).replace(/\s+/g, " ").trim();
const press = (name) => licence.getByRole("button", { name, exact: true }).click();
const choose = async (name) => {
  await region.getByRole("searchbox", { name: "Search demo catalogue" }).fill("");
  await region.getByRole("button", { name: new RegExp(`^${name}`) }).click();
};
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/marketplace");
    await choose("Atlas cash-flow & runway");
    assert.equal(await licence.getAttribute("data-state"), "none");
    assert.match(await text("exec-research"), /^Research workspace: No\. No entitlement for this version\.$/);
    assert.match(await text("exec-live"), /^Live trading: No\. Live execution is not implemented/);
    assert.equal(await text("sep-capital"), "USD 0 allocated");

    // Success: a demo trial opens the research workspace and nothing else.
    await press("Start 14-day demo trial");
    await region.locator('[data-testid="demo-licence"][data-state="trial"]').waitFor();
    assert.match(await outcome.innerText(), /^Done: Demo trial ENT-DEMO-0007-T1 started for v1\.3\. It ends Dec 21, 2026\. Nothing was charged\.$/);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), "licence-result", "focus moves to the outcome");
    assert.match(await text("licence-entitlement"), /^Demo trial ENT-DEMO-0007-T1 · Dec 7, 2026 to Dec 21, 2026$/);
    assert.equal(await text("sep-entitlement"), "Yes, until Dec 21, 2026");
    assert.equal(await licence.locator('[data-testid="exec-research"]').getAttribute("data-allowed"), "true");
    assert.equal(await licence.locator('[data-testid="exec-paper"]').getAttribute("data-allowed"), "false");
    assert.equal(await licence.locator('[data-testid="exec-live"]').getAttribute("data-allowed"), "false");
    assert.equal(await text("sep-capital"), "USD 0 allocated", "a trial moves no money");
    const o1 = await overflow();
    assert.ok(o1 <= 0, `page overflow ${o1}px at ${width}`);
    await licence.screenshot({ path: `${output}/trial-${width}.png` });

    // Pause stops research use and keeps the end date; resume and cancel keep use to the end.
    await press("Pause");
    await region.locator('[data-testid="demo-licence"][data-state="paused"]').waitFor();
    assert.equal(await licence.locator('[data-testid="exec-research"]').getAttribute("data-allowed"), "false");
    assert.equal(await licence.getByRole("link", { name: "Open in research workspace" }).count(), 0);
    assert.match(await outcome.innerText(), /end date stays Dec 21, 2026/);
    await press("Resume");
    await press("Cancel at period end");
    await region.locator('[data-testid="demo-licence"][data-state="canceled_at_period_end"]').waitFor();
    assert.equal(await licence.locator('[data-testid="exec-research"]').getAttribute("data-allowed"), "true");
    await press("Simulate reaching the end date");
    await region.locator('[data-testid="demo-licence"][data-state="expired"]').waitFor();
    assert.match(await text("exec-research"), /The entitlement ended Dec 21, 2026\./);
    // Recovery: no second trial is offered; the outcome says why and what to do instead.
    assert.match(await outcome.innerText(), /has expired; results already made are kept\. This trial has ended\. A second demo trial for v1\.3 is not offered; ask the publisher about terms\.$/);
    assert.equal(await licence.locator("[role=group] button").count(), 0, "no action is offered that would be refused");

    // An earlier entitlement blocks a new trial (fixture ENT-DEMO-0012).
    await outcome.evaluate((element) => {
      window.licenceResults = [];
      new MutationObserver(() => window.licenceResults.push(element.textContent)).observe(element, { childList: true, characterData: true, subtree: true });
    });
    await choose("SME 12-month default classifier");
    assert.match(await text("licence-entitlement"), /^Expired Demo record ENT-DEMO-0012 ended Nov 30, 2026/);
    assert.equal(await licence.getByRole("button", { name: "Start 14-day demo trial" }).count(), 0);
    assert.match(await outcome.innerText(), /^This workspace already used a demo entitlement for MDL-0012 \(ENT-DEMO-0012, ended Nov 30, 2026\)\. A new trial is not offered; ask the publisher about terms\.$/);
    assert.equal(await licence.getAttribute("data-state"), "none");
    const shown = await page.evaluate(() => window.licenceResults);
    assert.ok(shown.length > 0);
    assert.deepEqual(shown.filter((value) => /ENT-DEMO-0007/.test(value)), [], "the result of another model is never shown");

    // Licensed but not runnable: entitlement in force, execution still no.
    await choose("Atlas DCF valuation");
    await press("Start 14-day demo trial");
    await region.locator('[data-testid="demo-licence"][data-state="trial"]').waitFor();
    assert.equal(await text("sep-entitlement"), "Yes, until Dec 21, 2026");
    assert.equal(await text("exec-research"), "Research workspace: No. Licensed, but nothing can run here. DCF template runtime not connected.");
    assert.equal(await licence.getByRole("link", { name: "Open in research workspace" }).count(), 0);

    // Each version keeps its own licence while you move between results.
    await choose("Atlas cash-flow & runway");
    assert.equal(await licence.getAttribute("data-state"), "expired");
    const o2 = await overflow();
    assert.ok(o2 <= 0, `page overflow ${o2}px at ${width}`);
    await licence.screenshot({ path: `${output}/expired-${width}.png` });
    results.push({ width, height, overflow: [o1, o2] });
  }

  // Keyboard-led success path at 390: discovery → trial → research workspace.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/marketplace");
  await choose("Atlas cash-flow & runway");
  await licence.getByRole("button", { name: "Start 14-day demo trial" }).focus();
  await page.keyboard.press("Enter");
  await region.locator('[data-testid="demo-licence"][data-state="trial"]').waitFor();
  const research = licence.getByRole("link", { name: "Open in research workspace" });
  await research.focus();
  const ring = await research.evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
  assert.notEqual(ring.split(" ")[0], "none", `visible focus on the research link (${ring})`);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/models\/builder\?model=MDL-0007/);
  results.push({ keyboard: "Enter on trial, Enter on research link", landed: new URL(page.url()).pathname + new URL(page.url()).search, ring });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/demo-licence.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
