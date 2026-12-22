import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:4897";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observations = [];

try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
    const heading = (name) => page.getByRole("heading", { name, exact: true });
    const link = (name) => page.getByRole("link", { name, exact: true });
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

    await page.goto(base + "/explore/models");
    const filters = page.getByRole("navigation", { name: "Availability" });
    const sample = filters.getByRole("link", { name: "Sample available 1", exact: true });
    await sample.press("Enter");
    await page.waitForURL("**/explore/models?availability=sample");
    await page.getByRole("status").filter({ hasText: /1 of 92 models match/ }).waitFor();
    assert.equal(await sample.getAttribute("aria-current"), "true");
    const cards = page.getByRole("region", { name: "Results" }).getByRole("article");
    assert.equal(await cards.count(), 1);
    await cards.first().getByRole("heading", { name: "Credit Oracle", exact: true }).waitFor();
    assert.equal(await noOverflow(), true);

    await link("See the sample").press("Enter");
    await page.waitForURL("**/explore/models/credit-oracle");
    await heading("Credit Oracle").waitFor();
    await page.getByText("A public Credit Oracle runner is unavailable.", { exact: false }).waitFor();
    await page.getByText("Reading the credit study requires no borrower inputs.", { exact: false }).waitFor();
    await page.getByText("No confirmed model price.", { exact: false }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Run · not available" }).isDisabled(), true);
    // G02-S17.sample: the one sample evaluation is linked from the labelled sections table, and nowhere else.
    assert.equal(await page.getByRole("link", { name: "Open the sample evaluation" }).count(), 1);
    const sections = page.getByRole("region", { name: "What exists for Credit Oracle" });
    assert.equal(await sections.getByRole("link", { name: "Open the sample evaluation", exact: true }).getAttribute("href"), "/evaluation#sample-evaluation");
    assert.equal(await page.getByRole("heading", { level: 1, name: "Credit Oracle" }).getAttribute("aria-describedby"), "kind");
    assert.equal(await page.locator("#kind").innerText(), "Demo fixture · synthetic sample");
    assert.equal(await page.getByText(/AUC|0\.781/).count(), 0);
    assert.equal(await noOverflow(), true);

    await link("Read the synthetic credit evaluation").press("Enter");
    await page.waitForURL("**/resources/methods/credit-oracle#study");
    await heading("How to evaluate a credit default model").waitFor();
    await heading("2. What the synthetic study found").waitFor();
    const study = page.getByRole("region", { name: "2. What the synthetic study found" });
    await study.getByText("inconclusive", { exact: true }).waitFor();
    const later = study.getByRole("row", { name: /Training lenders, later originations/ });
    await later.getByRole("cell", { name: "9.8%", exact: true }).waitFor();
    await later.getByRole("cell", { name: "13.8%", exact: true }).waitFor();
    assert.equal(await noOverflow(), true);
    await link("Check the model's availability").press("Enter");
    await page.waitForURL("**/explore/models/credit-oracle");

    await link("Read about model pricing").press("Enter");
    await page.waitForURL("**/pricing#usage");
    await heading("Model licences").waitFor();
    await page.getByText("No paid model licences are on sale today.", { exact: true }).waitFor();
    await page.goBack();
    await heading("Credit Oracle").waitFor();

    await page.getByRole("main").getByRole("link", { name: "Privacy overview", exact: true }).press("Enter");
    await page.waitForURL("**/privacy");
    await heading("What happens to your data").waitFor();
    await page.goBack();
    await heading("Credit Oracle").waitFor();

    await link("Run the separate runway calculator").press("Enter");
    await page.waitForURL("**/explore/models/cash-flow-runway#try");
    await heading("Cash-flow & runway").waitFor();
    await page.getByText("Runs in your browser", { exact: true }).waitFor();
    await page.getByLabel("Monthly revenue growth (%)", { exact: true }).fill("3");
    await page.getByRole("button", { name: "Calculate", exact: true }).press("Enter");
    await page.getByText("Calculated in this tab · not saved", { exact: true }).waitFor();
    await page.locator("#try").getByText("20 months", { exact: true }).waitFor();
    assert.equal(await noOverflow(), true);

    await page.goto(base + "/explore/models?availability=sample");
    await link("Clear filters").press("Enter");
    await page.getByRole("status").filter({ hasText: "92 of 92 models shown" }).waitFor();
    assert.equal(await cards.count(), 92);
    observations.push({ width, sampleResults: 1, totalResults: 92, evidence: "GF-M06 inconclusive",
      pricing: "unconfirmed", localRunwayMonths: 20 });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ observations, pageErrors: errors.length }));
} finally {
  await browser.close();
}
