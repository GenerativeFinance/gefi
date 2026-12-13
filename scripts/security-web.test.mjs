import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = name => readFileSync(new URL('../assets/js/' + name, import.meta.url), 'utf8');

function oauthReturn(value) {
  let start, destination;
  const button = {
    addEventListener(_, handler) { start = handler; },
    getAttribute() { return 'google'; }
  };
  const window = {
    GEFI_AUTH: { apiBase: 'https://api.gefi.io', dashboardUrl: 'https://app.gefi.io/' },
    location: {
      origin: 'https://gefi.io',
      search: '?' + new URLSearchParams({ return_to: value }),
      assign(url) { destination = new URL(url); }
    }
  };
  const document = { querySelector: () => null, querySelectorAll: () => [button] };
  runInNewContext(source('auth.js'), { window, document, URL, URLSearchParams });
  start();
  return destination.searchParams.get('return_to');
}

test('sign-in returns stay on approved HTTPS origins', () => {
  for (const value of ['javascript:alert(1)', '//bad.invalid', 'https://app.gefi.io.bad.invalid/',
    'https://app.gefi.io@bad.invalid', 'https://bad.invalid@app.gefi.io/', 'http://gefi.io/',
    'https://gefi.io:8000/', 'https://[', '/\\bad.invalid']) {
    assert.equal(oauthReturn(value), 'https://app.gefi.io/', value);
  }
  assert.equal(oauthReturn('/models/?p=1'), 'https://gefi.io/models/?p=1');
  assert.equal(oauthReturn('https://app.gefi.io/profile'), 'https://app.gefi.io/profile');
});

test('pricing accepts only the two public display preferences', () => {
  let click, displayed, stored;
  const button = { addEventListener(_, cb) { click = cb; }, getAttribute: () => 'yearly', setAttribute() {} };
  const section = { querySelectorAll: () => [button], getAttribute: () => 'monthly',
    setAttribute(_, value) { displayed = value; } };
  const sessionStorage = { getItem: () => 'constructor', setItem(_, value) { stored = value; } };
  const document = { querySelector: selector => selector.startsWith('.pricing') ? section : null };
  runInNewContext(source('pricing-toggle.js'), { document, window: { sessionStorage }, sessionStorage });
  assert.equal(displayed, 'monthly');
  click({ currentTarget: { getAttribute: () => '__proto__' } });
  assert.equal(stored, undefined);
  click({ currentTarget: button });
  assert.equal(stored, 'yearly');
});
