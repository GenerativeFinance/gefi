# GF-M64 synthetic calibration and held-out strikes

Refs #176. **Synthetic, paper-only research; no market or live-execution result.**

The registered study passed its 14 prespecified numerical thresholds. This is a
bounded experiment, not completion of the product issue. One fit reached its
iteration cap, and deliberately dislocated quotes have observed convexity
violations. Those findings remain in the original receipt.

## Registration, implementation and replay

- Base: `55c9b16504ff501d138fbdad34192d188dcd3c36`.
- Initial protocol commit: `7858ae43`; archive-name correction: `be6ba5b2`;
  existing decimal-input precision correction: `80ce495d`. All precede input
  generation and every fit/holdout score. No scientific threshold changed.
- Final protocol: [registered JSON](../../protocols/gfm64-svi-synthetic-holdout-v1.json),
  commit `80ce495d9a5ff2f9475c8dce57e8c6515be7e7fa`.
- Runner and frozen inputs committed before scoring at
  `e6fa6a6be159f5b47e4d86492a7d580eb87c1899`.
- Reuse: merged #406 raw-SVI/reference study, merged #715
  `black76-forward-greeks-1.0.0` (no Greeks implementation changed),
  `quote-iv-black76-1.0.0`. #761 research reviewed at
  `211f5ab72583a85f039b266eced19c746a7c2fc1`, without duplicating its patch.
- [Inputs](inputs.json), [unchanged attempt 1](final-attempt-1.json),
  [byte identities and retained warning](manifest.json). The original #406
  seven-case/18-check reference artifacts are unchanged and source-pinned.

From a **clean committed repository root**, using CPython 3.12 (standard library):

```sh
python platform/evaluation/gfm64_svi_calibration_experiment.py --replay platform/evaluation/results/gfm64-svi-synthetic-holdout/final-attempt-1.json
```

Replay regenerates input bytes, checks registered source pins and artifact
identities, reruns all 15 fits, and compares economic outputs at the registered
absolute tolerance `1e-8`. Timing/RSS are reobserved rather than compared for
equality. It never overwrites the original attempt. A new `--stage final`
appends another numbered attempt; do not regenerate/overwrite frozen inputs.

## Design and actual observations

Five declared profiles each contain three expiries (91/183/365 ACT/365F days),
27 calibration quotes, 15 held-out-strike quotes, and six excluded stale/future
controls. Total: **240 input rows, 135 calibration rows, 75 holdout rows, 30
exclusions**. Quote timestamps are fictional logical clocks. Holdouts and
ineligible rows are excluded from the fitter's entire input, including grid
geometry. The objective is uniform weighted total-variance SSE; the fixed
baseline is each expiry's calibration ATM IV held flat across strikes.

Prices use forward 100, 3% continuously compounded discount rate and European
calls. IV jitter on noisy seeds 1761208/1761209 is uniform ±0.001 annualized
decimal, with noisy bid/ask width. Known-parameter truth is not supplied to the
calibrator. Clean/dislocated/inconsistent controls use separately fixed seeds.

Holdout errors against observed synthetic quote mids/inverted IVs:

| Profile (15 holdouts each) | Price MAE, USD/unit | Price RMSE, USD/unit | IV RMSE, vol points | Post-cost candidates |
| --- | ---: | ---: | ---: | ---: |
| Clean | 4.32e-11 | 5.10e-11 | 4.88e-10 | 0 |
| Noisy A | 0.008503 | 0.011039 | 0.041756 | 0 |
| Noisy B | 0.017993 | 0.022204 | 0.086179 | 0 |
| Dislocated held-out K=115 (+2 vol points) | 0.101375 | 0.241642 | 0.894427 | 3 |
| Inconsistent calendar | 5.57e-11 | 6.62e-11 | 8.14e-10 | 0 |

Pooled noisy RMSE: **0.0175341099 USD/unit, 0.0677139339 vol points**. SVI/ATM-flat
RMSE ratios: **0.0238084 price, 0.0219331 IV** (baseline pooled RMSE about
0.736467 USD/unit and 3.087300 vol points). Truth-price RMSE is 0.00596182 for
noisy A and 0.01509125 for noisy B; corresponding truth-IV RMSE is 0.0286542
and 0.0548446 vol points. Complete MAE/RMSE/max errors by tenor, seed and truth
are retained in the receipt, without selecting only favorable strata.

Maximum scaled parameter change across clean/A/B pairs and all tenors is
**0.0602397**, below 0.5; maximum clean/noisy grid prediction change is
**0.379904 vol points**, below 0.5. All five raw parameter changes are retained.
**Noisy A, expiry 2027-06-09 did not declare convergence: 2,000 iterations.**
The registered thresholds did not require optimizer convergence; passing them
does not imply every optimization converged or the parameters are identifiable.

On the fixed 201-point log-moneyness grid [-0.75,+0.75], clean/A/B have zero
fitted butterfly/calendar violations. The intentionally inconsistent surface
has **201 calendar violations** between the last two expiries and 14 observed
equal-strike calendar violations. It is reported, not repaired; its entire
profile is suppressed by the declared fitted-surface gate. All observed calls
have zero monotonicity violations. Dislocated quotes have **one convexity
violation per expiry (three total)**; all other profiles have zero observed
convexity violations. None of these finite-grid checks certifies global absence
of arbitrage.

