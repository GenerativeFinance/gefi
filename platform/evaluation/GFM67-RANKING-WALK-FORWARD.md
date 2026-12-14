# GF-M67 synthetic walk-forward ranking

The [protocol](protocols/gfm67-ranking-walk-forward-v1.json) and panel generator were committed and pushed at `2a11ad7f` before scoring. The development report was committed and pushed at `71253319` before final execution. The study uses the unchanged #406 multifactor engine and walk-forward harness. The original nine-case reference profile, its fixture bytes and receipts remain preserved.

## Method and cutoff

Each independent synthetic population contains 40 eligible names and four sectors. One name has no factor data and is excluded in every window. Another omits quality and the two remaining weights are renormalized. Each window contains a planted same-sector tie and a momentum outlier. The development population uses six nonoverlapping windows in 2027. The final population uses 12 in 2028 with different firms and seed. The preregistered weights change at the midpoint of each stage.

Filings are visible through the rebalance cutoff, with observations older than 55 days excluded. A deliberately late quality revision is invisible at the first rebalance and visible at the next. Every forward-return window starts after its cutoff and ends before the next rebalance. The independent check selects filings from the source tape, computes weights and population z-scores with 50-digit Decimal precision, and compares every source, score, contribution sum and rank. It also compares the producer outputs after removing or changing all future filings.

The primary uses global 10th/90th percentile winsorisation and population z-scores. The momentum-only comparator uses the same ranked population and transforms. The gross spread is the equal-weight top minus bottom decile return. The net spread subtracts 20 bp times the sum of the two replacement fractions, including a full initial build. There are no modeled borrow, financing, exit, impact, or tax costs. Turnover means exclude the initial build. IC is the mean of tie-aware cross-sectional Spearman correlations. Sensitivities change only the declared normalization, with global unclipped and sector-level winsorized results evaluated on every window.

## Observations

| Final approach | Mean rank IC | Mean net decile spread | Mean top / bottom turnover | Mean maximum absolute top sector tilt |
| --- | ---: | ---: | ---: | ---: |
| Global winsorized multifactor | 0.320 | 257.7 bp | 59.1% / 78.8% | 23.6 pp |
| Momentum-only comparator | 0.248 | 140.8 bp | 45.5% / 72.7% | 39.3 pp |
| Global unclipped multifactor | 0.283 | 182.0 bp | 61.4% / 72.7% | 21.7 pp |
| Sector-winsorized multifactor | 0.275 | 224.8 bp | 56.8% / 78.8% | 15.7 pp |

The [development attempt](results/gfm67-ranking-walk-forward/development-attempt-1.json) was **inconclusive**. The paired primary spread difference was +160.2 bp with a 95% interval of [−49.7, +326.9] bp. The [final attempt](results/gfm67-ranking-walk-forward/final-attempt-1.json) **passed**. The paired spread difference was +116.9 bp with a 95% interval of [+20.0, +234.2] bp. All 12 windows were scored. A total of 1,872 final ranks were independently checked across four methods, with zero audit mismatches.

For the primary, mean active top-decile shares were +1.44 pp financials, +7.69 pp industrials, −6.89 pp technology and −2.24 pp utilities. Unclipped and sector-winsorized versions retained 56.25% and 66.67% of the primary's top-decile members, with mean rank correlations of 0.867 and 0.920 respectively. The synthetic return generator rewards its own latent factors. These results describe the registered scenario and depend on its universe, score transform and cost convention.

## Replay and evidence

Run from the repository root in a checkout with the registration commit available. Use fresh output paths.

```sh
out=$(mktemp -d)
for stage in development final; do
  python3 platform/evaluation/gfm67_ranking_walk_forward.py "$stage" "$out/$stage.json"
  diff <(jq -S 'del(.sourceRevision)' "$out/$stage.json") \
    <(jq -S 'del(.sourceRevision)' "platform/evaluation/results/gfm67-ranking-walk-forward/$stage-attempt-1.json")
done
```

Both reports include source, protocol, dataset and per-window rank/source digests. The protocol SHA-256 is `fca2fefb8b40be9322c6d504d9e81e8bcf8b71c6fd4a96b2a0684898e210920a`. The development and final report SHA-256 values are `c99bfb1a6b9a235656e8a5b6570f465f96d1298a7a700bd7620db79d9b6d4c21` and `68b17292d67744e253ac95bdf869a3ee26c4c27625c062a9c42dfa018a55a0a5`.

Empirical validation requires an approved equity panel with original and revised fundamentals and authenticated release timestamps, effective-dated identifiers, membership and sectors including delistings, corporate-action-adjusted forward total returns that include delisting returns, and dated spread, commission and borrow observations for the same security/window keys. Authorized runtime and durable evidence admission remain separate gates.
