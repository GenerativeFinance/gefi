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
const providerOnly = process.argv.includes("--provider-only");
page.on("pageerror", (error) => errors.push(String(error)));
page.on("dialog", (dialog) => dialog.accept());
async function openPreflight(page) {
  const summary = page.getByText("Inspect the selected dataset version and its separate preflight", { exact: true });
  await summary.waitFor();
  if (!(await summary.evaluate((node) => node.parentElement.open))) {
    await summary.focus();
    await page.keyboard.press("Enter");
  }
  assert.equal(await summary.evaluate((node) => node.parentElement.open), true, "preflight disclosure opens by keyboard");
}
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
      ["Typed schema (name:type:unit, comma-separated)", "amount:number:USD,loan_status_12m:string:status"],
      ["Location description", "Illustrative local source"],
      ["Rights / license reference", "Pending custodian approval"],
      ["Artifact origin reference", "provider-batch-1130"],
      ["Proposed publication time (ISO UTC)", "2026-12-03T00:00:00Z"],
    ])
      await region.getByLabel(label, { exact: true }).fill(value);
    await region.getByLabel("Proposed storage boundary", { exact: true }).selectOption("participant_local");
    await region.getByLabel("Requested purpose", { exact: true }).selectOption("evaluation");
    const save = region.getByRole("button", { name: "Keep unregistered metadata draft" });
    const submit = region.getByRole("button", { name: "Submit to provider review · unavailable" });
    const writes = [];
    const watchWrites = (request) => { if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/api/")) writes.push(request.url()); };
    page.on("request", watchWrites);
    assert.equal(await submit.isDisabled(), true);
    for (const [id, bad, good] of [
      ["meta-columns", "amount:number", "amount:number:USD,loan_status_12m:string:status"],
      ["meta-artifactOrigin", "", "provider-batch-1130"],
      ["meta-publicationTime", "2026-11-30T12:00:00Z", "2026-12-03T00:00:00Z"],
    ]) {
      const field = page.locator(`#${id}`);
      await field.fill(bad);
      await save.focus();
      await page.keyboard.press("Enter");
      await region.getByRole("alert").filter({ hasText: "Correct the marked metadata fields." }).waitFor();
      assert.equal(await field.getAttribute("aria-invalid"), "true");
      assert.equal(await page.evaluate(() => document.activeElement?.id), id);
      assert.equal(await region.getByRole("link", { name: /LOCAL-DATA-/ }).count(), 0);
      await field.fill(good);
    }
    const purpose = region.getByLabel("Requested purpose", { exact: true });
    await purpose.selectOption("");
    await save.focus();
    await page.keyboard.press("Enter");
    await page.locator("#meta-purpose:focus").waitFor();
    assert.equal(await purpose.getAttribute("aria-invalid"), "true");
    await purpose.selectOption("evaluation");
    await save.focus();
    await page.keyboard.press("Tab");
    assert.equal(await submit.evaluate((element) => element === document.activeElement), false);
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
    const pending = region.getByRole("region", { name: "This draft is not a usable dataset version" });
    await pending.waitFor();
    const summary = await pending.innerText();
    assert.match(summary, /amount:number:USD, loan_status_12m:string:status/);
    assert.match(summary, /provider-batch-1130/);
    assert.match(summary, /Proposed publication time \(UTC\)\s+2026-12-03T00:00:00Z/);
    assert.match(summary, /Requested purpose\s+evaluation/);
    assert.match(summary, /pending local review.*unsubmitted and unpublished/);
    assert.deepEqual(writes, [], "provider draft and unavailable submission make no API writes");
    page.off("request", watchWrites);
    if (providerOnly) {
      await page.reload();
      await page.getByRole("heading", { name: "Dataset version unavailable in this session" }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("dataset"), localKey);
      checks.push({ width, proposal: "Malformed fields rejected, valid proposal kept only in the tab",
        publication: "Unsubmitted and unpublished after the proposed date",
        reload: "The exact local proposal expired on refresh" });
      continue;
    }

    await region
      .getByRole("link", { name: "Federation readiness", exact: true })
      .click();
    await page.waitForURL(url => url.pathname === "/federations" && url.searchParams.get("dataset") === localKey);
    // /federations leads with the readiness view; the workbench preflight sits in a collapsed disclosure.
    await openPreflight(page);
    await region
      .getByRole("button", { name: "Inspect selected compatibility" })
      .click();
    await region
      .getByRole("heading", { name: "Compatibility blocked", exact: true })
      .waitFor();
    await region.getByLabel("Exact dataset version").selectOption("DS-0102@3");
    await region.getByRole("button", { name: "Open dataset version" }).click();
    await page.waitForURL(url => url.searchParams.get("dataset") === "DS-0102@3");
    await openPreflight(page);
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
      journeys: checks.length,
      widths: checks.map(({ width }) => width),
      pageErrors: errors.length,
      evidence: output,
    }),
  );
} finally {
  await browser.close();
}
