// #103: the model-class index groups the recorded studies by protocol and each result link lands on its section.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const shots = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-model-class-index";
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

const EXPECTED = {
  financial_reconciliation: ["GF-M38", "GF-M50-SC"],
  predictive_evaluation: ["GF-M49-FA"],
  generative_diagnostics: ["ENG-28"],
  strategy_backtesting: [],
};

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/evaluation/model-classes");
    const index = page.getByTestId("model-class-index");
    await index.getByRole("heading", { name: "Recorded studies by model class" }).waitFor();
    for (const [id, studies] of Object.entries(EXPECTED)) {
      const section = page.getByTestId(`class-${id}`);
      assert.equal(await section.locator("[data-testid^='study-']").count(), studies.length, `${id} study count`);
      for (const s of studies) await section.getByTestId(`study-${s}`).waitFor();
    }
    // Recorded outcomes are copied, not softened: the failed forecast study stays failed.
    assert.match(await page.getByTestId("study-GF-M49-FA").innerText(), /\bfailed\b/);
    const empty = await page.getByTestId("class-strategy_backtesting-empty").innerText();
    assert.match(empty, /No recorded study/);
    assert.match(empty, /#949/);
    assert.match(empty, /#927/);
    assert.equal(await page.getByTestId("class-strategy_backtesting").getByRole("link").count(), 0, "open PRs are not linked");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal overflow at ${width}`);
    await page.screenshot({ path: `${shots}/model-classes-${width}.png`, fullPage: true });

    // Every result link resolves to an anchor that exists on the evidence page, reached by keyboard.
    const links = await index.getByRole("link").evaluateAll((els) => els.map((el) => [el.textContent, el.getAttribute("href")]));
    assert.equal(links.length, 4);
    for (const [name, href] of links) {
      await page.goto(base + "/evaluation/model-classes");
      const link = page.getByRole("link", { name });
      await link.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === "/evaluation/evidence" && url.hash === href.slice(href.indexOf("#")));
      const target = page.locator(href.slice(href.indexOf("#")));
      assert.equal(await target.count(), 1, `${href} exists`);
      assert.equal(await target.evaluate((el) => /^H[1-6]$/.test(el.tagName)), true, `${href} is a heading`);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`model-class index passed at ${width}px`);
  }
} finally {
  await browser.close();
}
