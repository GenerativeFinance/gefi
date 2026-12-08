# GF-M57 nested synthetic selection study

Refs #169. Current-main base `4eef94f2f79d2043a1b704da1e80c63d312aff3f`.
#705 is merged at `94534b7d`; its reviewed head was
`0d2bfe942791d06a90eb849ed3b860102d37cbc1`. The accepted causal ledger
(`stat-arb-causal-1.0.0`, SHA-256
`9418e10416921aaa12977bf314b627c9cc2ee2735f3f1a556fb9ece5b057e397`),
legacy producer, declarations, failed/passed historical receipts, schemas,
API/UI and CI are unchanged. The active #779 blueprint was read at
`b8c30b4245a2ec7fcfee7fb6f008e1425a3d6efb`; this bounded study implements its
nested-selection/search-accounting and adversarial-universe recommendations,
not the entire research roadmap.

## Registration and attempt history

The original `GF-M57-SYN-SELECT1` protocol is preserved byte-for-byte as
`platform/evaluation/results/stat-arb-selection-synthetic-v1/registered-protocol.json`
(original registration path: `evaluation/protocols/stat-arb-selection-synthetic-v1.json`).
Protocol, generator, scoring methods and tests were committed
and pushed as `9d5e5f7e` before registered-panel generation or scoring. Five
independent seeds (16901–16905), 244 closes, 16 disjoint pairs / 32 names per
panel: six stationary, six unrelated, two structural breaks at bar160, two
delistings at180. Unit tests use separate seed17099. Prices, borrow availability
and settlement assumptions are invented, public synthetic inputs.

Attempt001 stopped after two completed folds when its auditor incorrectly
changed a settlement already observed inside training. The failure, traceback,
protocol/source identity and completed observations remain under `attempt-001`.
`50da128fd7bd11a0e13a09c104bfda786e8f71de` committed/published an audit-only fix
and regression before attempt002. Population, protocol bytes, strategy,
selection, thresholds and costs were unchanged. The first two complete fold
records match exactly across attempts. This was an audit-correction replay,
not tuning to improve a financial outcome. See `AUDIT-CORRECTION.md` and
`prior-fold-reconciliation.json` in the result directory.

Attempt002 ran on `50da128f`, CPython3.11.16/macOS arm64, in **5.43 seconds**
(registered bound180s). Its mechanical gates passed. **Full GF-M57 remains
`not_run`; admission is `not_admitted`.** No market performance was measured.

## Selection, timing and inference scope

Outer training ends100/148/196; test ranges are [102,146), [150,194), [198,242).
Each outer training prefix contains a 32-bar inner validation range and a
two-bar embargo between the inner fit and validation. Both pair eligibility
and all fit/scaling parameters are frozen at their respective formation ends.
Each of six methods chooses a threshold from0/.75/1.5 on inner net PnL only;
outer refitting uses the completed outer training range. Ties choose the smaller
threshold. No held-out result selects a method, threshold or family definition.
Two bars separate outer training and test. The unchanged ledger additionally
delays every fill by one bar and ends each fold flat.

Screening methods: all pairs; top-four training return correlations; raw-alpha;
Bonferroni; BH; BY. Pair hedge fits use log prices and an intercept. A residual
unit-root t diagnostic (no lag augmentation) is compared with999 Gaussian
random-walk pairs, each with a refitted hedge. Discrete p=(extreme+1)/1000 is
never zero. Null draws, eligible/failed screens and all270 threshold trials are
retained. This is a synthetic Gaussian-null diagnostic, not a generally
calibrated Engle–Granger/Johansen test. The correlation baseline is explicitly
not a cointegration test.

Each control family is ALL eligible pairs at one formation (16, falling to14
after observed delistings), not a correction over the whole study's470 repeated
hypotheses. The six methods are compared descriptively; no winning-method
significance test is claimed. BH independence/positive-dependence assumptions
are not established. BY's arbitrary-dependence protection and Bonferroni still
require valid marginal p-values; this experiment does not establish market FDR
control. Method references: [SciPy multiple-testing documentation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.false_discovery_control.html)
and [Monte Carlo test documentation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.monte_carlo_test.html).
No SciPy dependency was added; the study uses Python stdlib and accepted helpers.

