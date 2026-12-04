# GF-M74 panel drift, vendor holdout and signal portfolio (bounded slice 2, #186)

`gefi_quant.alt_data_panel`, version `alt-data-panel-1.0.0`, entries `panel_drift(c)`, `vendor_holdout(c)` and `signal_portfolio(c)`. Model-local, standard library only. Slice 1 (`alt_data`, `alt-data-1.0.0`) is unchanged: `panel_drift` calls `admit_snapshots`, and `vendor_holdout` reuses its row parser and exact rational OLS helper (`_fit`, built on `portfolio_math.solve`). GF-M74 `experimentStatus` stays `not_run`. This is arithmetic conformance on synthetic fixtures, not an alternative-data study.

## panel_drift

Config: `admission sourceId jaccardThreshold maxCoverageDrop maxRefreshGapDays requestedAssurance`. `admission` is a complete slice-1 `admit_snapshots` config. It is validated and decided by slice 1, and its errors propagate with slice-1 codes. Every snapshot of `sourceId` is reported, ordered by `collectedAt` and then `snapshotId`. None is dropped:
- Rejected snapshots are reported as `excluded_rejected_by_admission` with the slice-1 reason. Their composition is not read.
- Admitted snapshots collected after `decisionDate` are reported as `excluded_collected_after_decision`.
- The rest are `first_vintage` or `compared`.

A vintage's entity set is the mapped assets with at least one non-null observation in that snapshot. Mapped assets with only null values are listed as `nullOnlyEntities`. Unmapped keys and out-of-universe assets are also listed. Coverage is |set ∩ universe| / |universe|, using the slice-1 declared universe.

Each compared vintage is compared with the previous used vintage. The comparison reports `entries`, `exits`, exact `jaccard` = |∩|/|∪| and exact `coverageChange`. It also reports `gapDays`, with `refreshGap` when the gap exceeds `maxRefreshGapDays`. When both sets are empty, the union is empty and Jaccard is `null` with `unavailable_empty_entity_sets`.

`compositionBreak` is set when Jaccard < `jaccardThreshold` or when the coverage drop is strictly greater than `maxCoverageDrop`. Both reasons are listed. Equality does not trigger a break. The summary adds `daysSinceLastVintageAtDecision` and `staleAtDecision`. With fewer than two used vintages the result is `unavailable_fewer_than_two_admitted_vintages`, and the vintages are still reported.

## vendor_holdout

Config: `rows baselineFeatures vendors featureName trainEnd testStart embargoDays requestedAssurance`. Rows use the slice-1 row shape, and `sourceFeatures`/`sourceAvailableAt` are keyed by vendor (2–8 vendors measuring the same feature). The split and embargo rules match slice 1 (`EMBARGO_VIOLATION`). All directions use the **common complete case**: rows where every vendor's value is present and available on or before the row date. Per-vendor missing counts are reported.

For every ordered pair (A, B), the model is fit as baseline+feature OLS with intercept on A's training values and evaluated on B's test-window values. The output reports exact `holdoutMseExact` and float `holdoutMse`. The A = A pairs give the within-vendor holdout. Cross pairs also report `crossMinusWithinTrainVendor` = MSE(A→B) − MSE(A→A) and `crossMinusWithinTestVendor` = MSE(A→B) − MSE(B→B), both exact.

A singular training design gives `unavailable_singular_design` for every direction trained on that vendor. Those directions are retained, and the other directions are still computed. The top-level status is one of `computed_provisional`, `partially_computed_provisional` or `unavailable_no_cross_vendor_direction`.

## signal_portfolio

Config: `sources longFraction shortFraction costRate returns requestedAssurance`. Each source declares `upstreamStatus`, a `scoreKind` (`holdout_prediction` or `source_value`, as supplied by the caller) and dated per-asset scores. A null score counts as `missingScores`.

On each date, the scored assets are sorted ascending by (score, assetId). The bottom floor(shortFraction·n) assets are short at −1/k and the top floor(longFraction·n) are long at +1/k, so each side has gross weight 1. A tie that straddles a side boundary is broken by assetId and flagged in `boundaryTies`. Turnover is Σ|w_t − w_{t−1}| against the source's previous date, and the initial portfolio is flat. Cost is `costRate` × turnover. The gross return is Σ w·r from `returns[signalDate]`, and the net return is gross − cost. All are exact ratios. `compoundedNetReturn` is reported only when every date has a net return.

A return row requires `realisedOn` to be strictly after `signalDate`, otherwise the input fails with `LOOK_AHEAD`. A missing return row or a missing held-asset return makes that date unavailable, but its turnover and cost are still reported. A source whose `upstreamStatus` is not `computed_provisional` is retained as `excluded_upstream_status` with its reason. Overlapping holding periods and score availability dates are not checked.

Units: exact fractions of the universe/union, calendar days, exact squared target units, fractions of capital, decimal returns (see each result's `units`). `federatedPooling: unavailable_requires_reviewed_protocol` and `privacyFindings: not_run` are carried over from slice 1.

## Not claimed

- No predictive, alpha, capacity or investment utility. The vendor-holdout MSEs and portfolio net returns on synthetic fixtures are not evidence of information content or of a tradable strategy.
- Licences, availability dates, entity mappings, vendor identities and upstream statuses are as declared by the caller (`sourceIdentityStatus: caller_declared_not_registry_verified`).
- Not implemented:
  - vendor-processing leakage detection
  - earlier-vintage substitution
  - market impact, borrow or financing costs
  - position limits
  - turnover thresholds or rebalancing bands
- No acceptance thresholds have been registered. Proof-required runs return `blocked` / `UNSUPPORTED_CAPABILITY`, and complete-workload proof is unsupported.

Gates: #81 versioned contracts (this is not a shared schema), #73 result envelope/evidence ingestion, #67 CI tiers. None are satisfied here.

## Tests and reference studies

`tests/test_alt_data_panel.py` has 11 methods with hand-computed references:
- Drift: Jaccard 1/2 at the threshold (no break), and 1/3 with a coverage change of −1/2 (both reasons), with gaps of 28 and 92 days and 45 days stale at decision. Also equality at the limits, empty sets, and fewer than two vintages.
- Vendor holdout: a constant +1 vendor bias gives MSE 9 in both cross directions and 0 within each vendor; the x-only baseline gives 117/25. A constant vendor is singular, giving 765/2 and 549/2 into it. Population counts are also tested.
- Portfolio: turnover 2 then 4, net returns 0.028 and 0.016, compounded 0.044448. Also tested: floor, ties, missing returns, failed sources retained, invalid inputs, immutability and proof_required.

`tests/reference_studies/alt-data-2026-12-04-inputs.json` (slice-1 `admit_snapshots`) and `alt-data-panel-2026-12-04-inputs.json` (`panel_drift`) hold 6 cases each, with hand-derived expectations. No observed receipts are recorded here: the integrator records them after merging.

Observed: `python3 -m unittest discover -s tests -p 'test_alt_data_panel.py'` ran 11 tests OK. The full quant suite ran 409 tests OK (398 before this change).
