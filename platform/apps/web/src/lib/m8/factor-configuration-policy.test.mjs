import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultFactorPolicy, factorConfigurationGuidance, factorPolicySources, missingChoices, normalizationChoices, timingChoices } from "./factor-configuration-policy.ts";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const platform = new URL("../../../../../", import.meta.url);

test("default policy explains numerical support without enabling a run or returning ranks", () => {
  const view = factorConfigurationGuidance(defaultFactorPolicy);
  assert.equal(view.status, "supported_numerical_options");
  assert.equal(view.runAvailable, false);
  assert.deepEqual(view.reasons, []);
  assert.match(view.evidenceNote, /original population, weights, timing and costs stay fixed/);
  assert.equal("scores" in view, false);
  assert.equal("configurationSha256" in view, false);
});

test("all help-option combinations distinguish the six supported numerical selections from unsupported requests", () => {
  let accepted = 0, unsupported = 0;
  for (const normalization of normalizationChoices) for (const missing of missingChoices) for (const timing of timingChoices) {
    const selection = { normalization: normalization.id, missing: missing.id, timing: timing.id };
    const before = structuredClone(selection), view = factorConfigurationGuidance(selection);
    const supported = normalization.supported && missing.supported && timing.supported;
    assert.equal(view.status, supported ? "supported_numerical_options" : "unsupported_combination");
    assert.equal(view.runAvailable, false);
    assert.equal(view.reasons.length, [normalization, missing, timing].filter(item => !item.supported).length);
    assert.deepEqual(selection, before);
    if (supported) accepted++;
    else unsupported++;
  }
  assert.equal(accepted, 6); assert.equal(unsupported, 30);
});

test("unsupported normalization is not confused with ordinal ranking", () => {
  const view = factorConfigurationGuidance({ ...defaultFactorPolicy, normalization: "percentile_rank" });
  assert.equal(view.status, "unsupported_combination");
  assert.match(view.reasons[0], /population_zscore, not percentile-rank/);
  assert.equal(view.explanations.includes(view.reasons[0]), false);
});

test("zero-filling is unsupported and security exclusion does not inherit the registered renormalization result", () => {
  const zero = factorConfigurationGuidance({ ...defaultFactorPolicy, missing: "fill_zero" });
  assert.match(zero.reasons[0], /genuinely observed zero is different/);
  assert.equal(zero.status, "unsupported_combination");
  const excluded = factorConfigurationGuidance({ ...defaultFactorPolicy, missing: "exclude_security" });
  assert.equal(excluded.status, "supported_numerical_options");
  assert.match(excluded.evidenceNote, /#926's separate control/);
  assert.match(excluded.evidenceNote, /reported results do not evaluate this missing-factor choice/);
  assert.ok(excluded.explanations.some(text => text.includes("before this security exclusion")));
});

test("same-date outcomes and automatic intraday execution have distinct unavailable reasons", () => {
  const same = factorConfigurationGuidance({ ...defaultFactorPolicy, timing: "same_day_outcome" });
  assert.match(same.reasons[0], /OUTCOME_NOT_AFTER_AS_OF/);
  const automatic = factorConfigurationGuidance({ ...defaultFactorPolicy, timing: "automatic_intraday" });
  assert.match(automatic.reasons[0], /does not schedule or execute/);
  assert.match(automatic.reasons[0], /intraday publication\/receipt/);
});

test("unknown choices cannot silently fall back to a supported current policy", () => {
  const view = factorConfigurationGuidance({ normalization: "future_v2", missing: "", timing: "hourly" });
  assert.equal(view.status, "unsupported_combination");
  assert.equal(view.reasons.length, 3);
  assert.equal(view.runAvailable, false);
  assert.deepEqual(view.explanations, []);
});

test("help references bind to the actual current producer, timing contract, registration and independent control", () => {
  for (const source of factorPolicySources) {
    assert.equal(source.url, `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/${source.path}`);
    assert.ok(!source.url.includes("/main/"));
    const bytes = source.id === "missing"
      ? readFileSync(new URL("./factor-policy-archive/gfm67-contribution-policy.json", import.meta.url))
      : readFileSync(new URL(source.path.replace(/^platform\//, ""), platform));
    assert.equal(digest(bytes), source.sha256, source.id);
  }
  const protocol = JSON.parse(readFileSync(new URL("evaluation/protocols/gfm67-ranking-walk-forward-v1.json", platform)));
  assert.equal(protocol.cutoffPolicy.maxAgeDays, 55);
  assert.equal(protocol.cutoffPolicy.minimumFactorCoverage, 2);
  assert.equal(protocol.cutoffPolicy.missingPolicy, defaultFactorPolicy.missing);
  assert.deepEqual(Object.keys(protocol.normalizations), ["globalWinsor", "globalRaw", "sectorWinsor"]);
  for (const partition of Object.values(protocol.partitions)) for (const window of partition.windows) {
    assert.equal(window.cutoff.slice(-2), "04");
    assert.equal(window.outcomeStart.slice(-2), "05");
    assert.equal(window.outcomeEnd.slice(-2), "25");
    assert.ok(window.outcomeStart > window.cutoff);
  }
});

test("archived exclusion control preserves normalization-before-coverage semantics without a producer call", () => {
  const fixture = JSON.parse(readFileSync(new URL("./factor-policy-archive/gfm67-contribution-policy.json", import.meta.url)));
  assert.match(fixture.reference, /normalization before coverage exclusion/);
  assert.deepEqual(fixture.variants.map(row => row.missingPolicy), ["renormalize_available_weights", "exclude_security"]);
  assert.deepEqual(fixture.variants.map(row => row.expected.rankedOrder), [["C", "B", "A"], ["C", "A"]]);
  assert.equal(fixture.variants[0].expected["ranking.0.score"], fixture.variants[1].expected["ranking.0.score"]);
  assert.equal(fixture.variants[0].expected["ranking.1.score"], 0);
});