Selected pairs admit BOTH names to the existing cross-sectional residual-reversal
ledger. This is **not** pair-hedge execution. The pair fit is a screening/stability
diagnostic; the ledger's market-factor fits and target-weight policy remain the
accepted ones. Dollar neutrality does not establish factor neutrality. Complete
per-bar weights, exposure drift, PnL, turnover, costs and refusal states are
retained. Fees are5bps per turnover, short borrow.5bps/bar, long funding.2bps/bar;
fee sensitivity uses0/10bps with frozen fits, thresholds and identical fills.
No partial-fill, market-impact, capacity or live-order capability is asserted.

## Observed synthetic results

Numbers below are basis points of fixed initial gross capital: sum of three
flat-ended outer folds per panel, then mean of five panels. They are additive
PnL, not compounded returns or investment performance. False selections are
known unrelated-pair labels; breaking relationships and delistings are separate
stress outcomes, not automatically statistical false discoveries. Counts are
pair-fold screen admissions, not independent trials or actual trades.

| Screen | Selected / unrelated false selections | Mean family FDP | Gross bp | Net bp at5bps | Net bp at10bps |
| --- | --- | --- | --- | --- | --- |
| All, nested threshold | 230 / 90 | .39286 | 826.04 | 61.62 | -661.84 |
| Correlation top4 | 60 / 60 | 1.00000 | 180.27 | -259.08 | -674.42 |
| Raw alpha | 147 / 14 | .09420 | 1360.09 | 615.68 | -89.25 |
| Bonferroni | 127 / 0 | .00000 | 1580.14 | 820.18 | 97.38 |
| BH | 141 / 9 | .06322 | 1458.90 | 705.58 | -8.26 |
| BY | 133 / 1 | .00606 | 1657.04 | 879.42 | 140.80 |
| All, fixed.75 threshold | 230 / 90 | .39286 | 942.68 | 151.07 | -597.00 |
| No position | 0 / 0 | n/a | 0 | 0 | 0 |

For example Bonferroni's1580.14 gross minus722.80 transaction,26.55 borrow and
10.62 funding bp gives820.18 net (unrounded data reconcile within1e-10).
Bonferroni panel net values range385.02–993.35bp; correlation ranges
-808.30 to-32.48bp. These are five authored-panel observations, not confidence
intervals. No outcome was used to revise the protocol.

Held-out frozen-hedge diagnostics across ALL eligible pair-folds:

| Generator class | Pair-folds | Mean held-out AR1 | Held-out/train spread std | Training3sigma exceedance |
| --- | --- | --- | --- | --- |
| Stable | 90 | .4740 | .9925 | .0359 |
| Unrelated | 90 | .8823 | .8124 | .1634 |
| Break, before event | 10 | .4950 | .9873 | .0955 |
| Break-exposed | 20 | .9546 | 2.4699 | .6455 |
| Delisting class | 20 | .4263 | .9174 | .0489 |

Ten delisting windows are explicitly truncated (30 observed closes of44),
not filled with zeros or scored as complete. When a delisting is known inside
the third training prefix its pair is excluded with a recorded reason; future
delistings never remove a pair from an earlier training universe. Held
delistings settle at the declared-.45 return. Stress-case eligibility, actual
settlements and borrow refusals remain distinct. Break diagnostics reveal
substantial instability despite favorable average PnL on some synthetic arms.

## Independent checks and execution

Five panels /15 outer folds;470 unique formation hypotheses,270 inner threshold
trials,105 base ledgers and210 fixed-fill cost-sensitivity replays. Independent
50-digit Decimal closed-form hedge fits, candidate recounts and rational
multiple-testing membership checks: **1120 passed**. Future-only perturbations
change prices, lifecycle and borrow information from the outer cutoff onward:
zero training/selection mismatches. Truth labels cannot affect selection.
Fraction-based price-return reconciliation independently checks gross PnL,
delisting settlement, carried exposures, turnover, net/gross weights, financing,
cost sensitivity and timing with absolute tolerance1e-10.

