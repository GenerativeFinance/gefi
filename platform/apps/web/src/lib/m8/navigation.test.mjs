import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { NAV, DESTINATIONS, searchDestinations, breadcrumbHref } from './navigation.ts';

test('local page search supports case, whitespace, multiple terms and recovery', () => {
  assert.equal(searchDestinations('   ').length, 0);
  assert.deepEqual(searchDestinations('  MODEL builder  ').map(item => item.href), ['/models/builder']);
  assert.equal(searchDestinations('definitely-not-a-page').length, 0);
  assert.equal(searchDestinations('reviews')[0].href, '/reviews');
  assert.equal(searchDestinations('')[0], undefined);
});
test('every shared destination resolves to an existing route and anchor', () => {
  for (const item of DESTINATIONS) {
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
