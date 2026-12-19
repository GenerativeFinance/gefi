import assert from "node:assert/strict";
import test from "node:test";
import { entryVisible, PILOT_ENTRY_KEYS, PILOT_NOTICE, PROTOTYPE_LABEL, prototypeLabel, showsNotice } from "../pilot-notice.ts";
import { DESTINATIONS } from "./navigation.ts";

test("the notice text is the one #1293 specifies, with a version", () => {
  assert.equal(PILOT_NOTICE.text, "Synthetic data only. Do not enter real company figures.");
  assert.match(PILOT_NOTICE.version, /^pilot-notice-[1-9][0-9]*$/);
  assert.equal(PROTOTYPE_LABEL, "Prototype");
});

test("every pilot key is a real navigation entry, and #1293 itself keeps only Projects and Reviews", () => {
  const keys = new Set(DESTINATIONS.map((item) => item.key));
  for (const key of PILOT_ENTRY_KEYS) assert.ok(keys.has(key), `${key} is not a navigation entry`);
  assert.deepEqual([...PILOT_ENTRY_KEYS].sort(), ["projects", "review"]);
});

test("demo and production keep every entry; staging keeps only the pilot entries", () => {
  for (const item of DESTINATIONS) {
    assert.equal(entryVisible("demo", item.key), true, item.key);
    assert.equal(entryVisible("production", item.key), true, item.key);
    assert.equal(entryVisible("staging", item.key), PILOT_ENTRY_KEYS.includes(item.key), item.key);
  }
  assert.equal(DESTINATIONS.filter((item) => entryVisible("staging", item.key)).length, PILOT_ENTRY_KEYS.length);
});

test("only staging labels non-pilot pages as prototypes and prints the notice", () => {
  assert.equal(prototypeLabel("staging", "market"), PROTOTYPE_LABEL);
  assert.equal(prototypeLabel("staging", null), PROTOTYPE_LABEL);
  assert.equal(prototypeLabel("staging", "projects"), null);
  assert.equal(prototypeLabel("demo", "market"), null);
  assert.equal(prototypeLabel("production", null), null);
  assert.deepEqual(["demo", "staging", "production"].map(showsNotice), [false, true, false]);
});
