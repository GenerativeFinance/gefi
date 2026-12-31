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
    // Restoring the baseline says so, until the next edit.
    const restored = region.getByText("The baseline inputs are back in the form. Nothing was calculated.");
    await region.getByLabel(/Revenue growth · A-03/).fill("9");
    await region.getByRole("button", { name: "Restore baseline inputs" }).click();
    await restored.waitFor();
    assert.equal(await region.getByLabel(/Revenue growth · A-03/).inputValue(), "6");
    await region.getByLabel(/Revenue growth · A-03/).fill("");
    assert.equal(await restored.count(), 0);
    await region
      .getByRole("button", { name: "Calculate local snapshot" })
      .click();
    assert.equal(
      await region
        .getByLabel(/Revenue growth · A-03/)
        .getAttribute("aria-invalid"),
      "true",
    );
    // The page moves the focus one frame after the error text is there.
    await page.waitForFunction(() => document.activeElement?.id === "draft-A-03");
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
    // The field error is the only copy of the message after Calculate.
    await region.getByText("Enter a percentage such as 3 or 2.5. Use a period for decimals").waitFor();
    assert.equal(await region.getByTestId("unread-A-03").count(), 0);
    // #1535: a decimal comma is refused while typing, with a one-step correction that only a click applies.
    await growthField.fill("2,5");
    await region.getByTestId("unread-A-03").filter({ hasText: /^Not read\. Enter a percentage/ }).waitFor();
    assert.equal(await growthField.inputValue(), "2,5");
    assert.equal(await region.getByRole("alert").count(), 0);
    const useDecimal = region.getByRole("button", { name: "Use 2.5%", exact: true });
    assert.ok((await useDecimal.boundingBox()).height >= 44);
    await growthField.focus();
    await page.keyboard.press("Tab");
    assert.equal(await useDecimal.evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "draft-A-03");
    assert.equal(await growthField.inputValue(), "2.5");
    assert.equal(await region.getByTestId("reading-A-03").textContent(), "Read as 2.5% per month · calculated as 0.025");
    assert.equal(await useDecimal.count(), 0);
    // USD shows its reading, and a comma that does not group in threes gets no guess.
    const cashField = region.locator("#draft-A-01");
    const cashText = await cashField.inputValue();
    await cashField.fill("5,40,000");
    await region.getByTestId("unread-A-01").filter({ hasText: /^Not read\. Enter USD/ }).waitFor();
    assert.equal(await region.getByRole("button", { name: /^Use / }).count(), 0);
    await cashField.fill("5,400,000");
    assert.equal(await region.getByTestId("reading-A-01").textContent(), "Read as USD 5,400,000");
    await cashField.fill(cashText);
    await growthField.fill("3");
    assert.equal(
      await region.getByTestId("reading-A-03").textContent(),
      "Read as 3% per month · calculated as 0.03",
    );
    await growthField.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    const runId = new URL(page.url()).searchParams.get("run");
    // The header's data label follows the runs this tab holds: here the reader's own run, after the reload below only the sample.
    const dataLabel = () => page.locator(".scope-wide .ax").first().textContent();
    const closing = await page.getByTestId("selected-closing").textContent();
    assert.equal(await dataLabel(), "DataCalculated in this tab · not saved");
    // 3% per month gives the same closing cash as calculating with the canonical 0.03.
    assert.equal(closing.trim(), "−927,715");
    await page
      .getByRole("region", { name: "Connected financial demo" })
      .getByTestId("differs-A-03")
      .filter({ hasText: "A-03 Revenue growth: 3% per month (Custom 3% growth) vs" })
      .waitFor();
    await page.getByText("For Custom 3% growth, A-03 is 3% per month.").waitFor();
    // The name stands for the run; its exact ID stays readable once, with a button that copies it.
    assert.equal(await region.getByText(runId, { exact: true }).filter({ visible: true }).count(), 1);
    await region.getByRole("button", { name: `Copy ID ${runId}` }).waitFor();
    await region.getByRole("link", { name: "Scenarios", exact: true }).click();
    await page.waitForURL(/scenarios.*LOCAL-RUN-/);
    const selection = () => new URL(page.url()).searchParams;
    await region.getByLabel("Compare with").selectOption("RUN-2291");
    await page.waitForURL((url) => url.searchParams.get("compare") === "RUN-2291");
    await region.getByRole("button", { name: "Swap base and comparison" }).click();
    await page.waitForURL((url) => url.searchParams.get("run") === "RUN-2291" && url.searchParams.get("compare") === runId);
    await region.getByTestId("comparison-signed").getByText("USD +2,124,028", { exact: true }).waitFor();
    assert.equal(await dataLabel(), "DataCalculated in this tab · not saved");
    await region.getByRole("button", { name: "Swap base and comparison" }).click();
    await page.waitForURL((url) => url.searchParams.get("run") === runId && url.searchParams.get("compare") === "RUN-2291");
    await region.getByTestId("comparison-signed").getByText("USD −2,124,028", { exact: true }).waitFor();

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
      .getByRole("row", { name: /A-03.*Revenue growth/ })
      .getByRole("cell", { name: "3% per month", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Keep decision draft in this session" })
      .click();
    await page.getByRole("alert").filter({ hasText: "Enter a reason of at least 10 characters." }).waitFor();
    await page
      .getByLabel("Reason and remaining conditions")
      .fill("Check source dates before any release.");
    await page
      .getByRole("button", { name: "Keep decision draft in this session" })
      .click();
    await page
      .getByRole("status")
      .filter({ hasText: "Not submitted. No one was notified." })
      .waitFor();
    const sidebar = page.getByRole("navigation", { name: "Workspace navigation" });
    const sidebarReports = sidebar.getByRole("link", { name: "Reports", exact: true });
    const menu = page.getByRole("button", { name: "Workspace navigation" });
    if (await menu.isVisible()) await menu.click();
    await sidebarReports.click();
    await page.waitForURL((url) => url.pathname === "/reports" && url.searchParams.get("run") === runId);
    assert.equal(selection().get("run"), runId);
    assert.equal(selection().get("compare"), "RUN-2291");
    await region.getByRole("link", { name: "How closing cash is calculated for Custom 3% growth" }).click();
    await page.waitForURL((url) => url.pathname === "/learn" && url.searchParams.get("from-compare") === "RUN-2291");
    await page.goBack();
    await page.waitForURL((url) => url.pathname === "/reports" && url.searchParams.get("run") === runId && url.searchParams.get("compare") === "RUN-2291");
    const draftReason = "Check source dates before any release.";
    const downloadReport = async (name, optIn) => {
      await page.getByRole("button", { name: "Preview JSON export" }).click();
      const dialog = page.getByRole("dialog", { name: "Export selected snapshot" });
      assert.equal(await dialog.getByTestId("export-run").textContent(), runId);
      assert.equal(
        await dialog.getByTestId("export-closing").textContent(),
        `USD ${closing}`,
      );
      const option = dialog.getByRole("checkbox", {
        name: `Include my unsubmitted review draft for ${runId}`,
      });
      // Inclusion starts off every time the preview opens.
      assert.equal(await option.isChecked(), false);
      assert.equal(
        await dialog.getByTestId("export-draft-state").textContent(),
        "Not included.",
      );
      // G02-S14: the address carries RUN-2291, so the comparison scope is chosen explicitly.
      await dialog.getByRole("radio", { name: "This run compared with RUN-2291" }).check();
      if (optIn) {
        await option.focus();
        await page.keyboard.press("Space");
        assert.equal(await option.isChecked(), true);
        await dialog
          .getByTestId("export-draft-state")
          .filter({ hasText: "Included" })
          .waitFor();
      }
      const downloadPromise = page.waitForEvent("download");
      await dialog
        .getByRole("button", { name: "Download selected demo report (JSON)" })
        .click();
      const download = await downloadPromise;
      assert.equal(download.suggestedFilename(), `${runId}-demo-report.json`);
      await download.saveAs(`${output}/${name}-${width}.json`);
      await page
        .getByRole("status")
        .filter({ hasText: optIn ? "includes your unsubmitted review draft" : "no review draft text included" })
        .waitFor();
      return `${output}/${name}-${width}.json`;
    };
    const firstPath = await downloadReport("report-default", false);
    const secondPath = await downloadReport("report-with-draft", true);
    // Reopen the first file after the second download: no draft text.
    const firstText = readFileSync(firstPath, "utf8");
    const report = JSON.parse(firstText);
    assert.ok(!firstText.includes(draftReason));
    assert.ok(!firstText.includes("changes_requested"));
    assert.ok(readFileSync(secondPath, "utf8").includes("changes_requested"));
    assert.equal(report.unsubmittedDecisionDraft, null);
    assert.equal(report.unsubmittedDecisionDraftInclusion, "excluded");
    const withDraft = JSON.parse(readFileSync(secondPath, "utf8"));
    assert.equal(withDraft.unsubmittedDecisionDraft.reason, draftReason);
    assert.equal(withDraft.unsubmittedDecisionDraft.runId, runId);
    assert.equal(withDraft.unsubmittedDecisionDraftInclusion, "included_by_user_choice");
    for (const file of [report, withDraft]) {
      assert.equal(file.runId, runId);
      assert.equal(file.unit, "USD");
      assert.equal(file.periods.length, 24);
      assert.equal(file.review, "not_recorded");
      assert.equal(file.explanation.closing, file.summary.closing);
      assert.equal(file.explanation.runId, runId);
      assert.equal(
        Math.round(file.summary.closing).toLocaleString("en-US"),
        closing.replace(/^−/, "-"),
      );
    }
    for (const file of [report, withDraft]) {
      assert.equal(file.modelVersion, "1.3");
      assert.equal(file.comparisonReport.runs[0].assumptionVersion, file.assumptionVersion);
      assert.deepEqual(file.comparisonReport.runs.map((item) => item.runId), [runId, "RUN-2291"]);
      assert.deepEqual(file.comparisonReport.changedInputs.map(({ id, base, comparison }) => [id, base, comparison]),
        [["A-03", "3% per month", "6% per month"]]);
      assert.deepEqual(file.comparisonReport.runs.map(({ scenario, firstNegative, runway }) => [scenario, firstNegative, runway]), [
        ["User-defined local calculation", "Sep 2028", "20"],
        ["Baseline", null, "24+"],
      ]);
      assert.equal(file.summary.firstNegative.label, "Sep 2028");
      assert.equal(file.periods.find((period) => period.cash < 0).month, 21);
    }
    assert.deepEqual(withDraft.periods, report.periods);
    const exportedGrowth = report.assumptions.find((a) => a.id === "A-03");
    assert.equal(exportedGrowth.value, 0.03);
    assert.equal(exportedGrowth.display, "3% per month");
    assert.equal(exportedGrowth.valueBasis, "fraction (0.03 = 3%)");
    for (const [id, value, display] of [["A-04", 0.72, "72% of revenue"], ["A-06", 0.01, "1% per month"]]) {
      const assumption = report.assumptions.find((item) => item.id === id);
      assert.equal(assumption.value, value);
      assert.equal(assumption.display, display);
    }
    assert.equal(Math.round(report.summary.closing), -927715);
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
    await page.getByRole("navigation", { name: "Financial journey" }).getByRole("link", { name: "Scenarios", exact: true }).click();
    await region.getByRole("button", { name: "Swap base and comparison" }).click();
    await page.waitForURL((url) => url.searchParams.get("run") === "RUN-2291" && url.searchParams.get("compare") === runId);
    await page.reload();
    await region.getByText(`Comparison run ${runId} is not available`, { exact: false }).first().waitFor();
    assert.equal(await dataLabel(), "DataDemo fixture");
    const reviewLink = region.getByRole("link", { name: "Review packet", exact: true });
    assert.equal(new URL(await reviewLink.getAttribute("href"), base).searchParams.get("compare"), runId);
    await reviewLink.click();
    await region.getByText(`Comparison run ${runId} is not available`, { exact: false }).first().waitFor();
    assert.equal(await region.getByTestId("comparison-signed").count(), 0);
    await page.goto(`${base}/reports?run=${runId}&compare=RUN-2291`);
    await page.reload();
    await page
      .getByRole("heading", { name: `Run ${runId} is not available in this session` })
      .waitFor();
    await page.getByTestId("run-unavailable").getByRole("link",{name:/^Open RUN-2291 /}).click();
    await page.waitForURL(/\/reports\?.*run=RUN-2291/);
    await page.getByRole("navigation",{name:"Financial journey"}).getByRole("link",{name:"Assumptions & graph"}).click();
    await page.getByLabel(/Revenue growth · A-03/).fill("7");
    await page.getByRole("button",{name:"Calculate local snapshot"}).click();
    await page.waitForURL(/run=LOCAL-RUN-/);
    assert.notEqual(new URL(page.url()).searchParams.get("run"),runId);
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await page.getByRole("heading",{name:`Run ${runId} is not available in this session`}).waitFor();
    // A shortfall run: the exported sign and amount match the selected result.
    await page.goto(base + "/reports?run=RUN-2292");
    await page.getByRole("button", { name: "Preview JSON export" }).click();
    const shortfallDialog = page.getByRole("dialog", { name: "Export selected snapshot" });
    assert.equal(await shortfallDialog.getByTestId("export-run").textContent(), "RUN-2292");
    const shortfallText = await shortfallDialog.getByTestId("export-closing").textContent();
    assert.match(shortfallText, /^USD −[0-9,]+$/);
    assert.equal(
      await shortfallDialog.getByTestId("export-draft-state").textContent(),
      "None in this session; nothing to include.",
    );
    await shortfallDialog.getByRole("radio", { name: "This run only" }).check();
    const shortfallPromise = page.waitForEvent("download");
    await shortfallDialog
      .getByRole("button", { name: "Download selected demo report (JSON)" })
      .click();
    const shortfallDownload = await shortfallPromise;
    await shortfallDownload.saveAs(`${output}/report-shortfall-${width}.json`);
    const shortfall = JSON.parse(readFileSync(`${output}/report-shortfall-${width}.json`, "utf8"));
    assert.equal(shortfall.runId, "RUN-2292");
    assert.ok(shortfall.summary.closing < 0);
    assert.equal(
      `USD ${Math.round(shortfall.summary.closing).toLocaleString("en-US").replace(/^-/, "−")}`,
      shortfallText,
    );
    assert.equal(shortfall.unsubmittedDecisionDraftInclusion, "none_in_session");
    checks.push({
      width,
      closing,
      reportRun: report.runId,
      validation: "passed",
      navigation: "same snapshot",
      download: "actual JSON, twice: draft excluded by default, included after opt-in",
      shortfallRun: { runId: shortfall.runId, closing: shortfallText },
      comparisonReload: "missing local comparator kept through the contextual review link",
      reload: "explicitly unavailable",
    });
  }
  // #1535 on the public form: say an entry was not read before Calculate, and correct it in one step.
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(base + "/explore/models/cash-flow-runway#try");
  const publicGrowth = page.locator("#try-A-03");
  await publicGrowth.fill("3");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  const publicDownload = page.getByRole("button", { name: "Download result (JSON)" });
  await publicDownload.waitFor();
  await publicGrowth.fill("2,5");
  await page.getByTestId("unread-A-03").filter({ hasText: /^Not read\. Enter a percentage/ }).waitFor();
  assert.equal(await page.getByRole("alert", { name: "Nothing was calculated." }).count(), 0);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    true,
  );
  await publicGrowth.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Use 2.5%");
  assert.ok((await page.getByRole("button", { name: "Use 2.5%", exact: true }).boundingBox()).height >= 44);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "try-A-03");
  assert.equal(await publicGrowth.inputValue(), "2.5");
  await page.getByText("Read as 2.5% per month (0.025 in the calculation).", { exact: true }).waitFor();
  assert.equal(await publicDownload.isDisabled(), true);
  assert.equal(await page.locator("#try-A-01-reading").textContent(), "Read as USD 5,400,000.");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === "try-result-h");
  assert.equal(await publicDownload.isDisabled(), false);
  await page.goto(base + "/models?source=persisted");
  await page
    .getByRole("heading", { name: "Persisted registry unavailable" })
    .waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Open model", exact: true }).count(),
    0,
  );
  // #1542: the recorded three-statement reference sits beside the runway journey and keeps the selected run.
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/models/builder?model=MDL-0007&source=demo&run=RUN-2291");
    const reference = page.getByTestId("three-statement-reference");
    const cash = reference.getByRole("region", { name: "How cash moves from opening to closing" });
    const choose = reference.getByLabel("Recorded three-statement case");
    const show = reference.getByRole("button", { name: "Show this case" });
    const row = async (region, name) => (await region.getByRole("row", { name }).innerText()).replace(/\s+/g, " ").trim();
    await reference.getByText(/It is not MDL-0007, the run selected above or your company/).waitFor();
    assert.equal(await row(cash, /^Closing cash/), "Closing cash USD 9,875 USD 29,500");
    const checksTable = reference.getByRole("region", { name: "Three-statement checks" });
    assert.match(await row(checksTable, /^Balance sheet balances/), /Passes Year 1 difference USD 0; Year 2 difference USD 0$/);
    await reference.getByText("The three statements", { exact: true }).press("Enter");
    assert.equal(await row(reference.getByRole("region", { name: "Balance sheet at year end" }), /^Total assets/), "Total assets USD 81,875 USD 88,500");
    for (const control of [choose, show]) assert.ok((await control.boundingBox()).height >= 44);

    for (const [id, heading] of [["interest-never-settles", /never settles/], ["credit-line-too-small", /more than the credit line/], ["money-does-not-match", /does not equal money used/]]) {
      await choose.selectOption(id);
      await show.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.searchParams.get("statements") === id);
      await reference.getByRole("heading", { name: heading }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id === "three-statement-result");
      assert.equal(await page.locator("select[name=statements]").count(), 1, "choosing a case leaves one form");
      assert.equal(new URL(page.url()).searchParams.get("run"), "RUN-2291");
      assert.equal(await cash.count(), 0);
      assert.equal(await reference.getByRole("region", { name: "Money raised and money used" }).count(), 0);
      assert.equal(await reference.getByText("The three statements", { exact: true }).count(), 0);
    }
    for (const query of ["statements=missing", "statements=worked-case&statements=credit-line-needed"]) {
      await page.goto(`${base}/models/builder?${query}`);
      await reference.getByRole("heading", { name: "Three-statement case unavailable" }).waitFor();
      assert.equal(await reference.getByRole("table").count(), 0);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await choose.selectOption("credit-line-needed");
    await show.click();
    await reference.getByRole("heading", { name: /^Credit line needed\. Yes/ }).waitFor();
    assert.equal(await row(cash, /^Closing cash/), "Closing cash USD 20,000 USD 28,710");
    // Choosing a case keeps the way back from the worked example.
    await page.goto(base + "/models/builder?model=MDL-0007&source=demo&run=RUN-2291&from-run=RUN-2292&from-view=scenarios");
    await page.getByTestId("worked-example-banner").waitFor();
    await choose.selectOption("credit-line-needed");
    await show.click();
    await reference.getByRole("heading", { name: /^Credit line needed\. Yes/ }).waitFor();
    await page.getByTestId("worked-example-banner").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("from-run"), "RUN-2292");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  }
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
  await page.getByRole("heading", { name: "The model in the address is not in the demo registry" }).waitFor();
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
