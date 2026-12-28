import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3372";
const output = process.env.WEB_TEST_EVIDENCE || mkdtempSync(join(tmpdir(), "gefi-report-print-"));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const tidy = (value) => value.replace(/\s+/g, " ").trim();

try {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.printCalls = 0;
    window.print = () => { window.printCalls += 1; };
  });
  await page.goto(base + "/reports");
  const builder = page.getByTestId("report-builder");
  const print = builder.getByRole("button", { name: "Print local preview" });
  const preview = builder.getByTestId("rb-preview");
  const title = "Model evidence for the credit committee covering the retained out-of-time test period and open review conditions";
  assert.equal(await print.count(), 0);
  await builder.getByRole("radio", { name: /Model evidence report/ }).check();
  await builder.getByLabel("Title").fill(title);
  await builder.getByLabel("Purpose (required)").fill("Brief the credit committee on readiness");
  await builder.getByRole("radio", { name: /Named recipients/ }).check();
  await builder.getByRole("checkbox", { name: "Tomás Weber" }).check();
  await builder.getByRole("button", { name: "Generate preview" }).click();
  await preview.waitFor();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const { documentWidth, viewportWidth, reportWidth, reportClientWidth } = await preview.evaluate((report) => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      reportWidth: report.scrollWidth,
      reportClientWidth: report.clientWidth,
    }));
    assert.ok(documentWidth <= viewportWidth, `document fits the ${width} px viewport`);
    assert.ok(reportWidth <= reportClientWidth, `report content fits at ${width} px`);
    const readback = tidy(await preview.innerText());
    assert.ok(readback.includes(title));
    assert.ok(readback.includes("Out-of-time evaluation, Jan–Jun 2025 test set"));
    assert.match(readback, /Authorized report version Unavailable in this local builder/);
  }

  await builder.getByRole("button", { name: "Simulate a source change" }).click();
  assert.equal(await print.count(), 0, "a stale preview has no print action");
  await builder.getByRole("button", { name: "Generate historical preview" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    builder.getByRole("button", { name: "Download preview (JSON)" }).click(),
  ]);
  const json = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(json.title, title);
  assert.equal(json.sourceStatus, "historical");
  assert.equal(json.audience.visibility, "named");
  assert.equal(json.audience.delivered, false);
  await builder.getByRole("button", { name: "Download preview (JSON)" }).focus();
  await page.keyboard.press("Tab");
  assert.equal(await print.evaluate((button) => button === document.activeElement), true);
  assert.notEqual(await print.evaluate((button) => getComputedStyle(button).outlineStyle), "none");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.printCalls), 1);

  // A narrow sheet exercises a real page break in the Chromium print engine.
  // Extract the text from the PDF to catch clipped headings and missing continuation context.
  const pdf = join(output, "historical-model-evidence.pdf");
  await page.pdf({ path: pdf, width: "148mm", height: "132mm", margin: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" } });
  const pages = execFileSync("pdftotext", [pdf, "-"], { encoding: "utf8" }).split("\f").map(tidy).filter(Boolean);
  assert.ok(pages.length >= 2, "the narrow paper size must exercise pagination");
  for (const [index, text] of pages.entries()) {
    assert.ok(text.includes(json.title + " · historical sources"), `page ${index + 1} preserves the title and historical state`);
    assert.ok(text.includes(json.period), `page ${index + 1} preserves the period`);
    assert.ok(text.includes("Named recipients: Tomás Weber · not sent"), `page ${index + 1} preserves the disclosure scope`);
    assert.doesNotMatch(text, /Build a report|Print local preview|Simulate a source change/);
  }
  for (const source of json.sources) assert.ok(pages[0].includes(`${source.id} · ${source.kind} · ${source.version}`));
  assert.ok(pages[0].includes("Out-of-time evaluation, Jan–Jun 2025 test set"));
  const allText = pages.join(" ");
  assert.match(allText, /Authorized report version Unavailable in this local builder/);
  assert.match(allText, /demo fixture data · simulated compute · not reviewed · no proof/);
  assert.ok(allText.includes(json.sourceWarnings[0]));
  assert.ok(allText.includes(json.redaction));
  assert.deepEqual(errors, []);
  console.log(`Verified 390/320 px, keyboard printing and ${pages.length} PDF pages with repeated identity. PDF: ${pdf}`);
} finally {
  await browser.close();
}
