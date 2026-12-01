import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-data";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage();
const errors = [];
const checks = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("dialog", (dialog) => dialog.accept());
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/data");
    const region = page.getByRole("region", {
      name: "Connected dataset and evidence demo",
    });
    await region
      .getByRole("button", { name: "Keep unregistered metadata draft" })
      .click();
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "meta-name",
    );
    for (const [label, value] of [
      ["Dataset name", "Example metadata " + "LongName".repeat(25)],
      ["Metadata owner", "Demo custodian"],
      ["Schema column names, comma-separated", "amount,loan_status_12m"],
      ["Location description", "Illustrative local source"],
      ["Rights / license reference", "Pending custodian approval"],
    ])
      await region.getByLabel(label, { exact: true }).fill(value);
    await region
      .getByRole("button", { name: "Keep unregistered metadata draft" })
      .click();
    await region
      .getByRole("status")
      .filter({ hasText: /LOCAL-DATA-[a-f0-9-]+@1 retained/ })
      .waitFor();
    await region
      .getByRole("button", { name: "Keep unregistered metadata draft" })
      .click();
    await region
      .getByRole("status")
      .filter({ hasText: "no duplicate was created" })
      .waitFor();
    await region
      .getByRole("link", { name: /LOCAL-DATA-[a-f0-9-]+ v1 · Example metadata/ })
      .click();
    await page.waitForURL(/LOCAL-DATA-/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "long dataset name reflows");
    const localKey = new URL(page.url()).searchParams.get("dataset");
    await region
      .getByRole("link", { name: "Federation readiness", exact: true })
      .click();
    await region
      .getByRole("button", { name: "Inspect selected compatibility" })
      .click();
    await region
      .getByRole("heading", { name: "Compatibility blocked", exact: true })
      .waitFor();
    await region.getByLabel("Exact dataset version").selectOption("DS-0102@3");
    await region.getByRole("button", { name: "Open dataset version" }).click();
    await page.waitForURL(url => url.searchParams.get("dataset") === "DS-0102@3");
    await region.getByText(/Metadata-only demo.*DS-0102 v3/).first().waitFor();
    assert.equal(await region.getByLabel("Exact dataset version").locator(`option[value="${localKey}"]`).count(),1);
    await region
      .getByRole("button", { name: "Inspect selected compatibility" })
      .click();
    await region
      .getByRole("heading", {
        name: "Fixture metadata compatible; execution unavailable",
      })
      .waitFor();
    await region.getByLabel("Require proof for classifier training").check();
    await region
      .getByRole("button", { name: "Inspect selected compatibility" })
      .click();
    await region
      .getByRole("heading", { name: "Compatibility blocked", exact: true })
      .waitFor();
    await region.getByLabel("Preview Harbor dropout (fixture only)").check();
    await region
      .getByRole("status")
      .filter({ hasText: "0 of 4 fixture participants" })
      .waitFor();
    assert.equal(
      await region
        .getByRole("button", {
          name: "Start federation · service integration unavailable",
        })
        .isDisabled(),
      true,
    );
    await region
      .getByRole("link", { name: "Evidence inspection", exact: true })
      .click();
    await region.getByRole("button", { name: "Inspect metadata only" }).click();
    await region
      .getByRole("heading", { name: "malformed", exact: true })
      .waitFor();
    await region.getByRole("button", { name: "Load labelled example" }).click();
    await region.getByRole("button", { name: "Inspect metadata only" }).click();
    await region
      .getByRole("heading", { name: "verifier unavailable", exact: true })
      .waitFor();
    await region
      .getByLabel("JSON metadata (maximum 64 KiB; no raw data or secrets)")
      .fill(
        JSON.stringify({
          runId: "wrong",
          modelId: "MDL-0012",
          modelVersion: "0.5",
          statementId: "fake",
          verified: true,
        }),
      );
    await region.getByRole("button", { name: "Inspect metadata only" }).click();
    await region
      .getByRole("heading", { name: "mismatched", exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
      true,
    );
    await page.screenshot({
      path: `${output}/evidence-${width}.png`,
      fullPage: true,
    });
    checks.push({
      width,
      metadataDraft: "validated and deduplicated",
      preflight: "separate compatibility and blocked execution",
      dropout: "quorum stays blocked",
      evidence: "malformed/mismatched/unavailable remain distinct",
    });
  }
  await page.goto(base + "/data?dataset=LOCAL-DATA-1%401");
  await page
    .getByRole("heading", {
      name: "Dataset version unavailable in this session",
    })
    .waitFor();
  assert.deepEqual(errors, []);
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(
      {
        checks,
        reload: "missing local version not substituted",
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      journeys: 3,
      widths: [1440, 1024, 390],
      pageErrors: errors.length,
      evidence: output,
    }),
  );
} finally {
  await browser.close();
}
