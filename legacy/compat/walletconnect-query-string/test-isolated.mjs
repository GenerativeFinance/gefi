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
  const packages = lock.packages;
  for (const name of ['elliptic', '@walletconnect/web3-provider', 'web3-provider-engine']) {
    assert.equal(manifest.dependencies[name], undefined);
    assert.ok(!Object.keys(packages).some(path => path.endsWith('node_modules/' + name)), name);
  }
  assert.equal(packages[''].dependencies.web3modal, manifest.dependencies.web3modal);
  assert.ok(packages['node_modules/web3modal']);
  assert.equal(manifest.dependencies['query-string'], undefined);
  assert.equal(manifest.overrides['@walletconnect/utils@1.8.0'], undefined);
  console.log('Verified Web3Modal and absence of the vulnerable v1 provider chain.');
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
