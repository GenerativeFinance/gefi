import assert from "node:assert/strict";
import test from "node:test";
import { RELEASE, DEPLOYMENT_STATES, reviewOperation, simulatedOperation, storyMetrics } from "./deployment-preview.ts";

const reason = "INC-0012: review stale-data admission.";
test("release keeps missing digest/run/receipt distinct from sample approval and target eligibility", () => {
  assert.equal(RELEASE.artifactDigest, null);
  assert.equal(RELEASE.financialRunId, null);
  assert.equal(RELEASE.outputReceiptId, null);
  assert.equal(RELEASE.consumers.length, 2);
  assert.match(RELEASE.review, /fixture, not an owner-service approval/);
  assert.deepEqual(RELEASE.rollbackTargets.map(row => row.version), ["0.4", "0.3"]);
});

test("reason validation preserves bounds and rejects unknown state/operation", () => {
  for (const input of ["", "  ", "x".repeat(11), "x".repeat(501)]) assert.equal(reviewOperation("degraded", "pause", input).ok, false);
  assert.equal(reviewOperation("degraded", "pause", "x".repeat(12)).ok, true);
  assert.equal(reviewOperation("degraded", "pause", "x".repeat(500)).ok, true);
  assert.equal(reviewOperation("unknown", "pause", reason).ok, false);
  assert.equal(reviewOperation("degraded", "resume", reason).ok, false);
});

test("pause simulation binds exact context and never acknowledges a service action", () => {
  const result = reviewOperation("degraded", "pause", ` ${reason} `);
  assert.equal(result.ok, true);
  const review = Object.freeze(result.review);
  const original = structuredClone(review);
  const receipt = simulatedOperation(review, "degraded", 1);
  assert.equal(receipt.id, "SIM-DEP-009-1");
  assert.equal(receipt.review.reason, reason);
  assert.equal(receipt.review.project, "PRJ-011");
  assert.equal(receipt.review.model, "MDL-0012");
  assert.equal(receipt.review.version, "0.5");
  assert.equal(receipt.result, "paused");
  assert.equal(receipt.authorization, "not_checked");
  assert.equal(receipt.serviceAcknowledgement, "not_sent");
  assert.equal(receipt.scope, "local_simulation_only");
  assert.deepEqual(review, original);
  assert.notEqual(receipt.review, review);
});

test("rollback refuses every story and cannot reuse rejected or incompatible target versions", () => {
  for (const state of Object.keys(DEPLOYMENT_STATES)) {
    const result = reviewOperation(state, "rollback", reason);
    assert.equal(result.ok, false);
    assert.match(result.message, /no eligible immutable target.*v0.4.*v0.3/);
  }
});

test("retirement is terminal, denied/unavailable/stale/missing-gate stories cannot issue local acknowledgements", () => {
  assert.equal(reviewOperation("paused", "pause", reason).ok, false);
  const retire = reviewOperation("paused", "retire", reason);
  assert.equal(simulatedOperation(retire.review, "paused", 2).result, "retired");
  for (const state of Object.keys(DEPLOYMENT_STATES).filter(state => !["degraded", "deployed", "paused"].includes(state)))
    for (const operation of ["pause", "retire"]) assert.equal(reviewOperation(state, operation, reason).ok, false);
});

test("changed state, scope or invalid sequence cannot turn an old review into a receipt", () => {
  const { review } = reviewOperation("degraded", "pause", reason);
  assert.equal(simulatedOperation(review, "deployed", 1), null);
  for (const changed of [{ ...review, version: "0.6" }, { ...review, deployment: "DEP-004" }, { ...review, project: "other" }])
    assert.equal(simulatedOperation(changed, "degraded", 1), null);
  for (const sequence of [0, -1, 0.5, 51, Infinity, NaN]) assert.equal(simulatedOperation(review, "degraded", sequence), null);
});

test("fixture metric arithmetic is exact for freshness and explicit for rounding; unknowns are never zero", () => {
  const metrics = storyMetrics("degraded");
  assert.equal(metrics.freshnessHours - metrics.freshnessLimitHours, 28);
  assert.equal(metrics.breachHours, 28);
  assert.equal(metrics.requests, 3412);
  assert.equal(metrics.errors, 7);
  assert.equal(metrics.errorPercent, "0.21%");
  assert.equal(metrics.availability, null);
  assert.equal(metrics.drift, null);
  assert.equal(metrics.delayedLabelQuality, null);
  assert.equal(storyMetrics("deployed").freshnessHours, null);
  for (const state of Object.keys(DEPLOYMENT_STATES).filter(state => !["degraded", "deployed"].includes(state))) assert.equal(storyMetrics(state), null);
});
