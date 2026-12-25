# GF-M65 retained ledger readback — Refs #177

This is a read-only reconciliation of the retained #817 paired paper-quoting report
(`GF-M65-PAPER-QUOTING-V1`, attempt `paired-quote-fixtures-001`). It closes one gap: until now no check read the
retained ledger bytes on their own. The producer's `cashConservationResidual` is computed in the same loop that
moves the cash, and both existing audits (`market_making_paper_quoting.py` and `gfm_measures/gf_m65.py`) hard-code
an expected residual of zero. `gfm65_ledger_readback.py` instead starts from the protocol tape plus the retained
fills and quote intervals, and recomputes every ledger figure independently.

The readback imports no part of `gefi_quant`, the study runner or its audit, and makes no producer calls. It does
not rewrite the producer `avellaneda-stoikov-replay-1.0.0`, the protocol, the retained report, its outcomes or
the earlier inventory/cancellation readbacks.

## Inputs (pinned before parsing)

| Input | SHA-256 |
| --- | --- |
| `protocols/gfm65-paper-quoting-v1.json` | `e05b1e9ca45fb4400d783eb29e5b2352e15a2106de430942a486e4a7d7872362` |
| `results/gfm65-paper-quoting-v1.json` | `e9d6294b720f39f2cca10f5d2c9b1c6be374608ce52ebe5440b18b6e3569534b` |
| output `results/gfm65-ledger-readback/readback.json` | `e69d3e0fda18dbc947ea7d6e91b703c83d2f99d979b4a3821ebb6ed89ffee297` |

Every amount is rebuilt as a `Fraction` from the retained `{numerator, denominator}` strings. Unreduced or
missing exact values are refused, and the float `value` fields are never read; a test scrambles every float and
gets an identical readback.

## What is recomputed for each of the 10 runs (5 tapes × touch/through)

* **Cash and inventory.** `finalCash = initialCash − Σ dir·price·qty` and
  `finalInventory = initialInventory + Σ dir·qty`, where `dir` is +1 for a bid fill and −1 for an ask fill. The
  retained conservation residuals must equal the residuals recomputed from the retained finals (all 0).
* **Fills.** Each fill refers to a trade event on the tape with the same clock, takes the side opposite the
  aggressor, and references an accepted quote on that side at its exact price. That quote was live during the
  trade, and the trade price satisfies the variant's touch or strict-through rule. `midAtFill` is the last tape
  mid strictly before the trade.
* **Quotes.** `size − unfilled = Σ fills` for each quote. The state agrees with its fills and terminal clock:
  filled ends at its last fill, cancelled is not earlier than posting plus latency, `unfilled_at_end` has no
  terminal clock, and refusals carry no fill and end where they were posted. `quoteStateCounts` must agree.
  Quotes are bid/ask pairs posted only at mid or fill events strictly before the horizon.
* **Causal replay of the retained intervals.** No live bid is at or above a live ask at any posting instant, and
  every `rejected_self_cross` refusal crossed an earlier live opposite quote. For each trade, the quotes live on
  its side at that instant determine the outcome (`filled`, `eligible_quantity_exhausted`,
  `no_live_quote_on_side`, `strict_through_at_touch`, `price_not_eligible`) and its `quotesExpiredBeforeTrade`.
  Also `received` equals the tape quantity, `received = filled + unfilled`, `filled` equals that event's fills,
  and an exhausted trade consumed all eligible remaining size.
* **P&L.** `spreadCapture = Σ dir·(midAtFill − price)·qty`, and
  `total = finalCash + finalInventory·finalMid − (initialCash + initialInventory·firstMid)`. The retained
  `total = spreadCapture + inventory` must also hold. Maximum absolute inventory and maximum mark-to-mid drawdown
  are recomputed event by event.
* **Fill rate.** `filled quantity / accepted quote size` must reproduce the retained exact ratio. The
  all-quotes-refused tape keeps its `null` fill rate, because its accepted size is zero.
* **Pairing.** The touch and through variants of one tape share the cancel latency, final mid and trade schedule,
  and differ only in fill policy. This is checked before either run is read.

