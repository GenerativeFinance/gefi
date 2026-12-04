# GF-M19..GF-M24 registered experiments (Session 02)

These are the catalogue experiments for Liquidation Valuation, Real Options Valuation, Merger Model, Accretion / Dilution, LBO Model and MBO Model (issues #132–#137).

The 27 Session 03 experiments follow the same procedure and are recorded in [GFM-EXPERIMENTS-S03.md](GFM-EXPERIMENTS-S03.md).

## Files

| Step | File |
|---|---|
| Protocol (pre-registered) | `evaluation/gfm_protocols/GF-M19.json` … `GF-M24.json`, committed in `403dd6e` before any execution code existed |
| Execution | `evaluation/gfm_experiments.py`; tests in `evaluation/tests/test_gfm_experiments.py` (`python-evaluation-tests`, pull-request CI) |
| Admission | `ci/gfm-experiment-admission.mts`, called by `ci/financial-conformance.mts` (financial tier); tests in `ci/tests/gfm-experiment-admission.test.mts` |
| Evidence | Financial-tier artifacts `gfm-experiment-GF-M19.json` … `GF-M24.json`, each with its run manifest, attempt, output receipt and `ExperimentResult` (#73 contracts, experiment id `GF-Mxx`, version `v1`) |
| Baseline | The frozen hand-derived reference studies `services/quant-engine/tests/reference_studies/{liquidation,real-options,merger,accretion-dilution,lbo,mbo}-2026-12-04-*` |

## Protocol

Each protocol registers the following before execution:

- **Split:** test only. The population is the frozen reference study, identified by its `inputSha256`, plus a declared perturbation grid. These are deterministic arithmetic models, so nothing is fitted and there is no training, validation or holdout reuse.
- **Information cutoff:** the frozen inputs dated 2026-12-04.
- **Data rights:** public synthetic, hand-constructed cases only.
- **Measurement:** the method for every metric. Invariants are recomputed outside the engine from inputs and outputs with exact rationals; they never read the engine's own residual fields.
- **Thresholds:** only exact invariants (residual 0, violation count 0) and limits registered earlier are thresholded. The earlier limits are the reference-check counts and the GF-M20 convergence and boundary limits from `real-options-reference-protocol.json`. Dispersion and sensitivity metrics are descriptive and have no threshold.
- **Compute bounds:** 120 s, 1 GiB, no GPU, no network.

## Outcome

- The admission recomputes each outcome with the shared `evaluate()` rule; it never copies the producer's status.
- A failed or inconclusive outcome is admitted as evidence, not raised as a runner error.
- A retry is a new attempt and never replaces an earlier outcome.
- Proof is `not_run`, and the complete-workload scope stays `unsupported_complete_workload`. A proof-required request still returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Results at the registering revision (local run, 2026-12-04)

### GF-M19 Liquidation Valuation (#132): **passed**

- Criteria: `reference-check-agreement` = 47 checks (n=47); `allocation-residual-max` = 0 USD minor units (n=18); `overpaid-claim-count` = 0 claims (n=18); `reexecution-mismatch-count` = 0 executions (n=28).
- Descriptive: `scenario-recovery-dispersion` = 0.266667 ratio; `valuation-sensitivity` = 20 USD minor units; `unresolved-input-count` = 6 inputs.
- Population: 10 frozen reference cases and 28 model executions in total.

### GF-M20 Real Options Valuation (#133): **passed**

- Criteria: `reference-check-agreement` = 37 checks (n=37); `convergence-error-512` = 0.00390475 USD minor units; `decision-boundary-stability` = 0.149014 USD minor units; `negative-flexibility-count` = 0 cases (n=6); `reexecution-mismatch-count` = 0 executions (n=20).
- Descriptive: `policy-value` = 106.089 USD minor units; `volatility-sensitivity` = 0.37552 USD minor units; `discount-rate-sensitivity` = 0.538939 USD minor units; `timing-sensitivity` = 0.520197 USD minor units.
- Population: 10 frozen reference cases and 20 model executions in total.

### GF-M21 Merger Model (#134): **passed**

- Criteria: `reference-check-agreement` = 45 checks (n=45); `sources-uses-residual-max` = 0 USD minor units (n=7); `balance-sheet-residual-max` = 0 USD minor units (n=7); `share-issuance-residual-max` = 0 units (n=7); `cash-flow-linkage-residual-max` = 0 USD minor units (n=7); `reexecution-mismatch-count` = 0 executions (n=13).
- Descriptive: `funding-need-max` = 15 USD minor units; `eps-effect-cash-deal` = 0.207 USD minor units per unit; `leverage-cash-deal` = 0.510949 ratio; `synergy-sensitivity` = 10 USD minor units; `unresolved-accounting-count` = 6 items.
- Population: 9 frozen reference cases and 13 model executions in total.

### GF-M22 Accretion / Dilution (#135): **passed**

- Criteria: `reference-check-agreement` = 33 checks (n=33); `eps-reconciliation-residual-max` = 0 USD minor units per unit; `break-even-error-max` = 0 USD minor units per unit (n=6); `reexecution-mismatch-count` = 0 executions (n=29).
- Descriptive: `sensitivity-table-points` = 15 points; `noninterpretable-percentage-count` = 2 cases.
- Population: 8 frozen reference cases and 29 model executions in total.

### GF-M23 LBO Model (#136): **passed**

- Criteria: `reference-check-agreement` = 34 checks (n=34); `negative-debt-count` = 0 facility periods (n=9); `exit-reconciliation-residual-max` = 0 USD minor units (n=9); `entry-funding-residual-max` = 0 USD minor units (n=9); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `minimum-debt-service-coverage` = 3 ratio; `irr-sensitivity` = 0.8 annual rate; `undefined-or-multiple-irr-count` = 2 cases.
- Population: 7 frozen reference cases and 12 model executions in total.

### GF-M24 MBO Model (#137): **passed**

- Criteria: `reference-check-agreement` = 27 checks (n=27); `payout-reconciliation-residual-max` = 0 USD minor units (n=9); `ownership-conservation-residual-max` = 0 ratio (n=9); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `management-dilution` = 0.1 ratio; `payout-breakpoint` = 100 USD minor units; `sponsor-moic` = 2.2375 ratio; `management-moic` = 2.55 ratio; `vesting-sensitivity` = 13 USD minor units.
- Population: 9 frozen reference cases and 12 model executions in total.

## What these results do not show

- They do not show predictive accuracy, investment utility, or legal, accounting or tax correctness.
- Supplied priorities and policies are inputs, not adjudications.

These items stay with their owners:
- Catalogue `availability` and capability declaration in the shared registry (#81).
- Publication of catalogue experiment status (#73).
- The shared UI.
