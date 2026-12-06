import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Every internal link on the public site and in the workspace shell must open a page
// that the app defines. A missing route (such as the former "/app" label on the privacy
// page) otherwise only shows up as a 404 on the deployed preview.

const web = fileURLToPath(new URL("../../../", import.meta.url));
const appDir = join(web, "src", "app");

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const routes = walk(appDir)
  .filter((file) => /[\\/](page\.tsx|route\.ts)$/.test(file))
  .map((file) => {
    const segments = relative(appDir, file).split(sep).slice(0, -1).filter((s) => !/^\(.*\)$/.test(s));
    return segments.map((s) => (/^\[.*\]$/.test(s) ? null : s));
  });

function resolves(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  return routes.some((route) => route.length === parts.length && route.every((s, i) => s === null || s === parts[i]));
}

const sources = [
  ...walk(join(appDir, "(public)")).filter((f) => f.endsWith(".tsx")),
  ...walk(join(web, "src", "components", "site")).filter((f) => f.endsWith(".tsx")),
  join(web, "src", "components", "m8", "shell.tsx"),
];

const links = sources.flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(/href(?:=|:\s*)"(\/[^"]*)"/g)].map((m) => ({
    file: relative(web, file),
    href: m[1],
  })),
);

test("public pages link to internal routes", () => {
  assert.ok(links.length > 40, `expected the public link inventory, found ${links.length}`);
});

test("every internal public link opens a defined page", () => {
  const missing = links.filter(({ href }) => !resolves(new URL(href, "https://gefi.invalid").pathname));
  assert.deepEqual(missing, []);
});

test("the landing page and workspace shell link to each other", () => {
  const has = (file, href) => links.some((l) => l.file === file && l.href === href);
  assert.ok(has(join("src", "app", "(public)", "page.tsx"), "/home"), "landing → demo workspace");
  assert.ok(has(join("src", "components", "m8", "shell.tsx"), "/"), "workspace shell → public site");
});
