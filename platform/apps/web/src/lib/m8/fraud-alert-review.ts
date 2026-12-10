// #123: investigator review of retained GF-M10 alerts. Synthetic and page-local:
// no decision here labels a transaction, blocks a payment or escalates a case.
// The evaluation ledger is the retained one; investigator findings and labels
// that arrive at or after evaluation end never change it.
import fixture from "./fraud-alert-review-fixture.json" with { type: "json" };

export type Alert = (typeof fixture.alerts)[number];
export type Finding = "confirmed_fraud" | "not_fraud" | "inconclusive";
export type Decision = { outcome: Finding; citedEdgeIds: string[] };
export type ReviewState = {
  decisions: Record<string, Decision[]>;
  lateLabels: Record<string, { label: string; labelledAt: string }>;
};
export type ReviewResult =
  | { ok: true; state: ReviewState }
  | { ok: false; state: ReviewState; error: "not_in_queue" | "insufficient_evidence" | "no_delayed_label"; message: string };

export const reviewSource = fixture.source;
export const reviewQueue: readonly Alert[] = fixture.alerts;
export const reviewWindow = {
  splitAt: fixture.splitAt, evaluationEnd: fixture.evaluationEnd, budget: fixture.reviewBudget,
  currency: fixture.currency, minorDigits: fixture.minorDigits,
  riskEstimate: fixture.riskEstimate, escalation: fixture.escalation,
};
export const retainedLedger = fixture.retainedLedger;

export const startReview = (): ReviewState => ({ decisions: {}, lateLabels: {} });

/** Pre-cutoff source edges an investigator can cite for this alert. */
export function evidenceEdges(alert: Alert): string[] {
  return [...new Set(alert.reasons.flatMap((reason) => reason.supportingEdgeIds))].sort();
}

const find = (id: string) => reviewQueue.find((alert) => alert.transactionId === id);

/**
 * Record an investigator finding. Confirming or clearing requires citing at least one
 * of the alert's own pre-cutoff evidence edges; without that the alert stays inconclusive.
 */
export function recordFinding(state: ReviewState, transactionId: string, outcome: Finding | "insufficient_evidence", citedEdgeIds: string[] = []): ReviewResult {
  const alert = find(transactionId);
  if (!alert) return { ok: false, state, error: "not_in_queue", message: `${transactionId} is not in the reviewed alert queue.` };
  const evidence = new Set(evidenceEdges(alert));
  const finding: Finding = outcome === "insufficient_evidence" ? "inconclusive" : outcome;
  if (finding !== "inconclusive" && (citedEdgeIds.length === 0 || citedEdgeIds.some((id) => !evidence.has(id)))) {
    return {
      ok: false, state, error: "insufficient_evidence",
      message: evidence.size === 0
        ? `${transactionId} has no admitted evidence edges. A rule score of ${alert.ruleScore} is not evidence; the alert stays ${statusOf(state, alert).finding.replace("_", " ")}.`
        : `Cite at least one of ${transactionId}'s admitted evidence edges to record this finding.`,
    };
  }
  const cited = finding === "inconclusive" ? [] : [...citedEdgeIds].sort();
  const history = state.decisions[transactionId] ?? [];
  return { ok: true, state: { ...state, decisions: { ...state.decisions, [transactionId]: [...history, { outcome: finding, citedEdgeIds: cited }] } } };
}

/** Deliver a delayed adjudication. It is kept separately and never rewrites a finding or the ledger. */
export function receiveDelayedLabel(state: ReviewState, transactionId: string): ReviewResult {
  const alert = find(transactionId);
  if (!alert) return { ok: false, state, error: "not_in_queue", message: `${transactionId} is not in the reviewed alert queue.` };
  if (!alert.delayedLabel) return { ok: false, state, error: "no_delayed_label", message: `No delayed adjudication exists for ${transactionId}.` };
  return { ok: true, state: { ...state, lateLabels: { ...state.lateLabels, [transactionId]: alert.delayedLabel } } };
}

export type AlertStatus = {
  finding: Finding | "awaiting_review";
  label: "fraud" | "legit" | "unlabelled";
  lateLabel: { label: string; labelledAt: string; countedInEvaluation: false } | null;
};

export function statusOf(state: ReviewState, alert: Alert): AlertStatus {
  const history = state.decisions[alert.transactionId] ?? [];
  const late = state.lateLabels[alert.transactionId];
  return {
    finding: history.at(-1)?.outcome ?? "awaiting_review",
    label: (alert.labelAtEvaluationEnd ?? "unlabelled") as AlertStatus["label"],
    lateLabel: late && late.labelledAt >= reviewWindow.evaluationEnd ? { ...late, countedInEvaluation: false } : null,
  };
}

/** Evaluation ledger from labels admitted before evaluation end only. */
export function evaluationLedger() {
  const labels = reviewQueue.map((alert) => alert.labelAtEvaluationEnd);
  return {
    effectiveAlerts: reviewQueue.length,
    truePositives: labels.filter((label) => label === "fraud").length,
    falsePositiveReviewVolume: labels.filter((label) => label === "legit").length,
    alertedUnlabelled: labels.filter((label) => label === null).length,
  };
}

export function findingCounts(state: ReviewState) {
  const counts = { awaiting_review: 0, confirmed_fraud: 0, not_fraud: 0, inconclusive: 0 };
  for (const alert of reviewQueue) counts[statusOf(state, alert).finding] += 1;
  return counts;
}
