export const DECLARED_SAMPLE_COUNTS = "legacy-worker-declared-sample-count-share";
export const EXPERIMENTAL_ALIGNMENT = "legacy-worker-tmc-shapley-consensus-alignment";

/** Only the legacy per-row evidence emitted by the Worker has a known meaning here. */
export function describeContributionEvidence(value: unknown) {
  const evidence = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const declaredCounts = evidence["method"] === DECLARED_SAMPLE_COUNTS && evidence["kind"] === "allocation_proxy";
  const consensus = evidence["method"] === EXPERIMENTAL_ALIGNMENT && evidence["kind"] === "experimental_score";
  return {
    method: declaredCounts ? "Declared sample-count share" : consensus ? "Experimental consensus alignment" : "Method evidence unavailable",
    detail: declaredCounts ? "Share of unverified, self-reported sample counts."
      : consensus ? "TMC-Shapley estimate of marginal MSE reduction against a target derived from participant updates and their aggregate." : null,
    hasKnownScore: declaredCounts || consensus,
    evaluation: evidence["heldOutEvaluation"] === "not_run" ? "Not run" : "Unavailable",
    payout: evidence["payoutEligible"] === false ? "Ineligible" : "Eligibility unavailable",
  };
}
