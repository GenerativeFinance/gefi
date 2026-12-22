import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";

// #108: a comparison report names both runs, checks they can be compared, states the direction of the
// difference, and exports the same fields it previews. Same-run and missing-run states must not show a difference.
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-comparison-report";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const checks = [];
const url = (run, compare) => `${base}/reports?model=MDL-0007&source=demo&run=${run}&compare=${compare}`;
const usdWhole = (text) => Number(text.replace(/[^\d]/g, ""));

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    page.on("pageerror", (error) => errors.push(String(error)));
    let downloads = 0;
    page.on("download", () => downloads++);

    // Success path: baseline against downside.
    await page.goto(url("RUN-2291", "RUN-2292"));
    const report = page.getByTestId("comparison-report");
    await report.waitFor();
    const headline = await page.getByTestId("comparison-report-headline").innerText();
    const match = headline.match(/^Base RUN-2291 closes Dec 2028 USD ([\d,]+) higher than comparison RUN-2292\./);
    assert.ok(match, `headline names both runs and the direction: ${headline}`);
    const magnitude = usdWhole(match[1]);
    // The carried signed difference on the same page agrees in sign and size.
    const signed = (await page.getByTestId("comparison-signed").first().innerText()).replace(/^USD\s*/, "");
    assert.equal(signed, "+" + match[1]);
    assert.match(
      await page.getByTestId("comparison-checked").first().innerText(),
      /^Checked: model, model version, currency and horizon match; assumption snapshots differ\.$/,
    );
    for (const field of ["model", "modelVersion", "currency", "horizon", "periodBasis"])
      assert.match(await page.getByTestId(`report-check-${field}`).innerText(), /Matches$/, field);
    assert.match(await page.getByTestId("report-check-assumptionVersion").innerText(), /Differs · recorded$/);
    assert.match(await page.getByTestId("report-check-horizon").innerText(), /Jan 2027–Dec 2028 \(24 periods\)/);
    const input = (await page.getByTestId("report-input-A-03").innerText()).replace(/\s+/g, " ");
    assert.match(input, /A-03 Revenue growth 6% per month 2% per month/);
    assert.match(await page.getByTestId("report-run-base").innerText(), /RUN-2291/);
    assert.match(await page.getByTestId("report-run-comparison").innerText(), /RUN-2292/);

    // Reflow: the document itself never scrolls sideways; wide tables scroll inside their region.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no page-level horizontal scroll at ${width}px (overflow ${overflow})`);

    // Keyboard: open the export preview and read the same fields.
    const open = page.getByRole("button", { name: "Preview JSON export" });
    await open.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Export selected snapshot" });
    await dialog.waitFor();
    // G02-S14: focus starts on the dialog heading; no scope is preselected and Download without one makes no file.
    assert.equal(await page.evaluate(() => document.activeElement?.id), "export-heading");
    await dialog.getByRole("button", { name: "Download selected demo report (JSON)" }).click();
    const scopeError = dialog.getByTestId("export-scope-error");
    await scopeError.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), "export-scope-error");
    assert.equal(downloads, 0);
    await dialog.getByRole("button", { name: "Download selected demo report (JSON)" }).press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), "export-scope-error");
    assert.equal(downloads, 0);
    assert.match(await scopeError.innerText(), /Choose one scope: this run only, or this run compared with RUN-2292\. No file was made\./);
    await scopeError.getByRole("link").click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "radio");
    await dialog.getByRole("radio", { name: "This run compared with RUN-2292" }).check();
    assert.equal(await dialog.getByTestId("export-scope-error").count(), 0);
    assert.equal(await dialog.getByTestId("export-direction").innerText(), headline.split(" Convention:")[0]);
    assert.match(await dialog.getByTestId("export-compared-runs").innerText(), /^Base RUN-2291 .* · Comparison RUN-2292 /);
    assert.match(await dialog.getByTestId("export-changed-inputs").innerText(), /A-03 Revenue growth: 6% per month → 2% per month/);
    assert.match(await dialog.getByTestId("export-compatibility").innerText(), /Horizon: matches;.*Assumption snapshot: differs, recorded/);
    const downloadButton = dialog.getByRole("button", { name: "Download selected demo report (JSON)" });
    await downloadButton.focus();
    const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
    const file = `${output}/comparison-${width}.json`;
    await download.saveAs(file);
    const saved = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(saved.runId, "RUN-2291");
    assert.equal(saved.comparisonReport.state, "comparable");
    assert.deepEqual(saved.comparisonReport.runs.map((r) => r.runId), ["RUN-2291", "RUN-2292"]);
    assert.equal(saved.comparisonReport.direction, "base_higher");
    assert.equal(saved.comparison.closingDifference, saved.comparisonReport.closingDifference);
    assert.equal(Math.round(saved.comparisonReport.closingDifference), magnitude);
    assert.deepEqual(saved.comparisonReport.changedInputs.map((c) => c.id), ["A-03"]);
    assert.ok(saved.comparisonReport.checks.filter((c) => c.required).every((c) => c.same));
    assert.equal(saved.unsubmittedDecisionDraft, null);
    assert.equal(downloads, 1);

    // Swapped: the direction and sign reverse, the magnitude does not.
    await page.goto(url("RUN-2292", "RUN-2291"));
    const swapped = await page.getByTestId("comparison-report-headline").innerText();
    assert.match(swapped, new RegExp(`^Base RUN-2292 closes Dec 2028 USD ${match[1]} lower than comparison RUN-2291\\.`));

    // Failure: the same run twice shows no difference.
    await page.goto(url("RUN-2291", "RUN-2291"));
    await page.getByText("Same run selected twice").first().waitFor();
    assert.equal(await page.getByTestId("comparison-report-headline").count(), 0);
    await page.getByRole("button", { name: "Preview JSON export" }).press("Enter");
    assert.equal(await dialog.getByRole("radio", { name: "This run compared with RUN-2291" }).isDisabled(), true);
    await dialog.getByRole("button", { name: "Download selected demo report (JSON)" }).press("Enter");
    await scopeError.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), "export-scope-error");
    assert.match(await scopeError.innerText(), /^Choose one scope: this run only\. No file was made\./);
    assert.equal(downloads, 1);
    if (width === 390) await scopeError.screenshot({ path: `${output}/export-scope-error-390.jpg`, type: "jpeg", quality: 75 });
    await dialog.getByRole("button", { name: "Close preview" }).press("Enter");

    // Failure and recovery: a comparison run that does not exist shows no report, and the export says so.
    await page.goto(url("RUN-2291", "RUN-9999"));
    await page.getByText("Comparison run RUN-9999 is not available").first().waitFor();
    assert.equal(await page.getByTestId("comparison-report").count(), 0);
    await page.getByRole("button", { name: "Preview JSON export" }).click();
    assert.equal(await page.getByRole("radio", { name: /compared with/ }).count(), 0, "no comparison scope for a missing run");
    await page.getByRole("radio", { name: "This run only" }).check();
    assert.equal(await page.getByTestId("export-comparison").innerText(), "No comparison run is included.");
    await page.getByRole("button", { name: "Close preview" }).click();
    // Recovery: choosing an existing comparison restores the report.
    await page.goto(url("RUN-2291", "DEMO-UPSIDE-08"));
    assert.match(
      await page.getByTestId("comparison-report-headline").innerText(),
      /^Base RUN-2291 closes Dec 2028 USD [\d,]+ lower than comparison DEMO-UPSIDE-08\./,
    );

    await page.goto(url("RUN-2291", "RUN-2292"));
    await page.getByTestId("comparison-report").scrollIntoViewIfNeeded();
    await page.getByTestId("comparison-report").screenshot({ path: `${output}/comparison-report-${width}.png` });
    checks.push({ width, magnitude, overflow });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, checks, errors }, null, 2));
} finally {
  await browser.close();
}
