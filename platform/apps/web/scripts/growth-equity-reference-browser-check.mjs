import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
const report = JSON.parse(readFileSync(new URL("../src/lib/m8/fixtures/growth-equity-825-observed.json", import.meta.url)));
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3246";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s14-142-browser";
mkdirSync(output, { recursive: true });
const captureScreenshots = process.env.WEB_TEST_CAPTURE_SCREENSHOTS !== "0";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", error => errors.push(String(error)));
const path = "/evaluation/growth-equity-reference";
const selected = page.getByRole("region", { name: "Selected growth-equity scenario", exact: true });
const funding = page.getByRole("region", { name: "Financing cash recipients", exact: true });
async function choose(id) {
  await page.getByLabel("Reference scenario or unavailable state", { exact: true }).selectOption(id);
  await page.getByRole("button", { name: "Open recorded scenario", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("case") === id);
}
async function assertCase(id) {
  await page.waitForFunction(id => document.querySelector('[aria-label="Selected growth-equity scenario"]')?.getAttribute("data-case") === id, id);
  const record = id.startsWith("bridge-") ? report.bridgeTransactions.find(c => `bridge-${c.case}` === id) : report.cases.find(c => c.id === id);
  await page.getByText("Selected evidence identity and limits", { exact: true }).click();
  assert.equal(await page.getByTestId("output-digest").innerText(), record.validation.artifactSha256);
  assert.equal(await page.getByTestId("configuration-digest").innerText(), record.validation.configurationSha256);
  await page.getByText("Selected evidence identity and limits", { exact: true }).click();
}
try {
  await page.goto(base + "/evaluation", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Inspect growth equity financing and exits", exact: true }).click();
  await page.waitForURL(url => url.pathname === path);
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + path + "?case=mixed", { waitUntil: "networkidle" });
    await assertCase("mixed");
    assert.ok((await funding.innerText()).includes("1.50 USD (150 minor units)"));
    assert.equal(await page.getByTestId("investor-exit").innerText(), "2.00 USD (200 minor units)");
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `${width}: document overflow ${scroll}/${client}`);
    if (captureScreenshots) await page.screenshot({ path: `${output}/mixed-${width}.png`, fullPage: true });
    await choose("mixed-preference-shortfall");
    await assertCase("mixed-preference-shortfall");
    assert.ok((await selected.locator('[data-stakeholder="investorPrimary"]').innerText()).includes("0.50 USD (50 minor units)"));
    assert.ok((await selected.locator('[data-stakeholder="investorSecondary"]').innerText()).includes("0.00 USD (0 minor units)"));
    await choose("bridge-upside");
    await assertCase("bridge-upside");
    assert.equal(await page.getByTestId("investor-exit").innerText(), "3.58 USD (358 minor units)");
    assert.ok((await funding.innerText()).includes("2.00 USD (200 minor units)"));
    await choose("secondary-cannot-fund-issuer-gap");
    assert.equal(await page.getByTestId("investor-exit").innerText(), "Unavailable: issuer funding gap");
    await choose("unresolved-terms");
    await page.getByRole("heading", { name: "Scenario result unavailable", exact: true }).waitFor();
    assert.equal(await selected.count(), 0);
    assert.equal(await page.getByTestId("output-digest").count(), 0);
    if (captureScreenshots && width === 390) await page.screenshot({ path: `${output}/unresolved-${width}.png`, fullPage: true });
  }
  await choose("wide-secondary");
  await assertCase("wide-secondary");
  assert.ok((await funding.innerText()).includes("180143985094819860 minor units"));
  await choose("bridge-base");
  await choose("bridge-upside");
  await page.goBack();
  await assertCase("bridge-base");
  await page.getByLabel("Reference scenario or unavailable state", { exact: true }).selectOption("mixed-preference-shortfall");
  await page.getByRole("button", { name: "Open recorded scenario", exact: true }).click();
  await page.getByLabel("Reference scenario or unavailable state", { exact: true }).selectOption("bridge-upside");
  await page.getByRole("button", { name: "Open recorded scenario", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("case") === "bridge-upside");
  await assertCase("bridge-upside");
  await page.goto(base + path + "?case=unknown", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Scenario result unavailable", exact: true }).waitFor();
  assert.equal(await selected.count(), 0);
  await choose("mixed");
  await assertCase("mixed");
  await page.getByLabel("Reference scenario or unavailable state", { exact: true }).focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.getByRole("button", { name: "Open recorded scenario", exact: true }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Enter");
  await assertCase("mixed");
  await page.waitForLoadState("networkidle");
  const table = page.getByRole("region", { name: "Stakeholder payout table", exact: true });
  await table.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await table.evaluate(el => el === document.activeElement), true);
  const beforeScroll = await table.evaluate(el => el.scrollLeft);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector('[aria-label="Stakeholder payout table"]')?.scrollLeft > 0);
  assert.ok(await table.evaluate(el => el.scrollLeft) > beforeScroll);
  assert.notEqual(await page.getByRole("region", { name: "Stakeholder payout table", exact: true }).evaluate(el => getComputedStyle(el).outlineStyle), "none");
  assert.deepEqual(errors, []);
  const summary = { scope: "pinned_synthetic_reference_display_only", widths: [1440,1024,390], browser: browser.version(), pageErrors: errors, capturedScreenshots: captureScreenshots,
    cases: ["mixed", "mixed-preference-shortfall", "bridge-upside", "issuer-funding-gap", "unresolved-terms-ui-fixture", "wide-secondary", "back-restoration", "rapid-switch", "unknown-selection", "recovery", "keyboard-submit-table-focus"], sourceHead: "f5d37c71b86051d3e88bd628cb90dc1afba2a066" };
  writeFileSync(`${output}/summary.json`, JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
} finally { await browser.close(); }
