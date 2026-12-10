# GF-M63 fixed calendar-rule replay

Refs #175. **Passed synthetic numerical mechanics; not historical performance,
an optimizer acceptance, a production activation or a trading recommendation.**
The public fixture authors knew the expected answers. Its later calendar-labelled
periods are not a blinded empirical holdout. No fitting or parameter selection
took place and no random generator/seed was used.

## Registered before implementation and scoring

Base main: `9060ef91` (full SHA in the protocol).
Registration `c7bbb238b558c3f6395b82cfa93fbe20cdc46e75` was committed, pushed and
read back through GitHub **before** implementation `24f0a4ed46dd55390b1bb6840e06a97b97c9232b`.
The registration contains the entire rule, independent cash-flow fixture builder,
all eight fixture inputs/expected answers, dates, exclusions, baselines and eight
zero-error criteria. No oracle imports/calls a GeFi producer. The CLI verifies the
Git ancestry and unchanged registration bytes before a recorded attempt.

| Identity | SHA-256 |
|---|---|
| `protocols/gfm63-fixed-calendar-replay-v1.json` | `70381ccf1cf6948cec0833d72e812bf9b4270a1332c90639114f4b1d0eac570c` |
| `fixtures/gfm63-calendar-replay-v1.json` | `0beba1500d5056a9d0d56a7774a352a0e0395608ceaa4693cef91c7d6b122c93` |
| `final-attempt-1.json` | `647d4e20ca63c283994386be18ceb0f0a4ac747717f8dd5fa61799c031efdf1c` |
| signed-marks producer | `dd8cf02cfbfe52e987e3654b95163e93ddd473622bb9cc52f1518779e633e783` |
| roll-attribution producer | `50ff21997d8b5bf27e7f7f2dc5ddd7eeeea7b2c9003a581e2bf326ac6481d379` |

Main contains `calendar-spread-1.0.1`, `calendar-spread-attribution-1.0.0` and
#723's `futures-calendar-marks-1.0.0`. The new replay uses the **last two exact
producers**, without editing either, their imports, accepted declarations or
previous receipts. The first is inventoried as the separate positive-price/
option pricer; it is not substituted for signed futures marks.

## Fixed rule and assumptions

All money is USD; futures are synthetic named contracts quoted in USD/bbl.
Always long FAR/short NEAR with exactly 1,000 underlying units per leg. Contract
quantities are `1000 / multiplier`, integral only. Ordinary multipliers are
1,000/1,000/1,000; the unequal NEAR/FAR/NEXT case uses1,000/500/250, so quantities
are−1/+2 initially and−4/+2 after rolling. Equal contract counts are deliberately
refused by the old signed ledger when underlying units fail to balance.

Roll the short leg on the first supplied mark date on/after original NEAR expiry
minus10 **calendar** days; select the next expiry strictly between NEAR and FAR
using contract metadata, not prices. Entry is the first mark; exit is the fourth,
three calendar days later. Every segment exit must be strictly before both
exclusive `exitBeforeDate` values; cutoff≤expiry≤deliveryStart≤deliveryEnd and
delivery windows cannot overlap. A known late roll is excluded before entry.
These dates are synthetic assumptions, not verified exchange notice/session or
holiday rules. Marks on a closed contract never enter the rolled position's PnL.

At each action, quotes and ADV must already be available. Order size may consume
at most25% of the displayed side and5% of declared ADV: shown≥4×contracts and
ADV≥20×contracts. Entry checks use entry information only. The roll pair is
preflighted together; a failed leg means no roll pair fill is assumed. If the
future roll/exit is unavailable, keep the still-open holdings and known costs;
completed strategy PnL is **null**, not zero. A partial signed mark observation
is not liquidation or a completed net return. No queue, partial-fill, execution
uncertainty or emergency liquidation model is invented.

Conditional simulated fills take the quoted side. The full bid/ask width is
$0.02/unit; per-trade fees are$2/contract; additional slippage is$0.005/underlying
unit/trade; scenario funding is$2/calendar day. Funding is an explicit scenario
charge, not a computed margin requirement or evidence of financing solvency.
The signed ledger's six cost lines are retained; roll crossing goes only into
`rollCostMajor`, while roll fees and slippage remain in their own lines. Costs
are allocated to the appropriate signed-ledger segment without artificially
closing/reopening FAR at the roll boundary. Existing half-even posting is reused;
all frozen cash flows are exact cents and have zero rounding residual.

Baseline: hold the original unit-neutral NEAR/FAR through the same exit, with
identical cost/liquidity rules **only if that exit is safe**. Pair only completed
comparable windows; report missing baselines separately. A zero-exposure cash
baseline is shown as zero gross/net/costs, not as an assumed fill.

**Gross roll contribution** is rolled gross PnL minus safe no-roll gross PnL.
Net contribution is the analogous difference after costs. The replacement's
`newMinusOldMid` is a separate price-level gap, never recognized as profit.
For example, the development level-gap case has a$4/unit roll gap, zero gross
PnL and zero gross roll contribution, but loses$34 relative to no roll in costs.

## Actual outcome

One registered final attempt,8 episodes (2 development,6 later-period controls),
30 recorded producer calls. Each call is reexecuted for repeatability, giving
60 actual engine invocations in the attempt. Two recorded calls are controlled
refusals;17 computed signed-ledger calls yield34 curve endpoints. The complete
input/output of every recorded call is retained in `final-attempt-1.json`.

All eight predeclared error criteria are zero:168 detailed expected/observed
checks,34 curve-domain/reference comparisons and30 replay/immutability checks.
These are per-criterion observation counts, not independent statistical samples
or a claim of232 distinct market observations. In particular,11 liquidity/
cutoff episode/control checks cover the8 named source episodes.

