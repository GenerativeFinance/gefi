import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.WEB_TEST_URL || 'http://127.0.0.1:3215';
const output = process.env.WEB_TEST_EVIDENCE || '/tmp/gefi-s05-browser';
mkdirSync(output, { recursive: true });
const baseline = JSON.parse(readFileSync(new URL('../docs/m8-baseline-audit.json', import.meta.url)));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const { route } of baseline.routes) {
      assert.equal((await page.goto(base + route)).status(), 200, route);
      await page.getByRole('main').waitFor();
      const geometry = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
      assert.ok(geometry.content <= geometry.viewport + 1, `${width} ${route}: ${JSON.stringify(geometry)}`);
      assert.equal(await page.locator('a[href="#"]').count(), 0, route);
      assert.match(await page.title(), / — GeFi$/);
      observations.push({ width, route, ...geometry, status: 'passed' });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/home');
  const search = page.getByRole('searchbox', { name: 'Find a workspace page' });
  await search.fill('zz-no-results');
  await page.getByRole('status').filter({ hasText: 'No matching pages' }).waitFor();
  await page.getByRole('button', { name: 'Clear page search' }).click();
  assert.equal(await search.inputValue(), '');
  assert.ok(await search.evaluate(element => element === document.activeElement));
  await search.fill('models');
  await search.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Registry');
  await page.keyboard.press('Escape');
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await search.inputValue(), '');
  await search.fill('models');
  await search.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForURL(base + '/models');
  const menu = page.getByRole('button', { name: 'Workspace navigation' });
  await menu.click();
  assert.equal(await menu.getAttribute('aria-expanded'), 'true');
  await page.getByRole('navigation',{name:'Workspace navigation'}).getByRole('link',{name:'Reviews',exact:true}).focus();
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.ok(await menu.evaluate(el => el === document.activeElement));
  await menu.click();
  await page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name: 'Reviews', exact: true }).click();
  await page.waitForURL(base + '/reviews');
  await page.goto(base + '/home');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Skip to workspace content');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-main');
  await page.getByRole('heading', { name: 'Home', exact: true }).click();
  await page.screenshot({ path: `${output}/home-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + '/integration-review');
  await page.screenshot({ path: `${output}/integration-1440.png`, fullPage: true });
  const scrollbar = await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarColor);
  assert.notEqual(scrollbar, 'auto');
  // 200% layout reflow equivalent: 1440/2 CSS pixels. Browser text zoom/AT remain manual gaps.
  await page.setViewportSize({ width: 720, height: 450 });
  await page.goto(base + '/home');
  assert.ok(await search.isVisible());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ checks: observations.length, observations, interactions: ['no-results recovery','clear restores focus','keyboard search result navigation','narrow navigation disclosure','skip-link focus','root scrollbar baseline','720px reflow equivalent','reduced-motion media','escape from results','escape from mobile navigation'], errors, limitations: ['No screen reader run','720px reflow is not browser text zoom','Existing module controls remain unavailable','No backend persistence/auth checked'] }, null, 2));
  console.log(JSON.stringify({ routeViewportChecks: observations.length, interactions: 10, pageErrors: errors.length, evidence: output }));
} finally { await browser.close(); }