| Tape | Variant | Fills | Final cash | Final inventory | Spread capture | Inventory P&L | Total | Fill rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| delayed-price-jump | touch | 1 | 2023/20 | −1 | −77/20 | −2 | −117/20 | 1/6 |
| delayed-price-jump | through | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| instant-cancel-control | touch / through | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| one-sided-saturation | touch | 2 | −3937/20 | 2 | 63/20 | −10 | −137/20 | 2/7 |
| one-sided-saturation | through | 2 | −197 | 2 | 3 | −10 | −7 | 2/7 |
| post-horizon-stale-fill | touch / through | 1 | 403/4 | −1 | −13/4 | 1 | −9/4 | 1/3 |
| all-quotes-refused | touch / through | 0 | 0 | 2 | 0 | 0 | 0 | null |

Result: 10 runs, 7 fills, 22 trades and 62 quotes; 205 checks passed with 0 mismatches. Every recomputed value
equals the retained value. The archived `adverseSelectionCost` and `markoutsUnavailable` are copied as recorded
under `carriedAsRecorded`. They are not recomputed and support no new claim.

## Negative controls

`tests/test_gfm65_ledger_readback.py` mutates a copy of the parsed retained report. Each mutation must be refused
with its named reason:

* Mutated fill price (`FILL_PRICE`); dropped fill (`QUOTE_FILLED_QUANTITY`); final cash changed by 1/20
  (`CASH_LEDGER`).
* Crossed live-quote interval (`LIVE_QUOTES_CROSSED`). Broken paired-tape identity and swapped fill policies
  (`PAIRED_TAPE_IDENTITY`).
* Fill after cancellation (`FILL_OUTSIDE_LIVE_INTERVAL`); fill at the touch in the through variant
  (`FILL_ELIGIBILITY`); a future mid at fill (`FILL_MID`).
* Relabelled trade outcome (`TRADE_OUTCOME`); unconserved trade quantity (`TRADE_QUANTITY`); omitted expiry
  (`TRADE_EXPIRIES`).
* Non-zero cash residual (`CASH_RESIDUAL`); changed spread capture (`SPREAD_CAPTURE`); widened fill-rate
  denominator, and a denominator on the all-refused tape (`FILL_RATE`); changed drawdown (`TAIL_DRAWDOWN`).
* Self-cross refusal with no crossed quote (`SELF_CROSS_REFUSAL`); quote posted at the horizon
  (`QUOTE_SCHEDULE`); float-only and unreduced amounts (`NON_EXACT_VALUE`).

Changing one byte of either pinned file is refused with `DIGEST_PIN_MISMATCH` before parsing. A test confirms
that the module imports only the standard library. It also confirms that an isolated interpreter running the
readback loads neither `gefi_quant` nor `market_making_paper_quoting`.

## Commands

From `platform/`:

```sh
python3 evaluation/gfm65_ledger_readback.py            # recompute and compare with the committed readback (exit 0)
python3 evaluation/gfm65_ledger_readback.py --write    # regenerate the committed readback
(cd evaluation && PYTHONPATH=../services/quant-engine python3 -m unittest tests.test_gfm65_ledger_readback tests.test_market_making_paper_quoting tests.test_gf_m65 -v)
```

The new tests live under `evaluation/tests/` and are collected by the existing `python-evaluation-tests` group of
`ci/run.py python`. They use only the standard library.

## Limits and what stays open

This is arithmetic over synthetic, hand-constructed tapes. It makes no fill-model, queue-position,
venue-latency, market-impact, execution-quality or profitability claim, and GF-M65 empirical status stays
`not_run`. It does not re-derive the Avellaneda-Stoikov quote prices; the #817 audit covers those. Still open
under #177, each with its decision owner:

* Permitted point-in-time quote and trade data: repository owner via #85/#1257, with S07 for dataset rights.
* A preregistered empirical study of fill, cancel and queue semantics, with uncertainty and tails set before
  scoring: evaluation/reference-admission owner, with the policy owner via #1258.
* An authorized run path and durable per-attempt admission: S06 (#82).
* Catalogue schemas and a UI availability state that is not static `planned`: S09, S11 and S13.
* FZKML complete-workload proof stays `unsupported_complete_workload`.

GF-M66 (#178) is not changed here. Its workload/runtime identity readback, its unavailable incomplete RSS and its
rejection of incompatible performance comparisons are implemented in open PR #925, which edits shared reader files
(`experiment-receipt-reader.tsx`, `evidence/experiment/page.tsx`, `experiment-comparison.ts`). That PR stays the
vehicle. Its writer must refresh it from main and get the Required check green; S13 coordinates the shared
readers, and the merge is the repository owner's decision.
