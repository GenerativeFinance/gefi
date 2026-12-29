import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build, outputs } from "../../../scripts/pilot-shell-board.mjs";
import { navigationFor, SEARCH_PAGES } from "./navigation.ts";

const read = (path) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
const data = build();

test("the committed data and tables match the code they are read from", () => {
  for (const [path, text] of Object.entries(outputs())) assert.equal(read(path), text, path);
});

test("a code the API answers with is in the API file it names; every other state names its issue", () => {
  for (const s of data.states) {
    if (s.source) assert.ok(read(s.source.file).includes(`"${s.source.code}"`), `${s.id}: ${s.source.code}`);
    if (s.status !== "In code") assert.match(s.status, /^(Code|Page) pending: #\d+/, s.id);
  }
  for (const id of ["G11-S34.mfa", "G11-S34.revoked", "G11-S34.provider", "G11-S35.expired", "G11-S32.notice"]) assert.ok(data.states.find((s) => s.id === id).source, id);
});

test("no two states share an id or a message", () => {
  for (const key of ["id", "message"]) assert.equal(new Set(data.states.map((s) => s[key])).size, data.states.length, key);
  for (const s of data.states) for (const key of ["cause", "fixer", "action"]) assert.ok(s[key], `${s.id} ${key}`);
});

test("the staging menu's own entries, in its order, and every other navigation entry is listed as hidden", () => {
  const shown = navigationFor("staging").pages;
  assert.deepEqual(data.navigation.map((n) => [n.label, n.route]), shown.map((page) => [page.label, `\`${page.href}\``]));
  const keys = new Set(shown.map((page) => page.key));
  assert.deepEqual(data.hidden, SEARCH_PAGES.filter((item) => !keys.has(item.key)).map((item) => item.label));
  assert.ok(data.hidden.includes("Home"));
});
