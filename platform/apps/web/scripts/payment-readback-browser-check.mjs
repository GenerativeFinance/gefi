// #127: WEB_TEST_URL=http://127.0.0.1:3287 node scripts/payment-readback-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3287";
const path = "/models/cross-border-payment-router";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York" });
    const writes = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    await page.goto(origin + path, { waitUntil: "networkidle" });
    const readback = page.getByRole("region", { name: "Synthetic corridor readback" });
    const quote = readback.getByRole("region", { name: "Quoted fees and amount" });
    const estimate = readback.getByRole("region", { name: "Estimated arrival" });
    const settlement = readback.getByRole("region", { name: "Settled outcome" });
    assert.match(await quote.innerText(), /EUR 5.78 in quoted fees[\s\S]*USD 17.36 in quoted fees/);
    assert.match(await quote.innerText(), /EUR 1,855.91/);
    assert.match(await estimate.innerText(), /Point estimate[\s\S]*no arrival interval/);
    assert.match(await settlement.innerText(), /EUR 1,846.03[\s\S]*simulated settlement with 1 hidden deduction/);
    assert.match(await readback.innerText(), /payment-router-1\.0\.0[\s\S]*synthetic-payment-corridor-dgp-1\.0\.0[\s\S]*gfm14-payment-routing-v1/);
    for (const [region, iso] of [
      [quote, "2027-01-04T14:25:00Z"], [estimate, "2027-01-04T18:49:00Z"], [settlement, "2027-01-04T18:05:00Z"],
    ]) {
      assert.equal(await region.locator(`time[datetime="${iso}"]`).innerText(), iso.replace("T", " ").replace("Z", " UTC"));
    }
    const study = readback.getByRole("link", { name: "Read the pinned GF-M14 study and limitations" });
    assert.match(await study.getAttribute("href"), /6625746095e8f4ce96f0085d9c2d002ed41f4d4f\/platform\/evaluation\/GFM14-PAYMENT-ROUTING\.md$/);
    const absent = readback.getByRole("link", { name: "Missing observation" });
    await absent.press("Enter");
    await page.waitForURL(/settlement=absent#payment-readback-heading$/);
    const unchanged = async () => {
      await settlement.getByText(/No settlement observation is available/).waitFor();
      assert.equal(await settlement.locator("time").count(), 0);
      assert.doesNotMatch(await settlement.innerText(), /EUR 1,846.03|18:49/);
      assert.match(await estimate.innerText(), /18:49:00 UTC/);
      assert.match(await quote.innerText(), /EUR 1,855.91/);
      assert.match(await page.locator("body").innerText(), /Executable version unavailable/);
      const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(dimensions[0] <= dimensions[1] + 1, `Horizontal page overflow at ${width}px: ${dimensions}`);
    };
    await unchanged();
    await page.reload({ waitUntil: "networkidle" });
    await unchanged();
    await readback.getByRole("link", { name: "Observed simulation" }).press("Enter");
    await settlement.getByText("EUR 1,846.03").waitFor();
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    observations.push({ width, currencies: ["EUR", "USD"], timeZone: "UTC", estimate: "point estimate; interval unavailable",
      settlement: "synthetic observation, then no observation on navigation and reload", writes: writes.length });
    await page.close();
  }
  console.log(JSON.stringify({ observations }, null, 2));
} finally {
  await browser.close();
}
