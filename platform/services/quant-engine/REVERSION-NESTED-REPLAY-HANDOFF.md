# GF-M52 nested point-in-time replay — Refs #164

Registered **public-authored synthetic numerical** evaluation: all eight criteria and **49,996/49,996** expected/observed comparisons pass. Negative returns, unsupported half-lives, censored IC horizons and unavailable borrow are preserved. Full catalogue GF-M52 remains `not_run`; this study is `not_admitted`. A mechanics pass does not establish executable or empirical investment performance.

## Identity and ownership

- Verified fetch/push origin: `https://github.com/GenerativeFinance/gefi.git`.
- Refreshed base `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`; isolated branch `codex/s03/164-nested-point-in-time`.
- Complete snapshots, candidates, windows, baselines, costs, metrics and thresholds committed/pushed **before scoring**: `df6d3beadd356efd7b8d7aca538f7e68dbd871e8`.
- Scored source: `314306c1d064416831d4ac47bbbddfe991f699c9`.
- Protocol SHA-256 `92c64d2ccc6ef6ae77f35c5e485ea771c7e888a263b9ab94b2b3e7962ad5e690`.
- Fixture SHA-256 `a74fd237da841dcb44545c6ad01310341a02b2663a2968ebd317f80d3d905551`.
- Retained attempt SHA-256 `6f8529f2a7ee15ed2d4e5bdf8fd97a70569e5efd12128e793fa47fefa55a0714`.
- Preserve #386 `cross-sectional-reversion-1.0.0` and #409 `cross-sectional-reversion-sensitivity-1.0.0`. Their five-file source closure and four original fixture/archive hashes are enforced. Two original core cases and one sensitivity case actually reran against unchanged expected/archived fields at zero tolerance.
- S08 released its numerical claim. New claims: #164 comment 7504610559; #57 comment 7504608754; coordination on #409 comment 7504612453. Separate GF-M57 #834 head `8bcc0df5b021f75b0ee76c5e2250d4481dc6769f` was inspected and is untouched.
- No original producer, fixture, archive, shared schema/API/UI/CI or owner handoff changes. The new driver is model-local evaluation, not another mutable model registry or execution service.

## Frozen population and nested design

Four 104-date panels: reverting, persistent, regime-switch and borrow-stress. Seeds 52001–52004 describe integer-ppm authored level/return noise; exact frozen snapshots are authoritative. Up to 12 assets in three groups, one abstract declared currency, supplied total-return-adjusted simple returns. These are not permitted historical vendor records or a blinded empirical holdout.

Per-snapshot IDs, URI, publication/receipt clocks, full membership, returns, borrow states and factor loadings are retained. Hashes establish identity, not feed authenticity or rights. C4 first appears at index12 with missing initial return, delists at74 with **−60%** settlement, then never reappears. No final-survivor filtering. Subsequent source dates beyond each cutoff remain excluded.

| Outer origin | Inner validation | Outer test |
|---|---|---|
| 48 | `[32,48)` | `[48,72)` |
| 72 | `[56,72)` | `[72,96)` |

Both candidates have holding4 and **lag1**; lookbacks are 2 and4. Every inner and outer episode starts flat, with only its candidate's prior lookback warmup. First formation is its declared origin; first trade is origin+1, and the first earned return ends on the following date. No pre-selection position is smuggled into the outer book. Episodes are not compounded across windows.

Selection uses only the inner marked-to-cutoff net return, as serialized by the accepted 12-place interface; maximum score then declared candidate order breaks ties. All 16 inner scores are retained. Outer returns, half-life diagnostics and the sensitivity grid never select parameters. The fixed lookback2/holding4 candidate and cash are retained baselines. Lookback4 wins six windows; lookback2 wins the two regime-switch windows, including cases where every inner score is negative.

Every inner candidate was rerun after mutating/rehashing copied **future** returns, borrow and loadings. Inner requests, outputs and selected indices are identical. All 48 outer formation records also replay from prefixes ending formation+2 with identical weights/ranks/flags/exposures. No future trade-time borrow information changes formation weights.

The native engine truncates a final IC holding horizon to the available window. Each outer episode has six native IC observations, of which five have complete four-date holding horizons and one is censored. Both native and complete-only IC means are shown. Selection uses realized marked-to-window-end returns, not future holding labels. Rank IC covers the eligible ranking universe, including names later excluded from short holdings; it is not a held-position-only metric.

## Actual per-window results

