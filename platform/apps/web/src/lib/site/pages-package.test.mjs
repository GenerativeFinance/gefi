// The package for Cloudflare Pages: a small index.js in front of the large server file, and a stop with the
// reason when the server code is over what Cloudflare accepts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../../../scripts/package-pages.mjs", import.meta.url));
const server = 'var w={fetch(){return "answered by the server file"}};export{w as default};\n';

async function pack(t, bytes) {
  const dir = await mkdtemp(join(tmpdir(), "gefi-pages-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "package.json"), '{"type":"module"}\n');
  await mkdir(join(dir, ".open-next/assets/_next/static"), { recursive: true });
  await writeFile(join(dir, ".open-next/assets/_next/static/a.js"), "1;\n");
  await mkdir(join(dir, ".open-next/pages-runtime"), { recursive: true });
  const runtime = (name) => join(dir, ".open-next/pages-runtime", name);
  await writeFile(runtime("pages-entry.js"), server);
  await writeFile(runtime("pages-entry.js.map"), "{}\n");
  await writeFile(runtime("README.md"), "A build report\n");
  if (bytes) await truncate(runtime("pages-entry.js"), bytes);
  await mkdir(join(dir, "public/brand"), { recursive: true });
  await writeFile(join(dir, "public/robots.txt"), "\n");
  await mkdir(join(dir, ".next"));
  await writeFile(join(dir, ".next/app-path-routes-manifest.json"), '{"/page":"/"}\n');
  const run = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  return { run, worker: join(dir, ".pages/_worker.js"), output: join(dir, ".pages") };
}

test("the large server file stays a module of its own behind a one-line index.js", async (t) => {
  const { run, worker, output } = await pack(t);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual((await readdir(worker)).sort(), ["index.js", "server.js"]);
  assert.equal(await readFile(join(worker, "server.js"), "utf8"), server);
  assert.ok((await readFile(join(worker, "index.js"), "utf8")).length < 100, "index.js is bundled again by Cloudflare, so it stays small");
  const served = await import(pathToFileURL(join(worker, "index.js")).href);
  assert.equal(served.default.fetch(), "answered by the server file");
  assert.match(run.stdout, /Server code: 0\.1 MiB of the 25\.0 MiB/);
  const routes = JSON.parse(await readFile(join(output, "_routes.json"), "utf8"));
  assert.deepEqual(routes.exclude.sort(), ["/_next/static/*", "/brand/*", "/robots.txt"]);
});

test("server code that Cloudflare would refuse stops the build and says why", async (t) => {
  const { run } = await pack(t, 25 * 1024 ** 2);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /The server code is 25\.1 MiB, and Cloudflare Pages refuses more than 25\.0 MiB/);
});

test("server code just under the limit is packed", async (t) => {
  const { run } = await pack(t, 24.9 * 1024 ** 2 | 0);
  assert.equal(run.status, 0, run.stderr);
});
