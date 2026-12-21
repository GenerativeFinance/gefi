# GF-M01 named-target synthetic vintage replay

The [v2 protocol](protocols/gfm01-named-vintage-replay-v1.json) was committed at
`496ef20b6cebc678ff5279bdbbe8687964ba057c` before scoring. The existing
`macro-nowcast-1.0.0` bridge runs on two fictional geographies, a fresh seed and
2040–2044 synthetic dates. The same chronological eight-quarter training rule,
last released target baseline and nominal 80% bands were used for both splits.
Each series has named parameters. From 2044 Q1, an imposed +0.75 pp shift in
SYN-A and −0.75 pp in SYN-B affects GDP growth only. The shift has no assigned
probability. Inflation and unemployment are controls for target assignment.

## First registered attempts

Both attempts used source `42189c78e4edc3a04767d61d352dd3570e622ba1` and
protocol SHA-256 `2871b3978a49a6ca5bbf1088a143cc3b4b8da600750ed029ef405f8028c03b91`.
The development attempt **failed** the unemployment MAE criterion. The final
attempt **passed** all synthetic criteria. No model, threshold or population
was changed between the two attempts. MAE is in percentage points of each
target's own unit. Coverage is the observed number of first releases inside the
bands and is specific to this synthetic sample.

| Split | Target | Model MAE | Last-release MAE | Inside band |
| --- | --- | ---: | ---: | ---: |
| Development | GDP growth | 0.1790 | 0.7650 | 16/16 |
| Development | Inflation | 0.3090 | 0.4188 | 12/16 |
| Development | Unemployment | 0.2776 | 0.1900 | 16/16 |
| Final | GDP growth | 0.3710 | 0.8119 | 29/32 |
| Final | Inflation | 0.2366 | 0.4919 | 30/32 |
| Final | Unemployment | 0.2194 | 0.3388 | 32/32 |

Across all 144 origins, removing or mutating unpublished rows left forecasts
unchanged. There were zero target publications at or before origin and zero
differences from the independently selected last-target baseline. The six
target-key orders produce the same development forecasts, labels and population
digest. The label checks find eight shifted GDP labels, across two geographies
and four quarters, with zero shifted inflation or unemployment labels.

- [Development receipt](results/gfm01-named-vintage-replay/development-attempt-1.json),
  SHA-256 `369c1bf9bdf5c2378407e237ad162c3a451bde3bb4e92117ce7c4140e581b421`.
- [Final receipt](results/gfm01-named-vintage-replay/final-attempt-1.json),
  SHA-256 `bacf429d6e5776315be5b5d40db845438a3a76a4db88da28c4fe9ca5bf6c2206`.

The v1 protocol, its two retained attempts and the factor walk-forward remain
unchanged. Results across these different synthetic populations should be read
separately. Neither an improvement over v1 nor empirical calibration follows.
Authentic first and revised releases, documented permitted use, and independent
geography-specific verification remain prerequisites for #114.

## Reproduce

Run from `platform/` at the tested revision with Python 3.12.14. Use fresh
output paths. Test discovery is shared with the existing Python evaluation lane.

```sh
export PYTHONPATH=evaluation:services/quant-engine
export PYTHONDONTWRITEBYTECODE=1
python3 -m unittest discover -s evaluation/tests -p 'test_macro_vintage_replay*.py' -v
python3 evaluation/macro_vintage_replay_v2.py --stage development --out /tmp/gfm01-v2-development.json
python3 evaluation/macro_vintage_replay_v2.py --stage final --out /tmp/gfm01-v2-final.json
```
