import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:31118";
const out = process.env.WEB_TEST_EVIDENCE ?? "/private/tmp/gefi-s09-118-browser";
const evidence = JSON.parse(readFileSync(new URL("../src/lib/site/commodity-coverage.json", import.meta.url)));
// The label follows the recorded state of the model in the register.
const { evidenceState } = JSON.parse(readFileSync(new URL("../../../docs/financial/model-evidence-register.json", import.meta.url))).models.find(({ slug }) => slug === "commodities-flow-nowcast");
const label = { experiment_passed: "Synthetic experiment passed", experiment_failed: "Experiment failed", no_admitted_evidence: "Research specification" }[evidenceState];
assert.ok(label, evidenceState);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${base}/explore/models/commodities-flow-nowcast`);
    assert.equal(await page.getByRole("button", { name: "Run · not available", exact: true }).isDisabled(), true);
    // #1280 PR 1: the evidence chip is the register label from the #1289 contract, linked to the legend.
    assert.equal(await page.getByRole("link", { name: new RegExp(`^Evidence: ${label} · `) }).first().getAttribute("href"), `/resources/evidence-labels#model-${label.toLowerCase().replaceAll(" ", "-")}`);
    const jump = page.getByRole("link", { name: "Read coverage and evidence", exact: true });
    await jump.focus(); await jump.press("Enter");
    await page.waitForURL(url => url.hash === "#coverage");
    assert.equal(new URL(page.url()).hash, "#coverage");
    const panel = page.getByTestId("commodity-coverage");
    const text = await panel.innerText();
    for (const phrase of ["not a live corridor map", "not real terminals", "final-small", "final-large", "2025-01-06", "2025-06-16",
      "2025-W02–2025-W25", "2025-01-16", "2025-06-26", "not historical provider receipt timestamps", "synthetic-north", "synthetic-south",
      "2024-W08", "2024-W11", "2024-03-18T07:59:59Z", "2024-03-19T12:00:00Z", "synthetic-restricted-satellite",
      "2024-01-01", "2024-12-31", "2025-02-25", "2026-07-31", "metadata, not vessel observation rows",
      "Cargo field is a type code", "recorded official inspection references", "2024-03-21", "2024-03-28", "2024-04-04",
      "2026-11-26", "2026-12-03", "2026-12-06T10:27:15Z", "no cargo quantities or missing-volume estimates"]) assert.ok(text.includes(phrase), phrase);
    const historical = panel.getByTestId("commodity-usda-scope");
    assert.ok((await historical.innerText()).includes("Pacific Northwest · Wheat"));
    assert.ok((await historical.innerText()).includes("Mississippi Gulf · Corn"));
    assert.ok((await historical.innerText()).includes("Mississippi Gulf · Soybeans"));
    assert.equal(await panel.locator("table").count(), 0);
    assert.equal(await panel.locator('input[type="file"]').count(), 0);
    assert.equal(await panel.locator("form").count(), 0);
    const summary = panel.locator("summary");
    await summary.focus(); await summary.press("Enter");
    assert.equal(await summary.evaluate(element => element.parentElement.open), true);
    for (const source of evidence.sources) {
      const link = panel.getByRole("link", { name: source.label, exact: true });
      assert.equal(await link.getAttribute("href"), source.url);
      assert.ok((await panel.innerText()).includes(source.sha256));
    }
    await summary.focus(); await page.keyboard.press("Tab");
    const firstSource = panel.getByRole("link", { name: evidence.sources[0].label, exact: true });
    assert.equal(await firstSource.evaluate(element => element === document.activeElement), true);
    const size = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(size.document <= size.inner + 1, JSON.stringify(size));
    const box = await panel.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= size.inner + 1);
    await panel.screenshot({ path: `${out}/commodity-coverage-${width}.png` });
    const before = await panel.getByTestId("commodity-fictional-study").innerText();
    await page.reload(); assert.equal(await panel.getByTestId("commodity-fictional-study").innerText(), before);
    await page.goBack(); await page.goForward();
    assert.equal(await panel.getByTestId("commodity-fictional-study").innerText(), before);
    assert.deepEqual(errors, []);
    observations.push({ width, coveredPortsDatesAndSourceCategories: true, fictionalVersusOfficialRecords: true,
      disabledRun: true, keyboardCoverageLinkAndDisclosure: true, exactSourceHrefsAndHashes: true,
      noNumericReaderOrEligibilityControls: true, reloadAndBackForward: true, ...size, pageErrors: errors });
    await page.close();
  }
  writeFileSync(`${out}/browser.json`, JSON.stringify({ base, browserVersion: browser.version(), sourceRevision: process.env.TEST_SOURCE_REVISION ?? null,
    observations, limitations: ["Headless Chromium only; no deployed, screen-reader, authorized runtime or provider/source acceptance.",
      "No source eligibility or missing-volume calculation was executed by this explanation."] }, null, 2) + "\n");
  console.log(JSON.stringify(observations, null, 2));
} finally { await browser.close(); }
