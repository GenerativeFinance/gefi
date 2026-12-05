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
    await region.getByLabel(/Revenue growth · A-03/).fill("0.03");
    await region
      .getByRole("button", { name: "Calculate local snapshot" })
      .click();
    await page.waitForURL(/run=LOCAL-RUN-/);
    const runId = new URL(page.url()).searchParams.get("run");
    const closing = await page.getByTestId("selected-closing").textContent();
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
      .getByRole("heading", { name: `Run ${runId} is not available in this session` })
      .waitFor();
    await page.getByTestId("run-unavailable").getByRole("link",{name:/^Open RUN-2291 /}).click();
    await page.waitForURL(/\/reports\?.*run=RUN-2291/);
    await page.getByRole("navigation",{name:"Financial journey"}).getByRole("link",{name:"Assumptions & graph"}).click();
    await page.getByLabel(/Revenue growth · A-03/).fill("0.07");
    await page.getByRole("button",{name:"Calculate local snapshot"}).click();
    await page.waitForURL(/run=LOCAL-RUN-/);
    assert.notEqual(new URL(page.url()).searchParams.get("run"),runId);
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await page.getByRole("heading",{name:`Run ${runId} is not available in this session`}).waitFor();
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
