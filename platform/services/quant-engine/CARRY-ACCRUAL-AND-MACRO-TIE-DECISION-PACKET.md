# GF-M56 accrual-factor and GF-M55 vintage/rank-tie decision packet — Refs #168, Refs #167

**Status: answered by the owner on 24 December 2026, except question V** (`OWNER-DECISIONS-2026-12-24.md`). `carry-trade-1.1.0` is current
and GF-M55 takes option T1. The text below is the packet as written before that.

This packet sets out the choices for two pinned producers. It changes neither producer, declaration, retained attempt,
protocol, fixture nor tolerance. It is written so the owner can answer each question by choosing an option, and so the
successor work can start as soon as an answer is recorded on the issue.

- Base: `origin/main` `7ea8ec5531817c3022e870ff180d952d09533ff6` (14 December 2026).
- Pinned producers, unchanged:
  - `gefi_quant/carry_trade.py`, `carry-trade-1.0.0`, SHA-256 `b552617b785df0c4e463f1c85e442607400dbb997e640218fbe94de7d73f0d29`
    (pinned in `declarations/carry-trade-1.0.0.json`).
  - `gefi_quant/macro_signal.py`, `macro-signal-1.0.0`, SHA-256 `f4adf1c63eceac99c4d5df0791f0d01d0dee26ab672cd51fec38b8e9fdb35fcb`
    (pinned in `declarations/macro-signal-1.0.0.json`).
- New characterization tests: `tests/test_carry_trade_accrual_boundary.py` (9 tests, standard library only, collected by
  the existing `python-quant-engine-tests` group). They pin the **historical 1.0.0 behaviour**, including the defect. They
  are not the desired behaviour and must not be edited when a successor lands; the successor gets its own tests.

## Part 1 — GF-M56 carry: accrual factor `1 + r × τ`

### What 1.0.0 does (now tested, not only read from code)

`cip_forward` computes `spot × (1 + r_quote × τ_quote) / (1 + r_base × τ_base)`. Rates are accepted in `[−0.1, 1]`
(`RATE_RANGE`). The only tenor check is `maturity > asOf`. So for each leg the factor can be positive, zero or negative.

| Case (all ACT/360 unless stated; start 2026-01-01) | Base factor | Quote factor | 1.0.0 result |
|---|---|---|---|
| −10 % both legs, 3,590–3,599 days (10 cases) | > 0 | > 0 | `computed_provisional` |
| −10 % both legs, 3,600 days | 0 | 0 | uncaught `ZeroDivisionError` in `cip_forward` |
| −10 % both legs, 3,601–3,610 days (10 cases) | < 0 | < 0 | `computed_provisional`, no warning; the CIP forward equals spot because the two negative factors cancel, while the base deposit plus interest is worth less than zero |
| base 0 %, quote −10 %, 3,600 days | 1 | 0 | uncaught `ZeroDivisionError` at the basis step (`fwd / theory`) |
| base −10 %, quote 0 %, 3,600 days | 0 | 1 | uncaught `ZeroDivisionError` in `cip_forward` |
| base −10 %, quote 0 %, 3,601 days | < 0 | > 0 | `computed_provisional` with theoretical forward −360,000 and basis −10,002.78 bps; only `withinTolerance: false` hints at a problem |
| −10 % both legs, ACT/365F, 3,650 days | 0 | 0 | uncaught `ZeroDivisionError` in `cip_forward`; 3,649 days computes |
| +3 % both legs, 3,600 days | > 0 | > 0 | `computed_provisional` (positive control) |
| −10.01 % on either leg | — | — | refused, `RATE_RANGE`, naming `quote.baseRate` or `quote.quoteRate` |
| Scenario base shift −100 / −9,000 / −9,100 bps from −10 %, 360 days | > 0 / 0 / < 0 | > 0 | all `computed_provisional`; shifted rates −11 %, −100 % and −101 % are below the `RATE_RANGE` floor yet accepted, because scenario rates are never range-checked |

