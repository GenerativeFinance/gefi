// #400: a filtered or empty search must never leave actions for a hidden model or guide.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s08-search-selection";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage();
const errors = [];
const checks = [];
page.on("pageerror", (error) => errors.push(String(error)));
const region = () => page.getByRole("region", { name: "Connected module demo" });
const focusedName = () =>
  page.evaluate(() => {
    const el = document.activeElement;
    return `${el?.tagName}:${el?.getAttribute("type") || ""}:${el?.textContent?.trim() || ""}`;
  });
async function noModelActions(label) {
  assert.equal(await region().getByRole("button", { name: "Keep license-use draft" }).count(), 0, label);
  assert.equal(await region().getByRole("link", { name: "Inspect this exact model capability" }).count(), 0, label);
  checks.push(label);
}
try {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    // Marketplace: zero-result text search.
    await page.goto(base + "/marketplace");
    const search = region().getByRole("searchbox", { name: "Search demo catalogue" });
    await search.fill("no-matching-model-xyz");
    await region().getByRole("heading", { name: "No matching descriptors" }).waitFor();
    await region().getByRole("heading", { name: "Selected model is outside this search" }).waitFor();
    assert.match(await region().getByRole("status").first().innerText(), /^0 of \d+ demo descriptors match/);
    await noModelActions(`${width}: zero-result search hides Atlas actions`);
    await page.screenshot({ path: `${output}/marketplace-zero-result-${width}.png`, fullPage: true });
    // Keyboard: Tab from search reaches the class filter, then the clear control beside the empty state.
    await search.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.match(await focusedName(), /^BUTTON:button:Clear catalogue search and class filter/);
    await page.keyboard.press("Enter");
    assert.equal(await search.inputValue(), "");
    assert.match(await focusedName(), /^INPUT:search:/);
    await region().getByRole("button", { name: "Keep license-use draft" }).waitFor();
    checks.push(`${width}: keyboard clear restores list and focuses search`);
    // Repeating an empty search never creates a draft.
    for (let i = 0; i < 2; i++) {
      await search.fill("no-matching-model-xyz");
      await noModelActions(`${width}: repeated empty search ${i + 1} offers no draft`);
    }
    assert.equal(await page.getByText("Unsubmitted draft kept in browser memory").count(), 0);
    await search.fill("");
    // A class filter that excludes the selected (deterministic) model.
    await region().getByLabel("Model class").selectOption("generative");
    await region().getByRole("heading", { name: "Selected model is outside this search" }).waitFor();
    await noModelActions(`${width}: excluding class filter hides Atlas actions`);
    await region().getByRole("button", { name: /^Return to Atlas cash-flow & runway/ }).click();
    assert.equal(await region().getByLabel("Model class").inputValue(), "");
    await region().getByRole("button", { name: "Keep license-use draft" }).waitFor();
    checks.push(`${width}: explicit return restores Atlas before any draft`);
    // Selecting another matching result opens that result.
    await search.fill("MDL-0012");
    const result = region().getByRole("listitem").getByRole("button").first();
    const label = await result.innerText();
    await result.click();
    const heading = region().getByRole("heading", { level: 2 }).filter({ hasText: label.split(" · ")[0] });
    await heading.waitFor();
    await region().getByRole("button", { name: "Keep license-use draft" }).waitFor();
    checks.push(`${width}: selecting a matching result opens it with its own actions`);
    // Learning: a query excluding the open guide hides its actions.
    await page.goto(base + "/learn?guide=runway");
    const guideSearch = region().getByRole("searchbox", { name: "Search task guides" });
    await guideSearch.fill("metadata");
    await region().getByRole("heading", { name: "Open guide is outside this search" }).waitFor();
    assert.equal(await region().getByRole("link", { name: "Open the supported demo step" }).count(), 0);
    assert.equal(await region().getByRole("button", { name: "Mark read in this session" }).count(), 0);
    checks.push(`${width}: excluding guide search hides runway actions`);
    await guideSearch.fill("no-guide");
    await region().getByRole("heading", { name: "No matching guides" }).waitFor();
    assert.equal(await region().getByRole("link", { name: "Open the supported demo step" }).count(), 0);
    await page.screenshot({ path: `${output}/learning-zero-result-${width}.png`, fullPage: true });
    await region().getByRole("button", { name: "Clear guide search" }).click();
    assert.match(await focusedName(), /^INPUT:search:/);
    await region().getByRole("link", { name: "Open the supported demo step" }).waitFor();
    checks.push(`${width}: clearing guide search restores runway and focuses search`);
  }
  assert.deepEqual(errors, []);
  const report = { url: base, viewports: [1440, 390], checks: checks.length, pageErrors: errors.length, evidence: output };
  writeFileSync(`${output}/report.json`, JSON.stringify({ ...report, checkList: checks }, null, 2));
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
