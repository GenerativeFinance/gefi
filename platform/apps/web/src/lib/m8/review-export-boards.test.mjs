import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BOARDS, DATA, build, fill, tables } from "../../../scripts/review-export-boards.mjs";
import { DECISION_REFUSALS, REVIEW_STATES, UNSUPPORTED_REVIEW_STATES, printedReviewState } from "./bundle-review.ts";
import { EXPORT_REFUSALS } from "./evidence-pack-download.ts";

const read = (path) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
const data = await build();
const keys = Object.keys(BOARDS);
const states = keys.flatMap((key) => data[key].states);
const missing = keys.flatMap((key) => data[key].missing);

test("the committed boards and their data match the page's code", () => {
  for (const key of keys) {
    assert.deepEqual(JSON.parse(read(DATA[key])), JSON.parse(JSON.stringify(data[key])), key);
    const board = read(BOARDS[key]);
    assert.equal(board, fill(board, tables(data[key])), `${key}: run scripts/review-export-boards.mjs --write`);
  }
});

test("every state names a test, a browser step or a text that exists, and every gap says what is missing", () => {
  for (const state of states) {
    assert.ok(state.evidence.length, state.id);
    for (const { how, file, find } of state.evidence) {
      const wanted = how === "unit test" ? `test("${find}"` : find;
      assert.ok(read(file).includes(wanted), `${state.id}: ${file} has no ${wanted}`);
    }
  }
  for (const gap of missing) assert.ok(gap.gap, gap.id);
});

test("every state the code can print is on a board, and no state is on both lists", () => {
  const titles = states.map((state) => state.title);
  for (const state of [...REVIEW_STATES.map(printedReviewState), ...Object.values(DECISION_REFUSALS)]) assert.ok(titles.includes(state.title), state.title);
  for (const state of Object.values(EXPORT_REFUSALS)) assert.ok(titles.includes(`${printedReviewState(state).title} · nothing was downloaded`), state);
  for (const entry of UNSUPPORTED_REVIEW_STATES) assert.ok(missing.some((gap) => gap.gap.startsWith(entry.missing)), entry.id);
  const ids = [...states, ...missing].map((state) => state.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^G11-S(3[0-6]|4[0-4])\.[a-z]+$/);
});

test("the boards name no state that is not defined", () => {
  const ids = [...states, ...missing].map((state) => state.id);
  for (const key of keys) assert.deepEqual([...read(BOARDS[key]).matchAll(/`(G11-S\d+\.[a-z]+)`/g)].map((match) => match[1]).filter((id) => !ids.includes(id)), [], key);
});
