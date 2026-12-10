import assert from "node:assert/strict";
import test from "node:test";
import { evaluationLedger, evidenceEdges, findingCounts, receiveDelayedLabel, recordFinding, retainedLedger, reviewQueue,
  reviewSource, reviewWindow, startReview, statusOf } from "./fraud-alert-review.ts";

const alert = (id) => reviewQueue.find((a) => a.transactionId === id);
const ok = (r) => { assert.equal(r.ok, true, r.message); return r.state; };

test("queue is the retained delayed-label trace, pinned and uncalibrated", () => {
  assert.equal(reviewSource.revision, "d1820673c207b4b050499e1a0a456c20ce104f07");
  assert.equal(reviewSource.modelVersion, "fraud-graph-eval-1.0.0");
  assert.deepEqual(reviewQueue.map((a) => [a.transactionId, a.ruleScore, a.labelAtEvaluationEnd]),
    [["T_H", 5, "legit"], ["T_M", 4, "fraud"], ["T_B", 0, null]]);
  assert.equal(reviewWindow.riskEstimate, "not_supported_uncalibrated_rule_points_only");
  assert.equal(reviewWindow.escalation, "not_supported_research_only");
  assert.deepEqual(evidenceEdges(alert("T_H")), ["H2_D", "H3_D", "H_D", "H_H2"]);
  assert.deepEqual(evidenceEdges(alert("T_B")), []);
});

test("an alert without admitted evidence cannot be confirmed or cleared and stays inconclusive", () => {
  let s = startReview();
  for (const outcome of ["confirmed_fraud", "not_fraud"]) {
    const refused = recordFinding(s, "T_B", outcome, []);
    assert.equal(refused.ok, false);
    assert.equal(refused.error, "insufficient_evidence");
    assert.match(refused.message, /no admitted evidence edges\. A rule score of 0 is not evidence/);
    // Citing an edge that belongs to another alert is not evidence for this one.
    assert.equal(recordFinding(s, "T_B", outcome, ["M_D"]).error, "insufficient_evidence");
  }
  s = ok(recordFinding(s, "T_B", "insufficient_evidence"));
  assert.equal(statusOf(s, alert("T_B")).finding, "inconclusive");
  const again = recordFinding(s, "T_B", "confirmed_fraud", []);
  assert.equal(again.ok, false);
  assert.match(again.message, /stays inconclusive/);
  assert.equal(statusOf(again.state, alert("T_B")).finding, "inconclusive");
});

test("confirming or clearing requires citing the alert's own pre-cutoff edges", () => {
  let s = startReview();
  assert.equal(recordFinding(s, "T_M", "confirmed_fraud", []).error, "insufficient_evidence");
  assert.equal(recordFinding(s, "T_M", "confirmed_fraud", ["H_D"]).error, "insufficient_evidence");
  s = ok(recordFinding(s, "T_M", "confirmed_fraud", ["M_PAY1", "M_D"]));
  s = ok(recordFinding(s, "T_H", "not_fraud", ["H_H2"]));
  assert.deepEqual(s.decisions.T_M, [{ outcome: "confirmed_fraud", citedEdgeIds: ["M_D", "M_PAY1"] }]);
  assert.equal(recordFinding(s, "T_C", "not_fraud", ["C_D"]).error, "not_in_queue");
});

test("a delayed adjudication at evaluation end is kept apart and rewrites nothing", () => {
  let s = ok(recordFinding(startReview(), "T_B", "insufficient_evidence"));
  assert.equal(receiveDelayedLabel(s, "T_H").error, "no_delayed_label");
  s = ok(receiveDelayedLabel(s, "T_B"));
  const status = statusOf(s, alert("T_B"));
  assert.equal(status.finding, "inconclusive");
  assert.equal(status.label, "unlabelled");
  assert.deepEqual(status.lateLabel, { label: "fraud", labelledAt: reviewWindow.evaluationEnd, countedInEvaluation: false });
  assert.deepEqual(s.decisions.T_B, [{ outcome: "inconclusive", citedEdgeIds: [] }]);
});

test("the evaluation ledger reconciles to the retained result whatever investigators record", () => {
  assert.deepEqual(evaluationLedger(), retainedLedger);
  assert.deepEqual(retainedLedger, { effectiveAlerts: 3, truePositives: 1, falsePositiveReviewVolume: 1, alertedUnlabelled: 1 });
  let s = ok(recordFinding(startReview(), "T_H", "confirmed_fraud", ["H_D"]));
  s = ok(recordFinding(s, "T_B", "insufficient_evidence"));
  s = ok(receiveDelayedLabel(s, "T_B"));
  assert.deepEqual(evaluationLedger(), retainedLedger);
  assert.deepEqual(findingCounts(s), { awaiting_review: 1, confirmed_fraud: 1, not_fraud: 0, inconclusive: 1 });
});
