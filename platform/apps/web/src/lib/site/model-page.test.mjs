import { test } from "node:test";
import assert from "node:assert/strict";
import { AVAILABILITY_LABEL, findEntry } from "./inventory.ts";
import { CREDIT_ORACLE_COPY, HISTORICAL_STUDY_LABEL, creditOracleKind, creditOracleSampleState, modelPageState, modelResultKind } from "./model-page.ts";

test("a specification with a summary is 'spec' and labelled as having no result", () => {
  const e = findEntry("portfolio-optimiser");
  assert.ok(e);
  assert.equal(modelPageState(e, "A written summary."), "spec");
  assert.equal(modelResultKind(e), "Research specification · no result");
});

test("a missing summary is 'nosummary' and leaves the availability label unchanged", () => {
  const e = findEntry("portfolio-optimiser");
  assert.equal(modelPageState(e, undefined), "nosummary");
  assert.equal(AVAILABILITY_LABEL[e.availability], "Research specification");
});

test("Credit Oracle is the sample, labelled as a synthetic demo fixture", () => {
  const e = findEntry("credit-oracle");
  assert.equal(modelPageState(e, "anything"), "sample");
  assert.equal(modelResultKind(e), "Demo fixture · synthetic sample");
  assert.equal(HISTORICAL_STUDY_LABEL, "Historical study");
});

test("an unknown slug has no entry, so the page answers not found", () => {
  assert.equal(findEntry("no-such-model"), undefined);
});

test("the Credit Oracle sample state follows the EVAL-0440 fixture record", () => {
  assert.equal(creditOracleSampleState(), "sample");
  assert.equal(creditOracleSampleState({ exists: true }), "sample");
  assert.equal(creditOracleSampleState({ exists: false }), "down");
  assert.equal(creditOracleSampleState(null), "down", "a missing record is unavailable, never a zero");
  assert.match(CREDIT_ORACLE_COPY.sample.body, /EVAL-0440/);
  assert.match(CREDIT_ORACLE_COPY.sample.body, /no confirmed price/);
});

test("the unavailable sample state carries no figures", () => {
  const text = CREDIT_ORACLE_COPY.down.title + " " + CREDIT_ORACLE_COPY.down.body;
  assert.doesNotMatch(text, /\d/);
  assert.doesNotMatch(CREDIT_ORACLE_COPY.sample.body, /AUC|0\.781/);
});

test("while the sample is unavailable the h1 chip says so instead of naming the sample", () => {
  const e = findEntry("credit-oracle");
  assert.equal(creditOracleKind(e, "sample"), "Demo fixture · synthetic sample");
  assert.equal(creditOracleKind(e, "down"), "Sample temporarily unavailable");
  assert.doesNotMatch(CREDIT_ORACLE_COPY.down.availability, /\d/);
});
