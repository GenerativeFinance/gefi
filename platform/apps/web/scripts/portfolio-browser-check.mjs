// #107 PF-01 paper rebalance: success path, recovery paths, focus, table regions and 1440/1024/390 layouts.
// Run against `GEFI_MODE=demo next dev`: WEB_TEST_URL=http://127.0.0.1:3218 node scripts/portfolio-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-portfolio-107";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [], checks = [];
page.on("pageerror", error => errors.push(String(error)));
const ok = (name) => checks.push(name);
const active = () => page.evaluate(() => ({
  id: document.activeElement?.id, text: document.activeElement?.textContent?.slice(0, 80),
  outline: getComputedStyle(document.activeElement).outlineStyle,
}));
const noPageOverflow = async (width) => assert.ok(
  await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no page-level horizontal scroll at ${width}px`);
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/portfolio");
    const region = page.getByRole("region", { name: "Connected module demo" });
    const fee = region.getByLabel("Illustrative transaction-fee assumption (basis points)");
    const reserve = region.getByLabel("Cash to keep after the rebalance (USD)");
    const snapshot = region.getByLabel("Price and holdings snapshot");
    const previewButton = region.getByRole("button", { name: "Preview whole-share rebalance" });
    const keepButton = region.getByRole("button", { name: "Keep unsubmitted rebalance proposal" });
    const previewHeading = region.getByRole("heading", { name: /^Proposal PF01-[0-9A-F]{8} · before and after$/ });
    await region.getByText("Paper · simulated.").waitFor();
    await region.getByText("Nov 30, 2026 close. Frozen fixture prices, not live quotes.").waitFor();

    // Recovery 1: empty fee and 101 bps. Focus the fee, keep the typed text, explain the range, no stale proposal.
    for (const [raw, message] of [["", "Enter a fee assumption from 0 to 100 basis points."], ["101", "101 basis points is above the 100 basis-point maximum. Use 0 to 100."]]) {
      await fee.fill(raw);
      await previewButton.click();
      assert.equal((await active()).id, "pf-fee");
      assert.equal(await fee.inputValue(), raw);
      assert.equal(await fee.getAttribute("aria-invalid"), "true");
      assert.equal(await region.locator("#pf-fee-help").innerText(), message);
      assert.equal(await previewHeading.count(), 0);
      assert.equal(await keepButton.count(), 0);
    }
    ok(`${width}: empty and 101 bps fee focus the fee field, keep the typed value and block the proposal`);

    // Success: 10 bps proposal, before/after summary, per-holding table, reconciliation.
    await fee.fill("10");
    await previewButton.click();
    await previewHeading.waitFor();
    assert.match((await active()).text, /^Proposal PF01-/);
    const summary = region.getByRole("region", { name: "Before and after summary" });
    for (const [measure, before, after] of [["Cash", "12,750.00", "5,433.99"], ["Holdings value", "95,454.00", "102,755.90"],
      ["Total fees", "—", "14.11"], ["Portfolio value", "108,204.00", "108,189.89 (after fees)"]]) {
      const row = summary.getByRole("row", { name: new RegExp(`^${measure} [0-9—]`) });
      assert.deepEqual(await row.getByRole("cell").allInnerTexts(), [before, after], measure);
    }
    const reconciliation = await region.getByRole("note", { name: "Reconciliation" }).innerText();
    assert.match(reconciliation, /^Reconciles: ending cash 5,433\.9945 \+ holdings 102,755\.9000 \+ fees 14\.1055 = 108,204\.0000; starting value 108,204\.0000; difference 0\.0000 USD/);
    const holdings = region.getByRole("region", { name: "Holdings before and after whole-share rounding" });
    assert.equal(await holdings.getAttribute("tabindex"), "0");
    const expected = { VTI: ["90", "+2.387", "+2", "92"], MSFT: ["40", "−2.263", "−2", "38"], AAPL: ["70", "+0.141", "0", "70"],
      NVDA: ["95", "−18.368", "−18", "77"], BND: ["160", "+136.044", "+136", "296"], GOOGL: ["60", "+1.305", "+1", "61"] };
    for (const [symbol, [before, exact, change, after]] of Object.entries(expected)) {
      const cells = await holdings.getByRole("row", { name: new RegExp(`^${symbol} `) }).getByRole("cell").allInnerTexts();
      assert.deepEqual(cells.slice(1, 5), [before, exact, change, after], symbol);
    }
    assert.equal(await holdings.getByRole("columnheader").count(), 11);
    // Keyboard: Tab from the focused proposal heading reaches the labelled table regions in order.
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Before and after summary");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Holdings before and after whole-share rounding");
    assert.notEqual((await active()).outline, "none", "visible focus on the table region");
    assert.equal(await holdings.getByRole("row", { name: /^BND / }).getByRole("cell").nth(8).innerText(), "0.00 pp");
    if (width === 390) {
      assert.equal(await page.getByRole("link", { name: "Review rebalance" }).last().getAttribute("href"), "#pf-rebalance");
      assert.equal(await holdings.locator("tbody th[scope=row]").first().evaluate(el => getComputedStyle(el).position), "sticky");
      await holdings.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      const [cellBox, headBox] = await Promise.all([holdings.getByRole("row", { name: /^BND / }).locator("td").last().boundingBox(),
        holdings.getByRole("row", { name: /^BND / }).locator("th").boundingBox()]);
      assert.ok(headBox.x >= 0 && headBox.x < 40 && cellBox.x + cellBox.width <= width, "holding name stays beside its last value");
      await page.screenshot({ path: `${output}/390-holdings-scrolled.png`, fullPage: false, clip: await holdings.boundingBox() });
      await holdings.evaluate(el => { el.scrollLeft = 0; });
      ok("390: holding column is sticky; BND stays paired with its fee when the table is scrolled to the end");
    }
    await noPageOverflow(width);
    await page.screenshot({ path: `${output}/${width}-proposal.png`, fullPage: true });
    ok(`${width}: 10 bps proposal shows before/after cash, holdings, fees, drift, currency, price date and an exact reconciliation`);

    // Existing invalidation: changing the fee discards the preview and review actions.
    await fee.fill("11");
    assert.equal(await previewHeading.count(), 0);
    assert.equal(await keepButton.count(), 0);
    await region.getByRole("status").filter({ hasText: "Inputs changed, so the earlier proposal and its review were discarded." }).waitFor();
    ok(`${width}: changing the fee discards the earlier proposal`);

    // Recovery 2: insufficient cash names the cash field, keeps the fee and the typed reserve.
    await fee.fill("10");
    await reserve.fill("6000");
    await previewButton.click();
    assert.equal((await active()).id, "pf-reserve");
    assert.equal(await reserve.getAttribute("aria-invalid"), "true");
    assert.match(await region.locator("#pf-reserve-help").innerText(), /^Ending cash would be USD 5,433\.99, below the USD 6,000\.00 you asked to keep\. Buys 10,703\.70 − sells 3,401\.80 \+ fees 14\.11 would leave too little/);
    assert.equal(await fee.inputValue(), "10");
    assert.equal(await reserve.inputValue(), "6000");
    if (width === 1440) await page.screenshot({ path: `${output}/1440-insufficient-cash.png`, fullPage: true });
    ok(`${width}: insufficient cash focuses the cash field, states the shortfall and keeps both inputs`);

    // Recovery 2b (#1535): a decimal comma is refused as typed, not read as a larger amount or reported as a shortfall.
    const reserveReading = region.locator("#pf-reserve-reading");
    await reserve.fill("10,50");
    assert.equal(await reserveReading.count(), 0);
    await previewButton.click();
    assert.equal((await active()).id, "pf-reserve");
    assert.equal(await reserve.inputValue(), "10,50");
    assert.equal(await reserve.getAttribute("aria-invalid"), "true");
    const refused = await region.locator("#pf-reserve-help").innerText();
    assert.match(refused, /Use a period for decimals, and commas only to group digits in threes\.$/);
    assert.ok(!refused.includes("would leave too little"), refused);
    assert.equal(await previewHeading.count(), 0);
    await reserve.fill("1,050");
    assert.equal(await reserveReading.innerText(), "Read as USD 1,050.00");
    assert.equal(await reserve.getAttribute("aria-describedby"), "pf-reserve-help pf-reserve-reading");
    await noPageOverflow(width);
    ok(`${width}: a decimal comma in cash to keep is refused with its text kept; a grouped amount shows its reading`);

    // Recovery 3 and 4: unavailable price and unsupported asset name the holding; inputs are retained.
    await reserve.fill("0");
    for (const [condition, symbol, status] of [["price_unavailable", "NVDA", "Blocks: price unavailable"], ["unsupported_asset", "BTC", "Blocks: unsupported asset"]]) {
      await snapshot.selectOption(condition);
      await previewButton.click();
      const heading = region.getByRole("heading", { name: `Proposal blocked by ${symbol}` });
      await heading.waitFor();
      assert.equal((await active()).text, `Proposal blocked by ${symbol}`);
      const blockedTable = region.getByRole("region", { name: "Holdings in this snapshot" });
      assert.equal(await blockedTable.getByRole("row", { name: new RegExp(`^${symbol} `) }).getByRole("cell").last().innerText(), status);
      assert.equal(await fee.inputValue(), "10");
      assert.equal(await snapshot.inputValue(), condition);
      assert.equal(await keepButton.count(), 0);
      if (width === 1440) await page.screenshot({ path: `${output}/1440-${condition.replace("_", "-")}.png`, fullPage: true });
    }
    ok(`${width}: unavailable NVDA price and unsupported BTC position each name the blocking holding and keep the inputs`);

    // Success continued, by keyboard: proposal → keep draft → review → simulated receipt.
    await snapshot.selectOption("complete");
    await previewButton.focus();
    await page.keyboard.press("Enter");
    await previewHeading.waitFor();
    await keepButton.focus();
    await page.keyboard.press("Enter");
    await region.getByRole("status").filter({ hasText: /Unsubmitted draft kept in browser memory|already retains this exact/ }).waitFor();
    assert.ok(await region.getByRole("button", { name: "Live orders · unavailable" }).isDisabled());
    await region.getByRole("button", { name: "Review simulated orders" }).focus();
    await page.keyboard.press("Enter");
    const review = region.getByRole("heading", { name: /^Review simulated orders · PF01-/ });
    await review.waitFor();
    assert.match((await active()).text, /^Review simulated orders/);
    const orders = region.getByRole("region", { name: "Simulated orders to submit" });
    assert.deepEqual((await orders.locator("tbody tr").allInnerTexts()).map(t => t.split("\t").slice(0, 3).join(" ")),
      ["MSFT Sell 2", "NVDA Sell 18", "VTI Buy 2", "BND Buy 136", "GOOGL Buy 1"]);
    if (width === 1440 || width === 390) await page.screenshot({ path: `${output}/${width}-review.png`, fullPage: true });
    await region.getByRole("button", { name: "Submit simulated orders" }).focus();
    await page.keyboard.press("Enter");
    const receipt = region.getByRole("heading", { name: /^Simulated order receipt SIM-PF01-[0-9A-F]{8}$/ });
    await receipt.waitFor();
    assert.match((await active()).text, /^Simulated order receipt SIM-PF01-/);
    await region.getByText("SIMULATED · not a real order.").waitFor();
    const outcomes = region.getByRole("region", { name: "Simulated order outcomes" });
    assert.equal(await outcomes.getByRole("cell", { name: "Simulated fill" }).count(), 5);
    await region.getByText("Not calculated. Simulated fills change cash and positions; they are not investment profit or loss.").waitFor();
    await noPageOverflow(width);
    await page.screenshot({ path: `${output}/${width}-receipt.png`, fullPage: true });
    ok(`${width}: keyboard-only review and submission produce a labelled simulated receipt with 5 simulated fills`);
    // Retained draft carries the proposal id and its fee.
    const draft = region.locator("details").filter({ has: page.locator("summary").filter({ hasText: "rebalance · PF-01@2026-11-30" }) });
    await draft.locator("summary").click();
    await draft.getByText("Unsubmitted paper proposal; no orders or fills").waitFor();
    await draft.getByText("sell 2 MSFT; sell 18 NVDA; buy 2 VTI; buy 136 BND; buy 1 GOOGL").waitFor();
    await region.getByRole("button", { name: "Start another proposal" }).click();
    assert.equal((await active()).id, "pf-fee");
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/checks.json`, JSON.stringify({ base, checks }, null, 2) + "\n");
  console.log(checks.map(c => `ok - ${c}`).join("\n"));
} finally {
  await browser.close();
}
