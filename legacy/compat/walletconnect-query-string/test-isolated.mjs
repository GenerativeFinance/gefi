import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const temporaryRoot = await mkdtemp(join(tmpdir(), 'gefi-walletconnect-query-'));
const adapter = join(temporaryRoot, 'adapter');
const fixture = join(adapter, 'fixture');

async function verifyArchiveIntegration() {
  const archive = resolve(source, '../..');
  const manifest = JSON.parse(await readFile(join(archive, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(archive, 'package-lock.json'), 'utf8'));
  const adapterManifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  const fixtureLock = JSON.parse(await readFile(join(source, 'fixture/package-lock.json'), 'utf8'));
  const spec = manifest.dependencies['query-string'];
  assert.ok(spec.startsWith('file:'));
  assert.equal(resolve(archive, spec.slice(5)), source);
  assert.equal(lock.packages[''].dependencies['query-string'], spec);
  assert.equal(manifest.overrides['@walletconnect/utils@1.8.0']['query-string@6.13.5'], '$query-string');
  assert.equal(adapterManifest.dependencies['query-string-modern'], 'npm:query-string@9.5.1');
  assert.equal(lock.packages['node_modules/@walletconnect/utils'].version, '1.8.0');
  assert.equal(lock.packages['node_modules/query-string'].name, adapterManifest.name);
  assert.equal(lock.packages['node_modules/query-string'].version, adapterManifest.version);
  assert.equal(lock.packages['node_modules/query-string'].link, undefined);
  for (const key of ['node_modules/query-string-modern', 'node_modules/decode-uri-component']) {
    assert.equal(lock.packages[key].version, fixtureLock.packages[key].version);
    assert.equal(lock.packages[key].integrity, fixtureLock.packages[key].integrity);
  }
  assert.equal(lock.packages['node_modules/query-string-modern'].name, 'query-string');
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path.endsWith('/decode-uri-component') || entry.name === 'decode-uri-component') {
      assert.equal(entry.version, '0.5.1');
    }
  }
  const npmConfig = Object.fromEntries((await readFile(join(archive, '.npmrc'), 'utf8'))
    .split(/\r?\n/).filter(line => line.trim() && !/^\s*[#;]/.test(line))
    .map(line => line.split('=').map(part => part.trim())));
  assert.equal(npmConfig['install-links'], 'true');
  console.log('Verified the archive manifest, override, local-package configuration, and patched lock entries against the frozen fixture.');
}

function run(command, args) {
  console.log(`\n[WalletConnect query compatibility] ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd: fixture, stdio: 'inherit', timeout: 120000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
}

try {
  await verifyArchiveIntegration();
  await mkdir(fixture, { recursive: true });
  await mkdir(join(adapter, 'test'));
  for (const file of ['package.json', 'index.cjs', 'index.js', 'fixture/package.json', 'fixture/package-lock.json', 'test/compatibility.test.mjs']) {
    await copyFile(join(source, file), join(adapter, file));
  }
  await writeFile(join(fixture, '.npmrc'), 'install-links=true\n');
  const frozenLock = await readFile(join(fixture, 'package-lock.json'), 'utf8');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  run(npm, ['ci', '--ignore-scripts', '--no-audit', '--no-fund']);
  run(npm, ['audit', '--package-lock-only', '--ignore-scripts', '--audit-level=low']);
  run(process.execPath, ['--test', join(adapter, 'test/compatibility.test.mjs')]);
  assert.equal(await readFile(join(fixture, 'package-lock.json'), 'utf8'), frozenLock);
  console.log('\nWalletConnect compatibility passed; the frozen fixture lock was unchanged and the archived application was not installed.');
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
