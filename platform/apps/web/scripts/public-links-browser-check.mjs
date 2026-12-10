// Browser check for #328: the home job cards and resource rows lead to matching content,
// and anything that shows a reading time is a published page with that title.
// Run against `next dev` or a Cloudflare Pages preview: WEB_TEST_URL=https://<preview>.pages.dev
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3216").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s04-public-links";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const results = [];
const readingTime = /^\d+\s*min$|·\s*\d+\s*min\b/i;
async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    const actions = [];

    // Valuation question → valuation-filtered catalogue whose entries are valuation specifications.
    await page.goto(`${base}/`);
    await noOverflow(page, `${width} home`);
    const valuation = page.getByTestId("job-valuations");
    const promised = Number(/See the (\d+) valuation specifications/.exec(await valuation.innerText())[1]);
    await valuation.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/explore\/models\?job=valuations$/);
    await page.getByRole("heading", { level: 1, name: "Find a model by the question it answers" }).waitFor();
    const cards = page.locator('a[href^="/explore/models/"]').filter({ hasText: /Valuation/i });
    const names = (await cards.allInnerTexts()).map((t) => t.split("\n").find((l) => /Valuation/i.test(l)));
    assert.equal(names.length, promised, `catalogue shows ${names.length}, card promised ${promised}`);
    assert.ok(!(await page.locator("main").innerText()).includes("Working Capital Forecaster"), "valuation filter must not show working capital");
    await noOverflow(page, `${width} valuation catalogue`);
    actions.push(`valuation card (keyboard) → /explore/models?job=valuations: ${names.join(", ")}`);
    await cards.first().click();
    await page.waitForURL(/\/explore\/models\/[a-z-]*valuation/);
    const detail = await page.getByRole("heading", { level: 1 }).innerText();
    assert.match(detail, /Valuation/i);
    actions.push(`opened ${new URL(page.url()).pathname}: “${detail}”`);

    // Portfolio card → portfolio-filtered catalogue with the promised count.
    await page.goto(`${base}/`);
    const portfolio = page.getByTestId("job-portfolio");
    const portfolioCount = Number(/See the (\d+) portfolio specifications/.exec(await portfolio.innerText())[1]);
    await portfolio.click();
    await page.waitForURL(/\/explore\/models\?job=portfolio$/);
    assert.ok((await page.locator("main").innerText()).includes(`${portfolioCount}`));
    actions.push(`portfolio card → /explore/models?job=portfolio (${portfolioCount})`);

    // Every resource item that shows a reading time is a link to a page with the same title.
    for (const path of ["/", "/resources"]) {
      await page.goto(`${base}${path}`);
      const timed = await page.evaluate((pattern) => {
        const re = new RegExp(pattern, "i");
        return [...document.querySelectorAll("main .arow, main .card")]
          .filter((el) => [...el.querySelectorAll(".xs, .eyebrow")].some((n) => re.test(n.textContent.trim())))
          .map((el) => ({ href: el.closest("a")?.getAttribute("href") ?? null, title: el.querySelector(".b, h2, h3")?.textContent.trim() }));
      }, readingTime.source);
      for (const item of timed) {
        assert.ok(item.href, `${path}: “${item.title}” shows a reading time but is not a link`);
        await page.goto(`${base}${item.href}`);
        const h1 = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
        assert.equal(h1, item.title, `${path}: reading-time item leads to “${h1}”`);
        actions.push(`${path}: “${item.title}” (timed) → ${item.href}`);
      }
      assert.ok(timed.length >= 1, `${path}: expected at least one published, timed resource`);
    }

    // Unpublished guides show their availability and link to existing related content.
    await page.goto(`${base}/resources#in-preparation`);
    await page.getByRole("heading", { name: "In preparation" }).waitFor();
    await noOverflow(page, `${width} resources`);
    const related = page.locator("#in-preparation ~ .card a");
    const hrefs = await related.evaluateAll((links) => links.map((a) => a.getAttribute("href")));
    // One related link per in-preparation row; published guides are no longer listed here.
    const rows = await page.locator("#in-preparation ~ .card .arow").count();
    assert.ok(rows >= 1, "in-preparation rows");
    assert.equal(hrefs.length, rows, `related links: ${hrefs}`);
    for (const href of hrefs) {
      const response = await page.goto(`${base}${href}`);
      assert.equal(response.status(), 200, href);
      if (href.includes("#")) assert.equal(await page.locator(`#${href.split("#")[1]}`).count(), 1, `${href} target`);
      actions.push(`in-preparation related link ${href}: 200`);
    }
    await page.goto(`${base}/`);
    // Guides published on /resources are linked directly from the home page, not shown as in preparation.
    assert.equal(await page.locator('main a.arow[href="/resources#in-preparation"]').count(), 0, "home links no published guide to in-preparation");
    for (const [title, href, minutes] of [
      ["Reading a financial scenario comparison", "/resources/guides/scenario-comparisons", "6 min"],
      ["Calculated, forecast or generated?", "/resources/guides/calculated-forecast-generated", "7 min"],
    ]) {
      const row = page.locator("main .arow").filter({ hasText: title });
      assert.equal(await row.getAttribute("href"), href);
      assert.equal(await row.locator(".xs").innerText(), minutes);
    }
    for (const href of ["/resources/guides/scenario-comparisons", "/resources/guides/calculated-forecast-generated"]) {
      const response = await page.goto(`${base}${href}`);
      assert.equal(response.status(), 200, href);
    }
    // The runway example's standalone privacy link is a full 24 px tap target (WCAG 2.5.8), not a 21 px text line.
    await page.goto(`${base}/explore/models/cash-flow-runway`);
    const privacy = page.locator('main a.xs[href="/privacy"]', { hasText: "Privacy overview" });
    const box = await privacy.boundingBox();
    assert.ok(box && box.height >= 24, `${width}: runway privacy link is ${box?.height}px tall`);
    actions.push(`runway example: privacy link tap target ${Math.round(box.height)}px`);
    await page.goto(`${base}/`);
    actions.push("home: published guides link to /resources/guides/<slug> with reading time; none points to in-preparation");
    await page.screenshot({ path: `${output}/${width}-home.png` });
    results.push({ width, actions });
    await page.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify({ base, widths: results.map((r) => r.width), actions: results[0].actions.length, pageErrors: 0, evidence: output }));
} finally {
  await browser.close();
}
