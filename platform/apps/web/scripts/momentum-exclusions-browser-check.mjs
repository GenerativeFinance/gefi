import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:31180";
const out = process.env.WEB_TEST_EVIDENCE ?? "/private/tmp/gefi-s09-180-browser";
const data = JSON.parse(readFileSync(new URL("../src/lib/m8/momentum-exclusions.json", import.meta.url)));
const report = data.sources.find(source => source.id === "guarded");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [], apiRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url()); });
    await page.goto(`${base}/models?q=GF-M68`);
    await page.getByRole("link", { name: "Momentum Factor Screener", exact: true }).click();
    await page.waitForURL(url => url.pathname === "/models/momentum-factor-screener");
    const panel = page.getByTestId("momentum-exclusions"), result = panel.getByTestId("momentum-exclusion-result");
    const origin = panel.getByLabel("Retained result and cutoff"), ranking = panel.getByLabel("Ranking list"), instrument = panel.getByLabel("Instrument ID · case-sensitive");
    const submit = panel.getByRole("button", { name: "Inspect recorded absence", exact: true });
    const inspect = async title => {
      await submit.focus(); await submit.press("Enter");
      const heading = result.getByRole("heading", { name: title, exact: true });
      await heading.waitFor();
      await page.waitForFunction(element => element === document.activeElement, await heading.elementHandle());
    };
    assert.equal(await result.count(), 0);
    await inspect("Recorded exclusion");
    for (const phrase of ["DELIST", "delisted_by_as_of", "2026-10-05", "2026-11-01", "not a return or settlement outcome", "Strategy performance is unassessed"]) assert.ok((await result.innerText()).includes(phrase), phrase);
    const identity = result.getByText("Exact selected evidence and reason codes", { exact: true });
    await identity.focus(); await identity.press("Enter");
    assert.ok((await result.innerText()).includes(data.records.find(row => row.originId === "p5").configurationSha256));
    assert.ok((await result.innerText()).includes("/observations/4/screen/excluded/0"));
    for (const link of await result.getByRole("link").all()) assert.equal(await link.getAttribute("href"), report.url);
    await panel.screenshot({ path: `${out}/momentum-delisted-${width}.png` });
    await origin.selectOption("attempt-2:p4"); assert.equal(await result.count(), 0);
    await inspect("Present in this ranking");
    assert.ok((await result.innerText()).includes("2026-10-01")); assert.ok((await result.innerText()).includes("2026-10-05"));
    await origin.selectOption("attempt-2:p1"); await instrument.fill("NEW");
    await inspect("Recorded exclusion");
    for (const phrase of ["insufficient_listing_history", "2026-06-20", "2026-05-02", "does not measure the strategy's performance"]) assert.ok((await result.innerText()).includes(phrase), phrase);
    await instrument.fill("DELAY"); assert.equal(await result.count(), 0);
    await inspect("Reason unavailable in this screen");
    assert.ok((await result.innerText()).includes("observations, not an explanation of their cause"));
    assert.ok((await result.innerText()).includes("Price momentum")); assert.ok((await result.innerText()).includes("Earnings surprise"));
    const components = await result.locator("dl").allTextContents();
    assert.ok(components.some(text => /Price momentumRecorded/.test(text) && /Earnings surpriseUnavailable/.test(text)));
    await panel.screenshot({ path: `${out}/momentum-unknown-reason-${width}.png` });
    await ranking.selectOption("priceOnly"); assert.equal(await result.count(), 0); await inspect("Present in this ranking");
    await instrument.fill("NOT_RECORDED"); await inspect("Reason unavailable in this screen");
    assert.ok((await result.innerText()).includes("does not state why it was not supplied"));
    assert.ok(!(await result.innerText()).includes("delisted_by_as_of"));
    await instrument.fill(" "); await instrument.press("Enter");
    assert.equal(await result.count(), 0); assert.equal(await instrument.getAttribute("aria-invalid"), "true");
    assert.ok((await panel.getByRole("alert").innerText()).includes("Enter an exact instrument ID"));
    assert.equal(await instrument.evaluate(element => element === document.activeElement), true);
    await instrument.fill("DELIST"); await ranking.selectOption("combined");
    await origin.selectOption("attempt-2:p4"); await origin.selectOption("attempt-2:p1"); await origin.selectOption("attempt-2:p5");
    await inspect("Recorded exclusion");
    assert.ok((await result.innerText()).includes("2026-11-01"));
    const scope = panel.getByText("Study scope and related evidence", { exact: true }); await scope.focus(); await scope.press("Enter");
    assert.ok((await panel.innerText()).includes("the original failed attempt 1"));
    const related = panel.getByRole("link", { name: "#927's adjustment and delisting reader", exact: true });
    assert.equal(await related.getAttribute("href"), "https://github.com/GenerativeFinance/gefi/blob/38bf6d67a5a7cfc2fc8fcaef93519ff026927165/platform/evaluation/GFM68-ADJUSTMENT-READER.md");
    const dimensions = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(dimensions.document <= dimensions.inner + 1, JSON.stringify(dimensions));
    await page.reload(); assert.equal(await result.count(), 0);
    await page.goto(`${base}/models/multifactor-ranking-engine`); assert.equal(await page.getByTestId("momentum-exclusions").count(), 0);
    await page.goBack(); await page.waitForURL(url => url.pathname === "/models/momentum-factor-screener"); assert.equal(await panel.count(), 1);
    assert.deepEqual(errors, []); assert.deepEqual(apiRequests, []);
    observations.push({ width, catalogueEntry: true, delistedAndBeforeEffectiveDate: true, insufficientListingHistory: true,
      perRankingPartialCoverageAndUnknownCause: true, unknownInstrumentNoInventedReason: true, clearingOldResultsAndRecovery: true,
      keyboardSubmitResultFocusAndValidation: true, exactReportPointersAndOwnerLink: true, retainedFailedOutcome: true,
      reloadAndBack: true, noApiExecution: true, ...dimensions, pageErrors: errors });
    await page.close();
  }
  writeFileSync(`${out}/browser.json`, JSON.stringify({ base, sourceRevision: process.env.TEST_SOURCE_REVISION ?? null, browserVersion: browser.version(), observations,
    limitations: ["Local demo-configured production Next/headless Chromium only; no deployed, authorized-runtime, screen-reader or multi-browser acceptance.", "Recorded absence explanation only; no eligibility selection, action arithmetic, signal replay, scoring or strategy evaluation."] }, null, 2) + "\n");
  console.log(JSON.stringify(observations, null, 2));
} finally { await browser.close(); }
