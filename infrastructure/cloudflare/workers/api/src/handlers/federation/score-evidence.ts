/**
 * #90: per-row identification of the two legacy Worker scoring paths.
 *
 * `contribution_scores` has no method column, but the aggregate handler writes
 * exactly one of two shapes, distinguishable by the stored permutation count:
 *
 *   permutations = 0  -> share of self-reported sample counts (private rounds or
 *                        rounds with no plaintext vectors). The counts are
 *                        declared by participants and never verified.
 *   permutations >= 1 -> truncated Monte-Carlo Shapley over the participants'
 *                        own vectors, scored against a target computed from
 *                        those same vectors and their FedAvg aggregate. It is
 *                        agreement with the round consensus, not held-out
 *                        performance.
 *
 * Neither is the reviewed held-out method
 * (exact-uniform-fixed-predictor-coalition-shapley-v1) or establishes causal
 * model or economic value, and neither is eligible for payout.
 */
export const LEGACY_SCORE_METHODS = {
  sampleShare: {
    method: "legacy-worker-declared-sample-count-share",
    version: "legacy-worker-0",
    kind: "allocation_proxy",
    measures: "share_of_unverified_self_reported_sample_counts",
    inputsVerified: false,
  },
  consensusShapley: {
    method: "legacy-worker-tmc-shapley-consensus-alignment",
    version: "legacy-worker-0",
    kind: "experimental_score",
    measures: "marginal_mse_reduction_against_a_target_derived_from_participant_updates_and_their_aggregate",
    inputsVerified: false,
  },
} as const;

const COMMON = {
  identifiedBy: "stored_permutations",
  heldOutEvaluation: "not_run",
  causalModelValue: "not_established",
  reviewedMethod: null,
  payoutEligible: false,
} as const;

export type LegacyScoreEvidence = ReturnType<typeof legacyScoreEvidence>;

export function legacyScoreEvidence(permutations: number) {
  if (!Number.isSafeInteger(permutations) || permutations < 0) {
    return { method: "unidentified_legacy_method", version: null, kind: "unidentified",
      measures: "unreviewed_proxy", inputsVerified: false, ...COMMON };
  }
  const m = permutations === 0 ? LEGACY_SCORE_METHODS.sampleShare : LEGACY_SCORE_METHODS.consensusShapley;
  return { ...m, ...COMMON };
}