Net returns are **raw synthetic research calculations**, marked through the observed end without a fabricated terminal liquidation. Borrow fees are assumed **1 bp per observation date**; turnover costs **5 bps per unit**, not an annual borrow quote. Trading/borrow cash below are fractions of one initial research-capital unit, scaled through the actual equity path. They differ from simply summing per-date fee rates.

| Panel / origin | Selected L | Complete IC | Native IC | Raw net return | Turnover | Trading cash | Borrow cash |
|---|---:|---:|---:|---:|---:|---:|---:|
| Reverting /48 |4| .230769 | .229604 | .001489972405 |9.669508|.004841760564|.001101440766|
| Reverting /72 |4|−.177902|−.139161|−.061690187969|8.443676|.004007885713|.001039120027|
| Persistent /48 |4|−.932867|−.937063|−.022690129523|1.138617|.000568448263|.001087768506|
| Persistent /72 |4|−.882378|−.900466| .076491558015|1.422444|.000730819649|.001137879850|
| Regime-switch /48 |2|−.483916|−.559441|−.025276686669|4.306064|.002159344141|.001093626035|
| Regime-switch /72 |2|−.901119|−.914569| .054785098349|1.448801|.000743571280|.001126728839|
| Borrow-stress /48 |4| .332867 | .203963 | .003816958053*|9.550551|.004783928143|.001101093276|
| Borrow-stress /72 |4| .307832 | .248951 | .030231607010*|9.704316|.004953041585|.001115230795|

**\* Borrow-stress paper execution is unavailable.** Those positive raw calculations remain visible but the borrow-checked paper return is **null** in `window-readback.json`. Do not promote them to feasible, authorized or realized returns. The other six windows only pass the supplied-boolean check; that still does not establish actual market borrow or execution.

Fixed-candidate baseline nets, same window order: `−.001630990814`, `.010277520751`, `−.022706030326`, `.078418418603`, `−.025276686669`, `.054785098349`, `−.008097061115`, `.042838080043`. These are retained counterfactual paper episodes, not a second selected winner or independent market population. Cash remains zero. The large positive later persistent/switch outcomes include a short delisting settlement despite strongly negative IC; they do not establish reliable reversion.

## Neutrality, delisting and borrow boundaries

The independent reference reconstructs compounded lookback returns, group means, exact tied ranks and weight balancing. Unborrowable shorts are removed; groups lacking both sides are dropped and flagged; remaining groups are dollar neutral before global gross normalization. **Exact group/dollar formation residuals are zero**, gross is zero or one, and the known constant-one market loading nets to zero. Serialized tolerances are preregistered at 1e-10.

This does **not** establish full factor neutrality. Style loadings differ by asset and are not neutralized. Missing C4 style loadings make full style exposure unavailable in the affected formations; known partial exposure is still shown. No omitted loading is silently treated as measured zero.

The delisting return is earned before C4 is removed to cash. Later net exposures are deliberately not plugged back to zero. At index74 (2028-03-15), signed post-disposal net exposure is `−.088124616549` reverting, `+.164851275608` persistent, `+.163129756352` regime-switch and `+.026028461699` borrow-stress. Next scheduled formations may restore group neutrality under the accepted policy. A production risk/recall/re-neutralization policy remains an owner gate.

Raw borrow source states are `available`, `unavailable`, `unknown`. Only explicitly available projects to native `borrowable:true`; unknown maps conservatively to false with date/asset/source citations. A4 is unborrowable throughout. In the stress panel, groupA borrow is unknown at formations52/76; groupB becomes unavailable at trade53/81. The accepted kernel only checks the formation boolean. Independent trade/holding source checks find **4 and6 failure records** in the two stress windows (trade/holding checks, not unique assets), so availability becomes `unavailable`. No future borrow data is fed back to improve earlier weights, and no recall fill or replacement financing is invented.

## Exact cash and sensitivity reconciliation

For each dated interval, independent Fraction arithmetic reconstructs turnover and the accepted equity factor:

`factor = (1 − turnover × transactionRate) × (1 + weightedReturn − shortGross × borrowRate)`.

Cash auditing separately computes transaction cash from beginning equity, gross P&L and borrow cash from post-transaction equity, and checks **exactly**:

`endingEquity − beginningEquity = grossCash − transactionCash − borrowCash`.

This prevents mistaking the compounded result for a sum of unscaled returns minus fee rates. Delisting settlement, holding removal, dated net drift and source history exclusions are all included. The original hand case independently gives weights `±5/11`, `±1/22`, group nets zero, size exposure **−1**, turnover1, lag1 and net **101/2200**—an explicit example of group-neutral but factor-exposed construction.

