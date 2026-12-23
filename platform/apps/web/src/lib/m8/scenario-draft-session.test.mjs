import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SCENARIO_DRAFT } from "./scenario-reference.ts";
import {
  decodeScenarioSession, emptyScenarioSession, encodeScenarioSession, keepScenarioVariant, MAX_SCENARIO_VARIANTS,
} from "./scenario-draft-session.ts";

const scenario = (patch = {}) => ({ ...DEFAULT_SCENARIO_DRAFT, ...patch });

test("kept variants round trip with the selected identity and the full integer seed", () => {
  const first = keepScenarioVariant(emptyScenarioSession(), scenario({ seed: "9223372036854775807" }));
  const next = keepScenarioVariant(first, scenario({ paths: "100" }));
  const reopened = decodeScenarioSession(encodeScenarioSession(next));
  assert.deepEqual(reopened, { kind: "ready", session: next });
  assert.equal(reopened.session.selected, "LOCAL-DRAFT-2");
  assert.equal(reopened.session.variants[0].configuration.seed, "9223372036854775807");
  assert.equal(first.variants.length, 1);
  assert.deepEqual(decodeScenarioSession(null), { kind: "ready", session: emptyScenarioSession() });
});

test("equivalent saves select the existing variant and deleted IDs are never reused", () => {
  const first = keepScenarioVariant(emptyScenarioSession(), scenario());
  const second = keepScenarioVariant(first, scenario({ condition: "no_stress" }));
  const unchanged = keepScenarioVariant(second, scenario());
  assert.equal(unchanged.selected, "LOCAL-DRAFT-1");
  assert.equal(unchanged.variants.length, 2);
  const deleted = { ...unchanged, variants: unchanged.variants.slice(0, 1) };
  const third = keepScenarioVariant(deleted, scenario({ condition: "no_stress" }));
  assert.equal(third.selected, "LOCAL-DRAFT-3");
});

test("a source, producer or version change withholds stored configurations", () => {
  const raw = encodeScenarioSession(keepScenarioVariant(emptyScenarioSession(), scenario()));
  assert.deepEqual(decodeScenarioSession(raw, "replacement"), { kind: "stale" });
  assert.deepEqual(decodeScenarioSession(raw.replace("generator-1.3.1", "generator-1.3.0")), { kind: "stale" });
  assert.deepEqual(decodeScenarioSession(raw.replace('"schema":1', '"schema":2')), { kind: "invalid" });
});

test("corrupt collections, invalid configuration, and mismatched selection are withheld", () => {
  const first = keepScenarioVariant(emptyScenarioSession(), scenario());
  const raw = encodeScenarioSession(first);
  for (const value of [
    "{", "0".repeat(16_385), raw.replace('"selected":"LOCAL-DRAFT-1"', '"selected":"LOCAL-DRAFT-2"'),
    raw.replace('"next":2', '"next":1'), raw.replace('"horizon":"6"', '"horizon":"0"'),
    raw.replace('"data":"eng28_summary"', '"data":"no_access"'),
    encodeScenarioSession({ ...first, variants: [...first.variants, ...first.variants] }),
  ]) assert.deepEqual(decodeScenarioSession(value), { kind: "invalid" });
  assert.equal(keepScenarioVariant(first, scenario({ seed: "bad" })), null);
  assert.equal(keepScenarioVariant(first, scenario({ customerName: "outside the draft contract" })), null);
});

test("full collections keep every prior variant and can still select one of them", () => {
  let current = emptyScenarioSession();
  for (let i = 0; i < MAX_SCENARIO_VARIANTS; i++) current = keepScenarioVariant(current, scenario({ seed: String(i) }));
  assert.equal(keepScenarioVariant(current, scenario({ seed: "9000" })), null);
  const duplicate = keepScenarioVariant(current, scenario({ seed: "1" }));
  assert.equal(duplicate.selected, "LOCAL-DRAFT-2");
  assert.deepEqual(duplicate.variants, current.variants);
});
