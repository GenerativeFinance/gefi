import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PHRASES_PATH, scanText } from "../../../scripts/claims-scan.mjs";

// #1290: the same per-entry examples as ci/tests/test_design_claims.py, under JavaScript RegExp, so the two
// lints cannot drift on how one phrase list behaves.
const platform = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const { examples } = JSON.parse(readFileSync(join(platform, "ci/tests/fixtures/claim-phrase-examples.json"), "utf8"));
const { phrases } = JSON.parse(readFileSync(PHRASES_PATH, "utf8"));
const single = (p) => [{ ...p, re: new RegExp(p.pattern, `g${p.flags}`), unlessRe: p.unless ? new RegExp(p.unless, p.flags.includes("i") ? "i" : "") : null }];

test("every phrase entry has an example and a near-miss", () => {
  assert.deepEqual(Object.keys(examples).sort(), phrases.map((p) => p.id).sort());
  for (const p of phrases) assert.ok(examples[p.id].match.length && examples[p.id].nearMiss.length, p.id);
});

test("each example matches and each near-miss does not, under JavaScript RegExp", () => {
  for (const p of phrases) {
    for (const text of examples[p.id].match) assert.notDeepEqual(scanText(text, "x.json", single(p)), [], `${p.id} must flag: ${text}`);
    for (const text of examples[p.id].nearMiss) assert.deepEqual(scanText(text, "x.json", single(p)), [], `${p.id} must not flag: ${text}`);
  }
});

test("a negation about something else on the same line does not hide a claim", () => {
  const { unrelatedNegation } = JSON.parse(readFileSync(join(platform, "ci/tests/fixtures/claim-phrase-examples.json"), "utf8"));
  const byId = Object.fromEntries(phrases.map((p) => [p.id, p]));
  const missed = unrelatedNegation.cases.filter((c) => scanText(c.text, "x.json", single(byId[c.id])).length === 0).map((c) => `${c.id}: ${c.text}`);
  assert.deepEqual(missed, []);
});
