# Session 09: GF-M01, M03, M04, M05, M06 and M08 bounded numerical slices

This handoff covers issues #114, #116, #117, #118, #119 and #121. Session 03 already delivered GF-M02 (#115, PR #336) and GF-M07 (#120, PR #346), and both are merged. Session 09 changed neither.

Every slice is standard-library Python in `gefi_quant`. Each returns the shared model-local metadata from `reference_common.metadata`: `experimentStatus: not_run`, `assurance: unsupported_complete_workload` and a configuration SHA-256. A `requestedAssurance: proof_required` request returns `blocked` / `UNSUPPORTED_CAPABILITY`. Every evaluation helper requires a preregistration (`id`, `registeredAt`, `splitId`, `informationCutoff`, `baselineId`, `thresholds`). It rejects a registration that does not predate every holdout outcome it scores (`THRESHOLD_AFTER_OUTCOME`). The evidence status is always `caller_supplied_rows_not_registered_dataset`. Passing tests here are arithmetic and leakage invariants. They are not predictive, credit or investment evidence.

The shared helpers live in `forecast_common.py`. They cover strict UTC timestamps, exact decimal parsing, 12-place half-even rendering, square roots in a 50-digit Decimal context, exact Gauss-Jordan OLS, preregistration checks and month addition that preserves the day of the month.

| Issue | Module / entry points | Version | Tests |
|---|---|---|---|
| #114 GF-M01 | `macro_nowcast.nowcast`, `evaluate_nowcasts` | macro-nowcast-1.0.0 | 9 |
| #116 GF-M03 | `filing_sentiment.analyse_filing`, `evaluate_spans` | filing-sentiment-1.0.0 | 10 |
| #117 GF-M04 | `yield_curve.curve_snapshot`, `rolling_forecast` | yield-curve-1.0.0 | 10 |
| #118 GF-M05 | `commodity_flows.estimate_flows`, `evaluate_flows` | commodity-flows-1.0.0 | 7 |
| #119 GF-M06 | `credit_oracle.score_borrower`, `evaluate_scorecard` | credit-oracle-1.0.0 | 7 |
| #121 GF-M08 | `mortgage_hazard.project_mortgage`, `evaluate_hazards` | mortgage-hazard-1.0.0 | 7 |

The full quant-engine suite collects 293 methods (243 before this session) with zero failures or skips. The `financial-conformance` CI job discovers all of them automatically.

## GF-M01 macro nowcast

- **Information set:** the latest vintage of each (series, period) published at or before the origin. Later publications are ignored and counted. Vintage numbers must follow publication order, and duplicate vintages are rejected.
- **Target conventions:** each target kind has fixed transforms. GDP growth allows qoq_saar (factor 4, compound), qoq or yoy. Inflation allows qoq_saar or yoy. Unemployment allows only level, in percent of the labour force. Any mismatch is `INCONSISTENT_ANNUALISATION`.
- **Model:** an exact OLS bridge regression of the target on 1–3 indicators, using quarter averages of monthly as-of values. It is trained only on complete quarters before the target period. The current quarter uses the months available at the origin. With no current-quarter indicator data the result is `unavailable`, not extrapolated.
- **Interval:** an in-sample absolute-residual order statistic, labelled as no coverage guarantee.
- **Benchmark:** the last as-of release.
- **News decomposition:** new coefficients × change in each indicator's quarter average. The remainder is reported as re-estimation, and the identity is exact.
- **Evaluation:** MAE, RMSE, bias, interval coverage and mean absolute revision. These are reported overall, by geography and by horizon, together with the baseline errors and relative MAE.
- **Evaluation checks:** an actual published at or before its forecast origin is `FUTURE_PUBLICATION_LEAK`. A holdout origin at or before the registered cutoff is `HOLDOUT_BEFORE_CUTOFF`.
- **Not implemented:** dynamic-factor models and ragged-edge state space.

## GF-M03 filing sentiment

- **Inputs:** filing id, version, issuer, language, publication time and source format (`text`, `html_text` or `ocr_text`). Sections must have unique ids.
- **Lexicon:** caller-versioned, with five categories (positive, negative, uncertainty, litigious, forward_looking). Terms are lowercase single or multi-word, matched longest first. A term in two categories is rejected. A negation within `negationWindow` tokens before a positive term flips it to negative.
- **Spans:** sentence spans with original offsets, labelled tone_positive, tone_negative, risk or forward_looking. Each span carries its evidence terms. Every quote is checked against `text[start:end]`.
- **Abstention:** a section abstains for `UNSUPPORTED_LANGUAGE`, `EMPTY_TEXT`, `MALFORMED_TEXT` (more than 1% replacement or control characters) or `LOW_QUALITY_SCAN` (OCR text less than half alphabetic). Source coverage is reported.
- **Previous filing:** the comparison uses the latest earlier filing of the same issuer. A same-id earlier version counts as an amendment. Future and other-issuer filings are excluded and counted.
- **Outputs not produced:** class probabilities are `null` and calibration is `unavailable_unscored_lexicon`. No generated explanations or return claims are made.
- **Evaluation:** offsets are validated against section lengths. Issuer overlap between splits is `ISSUER_LEAKAGE`. A training filing at or after the first test filing is `FUTURE_FILING_IN_TRAINING`.
- **Metrics:** exact span-and-label micro F1, macro F1 over labels, per-label F1, abstention rate and source coverage.