The scenario path only multiplies by the factor, so a zero or negative scenario factor never divides by zero; it returns
numbers that describe an impossible deposit. Daily marks also only multiply (interval year fractions), and mark rates
are already `RATE_RANGE`-checked.

The 1.0.0 file is pinned by SHA-256. Any refusal therefore requires a **successor version** with its own declaration;
`carry-trade-1.0.0.json`, the reference study `carry-trade-2026-12-04-*`, the paper attempt
`evaluation/results/gfm56-carry-paper/attempt-1.json` and these characterization tests stay unchanged.

### Owner question 1 — make the successor at all, and when?

| Option | Consequence |
|---|---|
| 1a. Make it now, reviewed on its own PR | Closes the crash and the silent negative-factor result. Needs a new declaration, registry version (S09) and a decision on whether any retained study is re-recorded under the successor (it would be a new attempt, never a replacement). |
| 1b. Defer; document the limit in the next declaration revision only | 1.0.0 keeps crashing at the zero boundary. Callers cannot tell bad input from a broken service. The characterization tests keep the behaviour visible. |
| 1c. Never; restrict callers instead | Only acceptable while nothing dispatches the producer (true at this base: the API does not call it). Must be revisited before any runtime activation. |

### Owner question 2 — what guards the domain?

| Option | Rule | Effect on the sweep | Notes |
|---|---|---|---|
| A. Per-leg factor check | Before any division, require `1 + r × τ > 0` for the base and quote legs | 3,590–3,599 unchanged; 3,600–3,610 refused | Smallest change. Keeps every currently valid long-tenor, low-rate input. Exact rational comparison, so there is no tolerance to choose. |
| B. A + tenor bound | A, plus refuse `maturity − asOf` above a declared maximum (for example 30 years) | As A, plus any tenor above the bound | The bound number is a product choice. On its own, a bound only shifts the boundary unless it is below 3,600 days on ACT/360 or 3,650 days on ACT/365F. |
| C. Tighten the rate floor | Raise the floor so `1 + r_min × τ_max > 0` always holds | Depends on the floor; with no tenor bound, no finite floor below 0 is enough | Rejects real negative-rate inputs that 1.0.0 accepts (a compatibility change). Needs B to be meaningful. |
| D. Scenario rate check | Apply `RATE_RANGE` and/or the factor check to each scenario-shifted rate | Refuses the −11 %, −100 % and −101 % scenario rows | Independent of A–C; see question 4. |

The 14 Dec research comment on #168 proposes A, applied wherever a rate meets a year fraction (quote legs, mark
intervals and scenario rates), keeping `RATE_RANGE` unchanged. The positive cases must then return byte-identical
outputs to 1.0.0.

### Owner question 3 — the error contract

All shapes below are refusals raised as `NumericalError` before any arithmetic that uses the bad factor. Candidates:

| Shape | Code | `field` | Notes |
|---|---|---|---|
| E1 | `ACCRUAL_FACTOR` | `quote.baseRate` or `quote.quoteRate` (or `scenarios.<id>.baseRateShiftBps`) | Mirrors `RATE_RANGE`, which already names the field. Leg is implied by the field. |
| E2 | `NONPOSITIVE_ACCRUAL_FACTOR` | as E1 | More descriptive; same shape. |
| E3 | `ACCRUAL_FACTOR` | structured: `{leg: base|quote, start, end, dayCount, rate}` | Names the leg and the dates as the research comment asks, but `NumericalError` currently carries only `code` and `field`; a structured detail is a shared-contract change (S08/S09 coordination). |

E1/E2 can carry the dates in the field string (for example `quote.quoteRate@2026-01-01..2035-11-10` for the 3,600-day case) without changing the
shared error class. The owner chooses the code name and whether dates are mandatory.

### Owner question 4 — scenario-shifted rates

