// #1563: the recorded fund reconciliation checks on /models/fund-performance-engine. Needs a running web app at WEB_TEST_URL.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const output = process.env.WEB_TEST_EVIDENCE || join(tmpdir(), "gefi-1563-fund-reconciliation-browser");
mkdirSync(output, { recursive: true });
const path = "/models/fund-performance-engine";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const cases = [];
try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const fund = page.getByTestId("fund-reconciliation");
    const choice = fund.getByLabel("Recorded fund check");
    const submit = fund.getByRole("button", { name: "Show this check", exact: true });
    const fits = async () => {
      const size = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
      assert.ok(size.scrollWidth <= width, JSON.stringify(size));
    };
    const includes = async (locator, texts) => { const text = await locator.innerText(); for (const item of texts) assert.ok(text.includes(item), item); };
    const choose = async (id, heading, keyboard = false) => {
      await choice.selectOption(id);
      if (keyboard) {
        await choice.focus();
        await page.keyboard.press("Tab");
        assert.ok(await submit.evaluate((element) => element === document.activeElement));
        await page.keyboard.press("Enter");
      } else await submit.click();
      await fund.getByRole("heading", { name: heading, exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id === "fund-reconciliation-result");
      const url = new URL(page.url());
      assert.equal(url.searchParams.get("fund"), id);
      assert.equal(url.searchParams.get("q"), "fund");
      await fits();
    };

    // The default view leads with the payout case, and focus is not moved before the reader chooses.
    await page.goto(`${base}${path}?q=fund`);
    await fund.getByRole("heading", { name: "Fund reconciliation checks: do ownership, payouts and value agree?", exact: true }).waitFor();
    await includes(fund.getByTestId("fund-value-summary"), ["100,000", "20,000", "80,000", "1.00×"]);
    await includes(fund.getByTestId("fund-value-payout-unexplained"), ["Blocked: 20,000 of the reported value is not explained, so no multiple is shown"]);
    assert.ok(!(await fund.getByTestId("fund-value-payout-unexplained").innerText()).includes("×"));
    await includes(fund.getByTestId("fund-value-contrast"), ["1.20×", "The existing code is not changed here."]);
    await includes(fund, ["not a registered model", "Nothing here pays, converts, exports or stores anything."]);
    assert.ok(await page.evaluate(() => document.activeElement?.id !== "fund-reconciliation-result"));
    for (const control of [choice, submit]) { const box = await control.boundingBox(); assert.ok(box.height >= 44, JSON.stringify(box)); }
    await fits();

    // Held functions are text with a reason. The only button chooses a recorded check.
    assert.equal(await fund.locator("button").count(), 1);
    const held = fund.getByTestId("fund-unavailable-actions");
    await includes(held, ["Create draft report input", "Share or export", "Release distribution", "Unavailable."]);
    assert.equal(await held.locator("button, a, input, select").count(), 0);

    await choose("rates", "Annual rate against cash gain", true);
    await includes(fund.getByTestId("fund-facility"), ["10,000", "8,000", "10.00%", "45.87%", "−2,000"]);
    await includes(fund.getByTestId("fund-rate-rate-disagrees"), ["Does not agree: 917.43 is left over", "Unavailable"]);
    await includes(fund.getByTestId("fund-rate-rate-missing"), ["Unavailable: No rate was reported", "10,000"]);
    await includes(fund.getByTestId("fund-rate-two-possible-rates"), ["more than one rate"]);
    for (const id of ["rate-disagrees", "rate-missing", "two-possible-rates"]) assert.ok(!/\b0(\.00)?%/.test(await fund.getByTestId(`fund-rate-${id}`).locator("td").last().innerText()));
    if (width <= 390) await page.screenshot({ path: `${output}/rates-${width}.png`, fullPage: true });

    await choose("order", "Two ownership events on the same day");
    await includes(fund.getByTestId("fund-order-split-first"), ["Split, then transfer", "190", "10"]);
    await includes(fund.getByTestId("fund-order-transfer-first"), ["Transfer, then split", "180", "20"]);
    await includes(fund.getByTestId("fund-order-order-unknown"), ["Not recorded", "Withheld: depends on the order"]);

    await choose("conversion", "Converting a note into shares");
    await includes(fund.getByTestId("fund-conversion-two-wholes"), ["Refused whole: more than the note allows", "0 of 10,000"]);
    await includes(fund.getByTestId("fund-conversion-repeated-request"), ["Repeat of an earlier request: nothing changes", "10,000 of 10,000"]);
    await includes(fund.getByTestId("fund-conversion-fraction-not-agreed"), ["7 left open: no rule was agreed"]);

    await choose("installments", "Payouts made in installments");
    const fall = fund.getByTestId("fund-installments-rounding-fall");
    await includes(fall, ["4 5/7", "1 4/7", "−4/7", "−1", "Withheld: a displayed payout would fall"]);
    await includes(fund.getByTestId("fund-installment-withheld"), ["22 December 2026", "has not been decided"]);
    assert.ok(!(await fund.innerText()).includes("until #1242 is decided"));
    assert.equal(await fund.getByRole("link", { name: "The growth-equity reference", exact: true }).getAttribute("href"), "/evaluation/growth-equity-reference");
    const table = fall.getByRole("region");
    assert.equal(await table.locator("tbody tr").count(), await table.locator("tbody tr th[scope=row]").count());
    await table.focus();
    if (width <= 390) {
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(100);
      assert.ok(await table.evaluate((element) => element.scrollLeft > 0 || element.scrollWidth <= element.clientWidth));
      await page.screenshot({ path: `${output}/installments-${width}.png`, fullPage: true });
    }
    await fits();

    // The way back to the catalogue keeps the search the reader arrived with.
    const back = page.getByRole("link", { name: "Back to the catalogue", exact: true });
    assert.ok((await back.getAttribute("href")).includes("q=fund"));
    await page.goBack();
    await fund.getByRole("heading", { name: "Converting a note into shares", exact: true }).waitFor();

    // An address that names a check moves focus to it once the page is ready, but not away from a control the reader is on by then.
    if (width === 1440) for (const early of [false, true]) {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.route(/\/_next\/static\/.*\.js/, async (route) => { await held; await route.continue(); });
      await page.goto(`${base}${path}?fund=rates&q=fund`, { waitUntil: "commit" });
      await submit.waitFor();
      if (early) await submit.focus();
      release();
      await submit.evaluate(async (element) => { while (!Object.keys(element).some((key) => key.startsWith("__react"))) await new Promise(requestAnimationFrame); });
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent), early ? "Show this check" : "fund-reconciliation-result");
      await page.unrouteAll({ behavior: "wait" });
    }

    for (const query of ["fund=missing", "fund=value&fund=rates"]) {
      await page.goto(`${base}${path}?${query}`);
      await fund.getByRole("heading", { name: "Fund check unavailable", exact: true }).waitFor();
      assert.equal(await fund.locator("table").count(), 0);
      await includes(fund, ["No figures are shown."]);
      await fits();
    }

    // No other model page carries the fund section, and the reports page links to it.
    for (const slug of ["credit-oracle", "fund-cash-flow-modeler", "waterfall-distribution"]) {
      await page.goto(`${base}/models/${slug}`);
      await page.getByRole("heading", { level: 1 }).waitFor();
      assert.equal(await fund.count(), 0, slug);
    }
    await page.goto(`${base}/reports`);
    await page.getByRole("link", { name: "Inspect fund reconciliation checks · public synthetic reference, no fund report", exact: true }).click();
    await page.waitForURL((url) => url.pathname === path);
    await fund.waitFor();

    assert.deepEqual(errors, []);
    cases.push({ width, payoutLeadsAndBlockedHasNoMultiple: true, rateBesideGainNeverZero: true, orderWithheld: true, conversionOnce: true, installmentAdjustments: true,
      heldFunctionsAreText: true, keyboardSubmitFocus: true, catalogueReturnKept: true, unknownRepeatedUnavailable: true, absentOnOtherModels: true, noOverflow: true });
    await page.close();
  }
  writeFileSync(`${output}/browser.json`, JSON.stringify({ base, cases, nativeSelectPopup: "selectOption plus keyboard form submit tested; native popup and screen-reader behaviour unverified" }, null, 2) + "\n");
  console.log(JSON.stringify(cases, null, 2));
} finally {
  await browser.close();
}
