import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3236";
const fixture = (name) =>
  fileURLToPath(
    new URL("fixtures/cash-receipt/" + name + ".json", import.meta.url),
  );
const run = (name) => JSON.parse(readFileSync(fixture(name + "-run")));
const baseline = run("baseline");
const baselineBytes = readFileSync(fixture("baseline-artifact"));
const alternate = run("alternate");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));

try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/reports");
    await page
      .getByRole("link", { name: "Inspect a local cash receipt" })
      .click();
    const area = page.getByRole("region", {
      name: "Local cash receipt inspection",
    });
    const record = area.getByLabel("Cash run record");
    const output = area.getByLabel("Cash output artifact");
    const inspect = area.getByRole("button", {
      name: "Inspect selected files",
    });
    const exportButton = area.getByRole("button", {
      name: "Download matched artifact bytes",
    });
    await record.setInputFiles(fixture("baseline-run"));
    await inspect.click();
    await area
      .getByRole("alert")
      .filter({ hasText: "Choose the output artifact" })
      .waitFor();
    await output.setInputFiles(fixture("baseline-artifact"));
    await inspect.focus();
    await inspect.press("Enter");
    await area
      .getByRole("heading", { name: "Files match the supplied receipt" })
      .waitFor();
    assert.equal(
      await area.getByText(baseline.runId, { exact: true }).count(),
      1,
    );
    const rows = area.locator("tbody tr");
    assert.equal(await rows.count(), 24);
    assert.equal(
      await rows.first().locator("td").nth(1).textContent(),
      "9007199254740993",
    );
    assert.equal(await rows.last().getByText("2029-01-01").count(), 1);
    const display = area.getByLabel("Amount display");
    await display.selectOption("currency");
    assert.equal(await rows.first().locator("td").nth(1).textContent(), "90,071,992,547,409.93 USD");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.evaluate(() => {
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = () => {
        URL.createObjectURL = create;
        throw new Error("fixture export failure");
      };
    });
    await exportButton.click();
    await area
      .getByRole("alert")
      .filter({ hasText: "could not prepare" })
      .waitFor();
    const downloading = page.waitForEvent("download");
    await exportButton.click();
    const file = await downloading;
    assert.equal(
      file.suggestedFilename(),
      baseline.runId + "-cash-artifact.json",
    );
    assert.deepEqual(readFileSync(await file.path()), baselineBytes);
    await display.selectOption("minor");
    assert.equal(await rows.first().locator("td").nth(1).textContent(), "9007199254740993");
    await record.setInputFiles(fixture("alternate-run"));
    assert.equal(await exportButton.count(), 0);
    assert.equal(await rows.count(), 0);
    await inspect.click();
    await area
      .getByRole("alert")
      .filter({ hasText: /Artifact (byte length|SHA-256) differs/ })
      .waitFor();
    await output.setInputFiles(fixture("alternate-artifact"));
    await inspect.click();
    await area.getByText(alternate.runId, { exact: true }).waitFor();
    await record.setInputFiles(fixture("proof-required-run"));
    await output.setInputFiles([]);
    await inspect.click();
    await area
      .getByRole("status")
      .filter({ hasText: "Run blocked · UNSUPPORTED_CAPABILITY" })
      .waitFor();
    assert.equal(await exportButton.count(), 0);
  }
  await page.goto(base + "/reports/cash-receipt");
  const changed = Buffer.from(baselineBytes);
  changed[changed.indexOf("9007199254740993")] = 0x38;
  assert.equal(changed.length, baselineBytes.length);
  await page.getByLabel("Cash run record").setInputFiles(fixture("baseline-run"));
  await page.getByLabel("Cash output artifact").setInputFiles({name:"changed.json", mimeType:"application/json",buffer:changed});
  await page.getByRole("button",{name:"Inspect selected files"}).click();
  await page.getByRole("alert").filter({hasText:"Artifact SHA-256 differs"}).waitFor();

  await page
    .getByLabel("Cash run record")
    .setInputFiles(fixture("baseline-run"));
  await page
    .getByLabel("Cash output artifact")
    .setInputFiles(fixture("baseline-artifact"));
  await page.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = (...args) =>
      new Promise((resolve) => {
        globalThis.releaseFixtureDigest = async () => {
          resolve(await digest(...args));
          await new Promise(requestAnimationFrame);
        };
      });
  });
  await page.getByRole("button", { name: "Inspect selected files" }).click();
  await page.waitForFunction(
    () => typeof globalThis.releaseFixtureDigest === "function",
  );
  await page.getByRole("button", { name: "Cancel inspection" }).click();
  await page.evaluate(() => globalThis.releaseFixtureDigest());
  assert.equal(
    await page
      .getByRole("button", { name: "Download matched artifact bytes" })
      .count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      widths: [1440, 1024, 390],
      run: baseline.runId,
      scope: baseline.manifest.body.scope,
      alternate: alternate.runId,
      checked: [
        "24 exact periods",
        "unsafe-integer precision preserved",
      "recorded currency display switch",
        "missing output",
        "context replacement",
        "cross-project mismatch",
        "same-size digest mismatch",
        "proof block",
        "byte-identical download",
        "export retry",
        "late result after cancel",
      ],
      errors,
    }),
  );
} finally {
  await browser.close();
}
