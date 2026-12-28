// The static-file rules of the Pages bundle never hide a page of the app.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { staticAddresses } from "../pages-routes.mjs";

const web = fileURLToPath(new URL("..", import.meta.url));
const tree = (directory) => readdirSync(directory, { withFileTypes: true }).map((file) => file.isDirectory() ? { name: file.name, children: tree(join(directory, file.name)) } : { name: file.name });
const covers = (rule, address) => rule.endsWith("/*") ? address === rule.slice(0, -2) || address.startsWith(rule.slice(0, -1)) : address === rule;

test("a directory that shares its address with a page is listed entry by entry", () => {
  const files = [{ name: "logo.svg" }, { name: "brand", children: [{ name: "a.svg" }] }, { name: "evidence", children: [{ name: "one.json" }, { name: "debt", children: [{ name: "x.json" }] }] }];
  assert.deepEqual(staticAddresses(files, ["/", "/evidence/[...missing]"]), ["/logo.svg", "/brand/*", "/evidence/one.json", "/evidence/debt/*"]);
  assert.deepEqual(staticAddresses(files, ["/evidence-other"]), ["/logo.svg", "/brand/*", "/evidence/*"], "a longer name is another address");
});

test("more rules than Pages accepts fails the build", () => {
  const files = (count) => Array.from({ length: count }, (_, n) => ({ name: `${n}.svg` }));
  assert.equal(staticAddresses(files(98), []).length, 98);
  assert.throws(() => staticAddresses(files(99), []), /Too many static addresses/);
});

test("in this checkout every page reaches the app and every public file is served as a file", () => {
  const app = join(web, "src/app"), walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((file) => file.isDirectory() ? walk(join(directory, file.name)) : []).concat(existsSync(join(directory, "page.tsx")) ? [directory] : []);
  const pages = walk(app).map((directory) => "/" + relative(app, directory).split("/").filter((part) => !/^\(.*\)$/.test(part)).join("/"));
  const publicFiles = tree(join(web, "public")), rules = staticAddresses(publicFiles, pages);
  assert.ok(pages.includes("/evidence"));
  assert.deepEqual(pages.filter((page) => rules.some((rule) => covers(rule, page))), []);
  const files = (list, parent = "") => list.flatMap(({ name, children }) => children ? files(children, `${parent}/${name}`) : [`${parent}/${name}`]);
  assert.deepEqual(files(publicFiles).filter((file) => !rules.some((rule) => covers(rule, file))), []);
});
