# GF-M68 registered point-in-time replay

Refs #180. **Authored synthetic fixtures, paper spread diagnostics only.**
No measured market, live-trading or forecasting-utility result is claimed.

## Registration and preserved evidence

The [protocol](../../protocols/gfm68-point-in-time-replay-v1.json) and the complete
[fixture population/independent decisions](inputs.json) were committed together
at `74927646`, before either arm was scored. Base main was
`1d4b76c59b4241df1cd1d60994b0a3b76cd323c1`. No thresholds, fixture records, labels,
expected decisions or baselines changed after registration.

| Attempt | Arm and source revision | Registered outcome |
| --- | --- | --- |
| [1](final-attempt-1.json) | Date-only preparation, `14f8bd426099612edf0725291d6b5bcae08aacd0` | **Failed**, eight of 15 criteria failed |
| [2](final-attempt-2.json) | Availability-guarded preparation, `7c19980fe710c756188915eda40934be7287cea1` | **Passed**, all 15 criteria passed |

Both original `momentum-screener-1.0.0` and
`momentum-walk-forward-1.0.0` are unchanged. #406's admitted
`momentum-screener-2026-12-04` five-case/24-check study, its original receipt,
`experimentStatus:not_run`, and source/digest admission bindings are unchanged.
The new study has its own outcome; it does not relabel that old evidence.
[Manifest](manifest.json) retains exact artifact hashes, source revisions and
commands. Earlier failed outcomes are never overwritten.

## Frozen population and point-in-time rules

- Fourteen fictional securities, six monthly origins, 1 July–1 December 2026.
  July/August are plumbing; September–December are the four descriptive holdout
  origins. No training or model/threshold selection takes place. The same names
  recur; these are not independent market, asset or regime samples.
- 316 timestamped records: 14 listings, 256 closes/revisions, 15 earnings records,
  17 expectation snapshots/revisions, one split notice, one delisting notice,
  and 12 index closes. There are also 84 explicitly separate forward labels
  with adjusted entry/exit prices. All dates are synthetic logical clocks.
- Origin cutoff: 16:00 UTC. Both publication and actual availability must be at
  or before cutoff. Missing/malformed chronology is refused. Latest **available**
  price revision is selected per security/date; later revisions stay unavailable.
- Price lookback: 60 calendar days, skip 10, zero price-date tolerance. The last
  boundary is inclusive; the registered end+1 close of 777 is inside the skipped
  interval and cannot change momentum. Only split adjustment is supported.
- Earnings additionally retain the original one-day announcement lag. A source
  does not become visible merely because its stated announcement date is old.
- Consensus must have a snapshot calendar date strictly before the announcement
  date **and** publication/availability strictly before its announcement timestamp.
  This conservative day profile excludes same-day consensus, even if intraday
  publication preceded the announcement. A backdated revision published later
  cannot become a pre-announcement expectation.
- The split notice is available 10 August and effective 15 August. The delisting
  notice arrives 29 September, effective 5 October: DELIST is still ranked on
  1 October, its -0.8 terminal outcome is retained, and it is excluded in November.
- NEW is excluded for insufficient history in July/August, and admitted in
  September. DELAY's 25 June announcement is unavailable until 3 July; its
  28 August announcement is unavailable until 3 September. Explicit expected
  source/eligibility decisions were authored without producer/ranking execution.

## Reproduced timing defect and bounded correction

The first arm intentionally prepares the ordinary existing date-only input
without actual publication/availability controls. It selects A's backdated
19 June consensus of 99, published on 2 September, instead of the original
consensus of 1. Actual EPS is 4: observed standardised surprise **-95** instead
of **3**. It also exposes DELAY too soon and uses delayed close revisions.
The old producer never claimed to authenticate or enforce timestamps it cannot
receive; the reproduced defect is in this date-only caller preparation.

Attempt 1 retains: two eligibility-set mismatches, 35 source/decision
mismatches, six forbidden consensus selections, maximum signal error 98,
18 ranking mismatches, six future-canary changes, turnover error 1 and net-spread
error 0.81. These are not erased by the recovery.

The new `momentum-pit-availability-1.0.0` preparation adapter accepts the fixed
record collections and cutoff, selects available revisions, enforces chronology
and conservative pre-announcement consensus rules, then emits the **existing**
screener config plus explicit source decisions. It never receives expected
decisions or forward labels. It bounds input to 4,096 records, rejects duplicate
record IDs and substituted source IDs, and does not mutate inputs.

The guarded arm has zero eligibility/source/ranking/canary mismatches, zero
forbidden consensus selections, exact registered signal/split values, and
maximum net-spread reconciliation error 1.11e-16 (threshold 1e-12). It passes
all 15 registered mechanics/resource criteria. The guard is research input
preparation; asserted timestamps and IDs are **not authenticated provenance**,
data permission or production acceptance.

## Baseline comparison and adverse outcomes

The unchanged price-only, surprise-only and equal-percentile combined methods
are evaluated on the **same registered both-signal cohort** per origin. Native
coverage and rankings are also retained. Held-out cohort sizes are 14,14,13,13;
future delisting/survival and realised returns never select the cohort.

