# GF-M72 near-duplicate holdout and net outcomes after costs (slice 2)

`gefi_quant.sentiment_outcomes`, version `sentiment-outcomes-1.0.0` (#184). Entry points: `near_duplicate_split(c)` and `sentiment_net_outcomes(c)`. This slice builds on `sentiment-signal-1.0.0` (see SENTIMENT-SIGNAL-HANDOFF.md). It imports and calls that module and does not change it. GF-M72 stays `not_run`, and every test uses synthetic fixtures. **No transformer inference runs here.** Labels are still caller-supplied.

## near_duplicate_split

- **Input.** The slice-1 `holdout_split` fields plus `shingleSize` (integer number of words, 1..8) and `jaccardThreshold` (decimal in (0, 1], otherwise `JACCARD_THRESHOLD_RANGE`).
- **Normalisation.** Text is normalised with the slice-1 `normalise` function, which is imported, not copied. A test checks that it is the same function.
- **Shingles.** Each text becomes a set of distinct word k-shingles. A text with fewer than k words becomes a single shingle holding the whole text.
- **Similarity.** Jaccard is computed exactly as `Fraction(|A∩B|, |A∪B|)` and compared with the threshold exactly. Document similarity is the maximum Jaccard over **all version pairs**, and the best version pair is reported. This is stricter than comparing only the versions the train side may use.
- **Exact clusters and pre-grouping side.** Exact clusters use the slice-1 key: the digest of the normalised first-version text. Each cluster first gets the slice-1 side (`holdout_issuer` / `at_or_after_cutoff` → test).
- **Grouping.** Clusters joined by a pair at or above the threshold are merged by union-find, so grouping is transitive: A~B and B~C groups A with C even when A≁C. If any member cluster must go to test, the whole group goes to test, with the extra reason `near_duplicate_of_test_cluster`.
- **Reported counts, kept separate:**
  - exact-duplicate clusters and documents;
  - near-duplicate pairs and groups (`kind`: `singleton`, `exact_duplicate_cluster`, `near_duplicate_group`);
  - pairs crossing the split before grouping;
  - clusters and documents moved to test.
- **Train side after grouping.** As in slice 1, the train side keeps only versions published before the cutoff, and withheld versions are counted.
- **Hard errors.** After grouping, any near-duplicate pair on both sides raises `NEAR_DUPLICATE_LEAKAGE`. Any train-usable text digest that also appears on the test side raises `CLUSTER_LEAKAGE`. Both are impossible by construction and kept as guards. A test sabotages the union-find to show that the first guard fires.
- **Slice-1 edit leak.** Where slice 1 raises `CLUSTER_LEAKAGE` because a holdout document was later edited to a train text, this split groups the two documents instead.
- **Size limit.** Comparison is pairwise and capped at 1000 licensed versions (`COMPARISON_WORKLOAD`).

## sentiment_net_outcomes

- **Input.** `{signal, forwardReturns, positionRule {kind, grossCap}, costRate, previousPositions, flaggedIssuerPolicy, requestedAssurance}`.
  - `signal` is an unchanged slice-1 `sentiment_signal` config. It is called, and its full output is embedded under `base`.
  - Forward returns use the slice-1 shape `{issuerId, windowStart, windowEnd, return}`. A window that starts at or before `decisionTime` raises `LOOK_AHEAD`. A span other than exactly `horizonDays` raises `HORIZON_MISMATCH`. A return below -1 raises `RETURN_RANGE`.
- **Eligibility.** Issuers with a null signal get weight 0 (`excluded_no_signal`). Issuers flagged `stale` or `contradictory` follow `flaggedIssuerPolicy`: `exclude` sets weight 0 (`excluded_flagged`), `include` keeps them. Counts report flagged, included and excluded issuers.
- **Sign rule.** Each eligible issuer gets s = +1, 0 or -1, and w = grossCap·s/Σ|s|.
- **Rank rule.** Each eligible issuer gets its average-tie rank (slice-1 `ranks`) minus the mean rank, scaled so that Σ|w| = grossCap. The book is then net zero.
- **Flat books.** If nothing can be positioned, the status is `flat_no_eligible_nonzero_signal` (sign rule) or `flat_constant_ranks` (rank rule). Weights are then 0, but unwinding previous positions is still costed.
- **Returns and costs.** All values are exact ratios.
  - gross = Σ w·r
  - turnover = Σ|w − prev| over declared issuers
  - cost = costRate·turnover
  - net = gross − cost
- **Previous positions.** `previousPositions: null` means a flat book and is reported as `none_declared_assumed_flat`.
- **Missing returns.** If a positioned issuer has no forward return, the status is `unavailable_missing_forward_returns`: gross and net are null and the issuers are listed. Turnover and cost are still reported.
- **Ranges.** `grossCap` must be in (0, 10] (`GROSS_CAP_RANGE`) and `costRate` in [0, 0.1] (`COST_RATE_RANGE`).
- **Other error codes:** `POSITION_RULE_KIND`, `FLAGGED_POLICY`, `UNKNOWN_ISSUER`, `DUPLICATE_RETURN`, `DUPLICATE_POSITION`, plus every slice-1 code.
- **Units.** All units are in `units`. Weights, turnover, cost and returns are fractions of capital over `horizonDays`.

## Not claimed

- The experiment is `not_run`. There is no predictive, investment or after-cost profitability claim: the outcomes are arithmetic on caller-declared returns.
- Costs are proportional only. There is no spread, impact, borrow or financing cost, and no execution timing.
- The Jaccard threshold is caller-declared, not calibrated. Paraphrases with low shingle overlap are not detected.
- Complete-workload proof is unsupported. `proof_required` (outer or nested) returns `blocked` / `UNSUPPORTED_CAPABILITY`.
- Gates still open: #81 (versioned contracts), #73 (result schema/evidence), #67 (CI tiers).

## Evidence

- `tests/test_sentiment_outcomes.py` has 15 test methods, all passing. Hand references: Jaccard 3/5, 1/3, 1/7 (unigram 2/3); the 3/5 = 0.6 boundary; a transitive a–b–c chain; sign-rule net 17/500, 139/4000 with previous positions, 53/1000 with flagged included; rank weights ±3/8, ±1/8 (net 107/4000); flat book net −1/2500.
- Full quant suite: 413 tests OK (398 before).
- Reference-study inputs (no receipts recorded yet):
  - `tests/reference_studies/sentiment-signal-2026-12-04-inputs.json`: 6 cases, `sentiment_signal`;
  - `tests/reference_studies/sentiment-outcomes-2026-12-04-inputs.json`: 7 cases, `sentiment_net_outcomes`.
