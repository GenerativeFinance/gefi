// G02-S03 / S04 / S05: the public runway calculator's result, edge reading, keep, reload and carry, and the way back
// from the save step and from other pages.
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
  await page.locator("#try-status").getByText("In this tab · unsaved").waitFor();
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const resultId = (page) => page.getByTestId("try-result-id").textContent();
/** The answer is on screen, from its heading to the end of the outcome sentence. */
const answerInView = (page) => page.waitForFunction(() => {
  const heading = document.getElementById("try-result-h"), outcome = document.querySelector('[data-testid="try-outcome"]');
  return heading && outcome && heading.getBoundingClientRect().top >= 0 && outcome.getBoundingClientRect().bottom <= innerHeight;
});
const MADE_HERE = "Restored the calculation you made in this tab. It is still unsaved.";
const inputs = (page) => page.locator("#try form input").evaluateAll((all) => all.map((input) => input.value));
/** The size on screen of the smallest text in a drawing, in CSS pixels. */
const smallestText = (svg) => svg.evaluate((el) => Math.min(...[...el.querySelectorAll("text")]
  .filter((text) => text.getClientRects().length).map((text) => parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM().a)));
/** Every text of the section that is not inside a disclosure. */
const readingFlow = (page) => page.locator("#try").evaluate((section) => {
  const copy = section.cloneNode(true);
  copy.querySelectorAll("details").forEach((part) => part.remove());
  return copy.textContent;
});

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
    await answerInView(page);
    const outcome = await page.getByTestId("try-outcome").innerText();
    assert.equal(outcome, "With revenue growth at 3.0% instead of 6.0%, cash falls below zero in Sep 2028 (−179,205 USD). Runway is 20 months. The baseline ends Dec 2028 at +1,196,313 USD.");
    assert.equal(await page.getByTestId("try-changed").innerText(), "growth 6.0% → 3.0% (1 of 6)");
    assert.match(await page.getByTestId("try-result").innerText(), /Difference from baseline\s+−2,124,028 USD/);
    const id = await resultId(page);
    assert.match(id, /^LOCAL-RUN-[0-9a-f-]{36}$/);
    assert.equal(new URL(page.url()).searchParams.get("result"), id);
    assert.equal(new URL(page.url()).hash, "#try");

    // One next step. What a save would copy and the data notice are said before its link; the long ID is in the details only.
    const beforeSave = await page.getByTestId("local-run").evaluate((card) => {
      const before = document.createRange();
      before.setStart(card, 0);
      before.setEndBefore([...card.querySelectorAll("a")].find((link) => link.textContent.trim() === "Save to My workspace"));
      return before.toString();
    });
    assert.match(beforeSave, /would copy the six inputs and the name of this example \(example-runway-1\) to My workspace, which only you can open\. Nothing is copied until you confirm/);
    assert.ok(beforeSave.includes("Synthetic data only. Do not enter real company figures."));
    assert.doesNotMatch(await readingFlow(page), /LOCAL-RUN-/);

    // The text in the drawing has a readable size at every width.
    const chart = page.getByRole("img", { name: /first goes below zero in Sep 2028 at −179,205 USD, ringed/ });
    const drawn = await smallestText(chart);
    assert.ok(drawn >= 11, `chart text is ${drawn}px at ${width}`);

    // Chart → exact values table; focus stays on the toggle.
    const tableToggle = page.getByRole("button", { name: "Exact values table", exact: true });
    await tableToggle.focus();
    await page.keyboard.press("Enter");
    assert.equal(await tableToggle.getAttribute("aria-pressed"), "true");
    assert.equal(await tableToggle.evaluate((b) => b === document.activeElement), true);
    const region = page.getByRole("region", { name: /exact values, scrolls sideways/ });
    assert.equal((await region.getByRole("row", { name: /^Sep 2028/ }).innerText()).replace(/\s+/g, " "), "Sep 2028 · first below zero −179,205 1,287,380");
    assert.ok(await noOverflow(page), `table overflow at ${width}`);
    await page.getByRole("group", { name: /^Month-end cash in USD/ }).getByRole("button", { name: "Chart", exact: true }).click();
    assert.match(await chart.getAttribute("aria-label"), /hatched/);

    // S03.stale: announced once, Recalculate in the banner.
    await setField(page, "Monthly revenue growth (%)", "4");
    await page.getByTestId("try-stale").waitFor();
    assert.equal(await page.locator("#try-status").innerText(), "Out of date");
    assert.equal(await page.getByRole("button", { name: /Download result/ }).isDisabled(), true);
    await setField(page, "Monthly revenue growth (%)", "3");
    await setField(page, "Monthly revenue growth (%)", "4");
    await page.getByTestId("try-stale").getByRole("button", { name: "Recalculate" }).click();
    await page.locator("#try-status").getByText("In this tab · unsaved").waitFor();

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

    // An amount too long for its row goes below its label, not over it.
    await setField(page, "Opening cash (USD)", "1000000000000");
    await calculate(page);
    assert.equal(await page.getByTestId("try-result").locator(".arow").evaluateAll((rows) => rows.filter(({ children: [label, amount] }) => {
      const words = document.createRange();
      words.selectNodeContents(label);
      const a = amount.getBoundingClientRect();
      return [...words.getClientRects()].some((w) => w.right > a.left && w.bottom > a.top && w.top < a.bottom);
    }).length), 0, `label under its amount at ${width}`);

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
    // Back shows that result again. Only a reload loses it.
    await page.goBack();
    await page.getByTestId("try-returned").getByText(MADE_HERE).waitFor();
    assert.deepEqual([await resultId(page), await field(page, "Monthly revenue growth (%)").inputValue(), await page.getByTestId("try-outcome").innerText()], [carriedId, "3", outcome]);
    assert.match(await page.getByTestId("try-notkept").innerText(), /If you reload or close this tab now, this result is gone\./);
    await page.waitForFunction(() => document.activeElement?.id === "try-result-h");
    await answerInView(page);
    // Once it is kept, its card does not call it unsaved.
    await page.getByRole("button", { name: "Keep in this browser", exact: true }).click();
    await page.getByTestId("try-kept").waitFor();
    assert.match(await page.getByTestId("try-result").innerText(), /Kept on this device/);
    assert.doesNotMatch(await page.getByTestId("try-result").innerText(), /unsaved/);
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
    // Without storage nothing can be handed to the save step, but Back still brings the result back.
    const refused = await resultId(blocked);
    await blocked.getByTestId("local-run").getByRole("link", { name: "Save to My workspace" }).click();
    await blocked.waitForURL(base + "/workspace/personal?step=save");
    await blocked.getByTestId("personal-unavailable").waitFor();
    assert.equal(await blocked.getByTestId("personal-draft").count(), 0, "no calculation arrived");
    await blocked.goBack();
    await blocked.getByTestId("try-returned").getByText(MADE_HERE).waitFor();
    assert.equal(await resultId(blocked), refused);
    await blockedContext.close();

    // The way back from the save step. Its link and the browser's Back both name the result: both show the same six
    // inputs, result and ID, and say that it was restored and is still unsaved.
    const backContext = await browser.newContext({ viewport: { width, height } });
    const back = await backContext.newPage();
    back.on("pageerror", (error) => errors.push(`${width} back: ${error.message}`));
    await back.goto(base + path + "#try");
    const sample = await inputs(back);
    await setField(back, "Monthly revenue growth (%)", "4");
    await setField(back, "Gross margin (%)", "70.5");
    await calculate(back);
    const sent = { id: await resultId(back), inputs: await inputs(back), outcome: await back.getByTestId("try-outcome").innerText() };
    const RESTORED = "Restored the calculation you sent to the save step. It is still unsaved.";
    const cameBack = async (way, hash = "#try") => {
      await back.getByTestId("try-returned").getByText(RESTORED).waitFor();
      assert.equal(await back.locator("#try-status").innerText(), RESTORED, way);
      assert.match(await back.getByTestId("try-result").innerText(), /In this tab · unsaved/, way);
      assert.deepEqual({ id: await resultId(back), inputs: await inputs(back), outcome: await back.getByTestId("try-outcome").innerText() }, sent, way);
      await back.waitForFunction(() => document.activeElement?.id === "try-result-h");
      // The browser goes to #try by itself on the way back; the answer still has the last word two frames later.
      await back.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await back.evaluate(() => document.activeElement?.id), "try-result-h", way);
      await answerInView(back);
      await back.waitForURL((url) => url.pathname === path && url.searchParams.get("result") === sent.id && url.hash === hash);
      assert.match(await back.getByTestId("try-notkept").innerText(), /It stays in this tab until you close it\./, way);
    };
    const backLink = back.getByRole("link", { name: "Back to the calculator" }).first();
    const toSaveStep = async () => {
      await back.getByTestId("local-run").getByRole("link", { name: "Save to My workspace" }).click();
      await back.waitForURL(base + "/workspace/personal?step=save");
      await backLink.waitFor();
    };
    await toSaveStep();
    await backLink.click();
    await cameBack(`link at ${width}`);
    if (output) await back.screenshot({ path: join(output, `runway-back-${width}.png`), fullPage: true });

    // A later visit starts from the sample. The waiting calculation is offered, not put into the form.
    const offered = async (address) => {
      await back.goto(base + address);
      await back.getByTestId("try-waiting").waitFor();
      assert.deepEqual(await inputs(back), sample, address);
      assert.equal(await back.getByTestId("try-outcome").count(), 0, address);
    };
    await offered(path + "#try");
    await back.evaluate(() => { window.samePage = true; });
    await back.getByRole("button", { name: "Show it again" }).click();
    await cameBack(`Show it again at ${width}`);
    assert.equal(await back.evaluate(() => window.samePage), true, "shown in place: a page load would end the demo workspace's session");

    await toSaveStep();
    await back.goBack();
    await cameBack(`Back at ${width}`);

    // An address that names another result is not answered with this one.
    const other = "LOCAL-RUN-00000000-0000-4000-8000-000000000000";
    await back.goto(`${base}${path}?result=${other}#try`);
    assert.match(await back.getByTestId("try-lost").innerText(), new RegExp(`Run ${other} is not available in this session`));
    assert.equal(await back.getByTestId("try-outcome").count(), 0);
    assert.equal(await back.getByTestId("try-waiting").count(), 0);
    assert.deepEqual(await inputs(back), sample);

    // A visit to the top of the page stays there.
    await offered(path);
    assert.deepEqual(await back.evaluate(() => [scrollY, document.activeElement === document.body]), [0, true]);
    await back.getByRole("button", { name: "Show it again" }).click();
    await cameBack(`Show it again from the top at ${width}`, "");

    // The report button asks the same question first, and opens the report of this result.
    await back.getByRole("button", { name: "Print or build a report" }).click();
    await back.getByRole("dialog", { name: "Open this result in the demo workspace?" }).getByRole("button", { name: "Confirm and open in the demo workspace" }).click();
    await back.waitForURL((url) => url.pathname === "/reports" && url.searchParams.get("run") === sent.id);
    const report = back.getByTestId("local-report");
    await report.getByRole("heading", { name: "How many months will our cash last?" }).waitFor();
    assert.ok((await report.textContent()).includes(sent.id), "the report is about this result");
    await back.waitForFunction(() => { const { top } = document.getElementById("local-report-h").getBoundingClientRect(); return top >= 0 && top < innerHeight; });
    await backContext.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(observed));
} finally {
  await browser.close();
}
