import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { reasonText as replayText } from "./cash-replay.ts";
import { reasonText } from "./model-run.ts";
import { RESULT_REASONS } from "./run-reasons.ts";

const source = ["valuation-runs", "valuation-producer"].map(name => readFileSync(new URL(`../../../../api/src/${name}.ts`, import.meta.url), "utf8")).join("\n");

test("every run that the service calls inconclusive has a sentence", () => {
  const reasons = [...source.matchAll(/status: "inconclusive", reason: "([a-z_]+)"/g)].map(match => match[1]);
  assert.ok(reasons.length >= 6);
  for (const reason of reasons) assert.ok(Object.hasOwn(RESULT_REASONS, reason), reason);
});

test("a stopped calculation is told apart from one that ended with an error", () => {
  assert.match(source, /valuation_\$\{result\.stopped\}_limit_reached/);
  assert.match(reasonText("valuation_time_limit_reached"), /took longer than a run may take/);
  assert.match(reasonText("valuation_size_limit_reached"), /larger than a run may store/);
  assert.match(reasonText("valuation_producer_execution_failed"), /ended with an error/);
});

test("the run screen and the replay page use the same sentences, and the code goes behind the first", () => {
  for (const [reason, text] of Object.entries(RESULT_REASONS)) {
    assert.match(text, /\.$/);
    assert.equal(replayText(reason), text);
    assert.equal(`${reasonText(reason)}.`, text);
  }
  assert.equal(reasonText("MISSING_POOL_OUTCOME"), "Missing pool outcome");
  assert.equal(reasonText("constructor"), "Constructor");
});
