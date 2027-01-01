# GF-M registered experiments (Session 02)

These are the catalogue experiments for:

- GF-M19..GF-M24 (issues #132–#137): Liquidation Valuation, Real Options Valuation, Merger Model, Accretion / Dilution, LBO Model and MBO Model.
- GF-M85..GF-M92 (issues #197–#204): Wallet Risk Scorer, Stablecoin Depeg Monitor, DeFi Protocol Risk Scorer, Monte Carlo Simulation Service, Volatility Surface Service, LP Treasury / Cash Management, Underwriting Pricing Engine and Reserving Engine.

The 27 Session 03 experiments follow the same procedure and are recorded in [GFM-EXPERIMENTS-S03.md](GFM-EXPERIMENTS-S03.md).

## Files

| Step | File |
|---|---|
| Protocol (pre-registered) | `evaluation/gfm_protocols/GF-M19.json` … `GF-M24.json`, committed in `403dd6e` before any execution code existed. `GF-M85.json` … `GF-M92.json`, committed in `44885d0`, `25e693c`, `29df591` and `b6b16dc`, each before its measure module existed |
| Execution | `evaluation/gfm_protocol_versions.py` (selects the protocol version); `evaluation/gfm_experiments.py` (runner, and the GF-M19..GF-M24 measures); `evaluation/gfm_measures/gf_mNN.py` (GF-M85..GF-M92 measures); tests in `evaluation/tests/test_gfm_experiments.py` and `evaluation/tests/test_gfm_mNN.py` (`python-evaluation-tests`, pull-request CI) |
| Admission | `ci/gfm-experiment-admission.mts`, called by `ci/financial-conformance.mts` (financial tier); tests in `ci/tests/gfm-experiment-admission.test.mts` |
| Evidence | Financial-tier artifacts `gfm-experiment-GF-Mxx.json`, each with its run manifest, attempt, output receipt and `ExperimentResult` (#73 contracts, experiment id `GF-Mxx`, and the version of the protocol that ran) |
| Baseline | The frozen hand-derived reference studies in `services/quant-engine/tests/reference_studies/`: `{liquidation,real-options,merger,accretion-dilution,lbo,mbo,wallet-risk,depeg-monitor,defi-protocol-risk,monte-carlo,underwriting-pricing,reserving-gap}-2026-12-04-*` and `{quote-iv,black-variance-curve,treasury,reserving}-2026-12-03-*`. Closed forms and constructed ground truth are declared in each protocol |

## Protocol

Each protocol registers the following before execution:

- **Split:** test only. The population is the frozen reference study, identified by its `inputSha256`, plus a declared perturbation grid. Nothing is trained, and there is no validation or holdout reuse. Where a model estimates something inside a run, the protocol says which data it may use:
  - GF-M88: the seeds and streams are fixed in the protocol, so the sampled population is fixed before execution.
  - GF-M89: each synthetic quote has a declared calibration or holdout role.
  - GF-M91: the experience window is in-sample; no real holdout exists.
  - GF-M92: a time-separated backtest truncates a synthetic triangle at each valuation date and holds the later cells out.
- **Information cutoff:** the frozen inputs dated 2026-12-04.
- **Data rights:** public synthetic, hand-constructed cases only.
- **Measurement:** the method for every metric. Invariants are recomputed outside the engine from inputs and outputs with exact rationals; they never read the engine's own residual fields.
- **Thresholds:** only exact invariants (residual 0, violation count 0, identical replay, constructed ground truth) and limits justified before execution are thresholded. Those limits are:
  - the reference-check counts;
  - the GF-M20 convergence and boundary limits from `real-options-reference-protocol.json`;
  - the GF-M88 Monte Carlo standard-error tolerances and floating-point drift-ratio bound;
  - the GF-M89 bisection and rounding bounds for known-parameter recovery.

  Errors, dispersion, sensitivity, calibration and runtime metrics are descriptive and have no threshold.
- **Unavailable metrics:** a metric named in an issue that cannot be measured on this public synthetic population is registered with its reason and reported as `null`. Examples are real-world labels, historical incidents, market data and specialist review.
- **Compute bounds:** 120 s, 1 GiB, no GPU, no network.

## Outcome

- The admission recomputes each outcome with the shared `evaluate()` rule; it never copies the producer's status.
- A failed or inconclusive outcome is admitted as evidence, not raised as a runner error.
- A retry is a new attempt and never replaces an earlier outcome.
- Proof is `not_run`, and the complete-workload scope stays `unsupported_complete_workload`. A proof-required request still returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Discovery and admission rules

These rules apply to every experiment in this file and in [GFM-EXPERIMENTS-S03.md](GFM-EXPERIMENTS-S03.md).

- **Required set.** `REGISTERED_EXPERIMENTS` in `ci/gfm-experiment-admission.mts` lists every registered experiment, grouped by registering session (`SESSION02_EXPERIMENTS`, `SESSION02_SYNTHETIC_EXPERIMENTS`, `SESSION03_EXPERIMENTS`, `SESSION04_EXPERIMENTS`, `VENTURE_EXPERIMENTS`). The count is not repeated here: the experiment totals are in `docs/financial/model-evidence-register.json`, which the financial lane keeps current. The protocol folder must equal this set exactly. Later versions (`v2.GF-Mxx.json`) are one addition, and the newest runs. A later version may measure a corrected engine; the result of the earlier one then stays listed in `ci/earlier-experiment-results.json`. `plans/` is the other: it holds what a protocol in the closed format executes. [RESEARCH-PROTOCOL.md](../packages/schemas/src/domain/RESEARCH-PROTOCOL.md) gives the rules of both. A missing protocol fails with `gfm_protocol_missing`, an extra one with `gfm_protocol_unregistered`, and a protocol whose `experimentId` does not name its own file with `gfm_protocol_invalid`.
- **One measurement per experiment.** Each experiment is measured either by a built-in measure (`gfm_experiments.py`, `gfm_s03_*.py`) or by `gfm_measures/gf_mNN.py`, never both. The runner refuses an experiment that has two.
- **Bound code.** The manifest binds the producer module (and any second producer a measure executes, such as GF-M89's curve fitter) and the measurement module with every `evaluation/` file it imports. Each is hashed before execution; a report naming other measurement code is rejected (`gfm_measurement_mismatch`).
- **Exactly the registered metrics.** The runner and the admission both refuse a report whose metric ids, units or count differ from the protocol's.
- **Null metrics need a reason.** A metric may have no value only when one of these holds:
  - The protocol registered it as unavailable for the population (`availability: "unavailable: <reason>"`). Such a metric must always be null.
  - The execution could not measure it and the measure says why, for example GF-M89 when a fit returns no knots. A criterion in this state evaluates as `inconclusive`, and that outcome is kept.

  The report records each reason in `unavailableMetrics`, with source `protocol` or `execution`, and the admitted `ExperimentResult` repeats it in its limitations. A null without a reason means the metric was never measured. The runner raises, and the admission rejects the report with `gfm_metric_unmeasured`. That is invalid evidence, not an outcome.
- **Failed science versus failed evidence.** A valid report whose measured value misses a registered threshold is admitted as `failed`, with its value. A report with changed inputs, protocol, criteria, units, metric set or proof claim, a status that the criteria do not support, or a missing or unexplained metric is rejected before anything is ingested.
- **Deterministic splits only, for now.** Every registered protocol declares empty `dataSplit.train` and `dataSplit.validation`, because nothing is fitted. `loadProtocols` still rejects any other split.

### Research splits (#87): proposed, tested, not yet used by GF-M admission

A trained or fitted experiment such as the #87 conditional cash-flow generator needs a truthful train/validation/test split. `ci/gfm-research-admission.mts` (`admitResearchSplit`) is the proposed check. It reuses the dataset, rights-policy and manifest records in `packages/schemas`, and adds no result system: the run still produces one `ExperimentResult` whose `dataVersions` are the manifest's snapshot ids. The research `dataSplit` names one admitted dataset snapshot and puts each record in train, validation, test or `excluded` (with a reason). The check rejects:

- a manifest that does not bind exactly that snapshot, its digest and its schema digest (`research_snapshot_unbound`);
- a use the current rights policy does not permit: `training` for train or validation records, `evaluation` for test records (`research_rights_blocked`), or a newer policy version than the one bound (`research_policy_stale`);
- a split that is not a partition of the snapshot's records (`research_split_not_partition`);
- a train or validation record available after the holdout cutoff, or a test event on or before it (`research_holdout_leak`);
- for an `entity_and_time` holdout, an entity with records on both sides (`research_entity_leak`);
- any earlier evaluation by another protocol version whose test records overlap these, in any snapshot of the same dataset (a correction, a later snapshot or a re-registration), that the protocol does not declare (`research_test_reuse_undeclared`). A subset or superset of an evaluated test set counts. Declared reuse is admitted, and the result's limitations say it is not a fresh holdout;
- a protocol whose registration time is missing or unparseable, or an evaluation start that is not a timestamp before admission (`research_protocol_invalid`);
- a protocol registered after the evaluation started (`research_registration_after_access`). A date-only registration counts from the end of that day.

**Test cohorts (#633).** Some studies score several held-out populations, each answering its own question:
- GF-M06 credit: later origination by the training lenders, held-out lenders in the training period, and held-out lenders later.
- GF-M08 mortgage: later vintages, held-out servicers, and future months of training loans.

A split with `holdout.kind: "cohorts"` declares `holdout.entities` and `holdout.cohorts`, a list of `{id, rule, records}`. The cohorts must partition the test set: each test record is in exactly one cohort, and a cohort that overlaps another or misses a test record fails with `research_split_invalid:cohort_partition`. Each cohort is held to its own rule:

| Rule | Requirement | Use |
|---|---|---|
| `time` | Every event after the cutoff. Its entities may also fit. | Out-of-time, in-sample entities |
| `entity` | No entity with a train or validation record. Events may fall in the fitting period. | New entities, in period |
| `entity_and_time` | Both of the above. | New entities, out of time |

The usual rejections still apply: `research_holdout_leak` and `research_entity_leak`.

The admission returns each cohort with `sharesFittingEntities` and `inFittingPeriod`. Every cohort that shares entities or falls in the fitting period also gets a limitation saying what it does not measure. A cohort is never relabelled as a fresh entity or out-of-time holdout, and the populations are never merged into one test set.

**Per-origin cohort admission (GF-M08, #121).** A new registration can set `dataSplit.profile: "cohort-origins-v1"`
to combine cohorts with rolling forecast origins. Each final origin derives one cohort from its target records.
Targets spanning cohorts are refused. Timed cohorts start at or after `holdout.cutoff`; entity-only cohorts can
start earlier. A time cohort may read its own entity's fitting history only if it was published by that origin.
Entity-held cohorts still exclude fitting entities. Every history record must have been available at `originAt`;
future targets must follow the origin and their publication must fall within `snapshot.asOf`. Without the profile,
the earlier admission rules still apply.

The shared admission report includes `split.originScope` with the profile, snapshot as-of time, global holdout cutoff,
and each cohort's final-origin count and cutoff range. `split.originsDigest` binds the exact origin times and membership.
Given an output receipt, resolve its `manifestId`, check the snapshot binding and recompute `gfm-research-split` over
the registered split. It must match the manifest's `parameters.splitDigest`, which binds the profile, cutoffs, and
group membership. Check the retained artifact's SHA-256 and byte count against the receipt. Existing receipts and
report bytes use their original format. The report's cutoff ranges summarize the split; the registered split supplies
the exact per-origin metadata for readback.

The synthetic shared fixture from [#837](https://github.com/GenerativeFinance/gefi/pull/837) admitted three final origins
and six history reads with the opt-in profile. The `later-vintage` and `held-servicer` cutoffs were 2024-03-01 UTC,
and the `future-origin` cutoff was 2024-05-01 UTC. Outcome availability was bounded by the 2024-07-01 UTC snapshot.
The fixture SHA-256 was `25641f732e0391379324cddfe5e3072adeb52b29d06f283dbab9efe3f5be4b1e`;
its admitted split digest was `acc1ee596cd946b205932986ef755f1e06bd69bdb3864f157983ffdebe0d667e`.
This eligibility check ran on synthetic metadata under reference policy. The archived GF-M08 final remains
`failed`. Project admission still requires a reviewed loan-to-servicer and origination-vintage mapping, currently
permitted point-in-time servicing snapshots, and durable attempt, rights and receipt binding. Historical attempts
keep their original timestamps and outcomes.

Entity membership and record contents remain provider declarations; the admitted limitations say so. Tests: `ci/tests/gfm-research-admission.test.mts`, run as a financial helper suite.

## Results at the registering revision (local runs, 2026-12-04)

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

### GF-M85 Wallet Risk Scorer (#197): **passed**

- Criteria: `reference-check-agreement` = 30 checks (n=30); `exposure-reconciliation-residual-max` = 0 token base units (n=28); `evidence-path-violation-count` = 0 evidence paths (n=91); `bridge-traversal-count` = 0 evidence paths (n=91); `constructed-label-precision` = 1 ratio (n=79); `constructed-label-recall` = 1 ratio (n=79); `graph-cutoff-reproducibility-mismatch-count` = 0 variants (n=3); `address-compatibility-mismatch-count` = 0 variants (n=4); `reexecution-mismatch-count` = 0 executions (n=35).
- Descriptive: `attribution-freshness-max-age` = 365 days (n=20); `review-queue-volume` = 91 review items (n=28); `false-positive-review-volume` = 0 review items (n=91); `uncertain-cluster-link-count` = 26 links (n=28); `unresolved-bridge-boundary-count` = 7 boundaries (n=3); `reorg-exposure-sensitivity` = 700 token base units; `dust-exposure-sensitivity` = 2201 token base units.
- Unavailable (reported as `null`): `real-world-label-precision-recall` (no permitted real-world attribution ground truth or adjudicated wallet outcomes in this public synthetic population); `real-world-false-positive-review-rate` (no real review queue or reviewer dispositions exist for this population).
- Population: 10 frozen reference cases and 35 model executions in total.

### GF-M86 Stablecoin Depeg Monitor (#198): **passed**

- Criteria: `reference-check-agreement` = 37 checks (n=37); `venue-eligibility-mismatch-count` = 0 venues (n=332); `reference-conversion-residual-max` = 0 basis points (n=53); `depth-residual-max` = 0 peg currency units (n=53); `alert-level-mismatch-count` = 0 executions (n=53); `manipulation-bound-violation-count` = 0 executions (n=6); `reserve-document-mismatch-count` = 0 executions (n=62); `duplicate-notification-count` = 0 notifications (n=4); `outage-silent-resolution-count` = 0 executions (n=9); `false-alert-count` = 0 notifications (n=2); `reexecution-mismatch-count` = 0 executions (n=64).
- Descriptive: `detection-delay-warning` = 0 seconds; `detection-delay-alert` = 120 seconds; `replay-coverage-ratio` = 0.9 ratio (n=30); `venue-retention-ratio` = 0.536145 ratio (n=332); `cross-venue-dispersion` = 9 basis points; `cross-venue-dispersion-max-manipulation` = 86 basis points (n=6); `staleness-deviation-sensitivity` = 0.585 basis points (n=3).
- Unavailable (reported as `null`): `stress-model-calibration` (the engine produces no stress forecast (stressForecast null) and no outcome labels exist for this synthetic population); `historical-incident-detection` (no permitted historical venue quotes or labelled depeg incidents in this public synthetic population).
- Population: 14 frozen reference cases and 64 model executions in total.

### GF-M87 DeFi Protocol Risk Scorer (#199): **passed**

- Criteria: `reference-check-agreement` = 23 checks (n=23); `code-identity-mismatch-count` = 0 executions (n=80); `stale-assessment-invalidation-violation-count` = 0 items (n=395); `scenario-loss-recompute-mismatch-count` = 0 scenarios (n=150); `false-assurance-count` = 0 executions (n=79); `synthetic-incident-detection-recall` = 1 ratio (n=6); `composite-score-recompute-mismatch-count` = 0 values (n=1011); `reexecution-mismatch-count` = 0 executions (n=81).
- Descriptive: `scenario-loss-max` = 90000 USD minor units (n=5); `scenario-loss-share-of-tvl-max` = 0.009 ratio (n=5); `source-completeness-mean` = 0.9375 ratio (n=4); `score-sensitivity-max` = 8.33333 score points (0-100); `synthetic-incident-false-alarm-count` = 0 grid points (n=54); `dependency-concentration-hhi` = 0.46 ratio.
- Unavailable (reported as `null`): `historical-incident-detection-recall` (no permitted dated historical incident dataset with pre-incident evidence snapshots is in the public synthetic population); `historical-false-assurance-rate` (requires outcome-labelled assessments of real protocols followed over time; none are available); `dependency-failure-loss` (the engine models dependency concentration only (HHI tier); it has no failure-propagation loss model, so dependency-failure losses cannot be measured); `specialist-security-review-findings` (security findings require specialist review and none has been performed; supplied audit findings are inputs, not reviewed conclusions).
- Population: 6 frozen reference cases and 81 model executions in total.

### GF-M88 Monte Carlo Simulation Service (#200): **passed**

- Criteria: `reference-check-agreement` = 27 checks (n=27); `zero-volatility-violation-count` = 0 values (n=720); `moment-tolerance-violation-count` = 0 tests (n=36); `drift-convention-ratio-error-max` = 6.44325e-16 ratio (n=231); `covariance-misclassification-count` = 0 matrices (n=12); `seed-collision-count` = 0 pairs (n=16); `reexecution-mismatch-count` = 0 executions (n=58).
- Descriptive: `mean-standard-error` = 0.234354 index level; `mean-standard-error-ratio` = 0.998769 ratio; `quantile-standard-error` = 0.266087 index level; `quantile-standard-error-ratio` = 0.932396 ratio; `quantile-error-z-max` = 1.74247 standard errors; `moment-error-z-max` = 1.11978 standard errors (n=36); `convergence-error-z-max` = 1.03889 standard errors (n=4); `convergence-standard-error-slope` = -0.486045 log-log slope (n=4); `simulated-path-count` = 154048 paths; `simulation-runtime` = 0.0615569 seconds; `failed-sample-count` = 0 samples; `archived-replay-mismatch-count` = 0 cases (n=8).
- Unavailable (reported as `null`): `market-calibration-error` (population is public synthetic only; no market data, and a seed does not establish real-world calibration).
- Population: 8 frozen reference cases and 58 model executions in total.

### GF-M89 Volatility Surface Service (#201): **passed**

- Criteria: `reference-check-agreement` = 85 checks (n=85); `curve-reference-check-agreement` = 58 checks (n=58); `known-volatility-recovery-error-max` = 2.18279e-11 annualized decimal volatility (n=40); `known-total-variance-error-max` = 8.97036e-13 annualized decimal volatility squared times ACT/365F years (n=8); `price-bound-violation-count` = 0 prices (n=658); `strike-arbitrage-violation-count` = 0 comparisons (n=621); `calendar-arbitrage-violation-count` = 0 comparisons (n=249); `interpolation-mismatch-count` = 0 queries (n=261); `inconsistent-market-acceptance-count` = 0 markets (n=4); `curve-replay-mismatch-count` = 0 executions (n=30); `reexecution-mismatch-count` = 0 executions (n=43).
- Descriptive: `weighted-fit-error` = 0.0110888 USD per underlying unit; `heldout-error` = 0.0430534 USD per underlying unit; `sparse-tenor-heldout-error` = 0.429651 USD per underlying unit; `parameter-stability` = 1 ratio; `input-arbitrage-flag-count` = 1 markets; `noisy-market-accepted` = 0 markets; `calibration-runtime` = 0.0164102 seconds.
- Unavailable (reported as `null`): `market-heldout-error` (no licensed or permitted market option quote data in this public synthetic population); `realised-volatility-forecast-error` (no realised return history and no forecasting model in this engine; implied surfaces are not realised-volatility predictions).
- Population: 32 frozen reference cases and 43 model executions in total.

### GF-M90 LP Treasury / Cash Management (#202): **passed**

- Criteria: `reference-check-agreement` = 54 checks (n=54); `maturity-availability-violation-count` = 0 events (n=626); `balance-conservation-residual-max` = 0 USD minor units (n=550); `commitment-rollforward-residual-max` = 0 USD minor units (n=108); `limit-breach-count` = 0 breaches (n=48); `reexecution-mismatch-count` = 0 executions (n=59).
- Descriptive: `liquidity-gap-max` = 60 USD minor units (n=55); `shortfall-severity-max` = 80 USD minor units (n=55); `missed-call-run-count` = 30 runs (n=55); `forecast-coverage-min` = 0 ratio (n=14); `constraint-forgone-payoff` = 8.5 USD minor units; `call-clustering-sensitivity` = 50 USD minor units; `distribution-delay-sensitivity` = 40 USD minor units; `lockup-sensitivity` = 0 USD minor units; `outage-infeasibility-count` = 9 cases (n=14); `model-uncertainty-gap-range` = 60 USD minor units (n=6).
- Unavailable (reported as `null`): `shortfall-probability` (scenario weights are supplied by the caller and not calibrated to observed call/distribution outcomes; the public synthetic population has no outcome history); `opportunity-cost` (no market rate or comparable reinvestment benchmark exists in the population (no market data)); `call-correlation-sensitivity` (the engine has no joint stochastic call model and the population has no calibrated call correlation; call-clustering-sensitivity is the deterministic timing stress); `simulation-error` (not applicable; the engine enumerates the supplied scenarios deterministically with no random sampling, so there is no simulation error; replay identity is the reexecution-mismatch-count criterion).
- Population: 19 frozen reference cases and 59 model executions in total.

### GF-M91 Underwriting Pricing Engine (#203): **passed**

- Criteria: `reference-check-agreement` = 19 checks (n=19); `exposure-normalisation-residual-max` = 0 exposure years (n=75); `premium-decomposition-residual-max` = 0 USD minor units per exposure year (n=38); `technical-rate-recompute-mismatch-count` = 0 values (n=180); `forbidden-feature-policy-violation-count` = 0 grid points (n=7); `reexecution-mismatch-count` = 0 executions (n=27).
- Descriptive: `exposure-change-rate-sensitivity` = -12584.2 USD minor units per exposure year; `large-loss-threshold-sensitivity` = 2232.14 USD minor units per exposure year; `credibility-k-sensitivity` = -6905.59 USD minor units per exposure year; `large-loss-load-share` = 0.285805 ratio.
- Unavailable (reported as `null`): `holdout-deviance` (no real policy and claims portfolio with a separated holdout is permitted or available; the frozen study has no realised outcomes); `loss-ratio-calibration` (requires realised losses of a time-separated cohort; none are available); `tail-error` (requires real large-loss outcomes; none are available); `subgroup-performance` (requires real customer-separated cohorts and permitted subgroup attributes; none are available); `out-of-time-rate-stability` (requires multiple real experience periods; the synthetic sensitivities above are not a stability estimate); `actuarial-review-findings` (no actuarial review has been performed; outputs remain technical indications, not approved or filed rates).
- Population: 6 frozen reference cases and 27 model executions in total.

### GF-M92 Reserving Engine (#204): **passed**

- Criteria: `reference-check-agreement` = 25 checks (n=25); `additional-study-check-agreement` = 22 checks (n=22); `conversion-mismatch-count` = 0 cells (n=1908); `representation-invariance-mismatch-count` = 0 cases (n=9); `reserve-reconciliation-residual-max` = 0 USD minor units (n=183); `recovery-documentation-violation-count` = 0 cells (n=955); `reexecution-mismatch-count` = 0 executions (n=57).
- Descriptive: `runoff-error-paid-chain-ladder` = 0.0641481 ratio (n=15); `runoff-error-paid-bf` = 0.0448308 ratio (n=15); `runoff-error-incurred-chain-ladder` = 0.0182266 ratio (n=15); `runoff-error-incurred-bf` = 0.0154341 ratio (n=15); `maturity-bias-max-abs-paid-chain-ladder` = 0.170838 ratio (n=15); `maturity-bias-max-abs-paid-bf` = 0.0801647 ratio (n=15); `maturity-bias-max-abs-incurred-chain-ladder` = 0.0543585 ratio (n=15); `maturity-bias-max-abs-incurred-bf` = 0.0375569 ratio (n=15); `tail-factor-sensitivity-chain-ladder` = 54 USD minor units; `tail-factor-sensitivity-bf` = 42 USD minor units; `method-difference-reference` = 34 USD minor units; `method-difference-backtest-max-abs` = 0.100086 ratio (n=15).
- Unavailable (reported as `null`): `interval-coverage` (the engine returns point estimates only (intervalCoverage not_run); no stochastic reserve interval exists to evaluate).
- Population: 11 frozen reference cases and 57 model executions in total.

## What these results do not show

- They do not show predictive accuracy, investment utility, or legal, accounting, actuarial or tax correctness.
- Constructed labels, synthetic incidents and synthetic markets are ground truth only for those cases. They are not real-world precision, recall, calibration or detection.
- GF-M88 `archived-replay-mismatch-count` compares bytes with outputs recorded in another environment, so it is descriptive. Replay identity within the run is the `reexecution-mismatch-count` criterion.
- Supplied priorities and policies are inputs, not adjudications.

These items stay with their owners:
- Catalogue `availability` and capability declaration in the shared registry (#81).
- Publication of catalogue experiment status (#73).
- The shared UI.
