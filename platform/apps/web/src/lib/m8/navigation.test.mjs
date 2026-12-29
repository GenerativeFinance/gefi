import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
  assert.equal(NAV.length, 10);
  assert.equal(DESTINATIONS.length, 39);
  assert.equal(SEARCH_ONLY.length, 4);
  assert.equal(SEARCH_PAGES.length, DESTINATIONS.length + SEARCH_ONLY.length);
  assert.equal(SEARCH_PAGES.filter(page => page.shownIn === 'search').length, 4);
  assert.equal(new Set(SEARCH_PAGES.map(page => page.key)).size, SEARCH_PAGES.length);
  // Search-only pages are not sidebar destinations, and every page names one of the sidebar sections.
  for (const page of SEARCH_ONLY) assert.ok(!DESTINATIONS.some(item => item.href === page.href), page.href);
  for (const page of SEARCH_PAGES) assert.ok(NAV.some(group => group.group === page.section), page.label);
  assert.deepEqual(SEARCH_PAGES.slice(21, 25).map(page => page.label), ['Connections', 'Provider proposals', 'Dataset rights', 'Connector recovery']);
  assert.equal(pagesFound(1), '1 page found');
  assert.equal(pagesFound(3), '3 pages found');
});
test('every page that keeps records through the owner API is in the sidebar, once, and marks its own entry', () => {
  const pages = { '/workspace/models': 'authorized-models', '/workspace/model-uses': 'model-uses', '/data/uploads': 'dataset-uploads', '/workspace/datasets': 'dataset-runs', '/workspace/backtests': 'project-backtests',
    '/workspace/runs': 'run-record', '/venture-round-pack': 'round-pack', '/reviews/cash': 'authorized-cash', '/reviews/bundle': 'evidence-review', '/workspace/jobs': 'project-jobs',
    '/reports/institutional': 'institutional-reports', '/funding/applications': 'funding-applications', '/governance/controls': 'controls',
    '/workspace/access/people': 'organisation-people', '/admin/access': 'access-changes', '/admin/activity': 'activity', '/admin/activity/exports': 'audit-exports', '/admin/ai-tokens': 'ai-tokens' };
  for (const [href, key] of Object.entries(pages)) {
    assert.deepEqual(DESTINATIONS.filter(item => item.href === href).map(item => item.key), [key], href);
    const own = new URL(`../../app/(workspace)${href}/page.tsx`, import.meta.url);
    // The other pages take their entry from the address (service-frame.tsx).
    if (existsSync(own)) assert.match(readFileSync(own, 'utf8'), new RegExp(`<Shell[^>]*active="${key}"`), href);
  }
});
test('a page never marks an entry that the sidebar does not have', () => {
  const keys = new Set(DESTINATIONS.map(item => item.key)), root = new URL('../../app/', import.meta.url);
  for (const file of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.tsx'))) {
    for (const [, key] of readFileSync(new URL(file, root), 'utf8').matchAll(/<Shell[^>]* active="([^"]+)"/g)) assert.ok(keys.has(key), `${file}: ${key}`);
  }
});
test('a workspace page that calls a service shows who is signed in, never the demo organisation', () => {
  // These two are demo pages with one small service panel, which says so itself.
  const mixed = ['/home', '/admin'];
  const { pages } = JSON.parse(readFileSync(new URL('./ui-connections.json', import.meta.url), 'utf8'));
  // This one reads example files, and becomes a service page when a link names a stored result.
  const byLink = { '/evidence/experiment': 'stored' };
  let checked = 0;
  for (const { route } of pages) {
    const file = new URL(`../../app/(workspace)${route}/page.tsx`, import.meta.url);
    if (mixed.includes(route) || !existsSync(file)) continue;
    const shell = readFileSync(file, 'utf8').match(/<Shell [\s\S]*?axes=/)?.[0] ?? '';
    assert.match(shell, byLink[route] ? new RegExp(` serviceScope=\\{${byLink[route]}\\} `) : / serviceScope /, route);
    assert.doesNotMatch(shell, /Northwind/, route);
    checked += 1;
  }
  assert.ok(checked >= 13, String(checked));
});
