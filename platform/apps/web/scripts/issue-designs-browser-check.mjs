// #1513 issue design references on /issue-designs: the index links every design, the /design-system link reaches it,
// and every issue page renders at 1440, 1024, 390 and 320 px without sideways scrolling, with the table when wide
// and row cards when narrow. State buttons switch states by keyboard and move focus; held actions change nothing.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-issue-designs";
mkdirSync(output, { recursive: true });
const sections = JSON.parse(readFileSync(new URL("../src/lib/m8/issue-designs.json", import.meta.url), "utf8"));
const designs = sections.flatMap((s) => s.designs);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const results = [];
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const WIDTHS = [[1440, 900], [1024, 768], [390, 844], [320, 568]];

try {
  // The design system links to the index; the index links every issue once.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + "/design-system");
  await page.locator('[data-testid="issue-designs-link"]').click();
  await page.waitForURL(/\/issue-designs$/);
  const links = await page.locator('[data-testid="issue-sections"] a').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  assert.deepEqual([...links].sort(), designs.map((d) => `/issue-designs/${d.n}`).sort());
  assert.equal(await page.locator('[data-testid="issue-sections"] [data-section]').count(), 9);
  for (const [width, height] of WIDTHS) {
    await page.setViewportSize({ width, height });
    const o = await overflow();
    assert.ok(o <= 0, `index overflows ${o}px at ${width}`);
    if (width === 1440 || width === 320) await page.screenshot({ path: `${output}/index-${width}.png`, fullPage: true });
  }
  results.push({ step: "index", links: links.length });

  // Every issue at every width.
  for (const [width, height] of WIDTHS) {
    await page.setViewportSize({ width, height });
    const narrow = width < 640;
    for (const d of designs) {
      await page.goto(`${base}/issue-designs/${d.n}`);
      const screen = page.locator('[data-testid="issue-design"]');
      assert.equal(await screen.getAttribute("data-issue"), String(d.n));
      assert.equal(await screen.getAttribute("data-state"), "primary");
      const o = await overflow();
      assert.ok(o <= 0, `#${d.n} overflows ${o}px at ${width}`);
      const table = screen.locator("table");
      const cards = screen.locator('[data-testid="row-cards"]');
      assert.equal(await table.isVisible(), !narrow, `#${d.n} table visibility at ${width}`);
      assert.equal(await cards.isVisible(), narrow, `#${d.n} row cards visibility at ${width}`);
      if (!narrow) {
        const clipped = await screen.locator(".tw").evaluate((r) => r.scrollWidth - r.clientWidth);
        assert.ok(clipped <= 1, `#${d.n} table scrolls sideways ${clipped}px at ${width}`);
      } else {
        assert.equal(await cards.locator("li").count(), d.table.rows.length);
      }
      assert.equal(await screen.locator("[data-state-button]").count(), 7);
      const held = screen.locator('[data-held="true"]');
      assert.equal(await held.count(), d.actions.filter((a) => a.kind === "held").length, `#${d.n} held count`);
      if (await held.count()) {
        await held.first().click({ force: true }); // aria-disabled: Playwright would wait for it to be enabled
        assert.equal(await screen.getAttribute("data-state"), "primary", `#${d.n} a held action changed the screen`);
        assert.equal(await held.first().getAttribute("aria-disabled"), "true");
      }
    }
    await page.goto(`${base}/issue-designs/${designs[0].n}`);
    await page.screenshot({ path: `${output}/issue-${designs[0].n}-${width}.png`, fullPage: true });
    results.push({ step: `all ${designs.length} issues`, width });
  }

  // States by keyboard on the first issue: aria-pressed follows, focus moves to the state heading, and the action returns.
  await page.setViewportSize({ width: 390, height: 844 });
  const first = designs[0];
  await page.goto(`${base}/issue-designs/${first.n}`);
  const screen = page.locator('[data-testid="issue-design"]');
  for (const key of ["next", "empty", "loading", "denied", "stale", "recovery"]) {
    const button = screen.locator(`[data-state-button="${key}"]`);
    await button.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction((k) => document.querySelector('[data-testid="issue-design"]')?.dataset.state === k, key);
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    const box = screen.locator(`[data-testid="state-${key}"]`);
    assert.equal(await box.getAttribute("role"), ["denied", "recovery"].includes(key) ? "alert" : "status");
    await page.waitForFunction(() => document.activeElement?.tagName === "H3");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), first.states[key].head);
    assert.match(await screen.locator('[data-testid="state-announce"]').innerText(), /^Showing the /);
    const o = await overflow();
    assert.ok(o <= 0, `state ${key} overflows ${o}px`);
  }
  await screen.locator('[data-state-button="primary"]').click();
  // The primary action opens the next step.
  await screen.locator(".btn.p").first().click();
  assert.equal(await screen.getAttribute("data-state"), "next");
  results.push({ step: "states", issue: first.n });

  // An unknown issue is not found.
  const missing = await page.goto(`${base}/issue-designs/999999`);
  assert.equal(missing.status(), 404);

  // 200% zoom equivalent: 720 CSS px at deviceScaleFactor 2.
  const zoom = await browser.newPage({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  for (const d of designs) {
    await zoom.goto(`${base}/issue-designs/${d.n}`);
    const o = await zoom.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(o <= 0, `#${d.n} overflows ${o}px at 200% zoom`);
  }
  await zoom.close();
  results.push({ step: "200% zoom (720 CSS px)", issues: designs.length });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
