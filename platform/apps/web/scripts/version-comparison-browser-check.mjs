import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const fixtures = JSON.parse(
  readFileSync(
    new URL("fixtures/version-comparison.json", import.meta.url),
    "utf8",
  ),
);
const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const model = "/models/startup-runway-tracker";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 768, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + model);
    await page
      .getByRole("link", { name: "Compare local version records" })
      .click();
    const compare = page.getByRole("button", {
      name: "Compare selected versions",
    });
    const result = page.getByRole("region", { name: "Version differences" });
    const table = page.getByRole("table", {
      name: "Values from the selected version and manifest records",
    });
    async function select(label, record) {
      await page.getByLabel(label, { exact: true }).setInputFiles({
        name: "fixture.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(record)),
      });
    }
    async function selectComparison(pair) {
      await select("Comparison version", pair.version);
      await select("Comparison manifest", pair.manifest);
    }
    await select("Baseline version", fixtures.baseline.version);
    await select("Baseline manifest", fixtures.baseline.manifest);
    await selectComparison(fixtures.comparison);
    await page.getByLabel("Comparison manifest", { exact: true }).focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await compare.evaluate((element) => element === document.activeElement),
      true,
    );
    await page.keyboard.press("Enter");
    await table.waitFor();
    await result
      .getByText(fixtures.baseline.manifest.manifestId, { exact: true })
      .waitFor();
    await result
      .getByText(fixtures.comparison.manifest.manifestId, { exact: true })
      .waitFor();
    const parameters = table.getByRole("row", { name: /Run parameters/ });
    assert.match(
      await parameters.innerText(),
      /9007199254740993.*9007199254740994/s,
    );
    await parameters.getByText("Recalculate", { exact: true }).waitFor();
    await result
      .getByText(/baseline results remain tied to its original inputs/)
      .waitFor();
    await table
      .getByRole("row", { name: /Referenced evidence IDs/ })
      .getByText("Check review", { exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(
      await page
        .getByRole("region", { name: "Version comparison table" })
        .evaluate((element) => element === document.activeElement),
      true,
    );
    if (width === 390) {
      await selectComparison(fixtures.foreign);
      assert.equal(await result.count(), 0);
      await compare.click();
      await page
        .getByRole("alert")
        .getByText(/different tenant or project/)
        .waitFor();
      await selectComparison(fixtures.wrong);
      await compare.click();
      await page
        .getByRole("alert")
        .getByText(/identities disagree/)
        .waitFor();
      await selectComparison(fixtures.baseline);
      await compare.click();
      await page
        .getByRole("alert")
        .getByText(/distinct immutable versions/)
        .waitFor();
      await selectComparison(fixtures.comparison);
      const tampered = structuredClone(fixtures.comparison.manifest);
      tampered.body.sourceRevision =
        fixtures.baseline.manifest.body.sourceRevision;
      await select("Comparison manifest", tampered);
      await compare.click();
      await page
        .getByRole("alert")
        .getByText(/digest validation/)
        .waitFor();
      await selectComparison(fixtures.comparison);
      await compare.click();
      await table.waitFor();
      await page.getByRole("button", { name: "Clear selected files" }).click();
      assert.equal(await result.count(), 0);
      assert.equal(
        await page.getByLabel("Baseline version", { exact: true }).inputValue(),
        "",
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Version comparison verified at " + width + "px");
  }
} finally {
  await browser.close();
}
