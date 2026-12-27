// G03-S07, S08 and S09 sharing methods (#100, #85, #101). Needs a running app in demo mode, for example:
//   GEFI_MODE=demo next build && next start -p 3518
//   WEB_TEST_URL=http://127.0.0.1:3518 CHROMIUM_EXECUTABLE_PATH=... node scripts/data-sharing-browser-check.mjs
// Checks at 1440, 390 and 320 px: five method cards with the eight facts, FZKML only on the optional proof card, no
// Choose control outside the eligible state, focus on Back and after Choose, the requirement table with an unknown
// capability, the aggregate totals and the withheld month (never 0), the chart toggle, no horizontal page scroll,
// and no write or API request.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3518";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const FACTS = ["Recipients", "Purpose", "Fields / derived outputs", "Location", "Retention / expiry", "Revocation", "Receipt", "Actual availability"];
const checked = [];

async function noSidewaysScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: page scrolls sideways by ${overflow}px`);
}

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    const outbound = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.pathname.startsWith("/api/")) outbound.push(`${request.method()} ${url.pathname}`);
    });

    // G03-S07 · eligible
    await page.goto(`${base}/data/sharing?dataset=DS-0131%401`);
    await page.getByRole("heading", { level: 1, name: "Choose how this dataset may be shared" }).waitFor();
    await page.getByRole("status").filter({ hasText: "Two of five methods are permitted by the recorded terms" }).waitFor();
    const cards = page.locator("article");
    assert.equal(await cards.count(), 5, `${width}: five method cards`);
    for (let i = 0; i < 5; i++) {
      const labels = await cards.nth(i).locator("dt").allInnerTexts();
      for (const fact of FACTS) assert.ok(labels.includes(fact), `${width}: card ${i + 1} states ${fact}`);
    }
    const fzkml = cards.filter({ hasText: "FZKML" });
    assert.equal(await fzkml.count(), 1, "FZKML appears on one card only");
    assert.equal(await cards.nth(4).getByRole("heading", { level: 3 }).innerText(), "Proof-based sharing (FZKML)");
    await cards.nth(4).getByText("Optional · not integrated", { exact: true }).waitFor();
    assert.equal(await page.getByText("FZKML").count(), 1, "FZKML is not named elsewhere on the page");
    const kpis = await page.locator(".kpi .kv").allInnerTexts();
    assert.deepEqual(kpis.slice(0, 2), ["2 of 5", "0 of 5 · the grant service is not connected"]);
    assert.equal(await page.getByRole("link", { name: "Choose direct read", exact: true }).count(), 1);
    assert.equal(await page.getByRole("link", { name: "Preview the aggregate output", exact: true }).count(), 1);
    for (let i = 2; i < 5; i++) assert.equal(await cards.nth(i).getByRole("link").count(), 0, `card ${i + 1} has no control`);
    if (width === 320) {
      const box = await page.getByRole("link", { name: "Choose direct read" }).boundingBox();
      assert.ok(box.height >= 44, "card button is 44 px tall at 320");
    }
    await noSidewaysScroll(page, `${width} /data/sharing eligible`);

    // State switch: pressed button and polite announcement; norights has no Choose control.
    const states = page.getByRole("navigation", { name: "Example states" });
    await states.getByRole("button", { name: "Rights unknown" }).click();
    await page.getByRole("status").filter({ hasText: "SNP-0029 Bank statement cannot be shared by any method" }).waitFor();
    assert.equal(await states.getByRole("button", { name: "Rights unknown" }).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("article").getByRole("link").count(), 0, "norights: no Choose control");
    assert.equal(await page.locator("article").filter({ hasText: "No terms recorded" }).count(), 5);
    await page.goto(`${base}/data/sharing?dataset=DS-0129%401`);
    await page.getByRole("status").filter({ hasText: "cannot be shared by any method" }).waitFor();
    assert.equal(await page.locator("article").getByRole("link").count(), 0, "DS-0129: no Choose control");
    for (const key of ["revoked", "superseded", "offline"]) {
      await page.goto(`${base}/data/sharing?dataset=DS-0131%401&state=${key}`);
      await page.locator("article").first().waitFor();
      assert.equal(await page.locator("article").getByRole("link").count(), 0, `${key}: no Choose control`);
      await noSidewaysScroll(page, `${width} /data/sharing ${key}`);
    }
    await page.goto(`${base}/data/sharing?dataset=DS-9999%401`);
    await page.getByRole("heading", { name: "Dataset version not found" }).waitFor();

    // Back to the method cards returns focus to the card button; Choose moves focus to the next h1.
    await page.goto(`${base}/data/sharing?dataset=DS-0131%401#choose-aggregate`);
    await page.locator("#choose-aggregate").waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "choose-aggregate");
    await page.getByRole("link", { name: "Preview the aggregate output" }).click();
    await page.getByRole("heading", { level: 1, name: "What the recipient would receive" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "h-aggregate-preview");

    // G03-S09 · preview totals
    await page.goto(`${base}/data/sharing/aggregate-preview?dataset=DS-0131%401`);
    await page.getByRole("heading", { level: 1, name: "What the recipient would receive" }).waitFor();
    const tiles = await page.locator(".kpi .kv").allInnerTexts();
    assert.deepEqual(tiles, ["990,900 USD", "1,284", "6 of 6", "0"]);
    const output = page.getByRole("region", { name: "Exact output the recipient would receive" });
    await output.getByRole("rowheader", { name: "Total" }).waitFor();
    assert.equal(await output.getByRole("row").count(), 8, "header, six months and total");
    const toggle = page.getByRole("button", { name: "Exact values table" });
    const startsAsTable = width < 360;
    // On a narrow phone the page changes from the chart to the table once it is ready.
    const pressed = async (value) => page.waitForFunction(([el, want]) => el.getAttribute("aria-pressed") === want, [await toggle.elementHandle(), String(value)]);
    await toggle.evaluate(async (el) => { while (!Object.keys(el).some((key) => key.startsWith("__react"))) await new Promise(requestAnimationFrame); });
    await pressed(startsAsTable);
    assert.equal(await page.getByRole("img", { name: /Billed revenue of issued invoices in USD/ }).count(), startsAsTable ? 0 : 1);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await pressed(!startsAsTable);
    assert.equal(await toggle.evaluate((el) => el === document.activeElement), true, "focus stays on the toggle");
    await noSidewaysScroll(page, `${width} aggregate preview`);

    // Withheld month: never 0, left out of the total.
    await page.goto(`${base}/data/sharing/aggregate-preview?dataset=DS-0131%401&state=withheld`);
    await page.getByRole("status").filter({ hasText: "A month with fewer than 10 invoices is withheld" }).waitFor();
    assert.deepEqual(await page.locator(".kpi .kv").allInnerTexts(), ["839,700 USD", "1,086", "5 of 6", "1 · Dec 2026"]);
    const dec = page.getByRole("region", { name: "Exact output the recipient would receive" }).getByRole("row").filter({ hasText: "Dec 2026" });
    const decCells = await dec.locator("td").allInnerTexts();
    assert.deepEqual(decCells, ["Withheld", "Fewer than 10", "Withheld · fewer than 10 invoices"]);
    for (const cell of decCells) assert.doesNotMatch(cell, /^0$/);
    await page.getByRole("region", { name: "Exact output the recipient would receive" }).getByText("5 of 6 months").waitFor();
    await noSidewaysScroll(page, `${width} aggregate withheld`);
    for (const key of ["empty", "unavailable", "stale"]) {
      await page.goto(`${base}/data/sharing/aggregate-preview?dataset=DS-0131%401&state=${key}`);
      await page.getByRole("status").first().waitFor();
      assert.equal(await page.getByRole("region", { name: "Exact output the recipient would receive" }).count(), 0, `${key}: no table`);
      assert.equal(await page.getByRole("img", { name: /Billed revenue/ }).count(), 0, `${key}: no chart`);
      if (key !== "empty") for (const v of await page.locator(".kpi .kv").allInnerTexts()) assert.doesNotMatch(v, /^0/, `${key}: no 0`);
    }

    // G03-S08 · requirement rows
    await page.goto(`${base}/data/sharing/methods?state=unknown`);
    await page.getByRole("heading", { level: 1, name: "What each sharing method needs" }).waitFor();
    const matrix = page.getByRole("region", { name: "Method requirements" });
    const today = await matrix.locator("tbody tr").evaluateAll((rows) => rows.map((r) => r.querySelectorAll("td")[2].textContent));
    assert.deepEqual(today, ["Unknown", "Unknown", "Not permitted by the terms", "Unknown", "Unknown"]);
    await page.getByRole("navigation", { name: "Example states" }).getByRole("button", { name: "All five" }).click();
    await matrix.getByRole("button", { name: "Why export is not permitted" }).click();
    await page.waitForFunction(() => document.activeElement?.id === "h-methods-state");
    assert.equal((await page.locator("#h-methods-state").innerText()).trim(), "Time-limited export: the recorded terms do not permit it");
    await noSidewaysScroll(page, `${width} methods`);

    assert.deepEqual(errors, [], `${width}: page errors`);
    assert.deepEqual(outbound, [], `${width}: no write or API request`);
    checked.push(width);
    await context.close();
  }
  console.log(`data sharing browser check passed at ${checked.join(", ")} px`);
} finally {
  await browser.close();
}