| Option | Consequence |
|---|---|
| 4a. Factor check only | Refuses the zero and negative scenario rows; still accepts −11 % as a stressed rate, which may be a deliberate stress. |
| 4b. `RATE_RANGE` on the shifted rate | Refuses all three rows, including stresses below −10 %. Stress design then cannot go below the input floor. |
| 4c. Separate scenario range (for example `SCENARIO_RATE_RANGE` with a wider declared floor) plus the factor check | Allows deliberate deep stresses while refusing impossible deposits. Adds a declared parameter. |

### Successor steps once the owner answers

1. New module beside the old one (for example `gefi_quant/carry_trade_v1_1.py` or a versioned entry), `VERSION`
   `carry-trade-1.1.0`; `carry_trade.py` bytes stay unchanged.
2. New declaration `declarations/carry-trade-1.1.0.json` built by the existing declaration builder pattern, pinning the new
   bytes; the 1.0.0 declaration is not edited. Registry/catalogue version wiring is handed to S09.
3. Successor acceptance tests (new module, standard library only):
   - the 21-tenor sweep: 10 positive cases give outputs identical to 1.0.0; the 3,600-day case and the 10 negative cases
     are refused with the chosen code and never raise `ZeroDivisionError`;
   - quote-leg-only zero factor is refused and the refusal names the quote leg; base-leg-only likewise names the base leg;
   - the mixed-sign (negative base, positive quote) case is refused;
   - ACT/365F at 3,650 days is refused; 3,649 days computes as in 1.0.0;
   - a scenario shift that takes a factor to zero or below is refused (plus the question-4 choice for −11 %);
   - −10.01 % is still refused with `RATE_RANGE`;
   - `tests/test_carry_trade_accrual_boundary.py` still passes against 1.0.0 (the historical behaviour stays reproducible).
4. Shared regression vectors: #1241 proposes catalogue cases M78–M82 as shared fixtures, recording M82's
   `ZeroDivisionError` as the 1.0.0 behaviour and `must_refuse` for the successor. That catalogue snapshot belongs to
   S08; the model-local vectors in this packet are deliberately separate and parameterised.

### Still open for #168 beyond this decision

- Reviewed drawdown, realised-hedge and maturity policy (repository owner). `realised.maxDrawdown` remains the pre-exit
  definition stated in the 1.0.0 declaration; the paper study's all-in drawdown is reported separately and unchanged.
- Criteria 2, 4, 5 and 6: authorized durable runs, admitted shared result envelope, scheduled-tier statistics and UI
  availability (S06, S09, S13 and the API/web owners).
- Permitted FX market data and a preregistered empirical evaluation (repository owner via #85 and DEC-04 #1257; S07
  supplies data).

## Part 2 — GF-M55 macro signal: vintage visibility and rank ties

### Retained failure, preserved as recorded

`evaluation/results/gfm55-release-replay/attempt-1.json` (SHA-256 `1226ef8e46cfd09bfb5acc0c6fe411f10c0c1bc67881ecb72e905c710b5f172d`)
is **failed**: one of 391 signal checks, at `2028-07-12.informationCoefficient`. Two asset positions are exactly `9/80`
in rationals, but the binary64 kernel produces `0.11250000000000027` and `0.11250000000000013`. `strategy_common.ranks`
compares those floats exactly, splits the tie and gives rank IC `0.5999999999999999`; the independent tied-rank reference
gives `0.7378647873726218`, against a frozen tolerance of `1e-10`. `rank-diagnostic.json` explains the difference without
rescoring. The `macro-signal-1.0.0` declaration pins that outcome as failed and states the binary64 rank caveat.

Nothing in this packet changes that attempt, its protocol, its tolerance or its tests (`tests/test_gfm55_release_replay.py`
keeps asserting the failed outcome). Whatever option is chosen, attempt 1 stays FAILED and readable; a successor would be
scored in a **new** attempt under a new or amended protocol registered before scoring.

### Owner question T — rank-tie policy for a successor `macro-signal` version