## Costs, candidate counts and shock diagnostics

Each quote is one paper candidate, with multiplier 100 per contract. Round-trip
cost per unit is full bid/ask spread + 0.02 fees +
`0.05 * 100 * 5/365 = 0.0684931507` funding reserve. Entry is at ask (buy) or bid
(sell); the hypothetical exit converges to model mid and pays another halfspread.
This is a fixed financing convention, not a measured margin/borrow schedule.

The three deliberately rich K=115 holdouts survive these costs: short-direction
net assumed convergence edges of **0.144712 / 0.342441 / 0.590909 USD/unit**
(14.4712 / 34.2441 / 59.0909 USD/100-unit contract). They also have the observed
surface warnings above. `admittedCandidate` in this research receipt means only
passing the registered fitted-surface filter: it is **not** platform artifact,
investment, payout or trade authorization. No realized P&L or executable arbitrage
is claimed. Zero candidates survive in clean/noisy profiles. The receipt's
`residuals:15` per profile counts nonzero floating-point residuals, including
tiny numerical errors; it does not mean 15 economically actionable signals.

The unchanged #715 public component also executes 150 fixed-context shock
diagnostics (75 holdouts × two shocks). These are **long one-contract**, fixed
time/discount, ±1% forward/±1 vol-point scenarios with an initial PV-delta hedge
and the declared costs. They are independent of candidate trade direction.
Net long-shock ranges in USD/contract: clean [-53.5877,23.7860], A
[-53.7610,24.7057], B [-54.5456,24.6778], dislocated [-53.5877,23.7860],
inconsistent [-50.4399,25.1567]. They are not dynamic hedge returns or forecasts.

## Compute, collection and limitations

Attempt 1: **6.87252 seconds**, 15 fits, peak observed RSS **29,835,264 bytes**,
CPython **3.12.14**, macOS **26.5.2 arm64**; standard-library runner. Parent
timeout is 600 seconds. RSS is measured, not an enforced memory/address-space
limit. Monetary compute cost is unavailable. No Gaussian intervals or population
confidence claims are inferred from dependent strikes and two noise draws.

Validation at archive revision `28788d5b`: **42 tests passed, zero failures or
skips** (13 study mechanics/archive tests + 16 existing GF-M64 tests + eight
quote-IV tests + five registered-study discovery tests). A clean-tree replay
matched attempt 1 at the registered tolerance. [Exact commands and outputs](checks.json).

Portable focused commands from repository root (Python 3.12; locked platform
Node dependencies installed for the TypeScript discovery test):

```sh
python -m unittest discover -s platform/evaluation/tests -p test_gfm64_svi_calibration_experiment.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/services/quant-engine/tests -p 'test_m64*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/services/quant-engine/tests -p test_quote_iv.py -v
cd platform
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../ci/tests/registered-studies.test.mts
```

The existing `platform/ci/run.py` `python-evaluation-tests` group collects the
focused study tests; `python-relative-value-model-tests` collects the existing
GF-M64 invariant tests. The unchanged registered-study discovery verifies the
embedded #73 criteria/metrics/state mapping beside the original model reference.
It reports **not_admitted**: this research archive does not invent a production
dataset snapshot, authorized run or durable result-artifact receipt.

### #176 completion assessment

| Original criterion | Evidence in this slice | Remaining acceptance |
| --- | --- | --- |
| Versioned schema, units, horizon, rounding, missing behavior | Reused SVI, quote-IV and #715 declarations; protocol binds European/ACT365F scope, twelve-place inputs, holdout units, explicit rejection | No expansion to other contract styles or models is claimed |
| Authorized run/provenance/artifacts | Committed config/inputs/source pins, toolchain, unchanged attempt and digests | This local synthetic runner does not verify production authorization, permitted market dataset or ordinary service/UI consumption |
| GF-M64 collected checks/registered experiment | Registered-before-score split; clean/noisy/stale/inconsistent cases, stability, finite-grid diagnostics, costs, existing payoff/unit/Greek tests | Historical/market and unseen-expiry validation, market-data permission and broader independent model-family validation remain |
| Shared result envelope, attempts and uncertainty | Existing #73 contract projection, actual metrics and units, append-only attempts, explicit uncertainty limitations | No new admission path: platform authorized ExperimentResult admission remains separate |
| CI invariants and bounded experiments | Focused collected tests and registered-study discovery, bounded replay command | Canonical scheduled/release promotion is S02-owned; do not treat a local pass as hosted release admission |
| Shared UI truthful availability/evidence | No UI changed; evidence handoff here | S03/shared workflow must surface this exact scoped study and its warnings without implying complete model or live availability |

**#176 remains open.** Same-family synthetic generation favors SVI recovery
(inverse crime); three shared expiries/two seeds establish neither real-market
generalization nor profitability. SABR/Heston comparisons, real permitted data,
contract-specific financing, dynamic hedging and authorized product integration
are not established here. No live orders, restricted document/data access or
out-of-scope subsystem work occurred.
