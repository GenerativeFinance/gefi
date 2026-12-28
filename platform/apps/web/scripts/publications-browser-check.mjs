// #1534: research publications against the built web app at WEB_TEST_URL. Needs no API. Run it on a normal build, and with
// GEFI_PUBLICATION_DRILL=1 on a build made with the same variable, which holds invented corrected, withdrawn and draft studies.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { base, checkLayout, output, pressKey, WIDTHS } from "./pack-browser.mjs";

const drill = process.env.GEFI_PUBLICATION_DRILL === "1", errors = [];
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const robots = (page) => page.locator('meta[name="robots"]').getAttribute("content", { timeout: 1000 }).catch(() => null);

async function normal(page, width) {
  await page.goto(`${base}/publications`);
  await page.getByText("No study is published yet.").waitFor();
  await checkLayout(page, `index ${width}`);
  assert.equal(await page.getByText(/simple runway can miss/i).count(), 0, "a draft is not listed");
  await page.getByRole("searchbox").fill("simple runway can miss");
  await page.getByRole("status").filter({ hasText: /answers?|No guide/ }).waitFor();
  assert.equal(await page.getByRole("link", { name: /^Study:/ }).count(), 0, "a draft is not found");
  for (const path of ["/publications/simple-runway-shortfall", "/publications/simple-runway-shortfall/1"]) {
    await page.goto(base + path);
    await page.getByText("Draft, not published. Nobody has reviewed it. Do not cite it.").waitFor();
    assert.match(await robots(page), /noindex/);
    assert.ok(await page.getByText("5 months", { exact: false }).count() > 0);
    await checkLayout(page, `${path} ${width}`);
  }
  if (width === 1440 || width === 390) await page.screenshot({ path: `${output}/publication-${width}.png`, fullPage: true });
  assert.equal((await page.goto(`${base}/publications/simple-runway-shortfall/2`)).status(), 404);
  assert.equal((await page.goto(`${base}/publications/drill-corrected`)).status(), 404, "no drill study in a normal build");
}

async function rehearsed(page, width) {
  await page.goto(`${base}/publications`);
  await page.getByText("Every study here is invented").waitFor();
  const list = page.locator('section[aria-labelledby="studies"] li');
  assert.deepEqual((await list.allInnerTexts()).map((text) => text.split(" · ").at(-1)), ["Corrected 2026-12-15", "Withdrawn 2026-12-16"]);
  await page.getByRole("searchbox").fill("cash turns negative");
  await page.getByRole("link", { name: "Study: Drill: late payment moves the date cash runs out" }).waitFor();
  await page.getByRole("link", { name: "First day with no cash" }).first().waitFor();
  assert.equal(await page.getByRole("link", { name: /withdrawn study|unpublished draft/ }).filter({ hasText: "Study:" }).count(), 0);
  // An old bookmark of the first edition says it was replaced and leads to the new one.
  await page.goto(`${base}/publications/drill-corrected/1`);
  await page.getByText("This edition was replaced on 2026-12-15.").waitFor();
  assert.ok(await page.getByText("because customers paid late").count(), "the old text is kept");
  await checkLayout(page, `corrected ${width}`);
  await pressKey(page, page.getByRole("link", { name: "Read the corrected edition" }));
  await page.waitForURL(`${base}/publications/drill-corrected/2`);
  await page.goto(`${base}/publications/drill-corrected`);
  assert.equal(await robots(page), null, "the current edition may be indexed");
  await page.goto(`${base}/publications/drill-withdrawn`);
  await page.getByText("Withdrawn on 2026-12-16.").waitFor();
  assert.match(await robots(page), /noindex/);
  await checkLayout(page, `withdrawn ${width}`);
  if (width === 390) await page.screenshot({ path: `${output}/publication-withdrawn-390.png` });
  // The guide cites both, each with its status, and never the draft.
  await page.goto(`${base}/resources/model-guides/runway-1-0-0`);
  const cited = await page.locator("#reproduce ~ ul li").allInnerTexts();
  assert.deepEqual(cited.map((text) => text.split(" · ").at(-1)), ["Corrected 2026-12-15", "Withdrawn 2026-12-16"]);
}

try {
  await Promise.all(WIDTHS.map(async (width) => {
    const context = await browser.newContext({ viewport: { width, height: 900 } }), page = await context.newPage();
    context.setDefaultTimeout(10_000);
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await (drill ? rehearsed : normal)(page, width);
    await context.close();
  }));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ check: "publications", build: drill ? "drill" : "normal", result: "passed", widths: WIDTHS }));
} finally { await browser.close(); }
