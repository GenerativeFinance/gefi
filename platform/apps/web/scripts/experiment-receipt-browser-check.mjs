import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const fixtures = JSON.parse(
  readFileSync(
    new URL("fixtures/experiment-receipt-comparison.json", import.meta.url),
    "utf8",
  ),
);
const evaluation = JSON.parse(readFileSync(new URL("../src/lib/m8/evaluation-evidence.json", import.meta.url), "utf8"));
const metricCases = [
  ["GF-M50-SC", "stress-exercised", "94.6% of deals · n=240"],
  ["GF-M50-SC", "completeness", "0 model and stress calls · n=720"],
  ["GF-M49-FA", "memory", "379,404,288 bytes · population not supplied"],
];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const apiRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/control"))
        apiRequests.push(request.url());
    });
    await page.goto(base + "/evidence");
    await page
      .getByRole("link", { name: "Inspect experiment evidence" })
      .click();
    const example = page.getByRole("button", {
      name: "Open the shared synthetic example",
    });
    const inspect = page.getByRole("button", { name: "Inspect evidence" });
    const baseline = page.getByRole("region", {
      name: "Baseline receipt",
      exact: true,
    });
    const comparison = page.getByRole("region", {
      name: "Comparison receipt",
      exact: true,
    });
    const metrics = page.getByRole("region", {
      name: "Comparable recorded metrics",
    });
    await inspect.focus();
    await page.keyboard.press("Tab");
    assert.ok(
      await example.evaluate((element) => document.activeElement === element),
    );
    await page.keyboard.press("Enter");
    await baseline
      .getByRole("heading", { name: "Baseline receipt · not run" })
      .waitFor();
    await baseline
      .getByText("No execution measurements are recorded.")
      .waitFor();
    async function setBundle(label, record) {
      await page.getByLabel(label, { exact: true }).setInputFiles({
        name: "receipt.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(record)),
      });
    }
    const selection = "Comparison evidence bundle (optional)";
    await setBundle("Baseline evidence bundle", fixtures.baseline);
    assert.equal(await baseline.count(), 0);
    await setBundle(selection, fixtures.comparison);
    await inspect.click();
    await baseline
      .getByRole("heading", { name: "Baseline receipt · passed" })
      .waitFor();
    await comparison
      .getByRole("heading", { name: "Comparison receipt · failed" })
      .waitFor();
    const comparisonPanel = page.getByRole("region", { name: "Experiment comparison", exact: true });
    await comparisonPanel.getByText(/benchmark baseline and evaluation window are not specified/).waitFor();
    await comparisonPanel.getByText("Recorded observations by attempt", { exact: true }).waitFor();
    await comparisonPanel.getByRole("link", { name: "Open baseline run baseline-run · passed" }).press("Enter");
    await page.waitForURL("**#baseline-receipt");
    await page.locator("#baseline-receipt:focus").waitFor();
    await comparisonPanel.getByRole("link", { name: "Open comparison run changed-run · failed" }).press("Enter");
    await page.waitForURL("**#comparison-receipt");
    await page.locator("#comparison-receipt:focus").waitFor();
    await comparison.getByText("13 to 17", { exact: true }).waitFor();
    assert.match(
      await metrics.getByRole("row", { name: /latency/ }).innerText(),
      /5 ms · n=10\s+15 ms · n=10/,
    );
    await page
      .getByText("Configuration changed · Data versions data-v1 → data-v2")
      .waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await metrics.focus();
    assert.ok(
      await metrics.evaluate((element) => document.activeElement === element),
    );
    if (process.env.WEB_SCREENSHOT_DIR && width !== 1024)
      await page.screenshot({
        path:
          process.env.WEB_SCREENSHOT_DIR +
          "/experiment-receipt-" +
          width +
          ".png",
      });
    if (width === 390) {
      await setBundle(selection, fixtures.foreign);
      await inspect.click();
      await page
        .getByRole("status")
        .getByText(/different recorded projects/)
        .waitFor();
      assert.equal(await metrics.count(), 0);
      await comparisonPanel.getByRole("link", { name: "Open comparison run foreign-run · failed" }).press("Enter");
      await page.locator("#comparison-receipt:focus").waitFor();
      const wrong = structuredClone(fixtures.comparison);
      wrong.receipts[0].runId = "substituted-run";
      await setBundle(selection, wrong);
      await inspect.click();
      await page
        .getByRole("alert")
        .getByText(/artifact receipts do not match/)
        .waitFor();
      assert.equal(await comparison.count(), 0);
      const fabricated = structuredClone(fixtures.comparison);
      fabricated.result.wire.status = "passed";
      fabricated.result.states.computation = "passed";
      await setBundle(selection, fabricated);
      await inspect.click();
      await page
        .getByRole("alert")
        .getByText(/outcome disagrees with the plan/)
        .waitFor();
      await setBundle(selection, fixtures.comparison);
      await inspect.click();
      await metrics.waitFor();
    }
    // Use the same retained observations on both surfaces. The development
    // upload augments a synthetic fixture without modifying its acceptance rule.
    await page.goto(base + "/evaluation/evidence");
    const observed = metricCases.map(([studyId, id]) => {
      const { value, unit, denominator } = evaluation.supplemental.find(
        (study) => study.experimentId === studyId,
      ).criteria.find((criterion) => criterion.id === id);
      return { id, value, unit, denominator, interval: null };
    });
    for (const [studyId, id, text] of metricCases) {
      const study = page.getByTestId(`${studyId.toLowerCase()}-study`);
      const row = study.getByRole("row").filter({ has: page.getByRole("rowheader", { name: id, exact: true }) });
      await row.getByText(text, { exact: true }).waitFor();
    }
    await page.goto(base + "/evidence/experiment");
    const recorded = structuredClone(fixtures.baseline);
    recorded.result.metrics.push(...observed, { id: "unmeasured", value: null, unit: "share of deals", denominator: null, interval: null });
    await setBundle("Baseline evidence bundle", recorded);
    await inspect.click();
    for (const [, id, text] of [...metricCases, ["", "unmeasured", "Unavailable · population not supplied"]]) {
      const row = baseline.getByRole("row").filter({ has: page.getByRole("rowheader", { name: id, exact: true }) });
      await row.getByText(text, { exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(apiRequests, []);
    await page.close();
    console.log("Experiment receipt evidence verified at " + width + "px");
  }
} finally {
  await browser.close();
}