## GF-M04 yield curve

- **Quotes:** zero rates in explicit percent or bp, range −20% to 100%. Tenors are 1–600 months, strictly increasing, with year fraction t = months/12.
- **Compounding:** annual, semiannual, continuous or simple. Discount factors and their inverses are computed in a 40-digit Decimal context with a round-trip check (≤1e-25).
- **Rate sign:** negative yields are allowed. A non-positive discount base is rejected.
- **Interpolation:** log-discount-factor between knots. The short end holds the first knot's zero rate flat. There is no extrapolation beyond the last knot.
- **Forward-implied curve:** labelled `forward_implied_comparison_not_a_forecast`. A tenor that needs extrapolation returns `null`.
- **Factor model:** Nelson–Siegel with a fixed lambda, fitted by exact OLS on at least 4 tenors. Factor forecasts use a direct h-step AR(1). The factor falls back to a random walk with fewer than 3 pairs or a singular design, and the fallback is reported per factor.
- **Rolling evaluation:** monthly curves must be consecutive. Tenors, compounding and construction version must stay unchanged, otherwise `CURVE_CONVENTION_CHANGE`.
- **Metrics:** basis-point RMSE by tenor for the model, the unchanged curve and the forward-implied curve, plus the count of forward-implied tenors that were unavailable. Interval coverage comes from earlier-origin absolute errors. Factor RMSE is also reported, and every metric is split by calm/stressed regime.
- **Not implemented:** bootstrapping from coupon instruments.
- **Forecast entry:** `yield_curve_forecast.curve_forecast` (`yield-curve-forecast-1.0.0`) returns the expected curve from a published history, without needing the target curve. It uses the same method as `rolling_forecast`, and a test checks that the two agree at every origin. Bands use only errors whose target curve is already published. No study was run on it, and nothing shows that it beats an unchanged curve.

## GF-M05 commodity flows

- **Visibility:** observations received after `asOf` are invisible. Revisions form linear chains. A revision must be received after its parent and name the same vessel; forks are rejected. The latest visible revision wins.
- **Timing check:** a customs record received before arrival is rejected.
- **Units:** one canonical unit per cargo class (tonnes, barrels or MWh). Same-dimension conversions are definitional: kg→t, m³→bbl (1 bbl = 0.158987294928 m³ exactly), GWh→MWh. Cross-dimension conversion needs a caller-declared factor with a source id, otherwise `CROSS_DIMENSION_CONVERSION_UNDECLARED`.
- **Corridors:** declared load/discharge port sets. An observation on an unmapped lane is excluded and counted.
- **Deduplication:** records for the same vessel, corridor and cargo whose windows overlap within the tolerance are one voyage. Source priority is customs > AIS > satellite, then the latest receipt.
- **Aggregation:** by ISO week of arrival, per corridor and cargo. A cell below the AIS coverage floor reports `insufficient_coverage`, a `null` estimate and the observed quantity. It is never scaled or interpolated.
- **Interval:** a linear sum of source-declared relative errors.
- **Price impact:** always `unavailable` (`SEPARATE_VERSIONED_MODEL_REQUIRED`).
- **Evaluation:** a cell is held out if its port is in the holdout set or its week is on or after the holdout start. A training row that meets either test is `HOLDOUT_LEAKAGE`. Metrics are volume MAE, coverage share and revision magnitude, overall and by corridor.

## GF-M06 credit oracle

- **Scorecard:** a caller-versioned logistic scorecard with up to 30 features. Each feature has a coefficient, a reference value and a required flag. Any `postOutcome` feature is rejected, and so is an applicant feature observed after the decision date.
- **Missing features:** a missing optional feature is imputed at its reference value and labelled as imputed. A missing required feature makes the PD `unavailable` and triggers escalation.
- **Loss components:** PD, LGD and EAD are reported separately, and LGD and EAD are each marked `estimated` or `assumed` with a source id. EL = PD×LGD×EAD, posted half-even in minor units.
- **Reason codes:** the top four positive log-odds contributions, coef×(x−reference), ranked with deterministic ties.
- **Escalation:** a missing required feature, a thin file or a grey-band PD all lead to escalation. Every outcome is `reviewer_decision_required`.
- **Evaluation checks:** the test cohort must use different lenders from training (`LENDER_LEAKAGE`) and originate strictly later (`OUT_OF_TIME`). Loans whose label window has not elapsed are excluded and counted.
- **Label rules:** a default must fall inside the label window. A feature observed at or after the default date is `POST_DEFAULT_FEATURE`. A PD outside [0, 1] is `INVALID_PROBABILITY`.
- **Metrics:** exact step-wise average precision (tied scores form one threshold), Brier score, calibration bins, approval-cutoff simulation, and errors by subgroup and lender.
- **Scope:** no fairness or underwriting-correctness claim. Federated training remains proposed only.

