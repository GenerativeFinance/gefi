import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const fixture = (name) =>
  fileURLToPath(
    new URL("fixtures/cash-receipt/" + name + ".json", import.meta.url),
  );
const run = JSON.parse(readFileSync(fixture("baseline-run"), "utf8"));
const bytes = readFileSync(fixture("baseline-artifact"));
const artifact = JSON.parse(bytes);
const sha256 = createHash("sha256").update(bytes).digest("hex");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const apiRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/control"))
        apiRequests.push(request.url());
    });
    await page.goto(base + "/reports");
    await page
      .getByRole("link", { name: "Inspect a local cash receipt" })
      .click();
    const report = page.getByRole("region", { name: "Private cash report" });
    const preview = page.getByRole("article", { name: "Cash report preview" });
    const table = page.getByRole("region", { name: "Cash report periods" });
    const runFile = page.getByLabel("Cash run record");
    const artifactFile = page.getByLabel("Cash output artifact");
    const inspect = page.getByRole("button", {
      name: "Inspect selected files",
    });
    assert.equal(await report.count(), 0);
    await runFile.setInputFiles(fixture("baseline-run"));
    await artifactFile.setInputFiles(fixture("baseline-artifact"));
    await inspect.click();
    async function prepare() {
      await page.getByLabel("Report purpose").selectOption("Cash planning");
      await page.getByLabel("Intended audience").selectOption("Board review");
      const classification = page.getByLabel("Source classification");
      await classification.selectOption("synthetic");
      await classification.focus();
      await page.keyboard.press("Tab");
      assert.ok(
        await page
          .getByRole("button", { name: "Prepare report preview" })
          .evaluate((element) => element === document.activeElement),
      );
      await page.keyboard.press("Enter");
    }
    await prepare();
    await preview.getByText("Board review", { exact: true }).waitFor();
    await preview.getByText(sha256, { exact: true }).waitFor();
    await preview.getByText("Synthetic example", { exact: true }).waitFor();
    assert.equal(await table.getByRole("row").count(), 25);
    // #108: amounts are formatted from the declared minor digits without losing a digit,
    // the conclusion leads and provenance closes the document, and the contents are listed.
    assert.match(await table.innerText(), /Cash by period, USD with 2 decimal places[\s\S]*Jan 2027\s+90,071,992,547,409\.93/);
    assert.doesNotMatch(await table.innerText(), /9007199254740993/);
    const conclusion = preview.getByTestId("report-conclusion");
    assert.equal(
      await conclusion.innerText(),
      "Over Jan 2027 – Dec 2028, cash closes at USD 90,071,983,255,670.63. Cash stays above zero for the whole period. It stays at or above the USD 500.00 threshold.",
    );
    const last = artifact.result.periods.at(-1).closingMinor;
    await preview.getByText(last, { exact: true }).waitFor();
    const order = await preview.evaluate((article) =>
      [...article.querySelectorAll("h3, h4")].map((h) => h.textContent),
    );
    assert.deepEqual(order, [
      "Cash report · Cash planning",
      "Result",
      "Assumptions from the matched source",
      "Where these figures come from",
      "Method and limitations",
      "Provenance",
      "What this report contains",
    ]);
    assert.equal(await preview.getByTestId("report-contents").locator("li").count(), 8);
    assert.match(await preview.getByTestId("report-assumptions").innerText(), /Opening cash\s+USD 90,071,992,547,409\.93[\s\S]*Receipts growth\s+4% per month/);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    // #1552: each key figure names its artifact field, rule and exact value. This artifact has no crossing, so no month is marked.
    const sources = preview.getByRole("region", { name: "Sources of the key figures" });
    assert.equal(await sources.getByRole("rowheader").count(), 4);
    const sourceText = await sources.innerText();
    for (const part of [artifact.runId, sha256, "result.periods[23].closingMinor", `${last} minor units`, "9007199254740993 ÷ 45000000", "First recorded balance strictly below the USD 500.00 threshold"])
      assert.ok(sourceText.includes(part), part);
    assert.equal(await table.locator("td[colspan]").count(), 0);
    await table.focus();
    assert.ok(
      await table.evaluate((element) => element === document.activeElement),
    );
    if (process.env.WEB_SCREENSHOT_DIR && width !== 1024)
      await page.screenshot({
        path: process.env.WEB_SCREENSHOT_DIR + "/cash-report-" + width + ".png",
      });
    const download = page.getByRole("button", {
      name: "Download private report JSON",
    });
    if (width === 1440) {
      await page.emulateMedia({ media: "print" });
      assert.equal(
        await page
          .getByRole("heading", { name: "Cash receipt inspection" })
          .isVisible(),
        false,
      );
      assert.ok(await table.getByRole("row").last().isVisible());
      assert.ok(await sources.getByRole("row").last().isVisible());
      assert.equal(await page.getByTestId("cash-report-reopen").isVisible(), false);
      // Column headings repeat on every printed page; the raw JSON disclosure is not printed.
      assert.equal(
        await table.locator("thead").evaluate((el) => getComputedStyle(el).display),
        "table-header-group",
      );
      assert.equal(
        await preview.locator("details").evaluate((el) => getComputedStyle(el).display),
        "none",
      );
      const pdf = await page.pdf({ format: "A4" });
      assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
      assert.ok(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length >= 1);
      await page.emulateMedia({ media: "screen" });
      await page.evaluate(() => {
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = () => {
          URL.createObjectURL = create;
          throw new Error("injected export failure");
        };
      });
      await download.click();
      await report
        .getByRole("alert")
        .getByText(/could not prepare the report download/)
        .waitFor();
    }
    const downloaded = page.waitForEvent("download");
    await download.click();
    const file = await downloaded;
    assert.equal(
      file.suggestedFilename(),
      artifact.runId + "-private-cash-report.json",
    );
    const content = JSON.parse(readFileSync(await file.path(), "utf8"));
    assert.equal(content.source.runId, artifact.runId);
    assert.equal(content.source.receiptId, run.receipt.id);
    assert.equal(content.source.manifestId, artifact.manifestId);
    assert.equal(content.source.artifact.sha256, sha256);
    assert.deepEqual(content.assumptions, artifact.input);
    assert.deepEqual(content.result, artifact.result);
    assert.equal(content.audience, "Board review");
    assert.equal(content.classification, "synthetic");
    assert.equal(content.review, "unreviewed");
    assert.equal(content.sharingAuthorization, "unavailable");

    // #1552: reopen the downloaded file and check it against the two source files.
    const reopen = page.getByTestId("cash-report-reopen");
    const savedFile = reopen.getByLabel("Saved report file");
    const checkSaved = reopen.getByRole("button", { name: "Check saved report" });
    const outcome = reopen.getByTestId("cash-report-reopen-result");
    const savedText = readFileSync(await file.path(), "utf8");
    for (const control of [savedFile, checkSaved]) assert.ok((await control.boundingBox()).height >= 44);
    async function checkFile(text, title) {
      await savedFile.setInputFiles({ name: "saved.json", mimeType: "application/json", buffer: Buffer.from(text) });
      assert.equal(await outcome.count(), 0);
      await checkSaved.focus();
      await page.keyboard.press("Enter");
      const heading = outcome.getByRole("heading", { name: title, exact: true });
      await heading.waitFor();
      await page.waitForFunction(() => document.activeElement?.closest("[data-testid=cash-report-reopen-result]"));
      assert.ok(await heading.evaluate((element) => element === document.activeElement));
      assert.equal(await reopen.getByRole("status").innerText(), title + ".");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      return outcome.innerText();
    }
    assert.match(await checkFile(savedText, "The saved report matches the two source files"), /audience Board review[\s\S]*cannot tell[\s\S]*not an approval or permission to share/);
    assert.match(await checkFile(savedText.replace('"unreviewed"', '"approved"'), "The saved report does not match the two source files"), /1 field differs[\s\S]*review[\s\S]*"approved"[\s\S]*"unreviewed"/);
    assert.match(await checkFile(savedText.trimEnd(), "Same values, but the file was changed or saved again"), /not a full match/);
    await checkFile("{", "The saved report could not be checked");
    if (process.env.WEB_SCREENSHOT_DIR && width === 320)
      await page.screenshot({ path: process.env.WEB_SCREENSHOT_DIR + "/cash-report-reopen-320.png", fullPage: true });
    if (width === 1024) {
      // Choosing another source file removes the result with everything else derived from the old one.
      await runFile.setInputFiles(fixture("alternate-run"));
      assert.equal(await reopen.count(), 0);
    }

    if (width === 390) {
      await page.getByLabel("Intended audience").selectOption("Finance team");
      assert.equal(await download.count(), 0);
      const modified = structuredClone(run);
      modified.manifest.body.parameters.input.growthPpm = 9;
      await runFile.setInputFiles({
        name: "modified.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(modified)),
      });
      assert.equal(await preview.count(), 0);
      await inspect.click();
      await prepare();
      await report
        .getByRole("alert")
        .getByText(/assumptions could not be verified/)
        .waitFor();
      assert.equal(await download.count(), 0);
      await runFile.setInputFiles(fixture("proof-required-run"));
      await artifactFile.setInputFiles([]);
      await inspect.click();
      await page
        .getByRole("status")
        .getByText(/Run blocked/)
        .waitFor();
      assert.equal(await report.count(), 0);
      await runFile.setInputFiles(fixture("baseline-run"));
      await artifactFile.setInputFiles(fixture("baseline-artifact"));
      await inspect.click();
      await prepare();
      await preview.waitFor();
    }
    assert.deepEqual(apiRequests, []);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Source-bound cash report verified at " + width + "px");
  }
} finally {
  await browser.close();
}
