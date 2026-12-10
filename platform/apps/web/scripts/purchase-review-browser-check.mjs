import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

try {
  for (const width of [1440, 768, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/models/purchase-price-allocation");
    await page.getByRole("link", { name: "Review recorded purchase price allocation" }).click();
    await page.getByRole("heading", { name: "Authorized execution unavailable" }).waitFor();
    const evidence = page.getByRole("region", { name: "Purchase allocation case" });
    await evidence.getByRole("heading", { name: "reference opening fees and amortization" }).waitFor();
    const journal = evidence.locator("summary").filter({ hasText: "opening purchase adjustment" });
    await journal.focus();
    await page.keyboard.press("Enter");
    const lines = evidence.getByRole("region", { name: "opening purchase adjustment journal lines" });
    await lines.getByRole("row", { name: /deferred_tax_liability/ }).waitFor();
    assert.match(await journal.textContent(), /Proposed/);
    assert.equal(await evidence.getByText("1.80 USD (180 minor units)", { exact: true }).count(), 2);
    await evidence.getByText("Debit and credit totals reconcile", { exact: false }).first().waitFor();
    await page.getByRole("link", { name: "Allocation", exact: true }).click();
    const selector = evidence.getByLabel("Reference case");
    await selector.selectOption("bargain-review");
    await selector.focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Read case");
    await page.keyboard.press("Enter");
    await evidence.getByRole("heading", { name: "Bargain review required" }).waitFor();
    await evidence.getByText("−0.70 USD (-70 minor units)", { exact: true }).waitFor();
    assert.match(await evidence.innerText(), /Goodwill\s+0\.00 USD/);
    await selector.selectOption("unresolved-fair-value");
    await evidence.getByRole("button", { name: "Read case" }).click();
    await evidence.getByRole("heading", { name: "Unresolved fair-value inputs" }).waitFor();
    assert.match(await evidence.innerText(), /Goodwill\s+Unavailable/);
    assert.match(await evidence.innerText(), /Measurement to residual\s+Unavailable/);
    await page.getByRole("link", { name: "Book-to-fair-value step-up" }).click();
    await selector.selectOption("book-above-fair-value");
    await evidence.getByRole("button", { name: "Read case" }).click();
    const stepup = evidence.getByRole("region", { name: "Incremental amortization by period" });
    await stepup.getByText("−0.07 USD (-7 minor units)", { exact: true }).first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `layout overflow at ${width}px`);
    assert.deepEqual(errors, []);
    console.log(`PPA review at ${width}px passed`);
    await page.close();
  }
} finally {
  await browser.close();
}
