# Session 02 transaction model reference admission (GF-M19 to GF-M24)

Issues #132–#137. This adds a bounded **admission slice** on top of Session 03's merged producers. The Session 03 numerical claims, producers, queue replay profiles (`published-2026-12-02`, `extended-2026-12-03`), fixtures and frozen receipts are unchanged and remain Session 03's.

## What exists now

| Study (`tests/reference_studies/`) | Model | Producer | Cases | Checks | Archive |
|---|---|---|---|---|---|
| `liquidation-2026-12-04` | GF-M19 | `liquidation.liquidation` | 10 | 47 | exact |
| `real-options-2026-12-04` | GF-M20 | `real_options.real_options` | 10 | 37 | tolerance (binary64 lattice) |
| `merger-2026-12-04` | GF-M21 | `merger.merger` | 9 | 45 | exact |
| `accretion-dilution-2026-12-04` | GF-M22 | `accretion_dilution.accretion_dilution` | 8 | 33 | exact |
| `lbo-2026-12-04` | GF-M23 | `lbo.lbo` | 7 | 34 | exact; IRR by tolerance |
| `mbo-2026-12-04` | GF-M24 | `mbo.mbo` | 9 | 27 | exact |

- **Inputs.** `tests/build_s02_transaction_studies.py` writes the inputs. It reuses Session 03 fixture **inputs only**, never their expected values or recorded outputs, and adds declared variants.
- **Expected values.** Every expectation is a hand derivation stated in the case's `reference` text, or, for GF-M20 lattice values and GF-M23 IRRs, an independent 50-digit mpmath computation. `tests/s02_crr_mpmath_reference.py` is a textbook CRR recursion written separately from the producer; run it with mpmath 1.3.0 and `python -I`.
- **Variants.**
  - Liquidation: equal-rank largest remainder, interim versus terminal funding gaps, half-even recoveries, retained surplus.
  - Merger and accretion/dilution: a 184/365 stub-period close, retained excess financing, funding-gap and bargain-purchase blocks, zero and negative EPS baselines.
  - LBO and MBO: a 181-day early exit, exit costs exceeding exit value, and mixed management cash plus rollover.
  - Real options: one-step and 64/32-step CRR lattices, and the no-arbitrage grid rejection.
- **Derivation fixes before recording.** Two of my first-draft derivations disagreed with the producer, and both were my arithmetic errors:
  - The cash-deal OCF−NI bridge is 20 + 20 + 10 = 50. The draft counted only the amortization add-back.
  - The negative-baseline pro forma NI is −29.3. The draft had a sign error.
  - Both corrected derivations are written out in the inputs. No producer behaviour was changed to match a reference.
- **Recording.** Each study was recorded with `tests/record_reference_study.py` at source `71b4c31`. Each profile has a two-method replay test, `tests/test_s02_<model>_reference_study.py`.
- **Evaluation.** `platform/evaluation/s02_model_references.py` evaluates each case at its own cutoff: valuation date, closing date or LBO entry date.
- **CI admission.** `platform/ci/financial-owner-reference-plans.json` now has 20 profiles. Each new plan binds the model id, algorithm version, digests, population, per-check units and exact rejection outcomes.
  - GF-M19, GF-M20 and GF-M21 bind root money units.
  - GF-M22 binds `/transaction` to the result root; the admission now permits that existing `NumericalContextPath`.
  - GF-M23 and GF-M24 bind model identity only, because their money context sits inside a nested debt schedule.

## Not established

- **No integration.** No new producer behaviour, shared schema, API, UI or proof.
- **Experiments still `not_run`.** No historical deal data, preregistered split or thresholds, and no executed GF-M19 to GF-M24 experiment.
- **Outputs are not decisions.** No legal priority adjudication, valuation calibration or investment-utility claim.
- **Remaining gates.** Those listed in the Session 03 handoffs (`LIQUIDATION`, `REAL-OPTIONS`, `MERGER*`, `ACCRETION*`, `LBO`, `MBO`) are untouched by this slice.