| Option | Rule | Jul-12 outcome under a successor | Consequences |
|---|---|---|---|
| T1. Exact rational positions and average ranks | Parse inputs as rationals (as the replay reference already does), keep positions exact, rank with average ties; report binary64 only at output | Ties at `9/80` rank equal; IC matches the reference | Largest change: positions, attribution and P&L become exact; output floats may differ in the last bit from 1.0.0 on other events, so every frozen expectation for the successor must be re-derived. Matches GF-M56's exact-rational style. |
| T2. Declared rounding before ranking | Keep binary64 positions; round each position to a declared quantum (for example 1e-12 of capital) before ranking with average ties | Ties at `9/80` rank equal | Small change, but the quantum is a policy number; values that straddle a rounding boundary can still split. The quantum must be preregistered, not chosen to pass Jul-12. |
| T3. Keep binary64 ranks; flag ambiguity | Keep 1.0.0 ranking; when two positions are within a declared relative distance, report the event IC as `inconclusive_tie_ambiguity` (null) | Jul-12 IC reported as inconclusive, not as a number | No numerical change to clear cases; the criterion must then define how inconclusive events count (excluded and reported, never as passed). |
| T0. No successor | Keep 1.0.0 as the only version | Unchanged | #167's "reviewed tie semantics" criterion stays open. |

The threshold and the treatment of inconclusive events may fall under the DEC-05 (#1258) evidence policy; the owner
decides whether that decision is needed first.

### Owner question V — vintage visibility granularity

`macro-signal-1.0.0` is date-only: at `signalOn` it sees releases with `publishedOn <= signalOn`, and the consensus must
be dated strictly before the first release. The #865 replay adapter therefore filters by UTC publication **and receipt**
times first, and refuses same-day multiple vintages and same-day consensus ("unsupported by date-only kernel") instead
of inventing publication dates. Its naive full-catalogue control exposes 10 unavailable source references, which is why
the adapter must stay in front of the kernel.

| Option | Consequence |
|---|---|
| V1. Keep the date-only kernel; adapters must pre-filter by timestamp | Status quo. The declaration already says so. Any caller that skips the adapter can see a same-day release published after the cutoff. |
| V2. Successor kernel takes `publishedAt`/`availableAt` UTC timestamps and a `signalAt` cutoff | Removes the adapter dependency and the same-day refusals. Input schema change, new declaration, and the release-calendar fixtures would need a successor protocol. |
| V3. Date-only, but exclude releases published on the signal date | Conservative; drops genuinely available same-morning releases and changes every event whose release shares the signal date. |

T and V are independent; a successor could combine T1 or T2 with V1 or V2.

### Successor steps once the owner answers

1. New module or versioned entry (for example `macro-signal-1.1.0`); `macro_signal.py` bytes and the 1.0.0 declaration
   stay unchanged. `strategy_common.spearman` is shared by other producers and must not be edited in place; the successor
   carries its own tie-aware ranking or the change goes to the shared-numerics owner (S08).
2. New declaration and protocol registered before any scoring; a new attempt file. Attempt 1 and `rank-diagnostic.json`
   remain, and the existing replay tests keep asserting them.
3. Successor tests: exact `9/80` tie ranks equal; the 390 other signal checks are unchanged or every difference is listed;
   the chosen inconclusive handling never counts as a pass.

### Still open for #167 beyond this decision

Criteria 2, 4, 5 and 6 (S06, S09, S13 and API/web owners), and permitted historical vintage, consensus and market data
with a preregistered empirical evaluation (repository owner via #85 and DEC-04 #1257; S07 supplies data).

## Reproduction

From `platform/services/quant-engine`:

```sh
PYTHONPATH=.:tests python3 -m unittest -v tests.test_carry_trade_accrual_boundary
```

From `platform/`, the normal CI entry for the group that collects it:

```sh
rm -rf ci-results && python3 ci/run.py python   # group python-quant-engine-tests
```
