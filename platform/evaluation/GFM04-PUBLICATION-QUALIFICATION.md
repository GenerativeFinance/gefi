# GF-M04 publication qualification

Issue [#117](https://github.com/GenerativeFinance/gefi/issues/117) · Source bridge `ecb-curve-inputs-1.0.0` · Producer `yield-curve-1.0.0`

## Public source and usable fields

Source: ECB statistics. The candidate is the published euro-area AAA nominal sovereign Svensson zero curve at 1, 2, 5, 10, 20 and 30 years. The source reports continuously compounded percent per annum. The history export supplies series key, observation date, exact rate token, unit and multiplier, replacement/deletion action and UTC validity boundaries. The bridge retains those tokens and timestamps and assigns the scheduled monthly cutoff at 00:00 UTC on the sixth day of the next month. The ECB's general publication schedule can be delayed. Use the archived timestamp for eligibility. [ECB curve methodology and disclaimer](https://www.ecb.europa.eu/stats/financial_markets_and_interest_rates/euro_area_yield_curves/html/index.en.html) · [Series metadata](https://data.ecb.europa.eu/data/datasets/YC/YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_1Y)

The public availability audit uses the ECB's standard-format estimates under the attributed, unmodified statistical-reuse conditions. This scope excludes third-party MTS bond/price quotes and Fitch ratings and supplies no right to ingest those inputs or to use the curves for trade or quotation advice. GeFi project admission and use authorization require separate evidence. [ESCB statistical reuse policy](https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html)

A fresh download of the six-series history query on 2026-12-08 contained **9,920,170 bytes** with SHA-256 `e6cf842704fc439fa1152ac1e54d52aeab37e3d75bd32bf225994921eec4ca6a`. The metadata audit reproduced the existing source receipt byte for byte. All **132 of 132 source cutoffs** from January 2015 through December 2025 had a complete same-date six-tenor curve. There were 16,836 replacement rows, 18 deletion rows and 12 observation/tenor pairs with more than one archive row. The raw download was used only for the availability readback and is outside this change. The 132 dates precede maturity, lookback and split filtering and provide no scored-origin count. [Original audit and retrieval command](GFM04-GFM05-SOURCE-QUALIFICATION.md) · [Byte-matched availability receipt](results/point-in-time-source-qualification/ecb-yc-2015-2025.json)

## Frozen conformance and observed results

Commit `79bee7db` froze the invented population, hand references, scoring rules and limits before execution. The [fixture and protocol](protocols/gfm04-publication-qualification-v1.json) has SHA-256 `3c3eb52320bd34d7faa1cedb1db2ac335538729391dcc58615a2a7238e0ab678`. The generated synthetic CSV has SHA-256 `0115c2b1f536c4bf3737f467def44771e5f6a99a93c0da5be6de2bd150774ee3`. There is no training, holdout, provider or random seed in this deterministic slice.

| Check | Observed |
| --- | --- |
| March late 30-year point | The March 31 point arrived one second after cutoff. The bridge selected the complete March 27 curve. |
| April missing same-date tenors | Two partial dates together supplied six tenors. April stayed unavailable without interpolation or cross-date stitching. |
| May half-open revision | The previous 1-year token expired exactly at cutoff. Its replacement `-0.625000` was selected at that instant and source precision was retained. |
| Negative, zero and positive yields | All 12 selected points matched the independent 80-digit continuous-discount reference within the frozen `5e-19` absolute limit. Maximum serialized discount error was `3.715410827674e-19`. A negative yield gave a discount above one. |
| Exact zero-coupon round trip | At face 100, prices `101.375`, `100` and `96.75` gave discounts `1.01375`, `1` and `0.9675` and repriced exactly as rationals. The existing continuous discount → yield → discount path recovered all three with zero observed error. These are synthetic zero-coupon quote identities. |
| Forward comparison without extrapolation | A 12-month start retained the 20-year comparison and marked the 30-year comparison unavailable. The producer labelled the curves forward-implied comparisons. |

Python 3.12.14, from `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p 'test_gfm04*.py' -v
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_yield_curve.py' -v
python evaluation/gfm04_ecb_vintages.py /path/to/ecb-yc.csv 2015-01 2025-12 > /tmp/gefi-ecb-availability.json
cmp /tmp/gefi-ecb-availability.json evaluation/results/point-in-time-source-qualification/ecb-yc-2015-2025.json
```

The two suites passed **16/16** and **12/12**, including four new tests. The source bridge and the [joint scenario study attempts](results/gfm04-joint-scenarios/) from #729 are unchanged. Those attempts retain their synthetic population and outcomes.

## Remaining gates

- **S01** must admit an immutable project-scoped raw snapshot with the actual archive bytes, exact digest, series and source convention, policy/version, allowed operation and run retrieval evidence. The public readback proves availability and file identity.
- **S06 and S02** must agree on explicit retrospective access for this historical archive, or a prospective design, and bind the exact population and one-time final attempt through the shared [#496](https://github.com/GenerativeFinance/gefi/pull/496) path. Register current-time split boundaries, decision and target publication cutoffs, horizons, maturity/warm-up, calm/stress rules, unchanged and forward-implied common-support baselines, metrics and thresholds before final scoring. Preserve a 30-year forward as unavailable when it would require extrapolation.
- **Empirical GF-M04** stays `not_run`. Market tenor RMSE, factor error, calibrated interval coverage and performance against both baselines remain unmeasured. Shared attempt admission, scheduled empirical execution, authorized model/result retrieval and genuine workspace availability remain closure gates for the issue.

[Source bridge handoff](GFM04-ECB-CURVE-INPUTS.md) · [Existing experiment plan](GFM04-RESEARCH-AND-EXPERIMENT-PLAN.md)
