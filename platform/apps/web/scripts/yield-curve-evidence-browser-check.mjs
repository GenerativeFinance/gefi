import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:31117";
const out = process.env.WEB_TEST_EVIDENCE ?? "/private/tmp/gefi-s09-117-browser";
const evidence = JSON.parse(readFileSync(new URL("../src/lib/m8/yield-curve-evidence.json", import.meta.url)));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${base}/evaluation/evidence?run=missing-yield-run#yield-curve-explanation`);
    const panel = page.getByTestId("yield-curve-evidence");
    await panel.waitFor();
    assert.equal(await page.getByText("This run is not in this browser session", { exact: true }).isVisible(), true);
    assert.equal(await page.getByTestId("selected-run").count(), 0);
    await panel.scrollIntoViewIfNeeded();
    const text = await panel.innerText();
    for (const message of ["invented inputs, not your selected project run", "12, 60, 120 months (1, 5 and 10 years)",
      "1 month after each forecast origin", "100 basis points (bp) = 1 percentage point", "25 bp = 0.25 percentage points",
      "dimensionless present-value multiplier", "240 months (20 years)", "60 final one-month origins",
      "neither predictive skill nor calibrated uncertainty", "higher point RMSE than the unchanged curve",
      "Empirical forecast quality and authorized project execution: unavailable"]) assert.ok(text.includes(message), message);
    const expected = [
      ["conditionalJoint", ["28.75", "35.14", "31.04", "30.80"]],
      ["unchanged", ["37.86", "31.22", "26.70", "27.03"]],
      ["forwardImplied", ["38.27", "31.63", "26.77", "27.11"]],
    ];
    for (const [id, cells] of expected) {
      const row = panel.locator(`tr[data-method="${id}"]`);
      const actual = await row.locator("td").allTextContents();
      const source = evidence.methods.find(method => method.id === id);
      assert.deepEqual(actual, [source.energyBp, ...source.pointRmseBp.map(cell => cell.value)].map(value => value.toFixed(2)));
      assert.deepEqual(actual, cells);
    }
    const grid = panel.getByRole("region", { name: "Recorded synthetic yield-curve forecast scores", exact: true });
    await grid.focus();
    assert.equal(await grid.evaluate(element => element === document.activeElement), true);
    const scroll = await grid.evaluate(element => ({ width: element.clientWidth, content: element.scrollWidth }));
    if (scroll.content > scroll.width) {
      await grid.press("ArrowRight"); await page.waitForTimeout(150);
      const changed = await grid.evaluate(element => element.scrollLeft);
      assert.ok(changed > 0);
      await grid.evaluate(element => { element.scrollLeft = 0; });
    }
    const summary = panel.locator("summary");
    await summary.focus(); await summary.press("Enter");
    assert.equal(await summary.evaluate(element => element.parentElement.open), true);
    for (const source of evidence.sources) {
      const link = panel.getByRole("link", { name: source.label, exact: true });
      assert.equal(await link.getAttribute("href"), source.url);
      assert.ok((await panel.innerText()).includes(source.sha256));
    }
    const firstLink = panel.getByRole("link", { name: evidence.sources[0].label, exact: true });
    await summary.focus(); await page.keyboard.press("Tab");
    assert.equal(await firstLink.evaluate(element => element === document.activeElement), true);
    const size = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(size.document <= size.inner + 1, JSON.stringify(size));
    assert.deepEqual(errors, []);
    await panel.screenshot({ path: `${out}/yield-evidence-${width}.png` });
    const publishedScores = await grid.innerText();
    await page.goto(`${base}/evaluation/evidence?run=RUN-2292#yield-curve-explanation`);
    assert.ok((await page.getByTestId("selected-run").innerText()).includes("RUN-2292"));
    assert.equal(await page.getByRole("region", { name: "Recorded synthetic yield-curve forecast scores", exact: true }).innerText(), publishedScores);
    await page.reload();
    assert.equal(await page.getByRole("region", { name: "Recorded synthetic yield-curve forecast scores", exact: true }).innerText(), publishedScores);
    observations.push({ width, exactUnitsAndHorizon: true, recordedScores: true, energyVersusPointError: true,
      unavailableEmpiricalAndProjectExecution: true, keyboardDisclosureAndSourceLinks: true,
      missingSelectedRunNotReplacedByPublishedEvidence: true, publishedScoresStableOnRunChangeAndReload: true,
      horizontalTableKeyboardScroll: scroll.content > scroll.width ? "passed" : "not_needed", ...size, pageErrors: errors });
    if (width === 1024) {
      // Browser zoom-equivalent CSS viewport at 200%; no device-scale-only claim.
      await page.setViewportSize({ width: 512, height: 500 });
      const zoomSize = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
      assert.ok(zoomSize.document <= zoomSize.inner + 1);
      observations.push({ width: 512, kind: "200_percent_viewport_equivalent", ...zoomSize });
    }
    await page.close();
  }
  writeFileSync(`${out}/browser.json`, JSON.stringify({ base, browserVersion: browser.version(), sourceRevision: process.env.TEST_SOURCE_REVISION ?? null,
    observations, limitations: ["Headless Chromium only; no screen-reader or deployed/authorized tenant acceptance.",
      "Source links verified as exact hrefs; network retrieval is verified separately from pinned Git bytes."] }, null, 2) + "\n");
  console.log(JSON.stringify(observations, null, 2));
} finally { await browser.close(); }
