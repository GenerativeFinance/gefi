import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activationView, metricLine, summarizeActivation } from "./model-activation.ts";
import { versionResponse } from "./authorized-cash.ts";

// Owner responses recorded from the PostgreSQL GF-M38 walkthrough (docs/financial/examples, #113).
const example = (name) => JSON.parse(readFileSync(new URL(`../../../../../docs/financial/examples/${name}.json`, import.meta.url), "utf8"));
const base = {
  activationId: "01d42ac0-a325-4720-969f-a6b1edbf70d1", capability: "deterministic", status: "active", reason: null,
  recordDigest: "a".repeat(64), createdAt: "2026-12-05T11:00:00.000Z", revocation: null,
};

test("an active activation is the only available state", () => {
  assert.deepEqual(summarizeActivation(activationView.parse(base)).tone, "success");
  assert.match(summarizeActivation(activationView.parse(base)).title, /^Available · deterministic$/);
});

test("revoked and superseded activations explain why they grant nothing", () => {
  const revoked = summarizeActivation(activationView.parse({ ...base, status: "revoked", reason: "activation_revoked",
    revocation: { createdAt: "2026-12-05T11:03:14.172Z" } }));
  assert.equal(revoked.tone, "warning");
  assert.match(revoked.title, /^Revoked/);
  const superseded = summarizeActivation(activationView.parse({ ...base, status: "blocked", reason: "superseded_by_later_attempt" }));
  assert.match(superseded.title, /^Unavailable/);
  assert.match(superseded.detail, /later attempt .* superseded/);
  assert.match(summarizeActivation(activationView.parse({ ...base, status: "blocked", reason: "novel_reason" })).detail, /\(novel_reason\)$/);
});

test("the redacted view without evidence:read still parses and shows no evidence", () => {
  const view = activationView.parse(base);
  assert.equal(view.record, undefined);
});

test("recorded GF-M38 owner responses parse, including revoked and superseded activations", () => {
  for (const name of ["gfm38-revoked-activation", "gfm38-superseded"]) {
    const body = versionResponse.parse(example(name));
    const [view] = body.activations;
    assert.ok(view.record, name);
    assert.equal(view.record.experimentId, "GF-M38");
    assert.equal(view.record.modelVersion.id, "runway-1_0_0");
    assert.equal(view.record.outputs[0].role, "gfm-experiment-report");
    assert.notEqual(view.status, "active", name);
  }
});

test("metrics keep unit and population", () => {
  assert.equal(metricLine({ id: "reference-check-agreement", unit: "checks", value: 24, denominator: 24 }), "reference-check-agreement: 24 checks (n=24)");
  assert.equal(metricLine({ id: "forecast-horizon-days", unit: "calendar days", value: 90, denominator: null }), "forecast-horizon-days: 90 calendar days");
});
