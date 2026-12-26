# Synthetic credit loss concentration

The [protocol](protocols/credit-concentration-v1.json) was committed at
`04c51f9d99bffe8b5f49735e99809992aee2891b` before writing or running the
study. Ten invented borrowers have 2% marginal default probability and 60%
severity. Each portfolio has USD 100.00 of exposure. The largest borrower is
10% of the equal portfolio and 55% of the concentrated portfolio. Each case
uses independent defaults, a 25% shared-default mixture, or a fully shared
default. These assumptions preserve the marginal 1.2% analytical expected
loss across all six cases.

The exact reference enumerates all independent default masks and adds the
common-shock atoms. The sample quantile uses the first loss reaching 99%
cumulative mass. Expected shortfall averages the upper 1% of mass, including
only the needed fraction of an atom. These are losses as percentages of total
exposure. They carry no cash timing, liquidity need or actual risk inference.

| Portfolio and dependence | Exact / sample loss mean | Exact / sample 99% quantile | Exact / sample 99% expected shortfall |
| --- | ---: | ---: | ---: |
| Equal, independent | 1.2000% / 1.1884% | 12% / 12% | 12.5371% / 12.6120% |
| Equal, 25% shared | 1.2000% / 1.2076% | 12% / 12% | 36.4028% / 36.7620% |
| Equal, fully shared | 1.2000% / 1.2000% | 60% / 60% | 60% / 60% |
| Concentrated, independent | 1.2000% / 1.2055% | 33% / 33% | 34.0800% / 34.0290% |
| Concentrated, 25% shared | 1.2000% / 1.2020% | 33% / 33% | 47.3100% / 46.9890% |
| Concentrated, fully shared | 1.2000% / 1.1916% | 60% / 60% | 60% / 60% |

All six cases passed the registered tolerances at source
`9d2e49c6b369b587113b1b4e0bea11f9c9428c40` on Python 3.12.14.
The [retained attempt](results/credit-concentration/attempt-1.json) includes
all 600,000 paths as exact frequency histograms, plus the per-case seeds,
acceptance decisions, runtime and pins. The receipt SHA-256 is
`9401d67e09eebff284323bbd5aed7d7b920ee1e29b32d3c9c8377b69cbd9bd76`.
It was `8d7fb67a6e4048c35f0c724f47d71ec836085f980a22222141a42f1fd425c07b` until
commit `a3f33d158` added the experiment id to the protocol and updated the
protocol digest named in the attempt. No case figure changed.

From `platform/`:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation \
  python3 -m unittest discover -s evaluation/tests -p test_credit_concentration_study.py -v
PYTHONDONTWRITEBYTECODE=1 python3 evaluation/credit_concentration_study.py --out /tmp/gefi-credit-concentration.json
```

Use a new output path and preserve the preregistration commit with the source.
The analytical checks assess the study harness. Permitted mature outcomes,
empirical PD and dependence calibration, independent review and workflow
admission are still required for institutional use.