These execution counts describe completed attempt002 only. Attempt001 retains
two completed outer folds and stops during the third audit; it is not another
independent set of research hypotheses. Audit perturbation/replay calls and
development tests also repeat the fixed family and are not counted as additional
independent discoveries. No pooled significance or effective-trial-count
adjustment is inferred from these execution counts.

Normal entry point, from repository root (actual interpreter was
`/private/tmp/s03-phaseb-python/bin/python`):

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  python -m unittest test_stat_arb_causal test_stat_arb_causal_declaration test_stat_arb_selection_study -v
python platform/evaluation/stat_arb_selection_study.py /tmp/gefi169-new-attempt
python platform/evaluation/results/stat-arb-selection-synthetic-v1/summarize.py
```

The recorder requires a clean committed checkout, verifies the accepted ledger's
entire local import closure, refuses overwrite and appends a fresh directory.
Use the retained report for adoption; a reproduction is an identified replay,
not a new tuned attempt. Test discovery never scores the registered study seeds.
All nine new, ten existing causal and four existing declaration tests passed:
**23/23, zero skips**. The unchanged canonical `run_python_suite` separately
collected9/10/4, all passed. No CI configuration was changed.

The first hosted financial job failed BEFORE financial computation, at shared
study discovery: `study_protocol_invalid:stat-arb-selection-synthetic-v1.json:experimentId`
([job147099103221](https://github.com/GenerativeFinance/gefi/actions/runs/47953986983/job/147099103221)).
The preregistration used `id`; discovery requires `experimentId` or a supported
catalogue filename. The correction preserves original protocol/attempt bytes
and adds a distinct metadata projection in
`protocols/stat-arb-selection-synthetic-v1-study-v1.json`, plus `attempt-1.json`
and `attempt-2.json` links in the existing result directory. These expose failed
and passed MECHANICAL attempts as `GF-M57-SYN-SELECT1`, both still unadmitted;
they never upgrade the full GF-M57 experiment. The projection is explicitly
post-execution metadata, bound to the original pre-scoring commit and byte hash.
One additional Python test verifies both original report/protocol identities and
statuses: corrected focused suite **24/24**. Shared discovery/checks and all
strategy, thresholds and numerical observations remain unchanged.
The unchanged shared-discovery Node suite passed **5/5**. Direct readback lists
both `failed` and `passed` attempts with `protocolBinding: bound` and
`admission: not_admitted`. The corrected canonical Python collection is10 new
evaluation +10 existing causal +4 existing declaration methods, all passed.

The legacy stat-arb suite was also run:6 passed /1 exact-archive failure on this
macOS runtime (`changed complete observations`). An exported clean main4eef94f2
reproduces the same6/1 result. Producer, ledger, test, reference helper and
archived-reference bytes match base exactly. Both logs remain; no tolerance,
expected value, replay policy or historical receipt was changed. This existing
host portability boundary is separate from the23 passing focused methods.

Full protocol, source/environment identity, attempt history, panels, null draws,
every successful/unsuccessful candidate, per-seed metrics, full ledgers, logs,
summary reproduction and byte checksums live under
`platform/evaluation/results/stat-arb-selection-synthetic-v1/`.

## Remaining acceptance gates

#169 stays open. This fulfills a bounded synthetic nested-selection and audit
slice. It does not satisfy the permitted-market-data experiment, source-timed
universe/corporate-action/borrow history, calibrated statistical diagnostics,
dependence-aware out-of-sample performance assessment, or realistic execution
and capacity requirements. Five synthetic panels do not validate market false
discovery rates, crowding, profitability or robustness across actual regimes.

S01 still needs the exact accepted declaration admitted/activated under current
project rights, dataset and source identity, durable attempts and authorized
receipt/readback through existing infrastructure. S02 owns admission of any
registered result into the shared envelope and the appropriate statistical
tier; these local reports are not a competing registry or durable admission.
Shared UI availability/recovery and evidence presentation remain with its owner.
No permitted historical dataset, reviewed execution calibration or observed
crowding source was supplied. No FZKML, exchange connectivity or live execution
was implemented or used.
