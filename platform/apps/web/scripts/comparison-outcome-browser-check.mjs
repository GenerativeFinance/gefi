// #99: Scenario Studio states each compared run's outcome (USD, Jan 2027–Dec 2028) and when cash first goes below
// zero before the delta, swaps roles with the facts intact, and refuses to present a run compared with itself.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/comparison-outcome-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-comparison-outcome";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const route = (run, compare) => `${base}/scenarios?model=MDL-0007&source=demo&run=${run}&compare=${compare}`;

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(route("RUN-2291", "RUN-2292"), { waitUntil: "networkidle" });
    const outcome = page.getByTestId("comparison-outcome");
    await outcome.getByRole("heading", { name: "Outcome of each run · USD · Jan 2027–Dec 2028" }).waitFor();
    assert.match(await outcome.getByTestId("outcome-base").innerText(), /Base\s+RUN-2291 · Baseline\s+1,196,313\s+24\+\s+None through Dec 2028/);
    assert.match(await outcome.getByTestId("outcome-comparison").innerText(), /Comparison\s+RUN-2292 · Downside \(user-defined\)\s+−1,446,713\s+19\s+Aug 2028/);
    assert.equal(
      await page.getByTestId("comparison-shortfall").innerText(),
      "Cash first goes below zero in Aug 2028 under RUN-2292 (comparison) only; RUN-2291 stays at or above zero through Dec 2028. The only inputs that differ: A-03 Revenue growth.",
    );
    // The outcome comes before the signed delta sentence.
    const order = await page.evaluate(() => {
      const a = document.querySelector('[data-testid="comparison-outcome"]');
      const b = document.querySelector('[data-testid="comparison-delta"]');
      return !!(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    assert.ok(order, "outcome precedes the delta");
    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    await outcome.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/outcome-${width}.png`, fullPage: false });

    // Swap: roles exchange, the shortfall now belongs to the base, and the facts are unchanged.
    await page.getByRole("button", { name: "Swap base and comparison" }).click();
    await page.waitForURL(/run=RUN-2292&compare=RUN-2291/);
    await page.getByTestId("comparison-shortfall").filter({ hasText: "under RUN-2292 (base) only" }).waitFor();
    assert.match(await outcome.getByTestId("outcome-base").innerText(), /RUN-2292[\s\S]*Aug 2028/);

    // Failure/recovery: the same run on both sides is stated, and choosing another run restores the comparison.
    await page.goto(route("RUN-2291", "RUN-2291"), { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Same run selected twice" }).waitFor();
    assert.equal(await page.getByTestId("comparison-outcome").count(), 0);
    await page.getByLabel("Compare with").selectOption("RUN-2292");
    await page.waitForURL(/run=RUN-2291&compare=RUN-2292/);
    await page.getByTestId("comparison-outcome").waitFor();
    await page.close();
    console.log(`comparison outcome verified at ${width}px`);
  }

  // Keyboard: the outcome table is a named, focusable region with a visible focus outline.
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  await page.goto(route("RUN-2291", "RUN-2292"), { waitUntil: "networkidle" });
  const region = page.getByRole("region", { name: "Outcome of each run · USD · Jan 2027–Dec 2028" });
  await region.focus();
  assert.ok(await region.evaluate((el) => el === document.activeElement && getComputedStyle(el).outlineStyle !== "none"));
  console.log("outcome table region focusable with visible outline at 320px");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
