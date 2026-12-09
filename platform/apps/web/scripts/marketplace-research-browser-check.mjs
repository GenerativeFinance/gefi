// #106 display-only acceptance against the canonical production-built demo.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
const errors = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", error => errors.push(error.message));
    const selected = page.getByRole("region", { name: "Selected descriptor" });
    const checkWidth = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    await page.goto(base + "/marketplace");
    await page.getByRole("button", { name: /SME 12-month default classifier · MDL-0012 v0.5/ }).press("Enter");
    await selected.getByText(/Demo evaluation record EVAL-0440/).waitFor();
    await selected.getByText("Research runtime unavailable", { exact: true }).waitFor();
    assert.equal(await selected.getByRole("link", { name: "Try sample in Model Builder" }).count(), 0);
    await selected.getByRole("link", { name: "Read registry record" }).press("Enter");
    await page.waitForURL(base + "/models?source=demo&q=MDL-0012");
    const registry = page.getByRole("region", { name: "Model registry records" });
    const row = registry.getByRole("row", { name: /SME 12-month default classifier/ });
    await row.getByText("v0.5", { exact: true }).waitFor();
    await row.getByText("Research runtime unavailable", { exact: true }).waitFor();
    // Inspect the same model and keep its fixture project context.
    await row.getByRole("link", { name: /Open model|Inspect model availability/ }).press("Enter");
    await page.waitForURL(base + "/models/builder?model=MDL-0012&source=demo");
    await page.getByRole("link", { name: /Browse demo project context:.*SME Credit Pilot/ }).waitFor();
    await page.getByRole("main").getByText("Research runtime unavailable", { exact: true }).waitFor();
    await page.getByRole("main").getByText(/MDL-0012 v0.5: Evaluation fixture EVAL-0440/).waitFor();
    assert.equal(await page.getByRole("button", { name: /calculate|run calculation/i }).count(), 0);
    await page.reload();
    await page.getByRole("main").getByText("Research runtime unavailable", { exact: true }).waitFor();
    await checkWidth();

    await page.goto(base + "/marketplace");
    await page.getByRole("button", { name: /Atlas cash-flow & runway · MDL-0007 v1.3/ }).press("Enter");
    await selected.getByText("Local research sample available", { exact: true }).waitFor();
    await selected.getByRole("link", { name: "Try sample in Model Builder" }).press("Enter");
    await page.waitForURL(base + "/models/builder?model=MDL-0007");
    await page.getByRole("main").getByText("Local research sample available", { exact: true }).waitFor();
    await page.getByRole("heading", { name: "Atlas cash-flow & runway", exact: true }).waitFor();
    await page.getByText(/Local financial demo.*MDL-0007 v1.3/).waitFor();
    await checkWidth();
    results.push({ width, unavailable: "MDL-0012 v0.5", eligibleLocalSample: "MDL-0007 v1.3" });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ results, pageErrors: errors.length }));
} finally {
  await browser.close();
}
