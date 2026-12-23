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
  // Wait for the streamed page to settle: React moves a late Suspense reveal into place, which drops focus taken earlier.
  await page.goto(base + '/home', { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Skip to workspace content');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-main');
  await page.getByRole('heading', { name: 'Home', exact: true }).click();
  await page.screenshot({ path: `${output}/home-390.png`, fullPage: true });
  // G01-S10 at 390 px: everyday words find nested pages and say which word matched; idle panel and the full list.
  const searchPanel = page.getByRole('region', { name: 'Page search results' });
  for (const [word, count] of [['provider', 3], ['supplier', 2], ['vendor', 2], ['data owner', 2]]) {
    await search.fill(word);
    await searchPanel.getByRole('status').filter({ hasText: new RegExp(`^${count} pages found$`) }).waitFor();
    assert.equal(await searchPanel.getByRole('link', { name: /^Provider proposals/ }).count(), 1, `${word}: Provider proposals listed`);
  }
  await search.fill('provider');
  await searchPanel.getByRole('status').filter({ hasText: /^3 pages found$/ }).waitFor();
  assert.equal(await searchPanel.getByRole('link').first().textContent(), 'Provider proposals', 'name match first');
  assert.equal(await searchPanel.getByRole('link', { name: 'Dataset rights (matches: provider)', exact: true }).count(), 1);
  const rowHeight = (await searchPanel.getByRole('link').first().boundingBox()).height;
  assert.ok(rowHeight >= 44, `search rows are 44 px tall at 390 (${rowHeight})`);
  await search.fill('zzz');
  await searchPanel.getByRole('status').filter({ hasText: 'No matching pages. Try models, data or reviews.' }).waitFor();
  await search.fill('');
  await searchPanel.getByRole('status').filter({ hasText: 'Type to find a page' }).waitFor();
  await searchPanel.getByRole('button', { name: 'List all pages' }).click();
  const allStatus = await searchPanel.getByRole('status').filter({ hasText: /workspace pages$/ }).textContent();
  const allCount = Number(allStatus.match(/^(\d+) workspace pages$/)?.[1]);
  assert.equal(await searchPanel.getByRole('link').count(), allCount, 'every listed page has a link');
  assert.ok(allCount > await page.getByRole('navigation', { name: 'Workspace navigation', includeHidden: true }).getByRole('link', { includeHidden: true }).count(), 'search lists more pages than the sidebar');
  assert.ok(await searchPanel.getByText('/data/provider-proposals', { exact: true }).isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await searchPanel.getByRole('button', { name: 'List all pages' }).count(), 1, 'Escape closes the full list');
  await page.keyboard.press('Escape');
  assert.equal(await searchPanel.count(), 0, 'Escape closes the idle panel');
  assert.ok(await search.evaluate(el => el === document.activeElement), 'focus stays in the field');
  await search.evaluate(el => el.blur());
  await search.focus();
  assert.equal(await searchPanel.count(), 0, 'focus alone does not open the panel');
  await page.keyboard.press('ArrowDown');
  await searchPanel.getByRole('status').filter({ hasText: 'Type to find a page' }).waitFor();
  await search.evaluate(el => el.blur());
  assert.equal(await searchPanel.count(), 0, 'leaving the field closes the panel');
  // G01-S14 at 390 px: a modal drawer with focus moved in, a Tab trap, an inert page behind and focus return.
  const drawer = page.getByRole('dialog', { name: 'Workspace navigation' });
  const insideDrawer = () => page.evaluate(() => Boolean(document.activeElement?.closest('[role=dialog]')));
  await menu.click();
  await drawer.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Close navigation');
  assert.equal(await page.locator('main#workspace-main').getAttribute('inert'), '', 'page behind is inert');
  assert.equal(await menu.getAttribute('inert'), '', 'the toggle behind the drawer is inert');
  for (let i = 0; i < 24; i += 1) { await page.keyboard.press('Tab'); assert.ok(await insideDrawer(), `Tab ${i + 1} stays in the drawer`); }
  await drawer.getByRole('button', { name: 'Close navigation' }).focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await insideDrawer(), 'Shift+Tab from the close button wraps inside the drawer');
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.ok(await menu.evaluate(el => el === document.activeElement), 'Escape returns focus to the toggle');
  assert.equal(await page.locator('main#workspace-main').getAttribute('inert'), null);
  await menu.click();
  await drawer.waitFor();
  await page.mouse.click(355, 600);
  assert.equal(await menu.getAttribute('aria-expanded'), 'false', 'a tap outside closes the drawer');
  assert.ok(await menu.evaluate(el => el === document.activeElement));
  await menu.click();
  await drawer.getByRole('link', { name: 'Evidence & privacy', exact: true }).press('Enter');
  await page.waitForURL(base + '/evidence');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'workspace-main');
  await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-main', 'focus stays on the new page main content');
  await menu.click();
  await drawer.waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  await drawer.waitFor({ state: 'detached' });
  assert.equal(await page.locator('main#workspace-main').getAttribute('inert'), null, 'widening removes the drawer');
  // G01-S15: the demo perspective is a fixed label (header at 1440, "scope details" at 390); no selector; no fabricated role.
  await page.goto(base + '/home');
  assert.match((await page.locator('header.top .rolesel').textContent()).replace(/\s+/g, ' '), /Demo perspective: Model builder/);
  assert.ok(await page.locator('header.top .rolesel').isVisible());
  assert.doesNotMatch(await page.locator('body').innerText(), /selector/i);
  await page.getByTestId('home-role').filter({ hasText: 'Your workspace role: Not signed in' }).waitFor();
  assert.doesNotMatch(await page.getByTestId('home-access').innerText(), /Model builder/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.scope-mobile summary').filter({ hasText: 'scope details' }).click();
  assert.ok(await page.getByText(/Demo perspective: Model builder — a fixed label for this page/).isVisible());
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
  writeFileSync(`${output}/results.json`, JSON.stringify({ checks: observations.length, observations, interactions: ['no-results recovery','clear restores focus','keyboard search result navigation','narrow navigation disclosure','skip-link focus','root scrollbar baseline','720px reflow equivalent','reduced-motion media','escape from results','escape from mobile navigation','synonym search','list all pages','drawer focus trap and inert page','drawer tap outside','drawer link focuses main','drawer closes when widened','demo perspective at 390','role not fabricated'], errors, limitations: ['No screen reader run','720px reflow is not browser text zoom','Existing module controls remain unavailable','No backend persistence/auth checked'] }, null, 2));
  console.log(JSON.stringify({ routeViewportChecks: observations.length, interactions: 18, pageErrors: errors.length, evidence: output }));
} finally { await browser.close(); }
