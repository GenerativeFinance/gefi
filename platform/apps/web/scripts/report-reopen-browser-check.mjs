// #108 acceptance: export the 3% runway case and reopen the file to verify USD −927,715,
// 20 months and the original run; a comparison file reproduces both run IDs and the delta;
// an edited file is flagged and a foreign file is refused with recovery. 1440/1024/390/320.
// The printed report of that run is read back from its PDF: question, reader, date, inputs, months, method and limits.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-report-reopen";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const results = [];

async function download(page, name) {
  await page.getByRole("button", { name: "Preview JSON export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export selected snapshot" });
  await dialog.waitFor();
  // G02-S14: choose the scope explicitly; a comparison file only when the address carries a comparable run.
  const comparison = dialog.getByRole("radio", { name: /^This run compared with / });
  if (name.startsWith("comparison") && (await comparison.count())) await comparison.check();
  else await dialog.getByRole("radio", { name: "This run only" }).check();
  const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Download selected demo report (JSON)" }).click()]);
  const path = `${output}/${name}`;
  await file.saveAs(path);
  return path;
}

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("dialog", (d) => d.accept());

    // Calculate the 3% case, then reach its report through the sidebar (runs live in the tab).
    await page.goto(base + "/models/builder?source=demo&model=MDL-0007");
    const growth = page.getByRole("region", { name: "Connected financial demo" }).getByLabel(/Revenue growth · A-03/);
    await growth.fill("3");
    await growth.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    const runId = new URL(page.url()).searchParams.get("run");
    const navToggle = page.getByRole("button", { name: "Workspace navigation" });
    if (await navToggle.isVisible()) await navToggle.click();
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Reports" }).click();
    // The sidebar keeps the selected run in its address (it also carries the builder's comparison).
    await page.waitForURL(new RegExp(`/reports\\?.*run=${runId}`));
    assert.equal((await page.getByTestId("selected-closing").first().textContent()).trim(), "−927,715");
    const file = await download(page, `three-percent-${width}.json`);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).runId, runId);

    // Reopen it with the keyboard-reachable chooser.
    const reopen = page.getByTestId("report-reopen");
    const chooser = reopen.getByLabel("Downloaded report");
    await chooser.setInputFiles(file);
    const result = reopen.getByTestId("reopen-result");
    await result.waitFor();
    assert.equal(await result.getAttribute("data-reproduced"), "true");
    assert.equal(await result.locator('[data-field="run"]').innerText(), runId);
    assert.equal(await result.locator('[data-field="closing"]').innerText(), "USD −927,715");
    assert.equal(await result.locator('[data-field="runway"]').innerText(), "20 months");
    assert.match(await result.innerText(), /3% per month \(stored 0\.03\)/);
    // G02-S15: focus lands on the outcome heading, which stays a real heading inside the status region.
    await page.waitForFunction(() => document.activeElement?.dataset.testid === "reopen-outcome-h");
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "H3");
    assert.equal(await result.getByRole("status").getByRole("heading", { level: 3 }).count(), 1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `overflow ${overflow}px at ${width}`);
    const inner = await reopen.evaluate((s) => s.scrollWidth - s.clientWidth);
    assert.ok(inner <= 0, `reader overflow ${inner}px at ${width}`);
    await reopen.screenshot({ path: `${output}/reproduced-${width}.png` });
    results.push({ width, runId, closing: "USD −927,715", runway: "20 months", reproduced: true, overflow });

    if (width === 1440) {
      // G02-S14.prepared: the prepared message offers the next action.
      assert.match(await page.getByTestId("export-prepared").innerText(), /Nothing was sent\. Reopen and verify$/);

      // G02-S13 Print beside the local report prints that report, even after a builder preview exists.
      const rb = page.getByTestId("report-builder");
      await rb.getByRole("radio", { name: /^Workspace/ }).check();
      await rb.getByLabel("Purpose (required)").fill("Brief the committee on runway");
      await rb.getByRole("button", { name: "Generate preview" }).click();
      await rb.getByTestId("rb-preview").waitFor();
      await page.evaluate(() => { window.print = () => {}; });
      const localReport = page.getByTestId("local-report");
      const pageTitle = await page.title();
      await localReport.getByLabel(/^Prepared for/).fill("Test reader");
      await localReport.getByRole("button", { name: "Print", exact: true }).click();
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains("print-local-report")), true);
      const date = (await localReport.getByTestId("report-date").innerText()).trim();
      assert.match(date, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
      assert.equal(await page.title(), `Cash runway report · Custom 3% growth · ${date}`, "the name offered for the PDF");
      await page.emulateMedia({ media: "print" });
      assert.ok(await localReport.isVisible(), "the local report is printed");
      const printed = (await localReport.innerText()).replace(/\s+/g, " ").trim();
      assert.match(printed, /^Local evidence report · Custom 3% growth .*Entered figures · not verified How many months will our cash last\? Cash lasts 20 full months\..* Prepared for/);
      assert.equal(printed.split(runId).length, 2, "the exact ID is printed once");
      assert.equal(await localReport.getByLabel(/^Prepared for/).inputValue(), "Test reader");
      // The six inputs, the chart of this run and all 24 months, with nothing cut off by a scroll box.
      assert.equal(await localReport.getByTestId("report-inputs").locator("tbody tr").count(), 6);
      assert.match(printed, /A-03 · Revenue growth 3% per month Not the sample value: entered or loaded in this browser, not verified\. The sample value is 6% per month\./);
      assert.match(await localReport.getByRole("img").getAttribute("aria-label"), /This run Custom 3% growth closes Dec 2028 at −927,715 USD, first below zero Sep 2028/);
      const months = localReport.getByTestId("report-months");
      assert.equal(await months.locator("tbody tr").count(), 24);
      assert.match((await months.locator("tbody tr").last().innerText()).replace(/\s+/g, " "), /^Dec 2028 .*−927,715/);
      assert.deepEqual(await localReport.locator(".tw").evaluateAll((boxes) => boxes.filter((b) => b.checkVisibility() && b.scrollHeight > b.clientHeight + 1).map((b) => b.getAttribute("aria-labelledby"))), []);
      // Paper: dark text on white and nothing to click.
      assert.deepEqual(await localReport.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(document.body).backgroundColor]), ["rgb(17, 17, 17)", "rgb(255, 255, 255)"]);
      assert.equal(await localReport.locator("button, a, summary").filter({ visible: true }).count(), 0, "no control is printed");
      assert.equal(await rb.getByTestId("rb-preview").isVisible(), false, "the builder preview is not printed");
      assert.equal(await reopen.isVisible(), false, "the reopen section is not printed");
      assert.equal(await page.getByRole("navigation", { name: "Workspace navigation" }).isVisible(), false);
      const pdf = `${output}/local-report-print.pdf`;
      await page.pdf({ path: pdf, format: "A4" });
      const sheets = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }).split("\f").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
      for (const [i, sheet] of sheets.entries()) {
        assert.match(sheet, /Entered figures · not verified · not reviewed/, `sheet ${i + 1} says whose figures these are`);
        assert.doesNotMatch(sheet, /Synthetic demo data/, `sheet ${i + 1}: entered figures are not called synthetic`);
        assert.match(sheet, new RegExp(`Page ${i + 1} of ${sheets.length}$`));
        assert.doesNotMatch(sheet, /Preview JSON export|Copy ID|How is this|Authorized report version|Superseded/);
      }
      // Read again in reading order, so that a sentence in a table cell stays whole.
      const paper = execFileSync("pdftotext", ["-raw", pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
      for (const text of [/How many months will our cash last\?/, /Prepared for Test reader/, new RegExp(`Report date ${date}`),
        /Cash lasts 20 full months\. It first goes below zero in Sep 2028 \(−179,205 USD\)\. Closing cash in Dec 2028 is −927,715 USD\./,
        /Jan 2027/, /Dec 2028/, /Method/, /Limitations No financing, .* Seasonality is not modelled\./,
        /Numerical reconciliation is separate from source diligence, uncertainty, data rights and financial suitability\./, /No reviewer, approval or verification is recorded\./])
        assert.match(paper, text);
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains("print-local-report")), false);
      assert.equal(await page.title(), pageTitle, "the page's own title is back");
      // Without the class the builder's own print rule applies again.
      assert.equal(await localReport.isVisible(), false);
      await page.emulateMedia({ media: "screen" });
      results.push({ step: "print local report", printed: "Local evidence report · Custom 3% growth", sheets: sheets.length });
    }

    if (width === 1024) {
      // The browser's own print command gives the same paper as the Print button, and leaves the page as it was.
      const pageTitle = await page.title();
      const pdf = `${output}/browser-print.pdf`;
      await page.pdf({ path: pdf, format: "A4" });
      const sheets = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }).split("\f").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
      assert.match(sheets[0], /^Local evidence report · Custom 3% growth .*How many months will our cash last\?/);
      for (const [i, sheet] of sheets.entries()) {
        assert.match(sheet, new RegExp(`Entered figures · not verified · not reviewed.*Page ${i + 1} of ${sheets.length}$`));
        assert.doesNotMatch(sheet, /Preview JSON export|Copy ID|Reopen a downloaded report|Build a report|Workspace navigation/);
      }
      assert.match(sheets.join(" "), /Dec 2028 .*−927,715/);
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains("print-local-report")), false);
      assert.equal(await page.title(), pageTitle, "the page's own title is back");
      results.push({ step: "browser print command", sheets: sheets.length });
    }

    if (width === 390) {
      // Failure 1: a foreign file is refused, focus stays on the chooser, nothing is shown as a result.
      const foreign = `${output}/foreign.json`;
      writeFileSync(foreign, JSON.stringify({ format: "something-else" }));
      await chooser.setInputFiles(foreign);
      const error = reopen.getByTestId("reopen-error");
      await error.waitFor();
      assert.match(await error.innerText(), /foreign\.json: This is not a GeFi local report/);
      assert.equal(await chooser.getAttribute("aria-invalid"), "true");
      assert.equal(await result.count(), 0);
      await page.waitForFunction(() => document.activeElement?.getAttribute("type") === "file");
      results.push({ step: "foreign file", error: await error.innerText() });

      // Failure 2: an edited file opens but is reported as not reproduced, with the first difference.
      const edited = JSON.parse(readFileSync(file, "utf8"));
      edited.periods[23].cash = 1_000_000;
      edited.summary.closing = 1_000_000;
      const editedPath = `${output}/edited.json`;
      writeFileSync(editedPath, JSON.stringify(edited));
      await chooser.setInputFiles(editedPath);
      await page.waitForFunction(() => document.querySelector('[data-testid="reopen-result"]')?.dataset.reproduced === "false");
      const findings = await reopen.getByTestId("reopen-findings").innerText();
      assert.match(findings, /Dec 2028: the file records USD 1,000,000, its inputs give USD −927,715/);
      assert.equal(await reopen.getByTestId("reopen-error").count(), 0);
      await reopen.screenshot({ path: `${output}/edited-390.png` });
      results.push({ step: "edited file", findings });

      // Recovery: the original download reproduces again.
      await chooser.setInputFiles(file);
      await page.waitForFunction(() => document.querySelector('[data-testid="reopen-result"]')?.dataset.reproduced === "true");
      assert.equal(await chooser.getAttribute("aria-invalid"), null);
      results.push({ step: "recovered", reproduced: true });

      // G02-S15.reproduced: recalculating opens the selected result for a run from the file's inputs, focus on h1.
      await result.getByRole("button", { name: "Recalculate from these inputs" }).click();
      await page.waitForURL(new RegExp(`/models/builder\\?.*run=${runId}`));
      await page.waitForFunction(() => document.activeElement?.tagName === "H1");
      assert.equal((await page.getByTestId("selected-closing").first().textContent()).trim(), "−927,715");
      assert.equal(await page.getByText("Draft differs from this run").count(), 0);
      results.push({ step: "recalculate", run: runId, focus: "h1" });
    }
    await page.close();
  }

  // Comparison file: both run IDs and the delta are reproduced from the base inputs.
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/reports?model=MDL-0007&source=demo&run=RUN-2291&compare=RUN-2292`);
  await page.getByTestId("comparison-report").waitFor();
  const headline = await page.getByTestId("comparison-report-headline").innerText();
  const delta = headline.match(/USD ([\d,]+) higher/)[1];
  const file = await download(page, "comparison.json");
  const reopen = page.getByTestId("report-reopen");
  await reopen.getByLabel("Downloaded report").setInputFiles(file);
  const comparison = reopen.locator('[data-field="comparison"]');
  await comparison.waitFor();
  const text = await comparison.innerText();
  assert.match(text, new RegExp(`Base RUN-2291 minus comparison RUN-2292: USD ${delta} \\(base higher\\)\\. Matches the recorded difference\\.`));
  assert.match(text, /does not carry RUN-2292's inputs/);
  assert.equal(await reopen.getByTestId("reopen-result").getAttribute("data-reproduced"), "true");
  await reopen.screenshot({ path: `${output}/comparison-1440.png` });
  results.push({ step: "comparison", headline, reopened: text.split("\n")[0] });
  await page.close();

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
