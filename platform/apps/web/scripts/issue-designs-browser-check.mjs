// #1513 issue designs on /issue-designs: the index links every design, the /design-system link reaches it, and every
// issue page renders at 1440, 1024, 390 and 320 px and at 200% zoom without sideways scrolling. Finished screens show
// each of their seven states with 44 px targets and keep the state buttons in step; an issue without a finished screen
// still shows its first reference, with the table when wide and row cards when narrow.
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
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const WIDTHS = [[1440, 900], [1024, 768], [390, 844], [320, 568]];
const STATES = ["next", "empty", "loading", "denied", "stale", "recovery", "primary"];
const finished = new Set(sections.flatMap((s) =>
  JSON.parse(readFileSync(new URL(`../src/lib/m8/issue-screens/notes-${s.key}.json`, import.meta.url), "utf8")).map((d) => d.n)));

/** Runs `work` for every item on a few pages at once; the first failure ends the check. */
async function inParallel(items, work, options = {}) {
  const queue = [...items];
  await Promise.all(Array.from({ length: 4 }, async () => {
    const p = await browser.newPage(options);
    p.on("pageerror", (e) => errors.push(String(e)));
    for (let item = queue.shift(); item; item = queue.shift()) await work(p, item);
    await p.close();
  }));
}

/** A finished screen: every state shows, fits its frame and has large enough targets; the design notes follow it. */
async function finishedScreen(p, n, width) {
  const screen = p.locator('[data-testid="issue-screen"]');
  await screen.locator('[data-testid="issue-frame"] h2').first().waitFor();
  assert.equal(await screen.getAttribute("data-issue"), String(n));
  assert.equal(await screen.getAttribute("data-state"), "primary");
  assert.equal(await screen.locator("[data-state-button]").count(), 7);
  assert.ok(await p.locator('[data-testid="issue-notes"] h2').count() >= 5, `#${n} has no design notes`);
  for (const key of STATES) {
    await screen.locator(`[data-state-button="${key}"]`).click();
    await p.waitForFunction((k) => document.querySelector('[data-testid="issue-screen"]')?.dataset.state === k, key);
    const o = await overflow(p);
    assert.ok(o <= 0, `#${n} ${key} overflows ${o}px at ${width}`);
    const seen = await screen.locator('[data-testid="issue-frame"]').evaluate((frame) => {
      const right = frame.getBoundingClientRect().right;
      const boxes = [...frame.querySelectorAll("*")].filter((e) => !e.closest("svg")).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 1);
      return {
        text: frame.innerText.trim().length,
        outside: boxes.filter(([, r]) => r.right > right + 1).map(([e]) => e.textContent.slice(0, 40)),
        small: boxes.filter(([e, r]) => e.matches("button, select, textarea, input:not([type=checkbox]):not([type=radio])") && r.height < 43.5).map(([e]) => e.textContent.slice(0, 40)),
      };
    });
    assert.ok(seen.text > 20, `#${n} ${key} shows nothing at ${width}`);
    assert.deepEqual(seen.outside, [], `#${n} ${key} runs out of its frame at ${width}`);
    assert.deepEqual(seen.small, [], `#${n} ${key} has targets under 44 px at ${width}`);
  }
}

