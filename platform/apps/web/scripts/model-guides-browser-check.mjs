// #1533: the model guides, in a real browser against the built web app at WEB_TEST_URL. Needs no API.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { MODEL_GUIDES, guideHref } from "../src/lib/site/model-guide-index.ts";
import { base, checkLayout, output, pressKey, WIDTHS } from "./pack-browser.mjs";

mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [], requests = [];
try {
  await Promise.all(WIDTHS.map(async (width) => {
    const context = await browser.newContext({ viewport: { width, height: 900 } }), page = await context.newPage();
    context.setDefaultTimeout(10_000);
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(`${base}/resources/model-guides`);
    await checkLayout(page, `index ${width}`);
    const input = page.getByRole("searchbox", { name: /when does cash run out/ });
    await input.fill("when does cash run out");
    await page.getByRole("status").filter({ hasText: "answers" }).waitFor();
    await checkLayout(page, `search ${width}`);
    if (width === 1440 || width === 390) await page.screenshot({ path: `${output}/model-guides-${width}.png` });
    await pressKey(page, page.getByRole("link", { name: "First day with no cash" }).first());
    await page.waitForURL(`${base}/resources/model-guides/runway-1-0-0#outputs`);
    await page.getByRole("heading", { level: 2, name: "What the results mean" }).waitFor();
    assert.ok(!page.url().includes("cash%20"), "the question is not in the address");
    for (const { versionId } of MODEL_GUIDES) {
      await page.goto(`${base}${guideHref(versionId)}`);
      await checkLayout(page, `${versionId} ${width}`);
      if (versionId.startsWith("vc") && (width === 1440 || width === 390)) await page.screenshot({ path: `${output}/model-guide-${width}.png`, fullPage: true });
      const order = await page.locator("main h2").allInnerTexts();
      assert.deepEqual(order, ["When to use it", "Inputs", "How it is calculated", "What the results mean", "When it refuses", "Limits and uncertainty", "Worked example", "Reproduce a run"]);
    }
    // A version without a guide says so. It never shows the text of another version.
    await page.goto(`${base}/resources/model-guides/vc-valuation-9-0-0#outputs`);
    await page.getByRole("heading", { level: 1, name: "There is no guide for this version" }).waitFor();
    assert.equal(await page.getByText("Implied pre-money").count(), 0);
    await checkLayout(page, `gap ${width}`);
    assert.equal((await page.goto(`${base}/resources/model-guides/%3Cscript%3E`)).status(), 404);
    await context.close();
  }));
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((url) => /run%20out|run\+out|run out/.test(url)), [], "the question left the browser");
  console.log(JSON.stringify({ check: "model-guides", result: "passed", widths: WIDTHS, guides: MODEL_GUIDES.length }));
} finally { await browser.close(); }