## GF-M08 mortgage hazard

- **Hazard model:** a monthly multinomial-logit competing-risk model (default, prepay). The inputs are loan age, LTV (scheduled balance over the shocked property value, posted per month) and rate incentive. The incentive is the note rate minus (market rate + rate shock in bp), in percentage points. House-price shocks are in percent.
- **Schedule:** the level instalment and monthly interest are posted half-even in minor units, and the final instalment clears the balance.
- **Mass conservation:** period event masses sit on a 1e-40 grid, so S + CIF_d + CIF_p = 1 holds exactly. The expected-balance roll-forward S₀B₀ = S₁B₁ + scheduled + prepaid + defaulted is checked exactly every month.
- **Default flows:** a defaulting loan pays nothing that month. Its loss is `lossSeverity` × the opening balance, with same-month recovery and no lag. A full 360-month projection runs in about 0.06 s.
- **Evaluation checks:** histories must be consecutive months. Any status after default, prepaid or censored is `EVENT_AFTER_TERMINAL`. Training loans must predate the test vintage, use non-test servicers and end before the test period (`SPLIT_LEAKAGE`).
- **Prediction checks:** predictions must cover every declared horizon. A default plus prepay probability above 1 is `DOUBLE_ALLOCATION`. Cumulative incidence that decreases across horizons is `CUMULATIVE_DECREASE`.
- **Metrics:** cause-specific Brier scores and predicted-versus-observed cumulative incidence per horizon, with loans censored before a horizon excluded and counted. The integrated Brier is the unweighted mean over the declared horizons and is complete-case; IPCW is not implemented. Cash-flow MAE uses scenario-matched rows only.
- **Scope:** coefficients are supplied by the caller, not estimated here. There are no cure or modification states, and servicing actions remain reviewer decisions.

## Remaining gates for every issue

- The shared contract and registry adoption (#81), the result-envelope ingestion (#73) and the CI experiment-tier registration (#67) are still to do.
- Licensed or permitted datasets are required for any statistical execution.
- The shared UI is not yet built.
- All six experiments stay `not_run`. Complete-workload proofs are unsupported.

## Follow-up: estimating scorecard and hazard coefficients (#119, #121)

`glm_fit.fit_multinomial` fits a ridge-penalised multinomial logit by Newton's method with step halving. Binary logistic regression is the single-event case.

- **Standardisation:** features are standardised using the training rows only. The ridge penalty applies on that standardised scale and never to the intercepts.
- **Raw-scale outputs:** coefficients and standard errors are mapped back to the raw feature scale. The standard errors come from the inverse penalised information.
- **Fit status:** the result reports whether the fit `converged`, hit the iteration cap (`not_converged`) or `diverged`. A singular information matrix is reported as `separation_or_singular` rather than raised.

### `credit_oracle.fit_scorecard` (GF-M06)

- **Training rows:** the rows pass the same label and leakage checks as `evaluate_scorecard`. A feature observed after the decision date or after a default is rejected, a default outside the label window is rejected, and loans whose label window has not yet elapsed are excluded and counted.
- **Output:** a converged fit returns a `scorecard` that `score_borrower` accepts directly, with each feature's reference value set to its training mean. A fit that does not converge, or whose coefficients fall outside the scorecard's ±100 range, returns `unavailable` with no scorecard.
- **Known answer:** with one binary feature the fit reproduces the closed-form estimates, an intercept of ln(1/3) and a slope of ln 3. The slope's standard error matches √(4/3 + 1).
- **Other tests:** coefficients from a 3000-loan simulated set are recovered within four standard errors. Perfect separation is reported, not fitted, and a ridge penalty makes it converge.

### `mortgage_hazard.fit_hazards` (GF-M08)

- **Observations:** each loan-month whose status is current, default or prepaid is one multinomial observation. Censored months have no observed outcome, so they are excluded and counted. History records must be in consecutive months, and any status after a terminal event is rejected. Every outcome class must appear at least once.
- **Output:** a converged fit returns a `model` that `project_mortgage` accepts directly. Terms not included in the fit are set to zero.
- **Known answer:** on grouped data the fit reproduces the closed-form intercept ln(1/8) and LTV effect ln 4. The fitted model then projects month-1 default and prepay hazards of 2/8 each.
- **Other tests:** coefficients from a simulated 400-loan panel are recovered within four standard errors.

Both fits are in-sample only. Out-of-sample assessment stays with the existing `evaluate_*` helpers, and both experiments remain `not_run`.

## `mortgage-hazard-1.1.0`: dated rate and house-price path (#121)

`gefi_quant.mortgage_dated_path.project_mortgage_path` takes one market rate and one house-price index per projected calendar month. A path that repeats a 1.0.0 scenario returns the 1.0.0 figures exactly. A hazard exponent outside ±1000 is refused as `LINEAR_PREDICTOR_RANGE`; 1.0.0 raises an untyped `decimal.Overflow` when the exponent is large enough. The version is declared, not dispatched. The 1.0.0 final study remains `failed`, and 1.1.0 was not studied.
