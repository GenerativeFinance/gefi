import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3216";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-financial";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
const checks = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("dialog", (dialog) => dialog.accept());
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/models?source=demo");
    await page
      .getByRole("searchbox", { name: "Search models", exact: true })
      .fill("not-a-model");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await page
      .getByRole("heading", { name: "No matching demo models" })
      .waitFor();
    await page
      .getByRole("link", { name: "Reset filters", exact: true })
      .first()
      .click();
    await page
      .getByRole("searchbox", { name: "Search models", exact: true })
      .fill("Atlas Ana");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await page.getByRole("status").filter({hasText:"1 of 6 demo models"}).waitFor();
    assert.equal(
      await page.getByRole("link", { name: "Open model", exact: true }).count(),
      1,
    );
    await page.getByRole("link", { name: "Open model", exact: true }).click();
    const region = page.getByRole("region", {
      name: "Connected financial demo",
    });
    // The baseline 0.06 is shown in percentage points.
    assert.equal(await region.getByLabel(/Revenue growth · A-03/).inputValue(), "6");
    assert.equal(await region.getByLabel(/Gross margin · A-04/).inputValue(), "72");
    await region.getByLabel(/Revenue growth · A-03/).fill("");
    await region
      .getByRole("button", { name: "Calculate local snapshot" })
      .click();
    assert.equal(
      await region
        .getByLabel(/Revenue growth · A-03/)
        .getAttribute("aria-invalid"),
      "true",
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "draft-A-03",
    );
    // Percentage entry: typed percentage points, shown as a percent, calculated as a fraction.
    const growthField = region.getByLabel(/Revenue growth · A-03/);
    for (const [text, reading] of [
      ["0", "Read as 0% per month · calculated as 0"],
      ["2.5", "Read as 2.5% per month · calculated as 0.025"],
      ["0.5", "Read as 0.5% per month · calculated as 0.005"],
    ]) {
      await growthField.fill(text);
      assert.equal(await region.getByTestId("reading-A-03").textContent(), reading);
    }
    await growthField.fill("abc");
    assert.equal(await region.getByTestId("reading-A-03").count(), 0);
    await region.getByRole("button", { name: "Calculate local snapshot" }).click();
    await region.getByText("Enter a percentage as a number, such as 3 or 2.5").waitFor();
    await growthField.fill("3");
    assert.equal(
      await region.getByTestId("reading-A-03").textContent(),
      "Read as 3% per month · calculated as 0.03",
    );
    await growthField.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    const runId = new URL(page.url()).searchParams.get("run");
    const closing = await page.getByTestId("selected-closing").textContent();
    // 3% per month gives the same closing cash as calculating with the canonical 0.03.
    assert.equal(closing.trim(), "-927,715");
    await page
      .getByRole("region", { name: "Connected financial demo" })
      .getByTestId("differs-A-03")
      .filter({ hasText: `A-03 Revenue growth: 3% per month (${runId}) vs` })
      .waitFor();
    await page.getByText(`For ${runId}, A-03 is 3% per month.`).waitFor();
    await region.getByRole("link", { name: "Scenarios", exact: true }).click();
    await page.waitForURL(/scenarios.*LOCAL-RUN-/);
    assert.equal(
      await page.getByTestId("selected-closing").textContent(),
      closing,
    );
    await page
      .getByRole("region", { name: "Connected financial demo" })
      .getByRole("link", { name: "Evaluation", exact: true })
      .click();
    assert.equal(
      await page.getByTestId("selected-closing").textContent(),
      closing,
    );
    await page
      .getByRole("region", { name: "Connected financial demo" })
      .getByRole("link", { name: "Review packet", exact: true })
      .click();
    await page
      .getByRole("row", { name: /A-03 · Revenue growth/ })
      .getByRole("cell", { name: "3% per month", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Keep decision draft in this session" })
      .click();
    await page.getByRole("alert").filter({ hasText: "Add a reason" }).waitFor();
    await page
      .getByLabel("Reason and remaining conditions")
      .fill("Check source dates before any release.");
    await page
      .getByRole("button", { name: "Keep decision draft in this session" })
      .click();
    await page
      .getByRole("status")
      .filter({ hasText: "No approval was recorded" })
      .waitFor();
    await page
      .getByRole("region", { name: "Connected financial demo" })
      .getByRole("link", { name: "Reports", exact: true })
      .click();
    await page.getByRole("button", {name:"Preview JSON export"}).click();
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download selected demo report (JSON)" })
      .click();
    const download = await downloadPromise;
    await download.saveAs(`${output}/report-${width}.json`);
    const report = JSON.parse(readFileSync(`${output}/report-${width}.json`));
    assert.equal(report.runId, runId);
    const exportedGrowth = report.assumptions.find((a) => a.id === "A-03");
    assert.equal(exportedGrowth.value, 0.03);
    assert.equal(exportedGrowth.display, "3% per month");
    assert.equal(exportedGrowth.valueBasis, "fraction (0.03 = 3%)");
    assert.equal(Math.round(report.summary.closing), -927715);
    assert.equal(report.periods.length, 24);
    assert.equal(report.review, "not_recorded");
    assert.equal(report.explanation.closing, report.summary.closing);
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
      true,
    );
    await page.screenshot({
      path: `${output}/reports-${width}.png`,
      fullPage: true,
    });
    await page.reload();
    await page
      .getByRole("heading", { name: "Run unavailable in this demo session" })
      .waitFor();
    await page.getByRole("link",{name:"Open baseline fixture explicitly"}).click();
    await page.getByLabel(/Revenue growth · A-03/).fill("7");
    await page.getByRole("button",{name:"Calculate local snapshot"}).click();
    await page.waitForURL(/run=LOCAL-RUN-/);
    assert.notEqual(new URL(page.url()).searchParams.get("run"),runId);
    await page.goBack();
    await page.goBack();
    await page.getByRole("heading",{name:"Run unavailable in this demo session"}).waitFor();
    checks.push({
      width,
      closing,
      reportRun: report.runId,
      validation: "passed",
      navigation: "same snapshot",
      download: "actual JSON",
      reload: "explicitly unavailable",
    });
  }
  await page.goto(base + "/models?source=persisted");
  await page
    .getByRole("heading", { name: "Persisted registry unavailable" })
    .waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Open model", exact: true }).count(),
    0,
  );
  await page.goto(base + "/models/builder?model=MDL-0009");
  await page
    .getByRole("heading", { name: "Atlas DCF valuation is unavailable" })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Calculate local snapshot" })
      .count(),
    0,
  );
  await page.goto(base + "/models/builder?model=missing");
  await page.getByRole("heading", { name: "Demo model not found" }).waitFor();
  assert.deepEqual(errors, []);
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(
      {
        checks,
        negativePaths: [
          "blank input",
          "missing decision reason",
          "persisted source unavailable",
          "unsupported model",
          "missing model",
          "local run gone after reload",
        ],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      viewports: 3,
      journeys: checks.length,
      negativePaths: 6,
      pageErrors: errors.length,
      evidence: output,
    }),
  );
} finally {
  await browser.close();
}
