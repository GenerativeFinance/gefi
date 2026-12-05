# Session 03 registered experiments

These are the catalogue experiments for the 27 Session 03 models that have a frozen reference study. They follow
the Session 02 procedure in [GFM-EXPERIMENTS.md](GFM-EXPERIMENTS.md): the same protocol fields, the same split,
information cutoff, data-rights, threshold and compute-bound rules, the same runner and the same admission. The
evidence page [session03-model-evidence.md](../docs/financial/session03-model-evidence.md) links each model to its
producer, study and owner tests.

## Files

| Step | File |
|---|---|
| Protocol (pre-registered) | `evaluation/gfm_protocols/GF-Mxx.json`, committed per group before that group's measurement code (commits below) |
| Execution | `evaluation/gfm_experiments.py` with the Session 03 measurements in `evaluation/gfm_s03.py` and `evaluation/gfm_s03_<group>.py`; tests in `evaluation/tests/test_gfm_s03_<group>.py` |
| Admission | `ci/gfm-experiment-admission.mts` (`SESSION03_EXPERIMENTS`), called by `ci/financial-conformance.mts` (financial tier) |
| Evidence | Financial-tier artifacts `gfm-experiment-GF-Mxx.json`, each with its run manifest, attempt, output receipt and `ExperimentResult` (#73 contracts, version `v1`) |
| Baseline | The frozen hand-derived reference study named in each protocol (`services/quant-engine/tests/reference_studies/<study>-*`) |

| Group | Experiments | Protocols committed | Measurement module |
|---|---|---|---|
| Transactions | GF-M25, GF-M26, GF-M27, GF-M28, GF-M29, GF-M30 | `7037c1b` | `gfm_s03_transactions.py` |
| Grounding and regulatory | GF-M17, GF-M18, GF-M77, GF-M78, GF-M79, GF-M80 | `33b1ee9` | `gfm_s03_grounding.py` |
| Banking book | GF-M81, GF-M82, GF-M83, GF-M84 | `640fe7d` | `gfm_s03_banking.py` |
| Venture, property and debt | GF-M31, GF-M32, GF-M38, GF-M46, GF-M47, GF-M48, GF-M49 | `e8bb4e4` | `gfm_s03_venture.py` |
| Project and development finance | GF-M42, GF-M43, GF-M44, GF-M45 | `e8bb4e4` | `gfm_s03_project.py` |

Each invariant is recomputed outside the engine from inputs and outputs with exact integers and Fractions. Every
declared perturbation-grid point is executed through the recording runner, so the re-execution criterion covers it.
Each test file also corrupts the producer output (patched `Runner`) and asserts that the targeted criterion fails.
The one non-exact criterion is GF-M84 `irb-risk-weight-deviation-max`, whose 1e-12 limit is the tolerance already
registered by the Basel owner test.

If a registered criterion fails, the failed `v1` result is admitted as evidence; a producer fix is then measured as
a new protocol version and attempt, never by editing `v1`.

## Results at the registering revision (local run, 2026-12-04)

Every experiment below passed. No registered invariant found a producer defect.

## Transactions

### GF-M25 Spin-Off Model (#138): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `historical-allocation-residual-max` = 0 USD minor units (n=9); `unreconciled-input-acceptance-count` = 0 executions (n=11); `two-entity-reconciliation-residual-max` = 0 USD minor units (n=9); `cash-rollforward-residual-max` = 0 USD minor units (n=9); `reexecution-mismatch-count` = 0 executions (n=11).
- Descriptive: `stranded-cost-exposure` = 10 USD minor units; `cash-deficit-max` = 155 USD minor units; `separation-delay-sensitivity` = -15 USD minor units; `allocation-basis-spread` = 42 USD minor units.
- Population: `spin-off-2026-12-04`, 6 frozen reference cases and 11 model executions in total.

### GF-M26 Carve-Out Model (#139): **passed**

- Criteria: `reference-check-agreement` = 22 checks (n=22); `perimeter-reconciliation-residual-max` = 0 USD minor units (n=13); `allocation-residual-max` = 0 USD minor units (n=13); `expense-sign-violation-count` = 0 items (n=14); `unmapped-treatment-violation-count` = 0 executions (n=14); `reexecution-mismatch-count` = 0 executions (n=16).
- Descriptive: `allocation-method-spread` = 50 USD minor units; `standalone-cash-need-max` = 255 USD minor units; `transition-cost-exposure` = 20 USD minor units; `transition-duration-sensitivity` = 15 USD minor units; `unresolved-diligence-count` = 5 items.
- Population: `carve-out-2026-12-04`, 7 frozen reference cases and 16 model executions in total.

### GF-M27 Recapitalization (#140): **passed**

- Criteria: `reference-check-agreement` = 23 checks (n=23); `funding-balance-residual-max` = 0 USD minor units (n=8); `distribution-excess-count` = 0 executions (n=8); `repayment-violation-count` = 0 items (n=9); `debt-schedule-residual-max` = 0 USD minor units (n=7); `reexecution-mismatch-count` = 0 executions (n=9).
- Descriptive: `after-financing-cost` = 20 USD minor units; `rate-shock-cost-sensitivity` = 20 USD minor units; `minimum-cash-interest-coverage` = 1.25 ratio; `covenant-headroom-reference` = 0.1 ratio; `rate-shock-cash-headroom` = 15 USD minor units; `refinancing-concentration` = 1 ratio.
- Population: `recapitalization-2026-12-04`, 6 frozen reference cases and 9 model executions in total.

### GF-M28 Purchase Price Allocation (#141): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `allocation-residual-max` = 0 USD minor units (n=11); `residual-classification-violation-count` = 0 executions (n=12); `amortization-schedule-residual-max` = 0 USD minor units (n=12); `schedule-period-violation-count` = 0 items (n=11); `reexecution-mismatch-count` = 0 executions (n=14).
- Descriptive: `goodwill-contingent-sensitivity` = 40 USD minor units; `bargain-review-amount-max` = 70 USD minor units; `amortisation-impact-first-quarter` = 75 USD minor units; `unresolved-valuation-flag-count` = 1 items.
- Population: `purchase-allocation-2026-12-04`, 7 frozen reference cases and 14 model executions in total.

### GF-M29 Growth Equity Model (#142): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `funding-reconciliation-residual-max` = 0 USD minor units (n=17); `share-reconciliation-residual-max` = 0 units (n=17); `exit-allocation-residual-max` = 0 USD minor units (n=16); `moic-consistency-residual-max` = 0 ratio (n=16); `ambiguous-terms-acceptance-count` = 0 executions (n=19); `reexecution-mismatch-count` = 0 executions (n=19).
- Descriptive: `dilution-all-primary` = 0.166667 ratio; `liquidity-contribution-mixed` = 100 USD minor units; `downside-recovery-mixed` = 0.75 ratio; `investor-moic-range` = 1.8 ratio; `exit-value-moic-sensitivity` = 1.43 ratio; `exit-timing-irr-sensitivity` = 0.740345 annual rate.
- Population: `growth-equity-2026-12-04`, 7 frozen reference cases and 19 model executions in total.

### GF-M30 IPO Model (#143): **passed**

- Criteria: `reference-check-agreement` = 22 checks (n=22); `share-conservation-residual-max` = 0 shares (n=6); `proceeds-reconciliation-residual-max` = 0 USD minor units (n=12); `issuer-cash-isolation-residual-max` = 0 USD minor units (n=12); `reexecution-mismatch-count` = 0 executions (n=9).
- Descriptive: `primary-dilution-reference` = 0.186992 ratio; `net-cash-price-sensitivity` = 214 USD minor units; `net-cash-mix-sensitivity` = 326 USD minor units; `unresolved-structure-count` = 4 items.
- Population: `ipo-2026-12-04`, 7 frozen reference cases and 9 model executions in total.

## Grounding and regulatory

### GF-M17 Regulatory Change Summariser (#130): **passed**

- Criteria: `reference-check-agreement` = 23 checks (n=23); `cited-passage-mismatch-count` = 0 events (n=18); `event-derivation-mismatch-count` = 0 events (n=41); `duplicate-suppression-violation-count` = 0 events (n=36); `date-rule-violation-count` = 0 executions (n=22); `review-task-violation-count` = 0 tasks (n=22); `reexecution-mismatch-count` = 0 executions (n=15).
- Descriptive: `fresh-event-count` = 23 events; `suppressed-duplicate-count` = 8 events; `critical-effective-date-event-count` = 3 events; `review-task-count` = 7 tasks; `days-until-effective-reference` = 92 days; `rejected-execution-count` = 8 executions.
- Population: `regulatory-change-2026-12-04`, 8 frozen reference cases and 15 model executions in total.

### GF-M18 ESG Materiality Scorer (#131): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `version-and-scope-violation-count` = 0 items (n=182); `unit-consistency-violation-count` = 0 measurements (n=50); `missing-evidence-violation-count` = 0 topic axes (n=71); `aggregation-recomputation-mismatch-count` = 0 items (n=110); `unsupported-emission-count` = 0 executions (n=5); `reexecution-mismatch-count` = 0 executions (n=15).
- Descriptive: `inter-reviewer-kappa-reference` = 0.25 ratio; `source-coverage-impact-reference` = 0.5 ratio; `source-coverage-financial-reference` = 0.75 ratio; `composite-rank-shift-max` = 1 ranks; `composite-weight-sensitivity-governance` = -1.5 score points; `insufficient-evidence-axis-count` = 14 topic axes.
- Population: `esg-materiality-2026-12-04`, 8 frozen reference cases and 15 model executions in total.

### GF-M77 IC & Credit Memo Generator (#189): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `citation-resolution-violation-count` = 0 facts (n=142); `identity-recomputation-residual-max` = 0 USD minor units (n=14); `covenant-recomputation-residual-max` = 0 ratio (n=15); `unsupported-fact-emission-count` = 0 facts (n=98); `omitted-critical-risk-count` = 0 items (n=9); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `critical-fact-count` = 14 facts; `breached-covenant-count` = 1 covenants; `unresolved-calculation-count` = 5 items; `excluded-document-count` = 1 documents; `covenant-headroom-min` = -0.5 ratio.
- Population: `credit-memo-facts-2026-12-04`, 8 frozen reference cases and 12 model executions in total.

### GF-M78 Board & LP Report Generator (#190): **passed**

- Criteria: `reference-check-agreement` = 23 checks (n=23); `fact-value-mismatch-count` = 0 facts (n=62); `reconciliation-residual-max` = 0 USD minor units (n=24); `label-and-severity-violation-count` = 0 items (n=137); `citation-scope-violation-count` = 0 facts (n=95); `unsupported-emission-count` = 0 executions (n=3); `reexecution-mismatch-count` = 0 executions (n=9).
- Descriptive: `reconciliation-error-max` = 1 USD minor units; `mark-correction-reference` = -5 USD minor units; `critical-fact-count` = 3 facts; `rejected-execution-count` = 3 executions; `net-irr-reference` = -0.091147 annual rate.
- Population: `lp-report-facts-2026-12-04`, 6 frozen reference cases and 9 model executions in total.

### GF-M79 Scenario Narrative Engine (#191): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `quantitative-statement-mismatch-count` = 0 facts (n=71); `exact-delta-residual-max` = 0 metric units (n=19); `sign-unit-error-count` = 0 items (n=15); `critical-warning-omission-count` = 0 items (n=12); `unsupported-emission-count` = 0 executions (n=8); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `sign-reversal-count` = 5 metrics; `unavailable-relative-change-count` = 10 facts; `threshold-breach-count` = 4 thresholds; `attribution-residual-contradictory` = -0.2 percentage points; `cet1-delta-reference` = -2.5 percentage points; `rejected-or-blocked-count` = 7 executions.
- Population: `scenario-comparison-2026-12-04`, 6 frozen reference cases and 12 model executions in total.

### GF-M80 Disclosure Drafter (#192): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `source-version-violation-count` = 0 items (n=112); `numeric-agreement-mismatch-count` = 0 facts (n=81); `change-reconciliation-residual-max` = 0 USD minor units (n=27); `critical-flag-omission-count` = 0 items (n=10); `untrusted-text-fidelity-violation-count` = 0 paragraphs (n=24); `reexecution-mismatch-count` = 0 executions (n=8).
- Descriptive: `restatement-count` = 5 lines; `redline-review-required-count` = 6 paragraphs; `instruction-like-paragraph-count` = 7 paragraphs; `stated-quantity-disagreement-count` = 4 quantities; `net-income-change-percent-reference` = 31.5789 percent.
- Population: `disclosure-facts-2026-12-04`, 5 frozen reference cases and 8 model executions in total.

## Banking book

### GF-M81 CECL / IFRS 9 ECL Engine (#193): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `scenario-weighting-residual-max` = 0 input-currency minor units (n=12); `loss-timing-residual-max` = 0 input-currency minor units (n=12); `stage-rule-violation-count` = 0 exposures (n=24); `allowance-reconciliation-residual-max` = 0 input-currency minor units (n=12); `framework-crossover-violation-count` = 0 executions (n=23); `reexecution-mismatch-count` = 0 executions (n=25).
- Descriptive: `provision-delta-reference` = 444843 input-currency minor units; `scenario-weight-allowance-range` = 155702 input-currency minor units; `forecast-pd-sensitivity` = 8333.33 input-currency minor units; `stage-transfer-count` = 3 exposures; `unresolved-policy-assumption-count` = 10 items.
- Population: `ecl-2026-12-04`, 8 frozen reference cases and 25 model executions in total.

### GF-M82 IRRBB / ALM Modeler (#194): **passed**

- Criteria: `reference-check-agreement` = 22 checks (n=22); `shock-unit-violation-count` = 0 tenor points (n=66); `valuation-residual-max` = 0 USD minor units (n=22); `earnings-residual-max` = 0 USD minor units (n=22); `measure-separation-violation-count` = 0 shock results (n=11); `repricing-gap-reconciliation-residual-max` = 0 USD minor units (n=10); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `eve-sensitivity-up200` = -49501 USD minor units; `nii-sensitivity-up200` = -6400 USD minor units; `eve-worst-shock-delta` = -49501 USD minor units; `floor-optionality-eve` = -52587.8 USD minor units; `behavioural-switch-eve-effect` = -1063 USD minor units.
- Population: `irrbb-2026-12-04`, 6 frozen reference cases and 12 model executions in total.

### GF-M83 Deposit Behavior Model (#195): **passed**

- Criteria: `reference-check-agreement` = 23 checks (n=23); `cutoff-exclusion-mismatch-count` = 0 executions (n=10); `cohort-denominator-violation-count` = 0 segments (n=20); `estimate-recomputation-residual-max` = 0 ratio (n=20); `future-leakage-violation-count` = 0 executions (n=5); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `pricing-beta-retail` = 0.3 ratio; `cumulative-beta-cutoff-shift` = -0.0333333 ratio; `retention-180-retail` = 0.8 ratio; `migration-exit-sensitivity` = 0.2 ratio; `surge-exclusion-sensitivity` = 0.375 ratio; `surge-definition-sensitivity` = 0.571429 ratio.
- Population: `deposit-behavior-2026-12-04`, 7 frozen reference cases and 12 model executions in total.

### GF-M84 Basel RWA & Capital Calculator (#196): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `rule-pack-control-violation-count` = 0 executions (n=24); `rwa-allocation-residual-max` = 0 EUR minor units (n=21); `rwa-posting-residual-max` = 0 EUR minor units (n=21); `irb-risk-weight-deviation-max` = 5.82867e-16 ratio (n=20); `capital-reconciliation-violation-count` = 0 items (n=126); `reexecution-mismatch-count` = 0 executions (n=26).
- Descriptive: `exposure-coverage-min` = 0.857143 ratio; `unresolved-classification-count` = 1 exposures; `data-exception-count` = 2 items; `source-reference-completeness-min` = 0.923077 ratio; `irb-pd-sensitivity` = 626628 EUR minor units.
- Population: `basel-rwa-2026-12-04`, 8 frozen reference cases and 26 model executions in total.

## Venture, property and debt

### GF-M31 Startup Financial Model (#144): **passed**

- Criteria: `reference-check-agreement` = 19 checks (n=19); `cash-roll-forward-residual-max` = 0 USD minor units (n=10); `statement-linkage-residual-max` = 0 USD minor units (n=20); `cohort-retention-violation-count` = 0 periods (n=20); `hiring-proration-residual-max` = 0 USD minor units (n=20); `funding-gap-violation-count` = 0 executions (n=10); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `static-runway-reference` = 1.78571 months; `static-runway-zero-revenue` = 3.84615 months; `funding-gap-max` = 60 USD minor units; `threshold-crossing-count` = 1 executions; `hire-start-sensitivity` = 310 USD minor units.
- Population: `startup-2026-12-04`, 6 frozen reference cases and 12 model executions in total.

### GF-M32 VC Method Valuation (#145): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `pre-plus-investment-residual-max` = 0 USD minor units (n=12); `valuation-algebra-residual-max` = 0 USD minor units (n=13); `ownership-reconciliation-residual-max` = 0 ratio (n=13); `status-classification-violation-count` = 0 executions (n=13); `reexecution-mismatch-count` = 0 executions (n=15).
- Descriptive: `multiple-sensitivity` = 240 USD minor units; `dilution-sensitivity` = 460 USD minor units; `holding-period-sensitivity` = -1797.73 USD minor units; `required-exit-ownership-reference` = 0.1 ratio; `undefined-or-infeasible-count` = 2 executions.
- Population: `vc-valuation-2026-12-04`, 7 frozen reference cases and 15 model executions in total.

### GF-M38 Startup Runway Tracker (#113): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `balance-continuity-residual-max` = 0 USD minor units (n=10); `cash-conservation-residual-max` = 0 USD minor units (n=30); `hiring-proration-residual-max` = 0 USD minor units (n=30); `crossing-logic-violation-count` = 0 crossings (n=20); `reexecution-mismatch-count` = 0 executions (n=12).
- Descriptive: `static-runway-reference` = 5 months; `forecast-horizon-days` = 90 calendar days; `threshold-crossing-count` = 9 executions; `zero-cash-crossing-count` = 4 executions; `stale-input-age-max` = 31 calendar days; `growth-sensitivity` = 6000 USD minor units.
- Population: `runway-2026-12-04`, 7 frozen reference cases and 12 model executions in total.

### GF-M46 RE Acquisition Underwriter (#158): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `rent-roll-reconciliation-residual-max` = 0 USD minor units (n=27); `noi-definition-residual-max` = 0 USD minor units (n=27); `cash-flow-residual-max` = 0 USD minor units (n=27); `exit-reconciliation-residual-max` = 0 USD minor units (n=39); `reexecution-mismatch-count` = 0 executions (n=16).
- Descriptive: `investor-irr-reference` = 0.1 annual rate; `exit-cap-sensitivity` = -200 USD minor units; `leverage-sensitivity` = 0 ratio; `vacancy-noi-sensitivity` = -40 USD minor units; `unfunded-scenario-count` = 2 executions.
- Population: `real-estate-2026-12-04`, 7 frozen reference cases and 16 model executions in total.

### GF-M47 Lease vs. Buy Analyzer (#159): **passed**

- Criteria: `reference-check-agreement` = 21 checks (n=21); `cash-flow-construction-mismatch-count` = 0 cash flows (n=36); `present-cost-residual-max` = 0 USD minor units (n=9); `break-even-residual-max` = 0 USD minor units (n=9); `decision-and-tax-boundary-violation-count` = 0 executions (n=9); `reexecution-mismatch-count` = 0 executions (n=11).
- Descriptive: `present-cost-difference-reference` = 631 USD minor units; `break-even-residual-reference` = 1822.14 USD minor units; `discount-rate-sensitivity` = -1617.48 USD minor units; `residual-sensitivity-range` = 3000 USD minor units.
- Population: `lease-buy-2026-12-04`, 6 frozen reference cases and 11 model executions in total.

### GF-M48 Debt Schedule Engine (#160): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `principal-roll-forward-residual-max` = 0 USD minor units (n=32); `cash-roll-forward-residual-max` = 0 USD minor units (n=16); `accrual-residual-max` = 0 USD minor units (n=32); `commitment-limit-violation-count` = 0 facility periods (n=32); `repayment-order-violation-count` = 0 facility periods (n=32); `reexecution-mismatch-count` = 0 executions (n=17).
- Descriptive: `effective-financing-cost-senior` = 0.151613 ratio; `maturity-concentration-max-share` = 0.873094 ratio; `sweep-allocation-total` = 11007 USD minor units; `funding-shortfall-max` = 6986 USD minor units; `capacity-exhaustion-denied-draw` = 10000 USD minor units; `day-count-interest-sensitivity` = -64 USD minor units.
- Population: `debt-2026-12-04`, 7 frozen reference cases and 17 model executions in total.

### GF-M49 Working Capital Forecaster (#161): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `balance-roll-forward-residual-max` = 0 USD minor units (n=33); `cash-reconciliation-residual-max` = 0 USD minor units (n=33); `period-length-conversion-residual-max` = 0 days (n=33); `undefined-ratio-violation-count` = 0 ratios (n=132); `reexecution-mismatch-count` = 0 executions (n=13).
- Descriptive: `growth-shock-sensitivity` = 1780 USD minor units; `collection-delay-sensitivity` = 500 USD minor units; `payment-delay-sensitivity` = -200 USD minor units; `leap-february-dso-difference` = 0.732143 days; `undefined-ratio-count` = 6 ratios.
- Population: `working-capital-forecast-2026-12-04`, 6 frozen reference cases and 13 model executions in total.

## Project and development finance

### GF-M42 Project Finance Modeler (#154): **passed**

- Criteria: `reference-check-agreement` = 24 checks (n=24); `cfads-reconciliation-residual-max` = 0 USD minor units (n=32); `coverage-definition-violation-count` = 0 periods (n=32); `debt-roll-forward-residual-max` = 0 USD minor units (n=32); `cash-waterfall-residual-max` = 0 USD minor units (n=32); `reserve-constraint-violation-count` = 0 periods (n=32); `reexecution-mismatch-count` = 0 executions (n=13).
- Descriptive: `minimum-operation-dscr` = 1.06818 ratio; `breach-date-count` = 3 periods; `funding-deficit-max` = 220 USD minor units; `debt-tail-max` = 600 USD minor units; `revenue-dscr-sensitivity` = -0.227273 ratio; `undefined-dscr-period-count` = 3 periods.
- Population: `project-finance-2026-12-04`, 7 frozen reference cases and 13 model executions in total.

### GF-M43 Infrastructure Investment Modeler (#155): **passed**

- Criteria: `reference-check-agreement` = 23 checks (n=23); `timeline-ordering-violation-count` = 0 periods (n=20); `revenue-reconciliation-residual-max` = 0 USD minor units (n=20); `end-of-life-cfads-residual-max` = 0 USD minor units (n=20); `cash-waterfall-residual-max` = 0 USD minor units (n=20); `npv-reconciliation-residual-max` = 0 USD minor units (n=7); `reexecution-mismatch-count` = 0 executions (n=9).
- Descriptive: `completion-delay-npv-sensitivity` = -30 USD minor units; `tariff-cap-npv-sensitivity` = 60 USD minor units; `maintenance-spike-npv-sensitivity` = -30 USD minor units; `early-termination-npv-sensitivity` = -20 USD minor units; `funding-gap-max` = 30 USD minor units; `covenant-breach-count` = 5 periods.
- Population: `infrastructure-2026-12-04`, 7 frozen reference cases and 9 model executions in total.

### GF-M44 Renewable Project Modeler (#156): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `dimensional-conversion-violation-count` = 0 intervals (n=17); `generation-recomputation-residual-max` = 0 MWh (n=17); `envelope-exceedance-count` = 0 intervals (n=17); `settlement-cash-bridge-residual-max` = 0 USD minor units (n=17); `cash-waterfall-residual-max` = 0 USD minor units (n=14); `reexecution-mismatch-count` = 0 executions (n=11).
- Descriptive: `minimum-operation-dscr` = -1.10325 ratio; `capacity-factor-dscr-sensitivity` = 0.356542 ratio; `funding-need-low-resource-low-price` = 286120 USD minor units; `funding-need-max` = 23135800 USD minor units; `negative-settlement-payment-total` = 8526000 USD minor units.
- Population: `renewable-2026-12-04`, 6 frozen reference cases and 11 model executions in total.

### GF-M45 RE Development Modeler (#157): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `unit-conservation-violation-count` = 0 phase months (n=42); `cost-budget-residual-max` = 0 USD minor units (n=21); `sale-before-availability-count` = 0 contracts (n=29); `collection-reconciliation-residual-max` = 0 USD minor units (n=21); `development-cash-residual-max` = 0 USD minor units (n=19); `reexecution-mismatch-count` = 0 executions (n=10).
- Descriptive: `peak-equity-need-reference` = 523720 USD minor units; `developer-profit-reference` = 1219200 USD minor units; `developer-irr-reference` = 88.8834 annual rate; `terminal-debt-exposure-max` = 603360 USD minor units; `sale-timing-equity-sensitivity` = 403360 USD minor units; `construction-delay-equity-sensitivity` = 403360 USD minor units.
- Population: `re-development-2026-12-04`, 7 frozen reference cases and 10 model executions in total.

## Findings outside the registered invariants

- `disclosure_facts` (GF-M80): an approved version that supersedes a draft, which in turn supersedes an earlier
  approved version of the same period, is rejected with `APPROVED_HEAD_REQUIRED`. The head selection builds its
  superseded set from approved versions only, so the earlier approved version is still treated as a head. The
  behaviour fails closed (no fact is emitted), no frozen case contains such a chain, and GF-M80's registered head
  rule matches the engine, so the experiment does not measure it. It is reported to the producer owner.

## What these results do not show

- They do not show predictive accuracy, investment utility, or legal, accounting, regulatory or tax correctness.
- Supplied policies, rule packs, priorities and assumptions are inputs, not adjudications.
- Floating-point display values (for example IRRs) are descriptive only.

These items stay with their owners:
- Catalogue `availability` and capability declaration in the shared registry (#81).
- Publication of catalogue experiment status (#73).
- The shared UI.
