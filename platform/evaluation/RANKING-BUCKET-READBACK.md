# Point-in-time ranking bucket readback

This separate #179/#180 research evaluator compares exact decimal scores
over an explicit frozen universe. Its declared snapshot and scores must
be available by the decision date, and the common label window begins
strictly after it. Labels are eligible only after the full window ends
and the corresponding result is available by the evaluation cutoff.
A missing grade or return retains the original universe denominator
and withholds the spread. A delisted asset's realized loss belongs in
that original universe if the source can supply it.

Equal scores within a bucket are harmless. If a tie crosses a bucket
boundary, the reader publishes an explicit unavailable state. Security
identifiers cannot assign tied assets to opposite sides of a comparison.
The fixed synthetic controls cover all six assignments of two positive
and two negative returns to four equal scores. A control with two
distinct internally tied buckets yields an 8% gross spread and 7% net
after a supplied 1% round-trip cost. Negative costs fail rather than
inflate the net metric.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_ranking_bucket_readback.py -v
```

Five synthetic checks passed. This identity-independent readback
complements the open 1.0.0 characterization in #1397. It leaves the
two producer versions, studies, ranked output and corporate-action
policies unchanged. The caller must verify universe and outcome source
lineage, and empirical execution needs separately authorized data.
