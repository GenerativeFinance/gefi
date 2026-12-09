import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// GF-P14 (#94): loading boundaries must not sit above a route that calls notFound(), or its 404 becomes a 200.
const workspace = join(dirname(fileURLToPath(import.meta.url)), "../../app/(workspace)");
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : [path];
});
const all = files(workspace);
const rel = (path) => relative(workspace, path).split(sep).join("/");
const loadings = all.filter((path) => path.endsWith(`${sep}loading.tsx`)).map((path) => rel(dirname(path)));
const callsNotFound = all.filter((path) => path.endsWith(`${sep}page.tsx`) && /\bnotFound\(\)/.test(readFileSync(path, "utf8")));
const REVIEWED = { "programme/recovery-check": "env-gated check route; its disabled not-found is a 200 with noindex" };

test("no loading boundary wraps a page that calls notFound()", () => {
  assert.ok(callsNotFound.length >= 4, "the models/[slug] routes are found");
  assert.ok(!existsSync(join(workspace, "loading.tsx")), "no group-wide loading boundary");
  for (const page of callsNotFound) {
    const route = rel(dirname(page));
    if (REVIEWED[route]) continue;
    const wrapping = loadings.filter((dir) => route === dir || route.startsWith(`${dir}/`));
    assert.deepEqual(wrapping, [], `${route} calls notFound() under a loading boundary`);
  }
});

test("each loading boundary reuses the shared workspace loading state", () => {
  assert.ok(loadings.length > 0);
  for (const dir of loadings) {
    const source = readFileSync(join(workspace, dir, "loading.tsx"), "utf8");
    assert.match(source, /components\/m8\/workspace-loading/, dir);
  }
});
