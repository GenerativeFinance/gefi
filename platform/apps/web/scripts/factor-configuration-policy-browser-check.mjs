import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { factorPolicySources } from "../src/lib/m8/factor-configuration-policy.ts";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:31179";
const out = process.env.WEB_TEST_EVIDENCE ?? "/private/tmp/gefi-s09-179-browser";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [], apiRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url()); });
    await page.goto(`${base}/models?q=GF-M67`);
    await page.getByRole("link", { name: "Multifactor Ranking Engine", exact: true }).click();
    await page.waitForURL(url => url.pathname === "/models/multifactor-ranking-engine");
    const panel = page.getByTestId("factor-policy");
    assert.equal(await panel.getByRole("button", { name: "Save or run · unavailable", exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole("heading", { name: "Executable version unavailable", exact: true }).count(), 1);
    const status = panel.getByTestId("factor-policy-status");
    assert.ok((await status.innerText()).includes("Supported numerical options · execution unavailable"));
    const normalization = panel.getByLabel("Normalization", { exact: true }), missing = panel.getByLabel("Missing-factor policy", { exact: true }), timing = panel.getByLabel("Rebalance timing", { exact: true });
    const firstY = (await normalization.boundingBox()).y;
    for (const id of ["factor-normalization-policy", "factor-missing-policy", "factor-rebalance-policy"]) assert.ok((await page.locator(`#${id}`).boundingBox()).y < firstY);
    for (const [label, hash] of [["Normalization help", "#factor-normalization-policy"], ["Missing-factor help", "#factor-missing-policy"], ["Rebalance timing help", "#factor-rebalance-policy"]]) {
      const link = panel.getByRole("link", { name: label, exact: true });
      assert.equal(await link.getAttribute("href"), hash); await link.focus(); await link.press("Enter"); await page.waitForURL(url => url.hash === hash);
    }
    for (const choice of ["global_unclipped", "sector_winsor"]) {
      await normalization.selectOption(choice);
      assert.ok((await status.innerText()).includes("Supported numerical options"));
    }
    assert.ok((await status.innerText()).includes("does not construct a sector-neutral portfolio"));
    await missing.selectOption("exclude_security");
    assert.ok((await status.innerText()).includes("reported results do not evaluate this missing-factor choice"));
    await normalization.selectOption("percentile_rank"); await missing.selectOption("fill_zero"); await timing.selectOption("automatic_intraday");
    const unsupported = await status.innerText();
    for (const phrase of ["Unsupported combination", "not percentile-rank", "Zero imputation", "does not schedule or execute"]) assert.ok(unsupported.includes(phrase), phrase);
    assert.ok(!unsupported.includes("Supported numerical options"));
    assert.equal(await panel.getByRole("button", { name: "Save or run · unavailable", exact: true }).isDisabled(), true);
    await panel.screenshot({ path: `${out}/factor-policy-unsupported-${width}.png` });
    await timing.selectOption("same_day_outcome");
    assert.ok((await status.innerText()).includes("OUTCOME_NOT_AFTER_AS_OF"));
    const reset = panel.getByRole("button", { name: "Reset explanation choices", exact: true });
    await reset.focus(); await reset.press("Enter");
    assert.equal(await normalization.inputValue(), "global_winsor"); assert.equal(await missing.inputValue(), "renormalize_available_weights"); assert.equal(await timing.inputValue(), "explicit_dates");
    assert.equal(await normalization.evaluate(element => element === document.activeElement), true);
    assert.ok((await status.innerText()).includes("Supported numerical options"));
    const summary = panel.getByText("Exact policy and evidence sources", { exact: true });
    await summary.focus(); await summary.press("Enter");
    for (const source of factorPolicySources) {
      const links = await panel.getByRole("link", { name: source.label, exact: true }).all();
      assert.ok(links.length >= 1);
      for (const link of links) assert.equal(await link.getAttribute("href"), source.url);
      assert.ok((await panel.innerText()).includes(source.sha256));
    }
    const text = await panel.innerText();
    for (const phrase of ["before coverage exclusions", "a 55-day observation-age limit", "at least 2 of 3 factors", "monthly cutoffs on day 4", "does not recompute contributions or walk-forward results"]) assert.ok(text.includes(phrase), phrase);
    assert.equal(await panel.locator("table").count(), 0);
    await panel.screenshot({ path: `${out}/factor-policy-supported-${width}.png` });
    const dimensions = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(dimensions.document <= dimensions.inner + 1, JSON.stringify(dimensions));
    await page.reload(); assert.ok((await status.innerText()).includes("Supported numerical options"));
    await page.goto(`${base}/models/momentum-factor-screener`);
    assert.equal(await page.getByTestId("factor-policy").count(), 0);
    await page.goBack(); await page.waitForURL(url => url.pathname === "/models/multifactor-ranking-engine");
    assert.equal(await page.getByTestId("factor-policy").count(), 1);
    assert.deepEqual(errors, []); assert.deepEqual(apiRequests, []);
    observations.push({ width, catalogueEntry: true, policiesBeforeChoices: true, localHelpAndPinnedSourceLinks: true,
      supportedNumericalPoliciesNotExecution: true, unsupportedNormalizationMissingAndTiming: true,
      exclusionDoesNotInheritWalkForwardOutcome: true, keyboardHelpDisclosureAndResetFocus: true,
      reloadAndBack: true, unrelatedModelUnchanged: true, noApiExecution: true, ...dimensions, pageErrors: errors });
    await page.close();
  }
  writeFileSync(`${out}/browser.json`, JSON.stringify({ base, sourceRevision: process.env.TEST_SOURCE_REVISION ?? null, browserVersion: browser.version(), observations,
    limitations: ["Local demo-configured production Next and headless Chromium only; no deployed Pages, authorized runtime, screen-reader or multi-browser acceptance.", "Explanation choices only: no configuration save, scoring, contribution readback, walk-forward replay or admission."] }, null, 2) + "\n");
  console.log(JSON.stringify(observations, null, 2));
} finally { await browser.close(); }
