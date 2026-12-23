import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build, outputs } from "../../../scripts/pilot-shell-board.mjs";
import { NAV } from "./navigation.ts";

const read = (path) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
const data = build();

test("the committed data and tables match the code they are read from", () => {
  for (const [path, text] of Object.entries(outputs())) assert.equal(read(path), text, path);
});

test("a code marked as in code is in the API file it names; every other state names its issue", () => {
  for (const s of data.states) {
    if (s.source) assert.ok(read(s.source.file).includes(`"${s.source.code}"`), `${s.id}: ${s.source.code}`);
    else if (s.status !== "In code") assert.match(s.status, /^Code pending: #\d+/, s.id);
  }
  for (const id of ["G11-S34.mfa", "G11-S34.revoked", "G11-S34.provider"]) assert.ok(data.states.find((s) => s.id === id).source, id);
});

test("no two states share an id or a message", () => {
  for (const key of ["id", "message"]) assert.equal(new Set(data.states.map((s) => s[key])).size, data.states.length, key);
  for (const s of data.states) for (const key of ["cause", "fixer", "action"]) assert.ok(s[key], `${s.id} ${key}`);
});

test("five pilot entries, and every other navigation entry is listed as hidden", () => {
  assert.equal(data.navigation.length, 5);
  const existing = data.navigation.filter((n) => n.status === "Page exists").length;
  assert.equal(existing + data.hidden.length, NAV.flatMap((g) => g.items).length);
  assert.ok(data.hidden.includes("Home"));
});
