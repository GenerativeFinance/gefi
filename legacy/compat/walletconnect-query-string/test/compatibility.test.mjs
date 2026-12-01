import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// The runner installs only this frozen fixture in a temporary directory.
const require = createRequire(new URL('../fixture/package.json', import.meta.url));
const utils = require('@walletconnect/utils');
const utilsRoot = dirname(require.resolve('@walletconnect/utils/package.json'));
const { build } = require('esbuild');
const plain = value => JSON.parse(JSON.stringify(value));
const readPackage = name => JSON.parse(readFileSync(join(dirname(require.resolve(name)), 'package.json'), 'utf8'));

const queryVectors = [
  ['', {}],
  ['?', {}],
  ['?key=abc&bridge=https%3A%2F%2Fbridge.example%2Fpath%3Fx%3D1%26y%3D2', { key: 'abc', bridge: 'https://bridge.example/path?x=1&y=2' }],
  ['?key=&bridge', { key: '', bridge: null }],
  ['?key=abc&key=def', { key: ['abc', 'def'] }],
  ['?key=%00%01&bridge=a+b%2Bc%20d', { key: '\u0000\u0001', bridge: 'a b+c d' }],
  ['?key=financ%C3%A9%20%E9%87%91%E8%9E%8D%20%F0%9F%94%90', { key: 'financé 金融 🔐' }],
  ['?key=%', { key: '%' }],
  ['?key=%zz', { key: '%zz' }],
  ['?key=%C3%28', { key: '%C3(' }],
  ['?key=%E0%A4%A', { key: '%E0%A4%A' }],
  ['?key=%C3%A5%zz', { key: 'å%zz' }],
  ['?key=%FE%FF', { key: '\uFFFD\uFFFD' }],
  ['?bridge=a=b=c&key=007', { bridge: 'a=b=c', key: '007' }],
];

function verifyWalletHelpers(implementation) {
  for (const [query, expected] of queryVectors) {
    assert.deepEqual(plain(implementation.parseQueryString(query)), expected);
  }
  assert.deepEqual(plain(implementation.parseWalletConnectUri('wc:topic@1?bridge=https%3A%2F%2Fbridge.example%2Frpc%3FchainId%3D1&key=000abc')), {
    protocol: 'wc', handshakeTopic: 'topic', version: 1, key: '000abc', bridge: 'https://bridge.example/rpc?chainId=1',
  });
  assert.deepEqual(plain(implementation.parseWalletConnectUri('wc:topic@1')), {
    protocol: 'wc', handshakeTopic: 'topic', version: 1, key: '', bridge: '',
  });
  assert.equal(implementation.appendToQueryString('?key=old&bridge=https%3A%2F%2Fbridge.example', { key: 'new key', chainId: 1 }),
    'bridge=https%3A%2F%2Fbridge.example&chainId=1&key=new%20key');
  assert.equal(implementation.formatQueryString({ key: ['abc', 'def'], bridge: undefined }), 'key=abc&key=def');
  assert.equal(implementation.formatQueryString({ key: null, bridge: '' }), 'bridge=&key');
  assert.equal(implementation.formatQueryString({ key: 'financé 金融 🔐', bridge: 'a+b c' }),
    'bridge=a%2Bb%20c&key=financ%C3%A9%20%E9%87%91%E8%9E%8D%20%F0%9F%94%90');

  const unusualKeys = implementation.parseQueryString('?__proto__=value&constructor=name&toString=text');
  assert.equal(Object.getPrototypeOf(unusualKeys), null);
  assert.equal(unusualKeys.__proto__, 'value');
  assert.equal(unusualKeys.constructor, 'name');
  assert.equal(unusualKeys.toString, 'text');
}

test('the adapter delegates directly to the maintained parser and exposes patched dependency provenance', () => {
  const adapter = require('query-string');
  const upstream = require('query-string-modern').default;
  assert.equal(adapter.parse, upstream.parse);
  assert.equal(adapter.stringify, upstream.stringify);
  assert.equal(readPackage('query-string').name, '@gefi/walletconnect-query-string-compat');
  assert.equal(readPackage('query-string-modern').name, 'query-string');
  assert.equal(readPackage('query-string-modern').version, '9.5.1');
  assert.equal(readPackage('decode-uri-component').version, '0.5.1');

  const lock = JSON.parse(readFileSync(new URL('../fixture/package-lock.json', import.meta.url), 'utf8'));
  assert.equal(lock.packages['node_modules/query-string-modern'].name, 'query-string');
  assert.equal(lock.packages['node_modules/query-string-modern'].version, '9.5.1');
  assert.match(lock.packages['node_modules/query-string-modern'].resolved, /^https:\/\/registry\.npmjs\.org\/query-string\//);
  assert.match(lock.packages['node_modules/query-string-modern'].integrity, /^sha512-/);
  assert.equal(lock.packages['node_modules/decode-uri-component'].version, '0.5.1');
});

test('the actual WalletConnect CommonJS helpers preserve query and URI behavior', () => {
  verifyWalletHelpers(utils);
});

test('the actual WalletConnect browser entry bundles the adapter and patched decoder', async () => {
  const packageJson = JSON.parse(readFileSync(join(utilsRoot, 'package.json'), 'utf8'));
  const bundled = await build({
    entryPoints: [join(utilsRoot, packageJson.browser)],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'WalletConnectUtils',
    target: ['chrome87', 'edge88', 'firefox78', 'safari14'],
    write: false,
    metafile: true,
    logLevel: 'silent',
  });
  assert.deepEqual(bundled.warnings, []);
  const inputs = Object.keys(bundled.metafile.inputs);
  assert.ok(inputs.some(path => path.endsWith('node_modules/query-string/index.js')));
  assert.ok(inputs.some(path => path.endsWith('node_modules/query-string-modern/base.js')));
  assert.ok(inputs.some(path => path.endsWith('node_modules/decode-uri-component/index.js')));
  const context = { TextEncoder, TextDecoder, console };
  runInNewContext(bundled.outputFiles[0].text, context, { timeout: 1000 });
  verifyWalletHelpers(context.WalletConnectUtils);
});

test('malformed percent runs finish within a separate process deadline', () => {
  const script = `
    const utils = require(${JSON.stringify(utilsRoot)});
    let value = '';
    for (let i = 0; i < 32000; i++) {
      value += '%' + Math.floor(i / 256).toString(16).padStart(2, '0')
        + '%' + (i % 256).toString(16).padStart(2, '0') + 'x';
    }
    value += '%zz';
    const parsed = utils.parseQueryString('?bridge=https%3A%2F%2Fbridge.example&key=' + value);
    if (parsed.bridge !== 'https://bridge.example' || typeof parsed.key !== 'string') process.exit(1);
    process.stdout.write(JSON.stringify({ inputBytes: value.length, parsed: true }));
  `;
  const output = execFileSync(process.execPath, ['-e', script], { timeout: 5000, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), { inputBytes: 224003, parsed: true });
});
