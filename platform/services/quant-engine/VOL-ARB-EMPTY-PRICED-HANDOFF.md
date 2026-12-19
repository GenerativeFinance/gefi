# GF-M64 vol_arb 1.0.0: empty priced roles and the refusal mismatch (Refs #176, #175)

S15-T13, 14 December 2026, base `7ea8ec55`. Test-only. No pinned file changes: `gefi_quant/vol_arb.py`,
`declarations/vol-arb-black76-residual-1.0.0{,-example}.json`, `evaluation/gfm_protocols/GF-M64.json`,
`evaluation/gfm_measures/gf_m64.py` and the frozen `vol-arb-2026-12-04` study are untouched. GF-M64 v1 still
reports `failed` with `controlled-refusal-mismatch-count = 1`.

## What this slice proves

`tests/test_m64_vol_arb_empty_priced.py` (required group `python-relative-value-model-tests`) uses the reference
`base()` plus an ATM put `p100` (calibration `c90`, `c110`; holdout `c100`, `p100`). It swaps bid and ask on
these rows and records what 1.0.0 returns:

| Rows with bid/ask swapped | Calibration priced | Holdout priced | RMSE `None` | `CROSSED_QUOTE` rows |
|---|---:|---:|---|---|
| none | 2 | 2 | none | none |
| c90, c110 | 0 | 2 | calibration | c90, c110 |
| c100, p100 | 2 | 0 | holdout | c100, p100 |
| all four | 0 | 0 | both | all four |

Every run returns `computationStatus: computed_provisional`, and `surface.calibrationQuoteCount` is 2 because it
counts declared ids, not priced rows. Excluded rows have no `modelPrice` or `greeks`, and the input is not mutated.
This is recorded as measured. It is not endorsed and it is not the successor behaviour.

`evaluation/tests/test_gf_m64.py` (required group `python-evaluation-tests`) now rebuilds the 11 registered
refusal inputs with the measure's own `refusal()` helper and runs the real producer. Only `crossed-quote`
mismatches: it is computed, with `c90` excluded as `CROSSED_QUOTE`. The other ten return their registered codes.
A second test patches the runner in memory so that it refuses the crossed quote and computes
`forward-shift-minus-one` instead. The registered count stays 1 and the protocol outcome is unchanged, but the
per-ID set becomes `{forward-shift-minus-one}`. The registered metric alone cannot tell the two cases apart. The
per-ID assertion can.

## Still open (decision owners)

| Item | Options | Decision owner |
|---|---|---|
| Behaviour when no row (or no row of a role) is priced (#176 Part B) | (a) refuse the whole request with `CROSSED_QUOTE`; (b) return partial output with usable-row counts per role and a status other than `computed_provisional` when nothing is priced. Either one needs a successor producer version under a GF-M64 v2 protocol. It could land in 1.1.0 (#1187) or a later version. v1 and its failed outcome stay. | Repository owner / GF-M64 model owner (#176) |
| #1187 example comparison (one-ULP put `deltaForward`) | Option 1: exact comparison only in the pinned lane. Option 2: reviewed tolerance per field, plus a case outside tolerance. The branch has option-2-like `rel_tol 1e-12` (`d34efba5`), but no choice is recorded. #1187 calls 1.0.0, so it inherits the empty-priced case above and has no test for it. | #1187 author (Session 04) and model owner. This slice does not commit to #1187. |
| First differing float path across runner images and Python builds (the #1187 ULP, and the GF-M63 legacy strict-archive differences of 1e-14 to 7e-11) | Needs controlled hosted runs on the declared runtimes. | S02 / #970 / #971 G08. This session may not dispatch or rerun workflows. |
| Name the mismatching refusal id in the CI summary | Needs a successor measure, because the 1.0.0 declaration pins `gf_m64.py` by digest. | S02 (#967) and model owner |
| #175/#176 integrated acceptance | Permitted futures and option data (#85, S07), authorized runs and snapshots (#82, S06/S04), catalogue schemas (S09), shared UI and evidence links (S11/S12/S13), and a preregistered market study once data rights exist. | As listed. Empirical GF-M63/GF-M64 status stays `not_run`. |

#790 (synthetic SVI holdout study, Session 04) is separate and is not touched here.

## Restart

```
cd platform
PYTHONPATH=services/quant-engine:services/quant-engine/tests:evaluation python3 -m unittest services/quant-engine/tests/test_m64_vol_arb_empty_priced.py
cd evaluation/tests && PYTHONPATH=..:../../services/quant-engine python3 -m unittest test_gf_m64
cd ../.. && python3 ci/run.py python && python3 ci/run.py financial
```
