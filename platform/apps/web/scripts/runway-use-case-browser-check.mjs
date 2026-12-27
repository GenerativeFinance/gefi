// Run against the production Next build with WEB_TEST_URL set to its origin.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observations = [];

try {
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", error => errors.push(`${width}: ${error.message}`));
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal((await page.goto(base + "/use-cases")).status(), 200);
    await page.getByRole("link", { name: /Forecast cash runway/ }).press("Enter");
    await page.waitForURL(base + "/use-cases/forecast-cash-runway");
    const sample = page.getByRole("region", { name: "Atlas Runway Plan" });
    await sample.waitFor();
    const narrative = (await sample.innerText()).replace(/\s+/g, " ");
    assert.match(narrative, /Fictional sample · Cash-flow & runway v1\.3 USD · Jan 2027 to Dec 2028/);
    assert.match(narrative, /Monthly revenue growth falls from 6% to 2%\. The other five inputs stay fixed\./);
    assert.match(narrative, /Closing cash in Dec 2028 goes from \$1,196,313 to −\$1,446,713\. Runway goes from 24\+ mo to 19 mo\./);
    assert.deepEqual(await sample.locator("strong.num").evaluateAll(amounts =>
      amounts.map(amount => amount.getClientRects().length)), [1, 1]);
    assert.ok(await overflow() <= 0, `use case at ${width}px`);
    if (output) await sample.screenshot({ path: join(output, `runway-use-case-${width}.png`) });

    await sample.getByRole("link", { name: "Inspect the sample checks" }).press("Enter");
    await page.waitForURL(base + "/explore/models/cash-flow-runway#checks");
    await page.waitForFunction(() => document.activeElement?.id === "checks");
    const checks = page.getByTestId("example-checks");
    assert.equal(await checks.locator("[data-check]").count(), 6);
    assert.match(await checks.innerText(), /6\/6 passed on the three Atlas sample runs/);
    await page.getByText("Advanced details", { exact: true }).press("Enter");
    assert.ok(await page.getByText("MDL-0007 v1.3", { exact: true }).isVisible());
    assert.ok(await page.getByText("RUN-2291 · RUN-2292 · DEMO-UPSIDE-08", { exact: true }).isVisible());

    await page.locator("#table > summary").press("Enter");
    assert.equal(await page.locator("#table tbody tr").count(), 24, "the table holds the 24 months its label promises");
    const closing = page.locator("#table").getByRole("row", { name: /^Dec 2028/ });
    const values = await closing.getByRole("cell").allInnerTexts();
    assert.deepEqual(values.slice(0, 2), ["1,196,313", "−1,446,713"]);
    assert.ok(await overflow() <= 0, `evidence at ${width}px`);
    observations.push({ width, height, version: "1.3", evidence: "#checks", closingUsd: values.slice(0, 2), pageOverflow: 0 });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(observations));
} finally {
  await browser.close();
}
