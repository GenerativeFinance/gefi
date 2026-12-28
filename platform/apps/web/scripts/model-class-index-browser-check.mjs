// #103: the model-class index groups the recorded studies by protocol and each result link lands on its section.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const shots = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-model-class-index";
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

const expect = { protocolLabel: (id) => new RegExp(`^${id} protocol file evaluation/(gfm_)?protocols/`) };
const EXPECTED = {
  financial_reconciliation: ["GF-M38", "GF-M50-SC"],
  predictive_evaluation: ["GF-M49-FA"],
  generative_diagnostics: ["ENG-28"],
  strategy_backtesting: ["GF-M67-WF"],
};

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // The index is reached from /evaluation by keyboard, as the first link of the recorded references.
    await page.goto(base + "/evaluation");
    const references = page.getByRole("navigation", { name: "Recorded evaluation references" }).getByRole("link");
    assert.equal(await references.first().innerText(), "Find recorded studies by model class");
    await references.first().focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.pathname === "/evaluation/model-classes");
    await page.getByRole("heading", { level: 1, name: "Evaluation evidence by model class" }).waitFor();
    const index = page.getByTestId("model-class-index");
    await index.getByRole("heading", { name: "Recorded studies by model class" }).waitFor();
    for (const [id, studies] of Object.entries(EXPECTED)) {
      const section = page.getByTestId(`class-${id}`);
      assert.equal(await section.locator("[data-testid^='study-']").count(), studies.length, `${id} study count`);
      for (const s of studies) await section.getByTestId(`study-${s}`).waitFor();
    }
    // Recorded outcomes are copied, not softened: the failed forecast study stays failed.
    assert.match(await page.getByTestId("study-GF-M49-FA").innerText(), /\bfailed\b/);
    // The retained GF-M67 reader is listed with its copied status; no class claims a merged PR is still open.
    assert.match(await page.getByTestId("study-GF-M67-WF").innerText(), /\bpassed\b/);
    assert.equal(await page.getByTestId("class-strategy_backtesting-empty").count(), 0);
    assert.doesNotMatch(await index.innerText(), /open pull request/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal overflow at ${width}`);
    await page.screenshot({ path: `${shots}/model-classes-${width}.png`, fullPage: true });
    // A bookmarked class link opens on that class.
    await page.goto(base + "/evaluation/model-classes#class-strategy_backtesting");
    const backtests = page.getByRole("heading", { level: 3, name: /Strategy backtesting/ });
    await backtests.waitFor();
    assert.ok(await backtests.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight; }), `class deep link in view at ${width}`);

    // Keyboard order follows the classes: each study's result link, then its protocol file.
    const order = [];
    await index.getByRole("heading", { name: "Recorded studies by model class" }).evaluate((h) => { h.tabIndex = -1; h.focus(); });
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press("Tab");
      order.push(await page.evaluate(() => document.activeElement.getAttribute("aria-label")));
    }
    ["GF-M38", "GF-M50-SC", "GF-M49-FA", "ENG-28"].forEach((id, i) => {
      assert.equal(order[2 * i], `${id} recorded result`, `tab stop ${2 * i + 1}`);
      assert.match(order[2 * i + 1] ?? "", expect.protocolLabel(id), `tab stop ${2 * i + 2}`);
    });
    for (const label of order.filter((o) => / protocol file /.test(o))) {
      const href = await page.getByRole("link", { name: label }).getAttribute("href");
      assert.match(href, /^https:\/\/github\.com\/GenerativeFinance\/gefi\/blob\/(main|[0-9a-f]{40})\/platform\/evaluation\/(gfm_)?protocols\/[\w.-]+\.json$/, label);
    }

    // Every result link resolves to an anchor that exists on the evidence page, reached by keyboard; the retained
    // GF-M67 reader opens its own page.
    const links = await index.getByRole("link", { name: / recorded result$/ }).evaluateAll((els) => els.map((el) => [el.getAttribute("aria-label"), el.getAttribute("href")]));
    assert.equal(links.length, 5);
    for (const [name, href] of links) {
      if (href === "/evaluation/ranking-backtest") {
        await page.goto(base + "/evaluation/model-classes");
        await page.getByRole("link", { name }).focus();
        await page.keyboard.press("Enter");
        await page.waitForURL((url) => url.pathname === "/evaluation/ranking-backtest");
        await page.getByRole("heading", { level: 1, name: "Multifactor ranking backtest" }).waitFor();
        continue;
      }
      await page.goto(base + "/evaluation/model-classes");
      await page.getByRole("link", { name }).focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === "/evaluation/evidence" && url.hash === href.slice(href.indexOf("#")));
      const target = page.locator(href.slice(href.indexOf("#")));
      // The hash changes before the client render of /evaluation/evidence lands; wait for it, then count.
      await target.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
      assert.equal(await target.count(), 1, `${href} exists`);
      assert.equal(await target.evaluate((el) => /^H[1-6]$/.test(el.tagName)), true, `${href} is a heading`);
      assert.match(await target.innerText(), new RegExp(`^${name.replace(" recorded result", "")}`), `${href} is that study's heading`);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`model-class index passed at ${width}px`);
  }
} finally {
  await browser.close();
}
