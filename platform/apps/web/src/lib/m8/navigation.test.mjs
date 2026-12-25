import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { NAV, DESTINATIONS, SEARCH_PAGES, SEARCH_ONLY, searchDestinations, pagesFound, breadcrumbHref } from './navigation.ts';

test('local page search supports case, whitespace, multiple terms and recovery', () => {
  assert.equal(searchDestinations('   ').length, 0);
  assert.deepEqual(searchDestinations('  MODEL builder  ').map(item => item.href), ['/models/builder']);
  assert.equal(searchDestinations('definitely-not-a-page').length, 0);
  assert.equal(searchDestinations('reviews')[0].href, '/reviews');
  assert.equal(searchDestinations('')[0], undefined);
});
test('every shared destination resolves to an existing route and anchor', () => {
  for (const item of SEARCH_PAGES) {
    const [route, anchor] = item.href.split('#');
    // Workspace pages and the authorized service pages (#95: Projects opens the real grant reader).
    const path = ['(workspace)', '(services)'].map(group => new URL(`../../app/${group}${route}/page.tsx`, import.meta.url)).find(existsSync);
    assert.ok(path, item.href);
    if (anchor) {
      const page = readFileSync(path, 'utf8');
      // A route may compose its anchor from a rendered, directly imported component.
      const components = [...page.matchAll(/import \{ (\w+) \} from "@\/components\/([^";]+)"/g)]
        .filter(([, name]) => page.includes(`<${name}`))
        .map(([, , file]) => readFileSync(new URL(`../../components/${file}.tsx`, import.meta.url), 'utf8'));
      assert.match([page, ...components].join('\n'), new RegExp(`id=["']${anchor}["']`), item.href);
    }
  }
});
test('known breadcrumb parents resolve to pages without fabricated hierarchy', () => {
  assert.equal(breadcrumbHref('Models'), '/models');
  assert.equal(breadcrumbHref('Northwind Analytics'), '/home');
  // #95: Projects and Collaboration are distinct destinations.
  assert.equal(breadcrumbHref('Projects'), '/workspace/access');
  assert.notEqual(DESTINATIONS.find(item => item.key === 'projects').href, DESTINATIONS.find(item => item.key === 'collab').href);
  assert.equal(breadcrumbHref('unmapped artifact'), undefined);
  assert.equal(new Set(NAV.flatMap(group => group.items.map(item => item.key))).size, DESTINATIONS.length);
});

test('G01-S10: everyday words find pages and say which word matched', () => {
  const found = query => searchDestinations(query).map(item => item.label);
  assert.deepEqual(found('provider'), ['Provider proposals', 'Dataset rights', 'Connector recovery']);
  assert.deepEqual(found('supplier'), ['Provider proposals', 'Connector recovery']);
  assert.deepEqual(found('vendor'), ['Provider proposals', 'Connector recovery']);
  assert.deepEqual(found('data owner'), ['Provider proposals', 'Dataset rights']);
  assert.deepEqual(found('zzz'), []);
  assert.deepEqual(found('PROVIDER').length, 3);
  const [byName, ...bySynonym] = searchDestinations('provider');
  assert.equal(byName.matchedBy, null);
  assert.deepEqual(bySynonym.map(item => item.matchedBy), ['provider', 'provider']);
  assert.equal(searchDestinations('data owner')[0].matchedBy, 'owner');
});
test('G01-S10: name and address matches come before synonym matches, in page order', () => {
  const models = searchDestinations('models');
  assert.equal(models[0].label, 'Registry');
  const firstSynonym = models.findIndex(item => item.matchedBy);
  assert.ok(firstSynonym === -1 || models.slice(firstSynonym).every(item => item.matchedBy));
  assert.ok(models.slice(0, firstSynonym === -1 ? undefined : firstSynonym).every(item => item.matchedBy === null));
});
test('G01-S10: search lists every sidebar destination plus the search-only pages', () => {
  assert.equal(NAV.length, 8);
  assert.equal(DESTINATIONS.length, 21);
  assert.equal(SEARCH_ONLY.length, 10);
  assert.equal(SEARCH_PAGES.length, DESTINATIONS.length + SEARCH_ONLY.length);
  assert.equal(SEARCH_PAGES.filter(page => page.shownIn === 'search').length, 10);
  assert.equal(new Set(SEARCH_PAGES.map(page => page.key)).size, SEARCH_PAGES.length);
  // Search-only pages are not sidebar destinations, and every page names one of the sidebar sections.
  for (const page of SEARCH_ONLY) assert.ok(!DESTINATIONS.some(item => item.href === page.href), page.href);
  for (const page of SEARCH_PAGES) assert.ok(NAV.some(group => group.group === page.section), page.label);
  assert.deepEqual(SEARCH_PAGES.slice(3, 7).map(page => page.label), ['Connections', 'Provider proposals', 'Dataset rights', 'Connector recovery']);
  assert.equal(pagesFound(1), '1 page found');
  assert.equal(pagesFound(3), '3 pages found');
});
