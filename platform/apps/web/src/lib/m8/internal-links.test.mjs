// Every address written in the source ("href" in markup, data or a call that opens a page) leads to a page of this app, a
// file in public/ or a route handler. Addresses that are built from parts are left out: only their page check can tell.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../../../", import.meta.url)), src = join(web, "src");
const files = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
/** Page patterns: route groups are no part of an address, [slug] is one part of it and [...rest] any number of them. */
const patterns = files(join(src, "app")).filter((file) => /\/(page\.tsx|route\.ts)$/.test(file)).map((file) => {
  const parts = file.slice(join(src, "app").length + 1).split("/").slice(0, -1).filter((part) => !/^\(.*\)$/.test(part));
  // A catch-all exists only to answer "not found" here, so it makes no address valid.
  return parts.some((part) => part.startsWith("[...")) && !parts.includes("api") ? null : new RegExp(`^/${parts.map((part) => part.startsWith("[...") ? ".+" : part.startsWith("[") ? "[^/]+" : part.replace(/[.*+?^${}()|\\]/g, "\\$&")).join("/")}$`);
}).filter(Boolean);
const served = new Set(files(join(web, "public")).map((file) => file.slice(join(web, "public").length)));
const leads = (address) => { const path = address.split(/[?#]/)[0]; return served.has(path) || patterns.some((pattern) => pattern.test(path)); };
/** Shown on purpose: /onboarding opens it to demonstrate the page for a missing address. */
const DELIBERATE = new Set(["/evidence/unknown"]);

const LINK = /\bhref["']?\s*[:=]\s*\{?\s*(["'`])(\/(?!\/)[^"'`$]*)\1|\b(?:router\.(?:push|replace)|redirect)\(\s*(["'`])(\/(?!\/)[^"'`$]*)\3/g;
const found = files(src).filter((file) => /\.(tsx?|mjs|json)$/.test(file) && !/\.test\.|\/design\//.test(file))
  .flatMap((file) => [...readFileSync(file, "utf8").matchAll(LINK)].map((match) => ({ file: file.slice(web.length), address: match[2] ?? match[4] })))
  .filter(({ address }) => address === "/" || !address.endsWith("/")); // "/use-cases/" + slug is built from parts

test("every written address leads somewhere", () => {
  assert.ok(found.length > 500, `the scan reads the links (${found.length})`);
  assert.deepEqual(found.filter(({ address }) => !leads(address) && !DELIBERATE.has(address)), []);
});

test("the scan refuses an address without a page", () => {
  assert.deepEqual(["/jobs", "/financial-models", "/models/", "/evidence/unknown", "/no-such-page?x=1"].map(leads), [false, false, false, false, false]);
  assert.deepEqual(["/", "/home", "/models/any-model", "/reports?run=1#top", "/api/auth/google/start"].map(leads), [true, true, true, true, true]);
});
