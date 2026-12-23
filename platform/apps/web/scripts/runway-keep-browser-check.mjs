// G02-S03 / S04 / S05: the public runway calculator's result, edge reading, keep, reload and carry.
// Run against the production Next build with WEB_TEST_URL set to its origin.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const path = "/explore/models/cash-flow-runway";
const KEY = "gefi.public.kept-result.MDL-0007";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observed = [];

const field = (page, name) => page.getByRole("textbox", { name, exact: true });
async function setField(page, name, value) {
  await field(page, name).fill(value);
}
async function calculate(page) {
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await page.locator("#try-status").getByText("Calculated in this tab · not saved").waitFor();
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const resultId = (page) => page.getByTestId("try-result-id").textContent();

try {
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
    await page.goto(base + path + "#try");

    // S03.noresult: no number, chart or download.
    assert.match(await page.getByTestId("try-result").innerText(), /this is not a result of zero/);
    assert.equal(await page.getByRole("button", { name: /Download result/ }).isDisabled(), true);
    assert.equal(await page.getByTestId("try-result").getByText("Advanced details", { exact: true }).count(), 0);

    // S03.current at 3%: focus on the result heading; sentence first; what you changed.
    await setField(page, "Monthly revenue growth (%)", "3");
    await calculate(page);
    await page.waitForFunction(() => document.activeElement?.id === "try-result-h");
    const outcome = await page.getByTestId("try-outcome").innerText();
    assert.equal(outcome, "With revenue growth at 3.0% instead of 6.0%, cash falls below zero in Sep 2028 (−179,205 USD). Runway is 20 months. The baseline ends Dec 2028 at +1,196,313 USD.");
    assert.equal(await page.getByTestId("try-changed").innerText(), "growth 6.0% → 3.0% (1 of 6)");
    assert.match(await page.getByTestId("try-result").innerText(), /Difference from baseline\s+−2,124,028 USD/);
    const id = await resultId(page);
    assert.match(id, /^LOCAL-RUN-[0-9a-f-]{36}$/);
    assert.equal(new URL(page.url()).searchParams.get("result"), id);
    assert.equal(new URL(page.url()).hash, "#try");

    // Chart → exact values table; focus stays on the toggle.
    const tableToggle = page.getByRole("button", { name: "Exact values table", exact: true });
    await tableToggle.focus();
    await page.keyboard.press("Enter");
    assert.equal(await tableToggle.getAttribute("aria-pressed"), "true");
    assert.equal(await tableToggle.evaluate((b) => b === document.activeElement), true);
    const region = page.getByRole("region", { name: /exact values, scrolls sideways/ });
    assert.equal((await region.getByRole("row", { name: /^Sep 2028/ }).innerText()).replace(/\s+/g, " "), "Sep 2028 · first below zero −179,205 1,287,380");
    assert.ok(await noOverflow(page), `table overflow at ${width}`);
    await page.getByRole("button", { name: "Chart", exact: true }).click();
    assert.match(await page.getByRole("img", { name: /first goes below zero in Sep 2028 at −179,205 USD, ringed/ }).getAttribute("aria-label"), /hatched/);

    // S03.stale: announced once, Recalculate in the banner.
    await setField(page, "Monthly revenue growth (%)", "4");
    await page.getByTestId("try-stale").waitFor();
    assert.equal(await page.locator("#try-status").innerText(), "Out of date");
    assert.equal(await page.getByRole("button", { name: /Download result/ }).isDisabled(), true);
    await setField(page, "Monthly revenue growth (%)", "3");
    await setField(page, "Monthly revenue growth (%)", "4");
    await page.getByTestId("try-stale").getByRole("button", { name: "Recalculate" }).click();
    await page.locator("#try-status").getByText("Calculated in this tab · not saved").waitFor();

    // S03.invalid: first invalid field takes focus; the summary link also reaches it.
    await setField(page, "Gross margin (%)", "150");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === "try-A-04");
    await page.locator("#try-errors").getByRole("link", { name: /^Gross margin/ }).click();
    assert.equal(await field(page, "Gross margin (%)").evaluate((i) => i === document.activeElement && i.getAttribute("aria-invalid") === "true"), true);
    await setField(page, "Gross margin (%)", "72");

    // S03.offline: polite status, nothing disabled, Calculate still works.
    await context.setOffline(true);
    await page.locator("#try-net").getByText("You are offline. The calculator still works.").waitFor();
    await setField(page, "Monthly revenue growth (%)", "3");
    await calculate(page);
    assert.equal(await page.getByRole("button", { name: /Download result/ }).isDisabled(), false);
    await context.setOffline(false);

    // S04 edge: 100000 at 20% → runway 0, recovers Dec 2027.
    await page.getByRole("button", { name: "Try the edge inputs" }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "try-calc");
    await calculate(page);
    assert.equal(await page.getByTestId("try-outcome").innerText(), "Runway 0 months · cash recovers from Dec 2027");
    const edge = await page.getByTestId("try-result").innerText();
    for (const text of ["Jan 2027 · −170,400 USD", "Jul 2027 · −1,111,513 USD", "Dec 2027 · +156,632 USD", "+40,176,571 USD", "1,111,513 USD, across the 11 month-ends"])
      assert.ok(edge.includes(text), `edge text ${text}`);
    const readings = page.getByRole("region", { name: /Why the two readings differ/ });
    assert.deepEqual((await readings.locator("tbody tr").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), [
      "This result 0 Jan 2027 (month 1)", "Sample inputs with 3% growth 20 Sep 2028 (month 21)", "RUN-2291 · sample baseline (Demo fixture) 24+ none"]);
    assert.ok(await noOverflow(page), `edge overflow at ${width}`);
    if (output) await page.screenshot({ path: join(output, `runway-edge-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Open the 3% result" }).click();
    await calculate(page);

    // S05.lost: reload without keeping.
    const lostId = await resultId(page);
    await page.reload();
    const lost = page.getByTestId("try-lost");
    await lost.waitFor();
    assert.equal(await lost.getAttribute("role"), "alert");
    assert.match(await lost.innerText(), new RegExp(`Run ${lostId} is not available in this session`));
    assert.match(await page.getByTestId("try-result").innerText(), /No result yet/);
    assert.ok(await noOverflow(page), `lost overflow at ${width}`);

    // S05 keep → reload → restored.
    await setField(page, "Monthly revenue growth (%)", "3");
    await calculate(page);
    const keepButton = page.getByRole("button", { name: "Keep in this browser", exact: true });
    await keepButton.focus();
    await page.keyboard.press("Enter");
    await page.locator("#try-status").getByText("Kept in this browser. Remove at any time.").waitFor();
    assert.equal(await keepButton.getAttribute("aria-pressed"), "true");
    assert.equal(await keepButton.evaluate((b) => b === document.activeElement), true);
    const keptId = await resultId(page);
    await page.reload();
    await page.getByTestId("try-restored").waitFor();
    await page.locator("#try-status").getByText("Restored the result you kept in this browser").waitFor();
    assert.equal(await resultId(page), keptId);
    assert.match(await page.getByTestId("try-restored").innerText(), /Runway 20 months, first below zero Sep 2028 \(−179,205 USD\), closing cash −927,715 USD/);
    await setField(page, "Monthly revenue growth (%)", "4");
    assert.match(await page.getByTestId("try-stale").innerText(), /the form no longer matches the kept result\. You changed growth from 3 to 4\./);
    await setField(page, "Monthly revenue growth (%)", "3");

    // S05.carry: Escape cancels and returns focus; nothing carried.
    const carry = page.getByRole("button", { name: "Open in the demo workspace" });
    await carry.click();
    const dialog = page.getByRole("dialog", { name: "Open this result in the demo workspace?" });
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Nothing is sent to a server/);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.textContent === "Open in the demo workspace");
    assert.equal(new URL(page.url()).pathname, path);

    // S05.mismatch: a tampered record shows no headline.
    await page.evaluate((key) => {
      const r = JSON.parse(localStorage.getItem(key));
      r.summary.closing = -680627;
      localStorage.setItem(key, JSON.stringify(r));
    }, KEY);
    await page.reload();
    const mismatch = page.getByTestId("try-mismatch");
    await mismatch.waitFor();
    assert.match(await mismatch.innerText(), /kept −680,627 USD\s+recalculated −927,715 USD/);
    assert.equal(await page.getByTestId("try-outcome").count(), 0);

    // Remove from this browser, via the confirmation dialog.
    const remove = page.getByRole("button", { name: "Remove from this browser" });
    await remove.click();
    await page.getByRole("dialog", { name: "Remove from this browser?" }).getByRole("button", { name: "Remove from this browser" }).click();
    await page.locator("#try-status").getByText("Removed from this browser.").waitFor();
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), KEY), null);
    assert.match(await page.getByTestId("try-kept-row").innerText(), /Nothing after reload/);

    // S05.carry confirm: reaches the demo workspace with the same result ID.
    await setField(page, "Monthly revenue growth (%)", "3");
    await calculate(page);
    const carriedId = await resultId(page);
    await page.getByRole("button", { name: "Open in the demo workspace" }).click();
    await page.getByRole("button", { name: "Confirm and open in the demo workspace" }).click();
    await page.waitForURL((url) => url.pathname === "/models/builder" && url.searchParams.get("run") === carriedId);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.getByTestId("run-unavailable").count(), 0, "carried run is available in the workspace");
    assert.ok((await page.locator("main").innerText()).includes(carriedId), "workspace names the carried result");
    observed.push({ width, carriedId, carriedTo: "/models/builder" });
    await context.close();

    // S05.blocked: storage refuses; alert, aria-pressed stays false.
    const blockedContext = await browser.newContext({ viewport: { width, height } });
    await blockedContext.addInitScript(() => {
      Storage.prototype.setItem = function () { throw new DOMException("blocked", "SecurityError"); };
    });
    const blocked = await blockedContext.newPage();
    blocked.on("pageerror", (error) => errors.push(`${width} blocked: ${error.message}`));
    await blocked.goto(base + path + "#try");
    await calculate(blocked);
    const keep2 = blocked.getByRole("button", { name: "Keep in this browser" });
    await keep2.click();
    await blocked.getByTestId("try-blocked").waitFor();
    assert.equal(await blocked.getByTestId("try-blocked").getAttribute("role"), "alert");
    assert.equal(await keep2.getAttribute("aria-pressed"), "false");
    assert.equal(await blocked.getByText("Kept in this browser", { exact: true }).count(), 0);
    assert.ok(await noOverflow(blocked), `blocked overflow at ${width}`);
    await blockedContext.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(observed));
} finally {
  await browser.close();
}
