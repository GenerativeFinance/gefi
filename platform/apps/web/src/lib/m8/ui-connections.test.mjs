// The page and service inventory (docs/ui-connections.md) agrees with the pages, the API routes and the tests it names.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { DATA, DOCUMENT, apiRoutes, pages, problems, render, statusOf } from "../../../scripts/build-ui-connections.mjs";
import { OWNER_API_READERS } from "./capability-truth.ts";

const all = pages(), routes = apiRoutes();
const changed = (change) => { const copy = structuredClone(DATA); change(copy); return problems(copy, all, routes).join("\n"); };

test("every listed page, route, test and message exists, and no connected page is missing", () => {
  assert.deepEqual(problems(DATA, all, routes), []);
  assert.ok(routes.has("GET /v1/projects/:projectId/evidence-reviews"), "a path held in a constant is read");
});

test("the document is the one the script writes", () => {
  assert.ok(existsSync(DOCUMENT));
  assert.equal(readFileSync(DOCUMENT, "utf8"), render(DATA, all), "run node scripts/build-ui-connections.mjs");
});

test("it lists every route that capability-truth says reads the owner API", () => {
  const listed = new Set(DATA.pages.map((page) => page.route));
  assert.deepEqual(OWNER_API_READERS.map((reader) => reader.route).filter((route) => !listed.has(route)), []);
});

test("the status says when an action is off by default or has no test", () => {
  assert.equal(statusOf(DATA.actions.find((action) => action.route === "/workspace/personal")), "connected, off by default");
  assert.equal(statusOf(DATA.actions.find((action) => action.route === "/workspace/jobs")), "connected");
  assert.equal(statusOf({ route: "/workspace/jobs", test: null }), "connected, no test");
});

test("a wrong entry is refused", () => {
  assert.match(changed((data) => { data.actions[5].call = "GET /v1/nothing"; }), /no route GET \/v1\/nothing/);
  assert.match(changed((data) => { data.actions[5].test = "nothing-browser-check.mjs"; }), /no test nothing/);
  assert.match(changed((data) => { data.pages[2].loading = "Not on the page"; }), /loading message is not in the code/);
  assert.match(changed((data) => { data.pages = data.pages.filter((page) => page.route !== "/reviews/cash"); }), /\/reviews\/cash: sends requests/);
  assert.match(changed((data) => { data.pages.push({ route: "/no-such-page" }); }), /no such page/);
  assert.match(changed((data) => { data.noCall["/learn"] = "x"; }), /no longer needed/);
});