Held-out mean rank agreement (tie-aware Spearman, four origins): combined/price
**0.701418**, combined/surprise **0.740508**, price/surprise **0.086897**.
This measures rank agreement, not return predictability.

| Method | Mean top turnover after initial build | Mean bottom turnover after initial build | Rebound gross spread | Rebound net spread | Holdout paper-index max drawdown |
| --- | ---: | ---: | ---: | ---: | ---: |
| Price only | 0.833333 | 1.000000 | -0.725 | **-0.729** | 0.848168 |
| Surprise only | 0.000000 | 0.333333 | -0.125 | **-0.127** | 0.153190 |
| Combined | 0.833333 | 0.666667 | -0.575 | **-0.576** | 0.613951 |

Turnover is fraction of bucket **names newly entering**, not weight/traded-dollar
turnover. First origin of each partition is a full build and is excluded from
the displayed mean; every origin's top/bottom turnover is in the receipt.
Ten unequal small buckets have one or two members; the bottom bucket is one
name. This concentration is material, not a broad decile estimate.

The 1 November rebound labels make former losers jump and winners fall. Net
spread is top mean return minus bottom mean return, less
`0.002 * (topTurnover + bottomTurnover)`. It represents long one unit and short
one unit of notional, **not a capital-, margin- or borrow-validated portfolio
return**. The table's losses are 0.729 / 0.127 / 0.576 spread units, not evidence
of measured strategy P&L. The paper index compounds `1+netSpread`; its drawdown
is only that declared diagnostic. No financing, borrow, execution or liquidity
feasibility is established.

Holdout mean net spreads are price **-0.29125**, surprise **0.16475**, combined
**-0.167**. The positive surprise mean is dominated by the authored October
delisting label: the bottom bucket shorts DELIST and receives the hypothetical
terminal decline, producing gross/net spread +0.82. It assumes a short can be
held to that supplied terminal valuation, which is not demonstrated in markets.
It must not be marketed as measured alpha. Holdout mean return-rank IC is
price **-0.320798**, surprise **-0.190374**, combined **-0.308578**; all three
are negative. Per-origin decile outcomes, concentrations, ICs, cost deductions,
turnover and rebound losses are retained, including the unfavorable cases.
Existing walk-forward t-statistics are unvalidated diagnostics, not significance
claims for four dependent, authored origins.

## Replay, resources and remaining acceptance

From a **clean committed repository root**, CPython 3.12, standard library only:

```sh
python platform/evaluation/gfm68_point_in_time_experiment.py --replay platform/evaluation/results/gfm68-point-in-time-replay/final-attempt-1.json
python platform/evaluation/gfm68_point_in_time_experiment.py --replay platform/evaluation/results/gfm68-point-in-time-replay/final-attempt-2.json
```

Replays check the frozen population/reference identities and compare all signal,
source-decision and evaluation outputs at registered absolute tolerance 1e-10.
Resource observations are not required to be numerically identical. A replay
matching the failed arm confirms its archived failure; it is not a pass of its
scientific criteria. A new `--arm` run appends an attempt and preserves history;
it is not a fresh independent holdout confirmation.

Attempt 1 used 0.114905 seconds and 29,147,136 observed peak RSS bytes; attempt 2
used 0.0820342 seconds and 29,523,968 bytes, CPython 3.12.14/macOS 26.5.2 arm64.
Parent timeout: 60 seconds. RSS is observed, not enforced; compute monetary cost
is unavailable. These tiny fixtures provide no production load/capacity result.

At source `7f19f322`, **27 focused tests passed, zero skipped or failed**:
16 new timing/archive tests, six existing GF-M68 methods, and five shared
registered-study discovery tests. The unchanged original five-case/24-check
receipt matched complete observations without a version revision. Both new
attempts replayed identically at the registered tolerance. [Exact commands,
outputs and counts](checks.json).

Portable checks from repository root (locked platform Node dependencies required
for registered-study discovery):

```sh
python -m unittest discover -s platform/evaluation/tests -p test_gfm68_point_in_time_experiment.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/services/quant-engine/tests -p 'test_m68*.py' -v
cd platform
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../ci/tests/registered-studies.test.mts
```

Existing `platform/ci/run.py` collects the new tests in `python-evaluation-tests`
and the unchanged original tests in `python-relative-value-model-tests`.
The existing registered-study discovery verifies both embedded #73 projections
and reports the latest outcome as passed **with admission:not_admitted**. No
shared CI, schema, API or UI change is made.

**#180 remains open.** This slice provides registered synthetic timing recovery,
independent decisions, baselines and retained failed/passed observations. It does
not establish licensed point-in-time market data, production source authenticity,
dividend/full corporate-action handling, investable returns, independent post-fix
validation, ordinary authorized run/artifact admission, shared UI availability
or scheduled/release promotion. Shared model/workflow acceptance remains with
its owners; no live execution or unrelated subsystem work occurred.
