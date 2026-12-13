import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:31167";
const out = process.env.WEB_TEST_EVIDENCE ?? "/private/tmp/gefi-s09-167-browser";
const archive = JSON.parse(readFileSync(new URL("../src/lib/m8/macro-theme-lineage.json", import.meta.url)));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [], apiRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url()); });
    await page.goto(`${base}/evidence/experiment`);
    const jump = page.getByRole("link", { name: "Inspect synthetic macro theme sources", exact: true });
    await jump.focus(); await jump.press("Enter"); await page.waitForURL(url => url.hash === "#macro-theme-lineage");
    const panel = page.getByTestId("macro-theme-lineage"), picker = panel.getByLabel("Retained reference case");
    const original = archive.cases.find(row => row.id === "base");
    assert.ok((await panel.innerText()).includes("separate from files inspected above"));
    for (const row of original.themes) {
      const theme = panel.getByTestId(`macro-theme-${row.theme}`);
      assert.ok((await theme.locator("summary").first().innerText()).includes(row.full));
      await theme.locator("summary").first().focus(); await theme.locator("summary").first().press("Enter");
      assert.equal(await theme.evaluate(element => element.open), true);
      const text = await theme.innerText();
      for (const phrase of ["2026-01-09", "2026-01-14", "2026-01-05", "2026-01-10", "value 250", "value 3.2", "capital fraction × theme loading"]) assert.ok(text.includes(phrase), phrase);
      const links = await theme.getByRole("link").evaluateAll(elements => elements.map(element => element.getAttribute("href")));
      assert.ok(links.length >= 3); assert.ok(links.every(href => href === original.source.url));
      const revision = theme.getByTestId(`macro-revision-${row.theme}-payrolls`);
      await revision.locator("summary").focus(); await revision.locator("summary").press("Enter");
      const revisionText = await revision.innerText();
      assert.ok(revisionText.includes("Value 100")); assert.ok(revisionText.includes("2026-02-06"));
      assert.ok(revisionText.includes("after this recorded signal date; not used in its exposure"));
      assert.ok((await theme.locator("summary").first().innerText()).includes(row.full));
      const table = theme.getByRole("region"); await table.focus();
      assert.equal(await table.evaluate(element => element === document.activeElement), true);
      if (width === 390) {
        await table.press("ArrowRight");
        await page.waitForFunction(element => element.scrollLeft > 0, await table.elementHandle());
        await table.evaluate(element => { element.scrollLeft = 0; });
      }
    }
    const unsupported = panel.getByTestId("macro-theme-unsupported");
    await unsupported.locator("summary").focus(); await unsupported.locator("summary").press("Enter");
    assert.ok((await unsupported.innerText()).includes("Unavailable in this date-only fixture"));
    assert.ok((await unsupported.innerText()).includes("No exact UTC publication time"));
    await panel.screenshot({ path: `${out}/macro-theme-base-${width}.png` });
    await picker.selectOption("revised");
    assert.ok((await panel.getByTestId("macro-theme-selection").innerText()).includes("2026-02-14"));
    assert.ok((await panel.getByTestId("macro-theme-growth").locator("summary").first().innerText()).includes("-3/8"));
    await panel.getByTestId("macro-theme-growth").locator("summary").first().click();
    assert.ok((await panel.getByTestId("macro-theme-growth").innerText()).includes("value 150"));
    assert.equal(await panel.getByTestId("macro-revision-growth-payrolls").count(), 0);
    await picker.selectOption("base"); await picker.selectOption("revised"); await picker.selectOption("base");
    assert.ok((await panel.getByTestId("macro-theme-selection").innerText()).includes("2026-01-15"));
    assert.ok((await panel.getByTestId("macro-theme-growth").locator("summary").first().innerText()).includes("7/20"));
    const identities = panel.getByText("Exact result, definition and source identities", { exact: true });
    await identities.click();
    assert.ok((await panel.innerText()).includes(original.artifactSha256));
    assert.ok((await panel.innerText()).includes(original.definitionSha256));
    await picker.selectOption("unresolved");
    assert.ok((await panel.getByTestId("macro-theme-selection").innerText()).includes("inconclusive"));
    for (const name of ["growth", "inflation"]) {
      const theme = panel.getByTestId(`macro-theme-${name}`);
      assert.ok((await theme.locator("summary").first().innerText()).includes("Unavailable"));
      await theme.locator("summary").first().click();
      assert.ok((await theme.innerText()).includes(name === "growth" ? "Known partial: 9/40" : "Known partial: 7/16"));
      const unknownRow = theme.getByRole("row").filter({ hasText: "usd-CA / usd" });
      assert.equal(await unknownRow.getByRole("cell", { name: "Unavailable", exact: true }).count(), 2);
    }
    await panel.screenshot({ path: `${out}/macro-theme-unresolved-${width}.png` });
    const dimensions = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(dimensions.document <= dimensions.inner + 1, JSON.stringify(dimensions));
    await picker.selectOption("base");
    await page.reload();
    assert.ok((await panel.getByTestId("macro-theme-growth").locator("summary").first().innerText()).includes("7/20"));
    assert.deepEqual(errors, []); assert.deepEqual(apiRequests, []);
    observations.push({ width, eachThemeHasRecordedDatesVintagesAndCalculation: true, laterPayrollRevisionNotApplied: true,
      newPeriodAndDefinitionSeparate: true, rapidCaseSwitchingAndOriginalRecovery: true, exactSourceLinksAndIdentity: true,
      unsupportedProviderDetailUnavailable: true, unresolvedContributionNotZero: true, keyboardEntryDisclosuresAndTableFocus: true,
      noApiExecution: true, ...dimensions, pageErrors: errors });
    await page.close();
  }
  writeFileSync(`${out}/browser.json`, JSON.stringify({ base, browserVersion: browser.version(), sourceRevision: process.env.TEST_SOURCE_REVISION ?? null,
    observations, limitations: ["Local headless Chromium/demo production build only; no deployed Pages, authenticated runtime or screen-reader acceptance.",
      "Archival display only; no source selection, arithmetic recomputation, replay or admission."] }, null, 2) + "\n");
  console.log(JSON.stringify(observations, null, 2));
} finally { await browser.close(); }