All **72 cost/borrow grid cells** are retained: costs `[0,5,15]` × borrow fees `[0,1,3]` across eight selected outer episodes. They are descriptive, not a parameter search. Independent exact ledger factors verify every cell; an 80-digit Decimal bisection checks break-even within the frozen .0001 bp tolerance. At fee1bp/date, break-even trading costs are 6.538256, unavailable/no-positive-gross-edge, unavailable/no-positive-gross-edge, 512.615582, unavailable/no-positive-gross-edge, 367.867548, 8.984392 and35.586425 bps in table order. Borrow-stress grids remain raw diagnostics under unavailable borrow.

## Half-life and instability

This is the accepted **pooled AR(1) diagnostic on group-relative log levels**, not per-name half-lives. An independent high-precision log/OLS reference checks observations, beta, t statistic, flags and conditional estimates. Minimum observations60, beta strictly between −1 and0 and t<−2 are caller-declared conditions, not a calibrated stationarity proof. Half-life never enters candidate selection.

Training diagnostics stop at outerStart−1. Post-window diagnostics are retrospective and stop at outerEnd−1. Repeated cutoff72 records represent the same prefix, not independent stationarity evidence.

- Reverting estimates at cutoffs48/72/96: **2.141574 / 2.233042 / 2.161643** dates; conditional only, max/min1.04271.
- Persistent: unsupported stationarity and **null half-life** at every cutoff; betas remain positive.
- Regime-switch: training estimate **2.337934**, then unsupported/null at both later cutoffs. The frozen descriptive instability flag is **true**.
- Borrow-stress estimates **3.245694 / 2.828766 / 3.159061**, max/min1.14739; that does not clear its borrow failure.
- The independent short-sample control returns `flagged_insufficient_observations` with null half-life.

No half-life threshold was adjusted after seeing these outcomes. Near-unity/persistent or changing regimes are not assigned a falsely precise supported estimate.

## Execution, commands and actual checks

Original scoring ran once from clean committed `314306c1`: CPython **3.12.16**/macOS, **2.4055 seconds** for evaluation plus original-reference checks (serialization is outside that timer), **121 public producer calls**, below frozen128/90-second bounds; no network/GPU or OS-isolation claim. Full requests, outputs, independent references, exact cash fractions, source/config identities and all expected/observed checks are retained in `results/gfm52-nested-replay/attempt-1.json`.

From repository root, Python3.12 and full Git history:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python platform/evaluation/gfm52_nested_replay.py /tmp/gfm52-new-attempt.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/evaluation/tests -p 'test_gfm52_nested_replay.py' -v
python platform/evaluation/gfm52_nested_replay.py --describe platform/evaluation/results/gfm52-nested-replay/attempt-1.json
```

The recorder refuses dirty source or an existing attempt; use a new output path in a separate isolated checkout for reproduction. Preserve this attempt, including negative/unavailable results. Source revision/environment/time change in a reproduction. The third command only reformats retained bytes and exactly reproduces `window-readback.json`; it is not another holdout run or tuning attempt.

The normal `platform/ci/run.py:run_python_suite` entry actually passed **12 new replay/retention methods**, **7 original core methods**, **8 directional-sensitivity methods** (2 reversion,3 breakout,3 trend), zero skips. Original two core cases/one sensitivity case reran unchanged. Shared discovery is exercised with existing `node --import tsx --test ../../ci/tests/registered-studies.test.mts` from `platform/apps/api`; it must retain protocol-bound/passed/`not_admitted`, not claim a shared admitted `ExperimentResult`.

## Acceptance disposition

Delivered: registered nested point-in-time selection and independent fresh-cash outer windows, lag and future-freeze checks, dated listing/delisting treatment, exact neutralization/cash/reference ranks, per-window IC/cost/turnover, separate trade/holding borrow gates, pooled half-life flags/instability and retained original sensitivity evidence. The entire snapshot population and every selection/cost cell are preserved.

Still required for #164: permitted historical point-in-time membership/returns/corporate-action/delisting/borrow data; trusted availability and executable borrow capacity/recall/fill policy; genuine empirical inference and uncertainty; reviewed factor/risk, fee, financing and session conventions; model-specific contracts, authorized durable snapshot/run/artifact/shared result admission and truthful UI availability. Current source booleans and pooled conditional diagnostics cannot establish these. Keep #164 OPEN and use **Refs #164**.
