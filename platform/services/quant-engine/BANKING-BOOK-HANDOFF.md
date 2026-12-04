# GF-M81–M84 banking-book numerical cores (Session 03)

Refs #193, #194, #195, #196. These are pure `quant-engine` functions. Each returns
`experimentStatus:not_run` and `assurance:unsupported_complete_workload`.
`requestedAssurance:proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`.
Money is int64 minor-unit strings. Exact quantities are rational
`{numerator, denominator}`; allowances, RWA and EVE/NII are posted half-even to
minor units. The shared #81 contract, #73 evidence ingestion, #67 tiers and
API/UI are not touched.

## #193 GF-M81 — `ecl.ecl` (`ecl-1.0.0`)

CECL and IFRS 9 are separate policies with disjoint policy and exposure fields.
A crossover input fails with `INPUT_FIELDS`. The per-period loss is
PD×LGD×EAD×DF, where PD is the unconditional marginal default probability and
LGD is the lifetime loss given default in that period. Scenario weights must sum
to exactly 1. The cumulative PD per scenario must be ≤ 1.

- **IFRS 9:** stage 1 is 12-month ECL, meaning lifetime shortfalls from defaults
  in the next 12 months, not 12 months of cash shortfalls. Stages 2 and 3 are
  lifetime. Stage 3 recognises LGD₁×EAD₁. The SICR rule uses the weighted
  lifetime-PD ratio against origination and a DPD backstop; supplied stages are
  also accepted. A credit-impaired exposure must be stage 3. Discounting is at
  the EIR.
- **CECL:** lifetime for every exposure, with no stages. Reasonable-and-supportable
  forecast periods are followed by immediate or straight-line reversion to the
  historical loss rate. Discounting is `eir` or `undiscounted`.
- **Bridge:** opening → new exposures / stage transfers / remeasurement /
  derecognised → closing, with residual 0.

The supplied PD/LGD are not calibrated. Backtests, calibration and forecast
sensitivity on real data are not run.

## #194 GF-M82 — `irrbb.irrbb` (`irrbb-1.0.0`)

The engine uses a periodic grid with an exact zero curve and one-period
forwards. Parallel and per-tenor bps shocks are supported, with an optional floor.
Supported instruments are fixed (bullet or linear), floating (resets to the
forward plus spread) and NMD. Behavioural NMDs run off per the supplied profile
and reprice by beta×shock; contractual NMDs repay in period 1.

EVE is the discounted run-off value and is always reported as a separate measure
from NII. NII is reported over the horizon under the declared `run_off` or
`constant_balance_sheet` treatment. The output also includes the repricing gap
and the behavioural-vs-contractual ΔEVE/ΔNII.

Independent checks: closed-form PVs, par for a zero-spread floater on an
upward-sloping curve, and hand-computed NII for four shocks. Supervisory outlier
tests and behavioural estimation are not included.

## #195 GF-M83 — `deposit_behavior.deposit_behavior` (`deposit-behavior-1.0.0`)

Pricing beta, account retention and balance growth are kept as separate targets.

- **Beta:** OLS beta with intercept on rate changes (exact) and a float standard
  error, plus the cumulative beta.
- **Retention:** Kaplan–Meier with closures as events. Internal migrations are
  censored, with a migration-as-exit sensitivity.
- **Balances:** growth with and without surge-flagged balances. Surge accounts
  stay in every denominator.
- **Cutoff:** observations, exits, snapshots and accounts after the information
  cutoff are excluded and counted. A test shows that adding future data leaves
  all estimates unchanged.

Holdout, forecast error and validation of the surge definition are not run.

## #196 GF-M84 — `basel_rwa.basel_rwa` (`basel-rwa-1.0.0`)

All parameters come from a supplied rule pack. It must be effective on the
reporting date, and its SHA-256 and version are pinned in the output.

- **Standardised approach:** CCFs, comprehensive financial-collateral haircuts
  (He=0) with the FX add-on, guarantee substitution only when beneficial, LTV
  bands for residential mortgages, and a defaulted weight.
- **Foundation IRB:** corporate exposures only, and only with an explicit
  authorisation; otherwise `APPROACH_NOT_AUTHORISED`. It uses float `NormalDist`
  arithmetic. It reproduces the BCBS (2005) explanatory-note corporate risk
  weights: 92.32% at PD 1% and 29.65% at PD 0.1% (LGD 45%, M 2.5).
- **Unresolved classifications:** missing grades or LTVs are excluded from
  totals, and the capital ratios are then `unavailable`. Ineligible collateral is
  a recorded data exception and is not recognised.
- **Capital:** a bridge from CET1 gross to deductions, CET1, T1 and total
  capital. Ratios state their numerator and RWA denominator.
- **References:** completeness of the rule references actually used.

The fixture rule pack is **illustrative**. Its citations are marked unreviewed,
and it is not regulatory advice or a jurisdictional implementation. Comparative
scenarios remain analytical.

## Evidence

- 21 test methods across 4 suites; the full quant-engine suite collects
  283 methods.
- `tests/{ecl,irrbb,deposit-behavior,basel-rwa}-observed.json` hold the actual
  fixture outputs recorded by `record_model_evidence.py`, with source revision
  and runtime.
