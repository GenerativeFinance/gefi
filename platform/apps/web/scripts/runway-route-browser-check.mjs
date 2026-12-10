// Run against the production Next build with WEB_TEST_URL set to its origin.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const model = "/explore/models/cash-flow-runway";
const legacy = "/explore/models/startup-runway-tracker";
const query = "?ref=legacy&from=resource";
const useCase = "/use-cases/forecast-cash-runway";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observed = [];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", error => errors.push(`${width}: ${error}`));

    const catalogue = await page.goto(base + "/explore/models?job=forecast-cash");
    assert.equal(catalogue.status(), 200);
    const cashFilter = page.getByRole("navigation", { name: "Financial job" }).getByRole("link", { name: "Forecast cash", exact: true });
    assert.equal(await cashFilter.getAttribute("aria-current"), "true");
    const detail = page.locator(`main a[href="${model}"]`).filter({ hasText: "Cash-flow & runway" });
    assert.equal(await detail.count(), 1);

    const redirect = await page.request.get(base + legacy + query, { maxRedirects: 0 });
    assert.equal(redirect.status(), 308);
    const location = new URL(redirect.headers().location, base);
    assert.equal(location.pathname + location.search, model + query);
    const canonical = await page.goto(base + legacy + query + "#try");
    assert.equal(canonical.status(), 200);
    assert.equal(page.url(), base + model + query + "#try");
    await page.getByRole("heading", { level: 1, name: "Cash-flow & runway" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "try");

    const useCasePage = await page.goto(base + useCase);
    assert.equal(useCasePage.status(), 200);
    await page.getByRole("main").getByRole("link", { name: "Try the runway example" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(base + model + "#try");
    await page.waitForFunction(() => document.activeElement?.id === "try" && document.activeElement.matches(":focus-visible"));
    await page.keyboard.press("Tab");
    const nextFocus = await page.evaluate(() => document.activeElement?.id);
    assert.equal(nextFocus, "try-A-01");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `${width}px: ${overflow}px horizontal overflow`);
    observed.push({ width, status: redirect.status(), from: legacy + query + "#try", to: model + query + "#try",
      useCase, targetFocus: "try", nextFocus, overflow });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(observed));
} finally {
  await browser.close();
}
