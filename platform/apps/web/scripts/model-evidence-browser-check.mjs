// #1280: model evidence links, the evidence sentence on every info panel, and the evidence-labels page.
// Needs a built site: WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/model-evidence-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const fits = async (where) => {
      const size = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
      assert.ok(size.document <= size.inner + 1, `${where} at ${width}: ${JSON.stringify(size)}`);
    };
    const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}-${width}.png` }); };

    // On a phone the technical record is behind one button.
    const openRecord = async () => { if (width > 700) return; await page.waitForLoadState("networkidle"); await page.locator("[data-part=technical] [data-fold] > button").click(); };

    // Every kind of info panel prints the register's sentence once; Run stays disabled.
    for (const slug of ["options-vol-arb-engine", "working-capital-forecaster", "strategy-construction-engine", "commodities-flow-nowcast",
      "waterfall-distribution", "credit-oracle", "vc-method-valuation"]) {
      await page.goto(`${base}/explore/models/${slug}`);
      await openRecord();
      const sentence = page.locator("[data-evidence-sentence]");
      assert.equal(await sentence.count(), 1, slug);
      const headline = await page.locator("#kind ~ a[data-evidence-chip] [data-chip-label]").innerText();
      assert.ok((await sentence.innerText()).startsWith(`Recorded evidence: ${headline}.`), slug);
      assert.equal(await page.getByRole("button", { name: "Run · not available", exact: true }).isDisabled(), true, slug);
      assert.doesNotMatch(await page.locator("#run-why").innerText(), /built yet/, slug);
      assert.equal(await page.locator("[data-register-currency]").count(), 1, slug);
      await fits(slug);
    }

    // The model card link on the page that has a card.
    const card = page.locator("[data-model-card] a");
    assert.match(await card.getAttribute("href"), /\/platform\/docs\/models\/cards\/vc-valuation-1\.0\.0\.md$/);
    assert.ok((await card.boundingBox()).height >= 44);

    // Direct visit: no row is marked and no way back is guessed.
    await page.goto(`${base}/resources/evidence-labels`);
    assert.equal(await page.locator("[data-legend-return]").count(), 0);
    assert.equal(await page.locator(".legend-followed:visible").count(), 0);
    await fits("legend");

    // GF-M64: a result link per study, then follow a study label by keyboard and come back.
    await page.goto(`${base}/explore/models/options-vol-arb-engine`);
    await openRecord();
    assert.equal(await page.locator("[data-model-card]").count(), 0);
    const result = page.getByRole("link", { name: "Result of gfm64-dated-paper-hedge", exact: true });
    assert.match(await result.getAttribute("href"), /evaluation\/results\/gfm64-dated-paper-hedge\/final-attempt-1\.json$/);
    assert.ok((await result.boundingBox()).height >= 44);
    await result.scrollIntoViewIfNeeded();
    await shot("model-evidence");
    const chip = page.locator("[data-evidence-item=registered_study] a[data-evidence-chip]").first();
    const anchor = (await chip.getAttribute("href")).split("#")[1];
    await chip.focus(); await chip.press("Enter");
    await page.waitForURL((url) => url.pathname === "/resources/evidence-labels" && url.hash === `#${anchor}`);
    const back = page.getByRole("link", { name: "Back to Options Volatility Arbitrage Engine", exact: true });
    await back.first().waitFor();
    assert.equal(await back.count(), 2);
    const marked = page.locator(".legend-followed:visible");
    assert.equal(await marked.count(), 1);
    assert.equal(await marked.innerText(), "The label you followed");
    const row = page.locator(`[id="${anchor}"]`);
    assert.equal(await row.locator(".legend-followed:visible").count(), 1);
    assert.equal(await row.evaluate((element) => getComputedStyle(element).outlineStyle), "solid");
    assert.equal(await row.evaluate((element) => element === document.activeElement), true, "focus is on the followed row");
    const box = await row.boundingBox();
    // Scrolling to an anchor rounds to whole pixels, so the row can start a fraction above the edge.
    assert.ok(box.y > -1 && box.y < 900, `the followed row is in view (${box.y})`);
    await fits("followed label");
    await shot("evidence-labels");
    assert.ok((await back.last().boundingBox()).height >= 44);
    await back.last().focus(); await back.last().press("Enter");
    await page.waitForURL((url) => url.pathname === "/explore/models/options-vol-arb-engine");
    await page.getByRole("heading", { level: 1, name: "Options Volatility Arbitrage Engine" }).waitFor();
    assert.deepEqual(errors, []);
    observations.push({ width, anchor, passed: true });
    await page.close();
  }

  // Without JavaScript the row is still marked; only the way back is missing.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const plain = await context.newPage();
  await plain.goto(`${base}/resources/evidence-labels#model-experiment-failed`);
  assert.equal(await plain.locator(".legend-followed:visible").count(), 1);
  assert.equal(await plain.getByRole("link", { name: "Back to the model catalogue" }).count(), 1);
  await context.close();
  console.log(JSON.stringify(observations, null, 2));
} finally { await browser.close(); }