| Synthetic held-out-period case | Gross | Costs | Net | Gross roll contribution | Net roll contribution |
|---|---:|---:|---:|---:|---:|
| Seasonal reversal |−3,000|108|−3,108|3,000|2,966|
| Unequal contract sizes |2,000|124|1,876|0|−46|
| Signed/zero marks |2,000|108|1,892|4,000|3,966|
| **Paired completed total, n=3** |**1,000**|**340**|**660**|**7,000**|**6,886**|

The paired no-roll baseline has gross−6,000, costs226, net−6,226. The rolled
cost340 decomposes into entry crossing60, exit crossing60, fees52, slippage90,
funding18 and roll crossing60. Development results remain visible: gross500,
cost216, net284 versus baseline net352; net roll contribution−68.

The other three later-period cases remain in the population:

- Delivery breach: excluded before entry; the signed ledger explicitly refuses
  the planned exit at its exclusive cutoff.
- Thin entry quote: excluded before entry by the displayed-side floor.
- Thin replacement quote: entry was eligible, but the roll is blocked. Original
  NEAR−1/FAR+1 remain open, with$38 known costs through the block and a separate
  partial mark observation. No completed strategy net PnL or paired contribution
  is reported. Its safe no-roll comparator exists, but is not silently pooled
  into the three-pair comparison.

The negative and zero marks remain unchanged in spreads and exact PnL. Log carry
is unavailable whenever either price is nonpositive, even if a ratio could be
positive. `verification/independent-carry-readback.json` retains complete expected
and observed values for all34 curves:29 positive-domain comparisons and5 exact
unavailable outcomes. Independent CPython Decimal logarithms use60 digits and
absolute tolerance1e-12; maximum observed difference is1.1964035837825372e-15.
No spreadsheet engine was executed or claimed.

## Held-out-period stability

Development periods are January and July2026; the six later synthetic panels
are January/March/May/July/September/November2027, each4th–7th day inclusive.
No prices from those later panels select direction, size or roll date.

Stability uses **fixed original FAR-minus-NEAR contract identities**, not a
stitched level series across rolls. Its registered population is all four valid-
contract, entry-eligible later panels, **including the blocked roll**; the
delivery and entry-liquidity exclusions are separately counted. It has12 daily
transitions. One-step persistence MAE is$1/unit versus$1/12 in development:
**12× worse**. Largest adjacent change is$3/unit;10/12 changes fall within the
predeclared$1/unit descriptive band; one nonzero-level sign reversal occurs.
There is no performance/stability acceptance threshold, calibrated forecast or
meaningful sampling interval for these four authored panels. Positive aggregate
conditional PnL cannot erase the seasonal loss, development underperformance,
blocked position or adverse stability comparison.

## Verification and reproduction

From repository root, Python3.11+ with existing test dependencies:

```sh
python platform/evaluation/gfm63_calendar_rule_replay.py --replay platform/evaluation/results/gfm63-fixed-calendar-replay/final-attempt-1.json
PYTHONPATH=platform/evaluation:platform/evaluation/tests:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest test_gfm63_calendar_rule_replay test_m63_calendar_spread test_m63_calendar_roll_attribution test_m63_futures_calendar_marks test_futures_calendar_marks_declaration -v
```

CLI replay requires full Git history to verify registration ancestry. It never
overwrites an attempt. The original measurement command used `--out` with the
same path, which now refuses a second write. A `.started.json` marker preserves
attempt identity even if execution fails. The protocol and frozen source pins
must remain unchanged; a new candidate/data population needs its own version
and declared evaluation treatment.

Actual local execution: CPython3.11.16, macOS26.5.2 arm64;0.06343s wall,
28,606,464bytes peak process RSS. SIGALRM enforces30s; memory is observed, not
OS-isolated. No network/GPU is used.39 focused Python methods pass, including
17 new collected replay methods; all5 existing shared-discovery tests pass.
Raw logs, exact commands and source/file digests are in `verification/`.

From `platform/apps/api`, run the existing shared TypeScript consumer:

```sh
node --import tsx ../../evaluation/results/gfm63-fixed-calendar-replay/verification/verify-shared-study.mts
node --import tsx --test ../../ci/tests/registered-studies.test.mts
```

This validates all8 existing shared Criterion/Metric projections and reproduces
their passed outcome. Discovery reports **`not_admitted`**. It is not an
authorized project ExperimentResult, activation or durable snapshot admission.
No shared CI/schema, registry, API/database or UI implementation changes.

The previous9-case/20-check calendar study is reexecuted through its existing
canonical owner checker and passes. A separate **bare exact archive assertion
fails on five old option price/Greek float diagnostics**; a clean extraction of
starting main reproduces those differences exactly (maximum about7.4e-11).
`s06_model_references.FLOAT_DIAGNOSTICS` already includes calendar-spread and
requires every independent check without exact complete-float archive equality.
That policy, tests, producer and archives were not changed. Both the raw
diagnostic and canonical result are retained under `verification/`.

## Remaining evidence and ownership

#175 remains open. Full model acceptance needs permitted point-in-time historical
quotes/depth/ADV, reviewed contract multipliers/notice/delivery/session calendars,
market cost/latency/partial-fill and liquidation evidence, margin/variation-margin
and financing feasibility, independent out-of-sample seasonal/risk validation,
and S01/S02 authorized source/snapshot/run/attempt/artifact admission plus product
availability. No exchange connectivity or live execution exists. The full
empirical GF-M63 study remains `not_run`; this separately identified
GF-M63-SYN-ROLL study is only a passed authored numerical replay. Preserve both
scopes and all negative/blocked outcomes when integrating it.
