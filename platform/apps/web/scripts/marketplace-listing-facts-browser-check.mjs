// #106 listing facts before any licence action: the selected listing shows its limitations and links its
// evaluation record, or says none exists. Following the link by keyboard lands on that record on /evaluation,
// and Back restores the selection. The static example states no price. At 1440, 1024 and 390 px.
// Run against a production server (next build && next start). The records sit in a collapsed reference section on
// /evaluation that the browser opens on fragment navigation; in development React reports that opened <details> as a
// hydration attribute mismatch on any direct visit to /evaluation#pred, so console errors are only asserted here.
//   WEB_TEST_URL=http://127.0.0.1:3224 CHROMIUM_EXECUTABLE_PATH=... node scripts/marketplace-listing-facts-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3224";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 200)}`); });
    const writes = [];
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    const selected = page.getByRole("region", { name: "Selected descriptor" });
    const fact = async (term) => (await selected.locator("dt", { hasText: new RegExp(`^${term}$`) }).locator("xpath=following-sibling::dd[1]").textContent()).trim();
    async function press(locator) {
      await locator.focus();
      assert.ok(await locator.evaluate((el) => el === document.activeElement), `focusable at ${width}`);
      const before = page.url();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.href !== before);
    }

    // 1. Select MDL-0012 by keyboard: evaluation record and limitations come before the licence actions.
    await page.goto(base + "/marketplace");
    await page.getByRole("button", { name: /SME 12-month default classifier · MDL-0012 v0.5/ }).press("Enter");
    await selected.getByRole("heading", { name: "SME 12-month default classifier v0.5" }).waitFor();
    assert.equal(await fact("Evaluation record"), "EVAL-0440 · MDL-0012 v0.5 · static reference example on Evaluation");
    assert.match(await fact("Limitations"), /^Fixture split only; not a validated result\. EVAL-0440 describes v0\.5 only/);
    const order = await selected.evaluate((el) => {
      const limits = [...el.querySelectorAll("dt")].find((dt) => dt.textContent === "Limitations");
      const licence = el.querySelector("button, [role=group], form, fieldset");
      return limits && licence ? Boolean(limits.compareDocumentPosition(licence) & Node.DOCUMENT_POSITION_FOLLOWING) : null;
    });
    assert.equal(order, true, "limitations precede licence controls");

    // 2. Follow the record by keyboard to the matching section on /evaluation; Back restores the selection.
    await press(selected.getByRole("link", { name: "EVAL-0440 · MDL-0012 v0.5" }));
    // The address of the selection can still be changing when the link is pressed.
    await page.waitForURL(/\/evaluation#pred$/);
    const record = page.locator("#pred").getByRole("heading", { name: /^EVAL-0440 · MDL-0012 v0\.5/ });
    await record.waitFor();
    // The section opens and scrolls after the page is drawn. If either never happens, this wait fails.
    await page.waitForFunction(() => {
      const el = [...document.querySelectorAll("#pred h1, #pred h2, #pred h3, #pred h4, #pred h5, #pred h6")].find((item) => /^EVAL-0440 · MDL-0012 v0\.5/.test(item.textContent));
      const r = el?.getBoundingClientRect();
      return el?.closest("details")?.open && el.checkVisibility() && r.top >= 0 && r.top < window.innerHeight;
    });
    await page.goBack();
    await page.waitForURL(/\/marketplace/);
    await selected.getByRole("heading", { name: "SME 12-month default classifier v0.5" }).waitFor();

    // 3. MDL-0015 cites EVAL-0452 and its narrow-band limitation; MDL-0009 says no record exists.
    await page.getByRole("button", { name: /Conditional revenue path generator · MDL-0015/ }).press("Enter");
    await selected.getByRole("heading", { name: /Conditional revenue path generator/ }).waitFor();
    assert.equal(await fact("Evaluation record"), "EVAL-0452 · MDL-0015 v0.2 · static reference example on Evaluation");
    assert.match(await fact("Limitations"), /86\.4% coverage against a 90% target/);
    await page.getByRole("button", { name: /Atlas DCF valuation · MDL-0009/ }).press("Enter");
    await selected.getByRole("heading", { name: /Atlas DCF valuation/ }).waitFor();
    assert.equal(await fact("Evaluation record"), "No evaluation record exists for this listing.");
    assert.equal(await selected.getByRole("link", { name: /^EVAL-/ }).count(), 0);

    // 4. The static example states one price fact: no approved price, no amounts.
    const example = page.locator("details", { has: page.locator("summary", { hasText: "Original static M8 reference example" }) });
    await example.locator("summary").focus();
    await page.keyboard.press("Enter");
    const exampleText = await example.textContent();
    assert.doesNotMatch(exampleText, /\$\s?\d/);
    assert.match(exampleText, /Billing.*Unavailable; no approved price or term/);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    if (process.env.SCREENSHOT_DIR) {
      await page.getByRole("button", { name: /SME 12-month default classifier · MDL-0012 v0.5/ }).press("Enter");
      await selected.screenshot({ path: `${process.env.SCREENSHOT_DIR}/listing-facts-${width}.png` });
    }
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`marketplace listing facts check passed at ${checked.join(", ")}`);
} finally {
  await browser.close();
}