/** The first reference: the table when wide, row cards when narrow, and held actions that change nothing. */
async function firstReference(p, d, width) {
  const screen = p.locator('[data-testid="issue-design"]');
  const narrow = width < 640;
  assert.equal(await screen.getAttribute("data-issue"), String(d.n));
  assert.equal(await screen.getAttribute("data-state"), "primary");
  const o = await overflow(p);
  assert.ok(o <= 0, `#${d.n} overflows ${o}px at ${width}`);
  const cards = screen.locator('[data-testid="row-cards"]');
  assert.equal(await screen.locator("table").isVisible(), !narrow, `#${d.n} table visibility at ${width}`);
  assert.equal(await cards.isVisible(), narrow, `#${d.n} row cards visibility at ${width}`);
  if (narrow) assert.equal(await cards.locator("li").count(), d.table.rows.length);
  else {
    const clipped = await screen.locator(".tw").evaluate((r) => r.scrollWidth - r.clientWidth);
    assert.ok(clipped <= 1, `#${d.n} table scrolls sideways ${clipped}px at ${width}`);
  }
  const held = screen.locator('[data-held="true"]');
  assert.equal(await held.count(), d.actions.filter((a) => a.kind === "held").length, `#${d.n} held count`);
  if (await held.count()) {
    assert.equal(await held.first().getAttribute("aria-disabled"), "true");
    await held.first().click({ force: true }); // aria-disabled: Playwright would wait for it to be enabled
    assert.equal(await screen.getAttribute("data-state"), "primary", `#${d.n} a held action changed the screen`);
  }
  for (const key of ["next", "denied", "recovery"]) {
    const button = screen.locator(`[data-state-button="${key}"]`);
    await button.focus();
    await p.keyboard.press("Enter");
    await screen.locator(`[data-testid="state-${key}"]`).waitFor();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    await p.waitForFunction((head) => document.activeElement?.textContent === head, d.states[key].head);
    assert.ok(await overflow(p) <= 0, `#${d.n} ${key} overflows at ${width}`);
  }
}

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
    const o = await overflow(page);
    assert.ok(o <= 0, `index overflows ${o}px at ${width}`);
    if (width === 1440 || width === 320) await page.screenshot({ path: `${output}/index-${width}.png`, fullPage: true });
  }
  results.push({ step: "index", links: links.length });

  // Every issue at every width, a few pages at a time.
  const widthsDone = [];
  await inParallel(WIDTHS.flatMap(([width, height]) => designs.map((d) => ({ d, width, height }))), async (p, { d, width, height }) => {
    await p.setViewportSize({ width, height });
    await p.goto(`${base}/issue-designs/${d.n}`);
    if (finished.has(d.n)) await finishedScreen(p, d.n, width);
    else await firstReference(p, d, width);
    if (d.n === designs[0].n) await p.screenshot({ path: `${output}/issue-${d.n}-${width}.png`, fullPage: true });
    if (d.n === designs[0].n) widthsDone.push(width);
  });
  results.push({ step: `all ${designs.length} issues`, widths: widthsDone.sort((x, y) => y - x), finished: finished.size });

  // States by keyboard on the first issue: aria-pressed follows, and the change is announced.
  await page.setViewportSize({ width: 390, height: 844 });
  const first = designs.find((d) => finished.has(d.n));
  await page.goto(`${base}/issue-designs/${first.n}`);
  const screen = page.locator('[data-testid="issue-screen"]');
  await screen.locator('[data-testid="issue-frame"] h2').first().waitFor();
  for (const key of STATES) {
    const button = screen.locator(`[data-state-button="${key}"]`);
    await button.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction((k) => document.querySelector('[data-testid="issue-screen"]')?.dataset.state === k, key);
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(await screen.locator('[data-state-button][aria-pressed="true"]').count(), 1);
    assert.ok((await screen.locator('[data-testid="state-announce"]').innerText()).trim(), `state ${key} is not announced`);
  }
  results.push({ step: "states by keyboard", issue: first.n });

  // Changing the viewer while a state other than the first is shown returns focus to that state's button.
  for (const n of [1536, 1537].filter((x) => finished.has(x))) {
    await page.goto(`${base}/issue-designs/${n}`);
    await screen.locator('[data-testid="issue-frame"] h2').first().waitFor();
    // Someone without access keeps the choice of viewer in every state, so the check starts from such a person.
    const viewer = screen.locator(`#who${n}`);
    const people = await viewer.locator("option").evaluateAll((os) => os.map((o) => o.value));
    let checked = false;
    for (const person of people) {
      await screen.locator('[data-state-button="primary"]').click();
      await viewer.selectOption(person);
      await screen.locator('[data-state-button="stale"]').click();
      await page.waitForFunction(() => document.querySelector('[data-testid="issue-screen"]')?.dataset.state === "stale");
      if (!(await viewer.count())) continue;
      await viewer.focus();
      await viewer.selectOption(people.find((v) => v !== person));
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-state-button") === "stale");
      checked = true;
      break;
    }
    assert.ok(checked, `#${n} never offers the viewer outside its first state`);
  }
  results.push({ step: "focus after changing the viewer" });

  // An unknown issue is not found.
  const missing = await page.goto(`${base}/issue-designs/999999`);
  assert.equal(missing.status(), 404);

  // 200% zoom equivalent: 720 CSS px at deviceScaleFactor 2.
  await inParallel(designs, async (p, d) => {
    await p.goto(`${base}/issue-designs/${d.n}`);
    if (finished.has(d.n)) await p.locator('[data-testid="issue-frame"] h2').first().waitFor();
    const o = await overflow(p);
    assert.ok(o <= 0, `#${d.n} overflows ${o}px at 200% zoom`);
  }, { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  results.push({ step: "200% zoom (720 CSS px)", issues: designs.length });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
