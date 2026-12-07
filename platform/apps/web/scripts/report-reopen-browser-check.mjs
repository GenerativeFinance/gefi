// #108 acceptance: export the 3% runway case and reopen the file to verify USD −927,715,
// 20 months and the original run; a comparison file reproduces both run IDs and the delta;
// an edited file is flagged and a foreign file is refused with recovery. 1440/1024/390/320.
import assert from "node:assert/strict";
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
    await page.waitForFunction(() => document.activeElement?.dataset.testid === "reopen-result");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `overflow ${overflow}px at ${width}`);
    const inner = await reopen.evaluate((s) => s.scrollWidth - s.clientWidth);
    assert.ok(inner <= 0, `reader overflow ${inner}px at ${width}`);
    await reopen.screenshot({ path: `${output}/reproduced-${width}.png` });
    results.push({ width, runId, closing: "USD −927,715", runway: "20 months", reproduced: true, overflow });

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
