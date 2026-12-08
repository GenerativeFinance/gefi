# GF-M58 staggered unwind receipt checks — Refs #170

Assignment10 starts from refreshed main `83161af03efab8f117efcfba2955c6b2bf0aea70`
in isolated `codex/s13/170-unwind-receipts`. Origin push destination is verified
`https://github.com/GenerativeFinance/gefi.git`. Original issue, comments/claims,
canonical ADR, model specification and current manifest/result/receipt contracts
were inspected; no AGENTS.md exists on current main or its ancestors.

## Existing evidence and boundary

#710 is merged as `6f0fce5f4e8877673d2281e6b4bfaced854b23cd`, exact reviewed
head `c5057038deb6af278dac4d6ef7afd7bab20e27ba`. Its accepted
`pairs-financing-ledger-1.0.0` finances a frozen pair schedule and closes BOTH
legs at one scheduled or recall close. Its source, declaration and reference
receipts are unchanged and SHA-pinned by the new fixture.

#835 is open at exact head `782e630f32bed6503d2ba69c9681444fffbd5d95`.
Read its source and exact retained protocol/report without executing its scorer:
protocol SHA `0ed08cb29c8df2627c1d8826366fb6c3c5010a16bbfd5323a3a5f9878a03880e`;
43,015-byte attempt SHA `af0be139aa8e997c4c80ba432342dbd3ea12c02aeaf749dab9e7423615e8f3c9`.
The original six-primary-tape result remains **inconclusive**, mean
0.001390308700209644, case-bootstrap95% interval
[-0.007397341299790356,0.008725283333333334]. Its simultaneous full-fill
assumption, hedge selection, primary scoring, protocol and attempts stay intact.
It is read-only context, not a runtime dependency or an admitted parent attempt.

No existing PR covers staggered/partial unwind receipt validation. This focused
candidate adds a checker for SUPPLIED synthetic paper fills, not staggered
execution support in the accepted producer, a new trading policy, live orders,
an alternate model registry or an authorized execution route.

## Frozen independent cash references

Fixture `gfm58-unwind-receipt-v1.json` was committed as `bcf4e409` before the
checker ran. One authored five-mark tape has four exit patterns and two
missing-source controls. It is mechanical numerical validation with exact
Fraction expectations, not a holdout or performance population.

USD marks at21:00UTC on2028-01-01 through05:
y=[100,101,103,104,102], x=[50,49,48,47,46]. Initial book cash1000;
long-spread locked quantities y=1,x=-2 unless stated. Entry/exit fees10bps and
separate adverse proportional slippage5bps apply to actual filled notionals.
Borrow0.001 and long funding0.0002 are fractions PER SUPPLIED BAR, not annual
rates or actual-calendar-day accrual. The prior decision timestamp precedes the
entry; no hedge is estimated or selected by this checker.

| Explicit paper fills | Borrow y / x USD | Funding y / x USD | Final cash USD | Open value USD | Marked equity USD | Net book PnL USD |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| y closes atbar2; x atbar4 |0 / .388|.0402 /0|1009.9793|0|1009.9793|9.9793|
| x closes atbar2; y atbar4 |0 / .198|.0816 /0|1005.1234|0|1005.1234|5.1234|
| y closes atbar2; one x unit covered atbar3 |0 / .341|.0402 /0|1055.0938|-46|1009.0938|9.0938|
| Negative hedge: y=-1,x=-2; exits2/4 |.201 / .388|0 /0|1003.8185|0|1003.8185|3.8185|

Independent calculations:

- Short x throughbar4:2×(50+49+48+47)×.001=.388. If x closes atbar2,
  only2×(50+49)×.001=.198. Closing y earlier must not extend its funding:
  (100+101)×.0002=.0402, versus(100+101+103+104)×.0002=.0816.
- Both-short case y borrowing:(100+101)×.001=.201; x remains.388.
  Negative hedge does not force a fictitious long leg or funding charge.
- Partial x cover atbar3 accrues on TWO units overbar2→3 (.096), then ONE
  remaining unit overbar3→4 (.047). Total.1+.098+.096+.047=.341.
- First case gross PnL11 minus fees.395, slippage.1975, borrow.388 and
  funding.0402 gives9.9793. Cash/net are exactly reconciled before posting.
- Residual case realized gross6 plus unrealized gross4 gives10. Costs are
  fees.35+slippage.175+borrow.341+funding.0402=.9062; net book PnL9.0938.
  Cash1055.0938 includes remaining short proceeds and a -46 open liability;
  it is not55.0938 realized profit. No future close or future exit cost is invented.

Each interval(t,t+1] uses quantity remaining AFTER fills at t and the opening
mark/rate at t. Carry is recognized before fills at t+1, so a close includes its
preceding interval and has no later carry. Each leg retains lastExitAt,
closedAt (null while residual remains) and accrualThrough (asOf if still open).
Leap/gap-date tests preserve the declared per-bar convention; no ACT/day-rate
conversion is silently substituted.

Book cash = initial cash − signed fills×prices − fees − slippage − borrow −
funding. Marked equity=cash+signed open marked value. Gross PnL equals realized
entry-basis PnL plus residual unrealized PnL; equity change equals gross less all
recorded costs. No balancing plug or automatic loan flow is permitted. Short
proceeds are BOOK cash with zero rebate, not withdrawable collateral or a
permission to trade. Allocating historical carry between realized/unrealized
NET PnL requires another policy, so that quantity is not invented here.

Internal arithmetic is exact rational. Cash and net book PnL post once with
signed half-even rounding at declared minor digits, within signed64-bit minor
range. Exact legs remain rational strings; independently rounded legs need not
sum to a posted total. The wide guard returns10000000000000999 cents exactly
above JS safe-integer range; no monetary operation uses Number.

Missing active borrow rate or an as-of residual mark returns
`unavailable_missing_input`; unverified cash/equity/PnL stay null. Residual units
remain -1; marked liability stays -46 if its mark is known, otherwise null,
never zero. Missing rates AFTER a leg is already flat are not required by this
receipt checker. This does not change the accepted producer's input contract.

## Shared receipt integration and identity

Python `gfm58_unwind_receipt.check_unwind` validates explicit receipt claims;
it imports no trading model or #835 scoring code. TypeScript `readPairsUnwind`
independently reconstructs the same deterministic cash/quantity/carry identities
with BigInt, then reads the already admitted artifact through the existing
manifest/attempt/result/receipt ports and the existing experiment reader.

The model-version slot associates the unchanged pairs-financing family UNDER
CHECK. The manifest engine explicitly identifies the separate Python checker,
its exact source digest and numerical semantics; artifact role is
`pairs_unwind_receipt_check`. The reader rejects labeling this output as native
joint-close producer execution. Primary experiment staysnot_run and execution
is `paper_receipt_only`, even when numerical receipt reconciliation passes.
#835's inconclusive context cannot be promoted to passed by this checker.

Shared criteria require `receipt-reconciled=1`; `unwind-complete` and
`open-leg-count` are separate observations. An arithmetically valid residual
receipt can pass the check while remaining explicitly open. Missing inputs give
inconclusive. Monetary values stay in the artifact as exact strings, never
unsafe generic scalar metrics. Every selected result binds receipt/asOf/config,
engine, source/environment/model identity, attempt ancestry, artifact bytes and
scope. Byte verification/parsing uses one private snapshot; current access is
checked again after retrieval. Historical residual receipts cannot be overwritten
or relabeled as later flat receipts.

Tests use actual shared REFERENCE IN-MEMORY repositories and synthetic identities,
not production activation, durable data admission, authentic market fills or a
permission grant. Dataset arrays are empty; no rights-bearing snapshot is forged.

## Actual tests, failures and reproduction

Normal counted Python entry `platform/ci/run.py:run_python_suite`, pattern
`test_gfm58_unwind_receipt.py`: **18/18**, zero failed/skipped. Normal API entry:
**14/14**; API typecheck passes. Existing shared manifest/evidence tests:**29/29**.
Cases cover exact per-leg costs, residual/partial cash, two-short and zero hedge,
negative/zero cash, wide monetary posting, missing/zero/negative/contradictory
inputs, UTC/date boundaries, same-close entry/exit, forged claims and immutability.

A development guard test initially recorded13passed/1failed: a fully rehashed
negative-borrow receipt had coherent cash math and passed the first TS reader,
while the Python checker rejected that invalid rate. The reader now enforces the
same nonnegative rate/cost, value, hedge and signed64-bit posting bounds.
The unchanged regression passes; no assertion or tolerance was weakened.
Failure log/source digest and final output evidence are retained separately.

From repository root (actual locked Python3.12.16):

```sh
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_gfm58_unwind_receipt.py -v
PYTHONPATH=platform/evaluation python -B platform/evaluation/gfm58_unwind_receipt.py
```

From `platform/apps/api`:

```sh
TEST_PAIRS_UNWIND_PYTHON=/path/to/locked/python npm test -- src/model-results/pairs-unwind-readback.test.mjs
npm run typecheck
```

From `platform/packages/schemas`:
`npm test -- src/domain/manifests.test.ts src/domain/evidence.test.ts`.

`results/gfm58-unwind-receipt/` retains clean-source commands/environment,
complete exact outputs and seven shared receipt/readback bundles (six fixed
cases plus the hand-specified wide initial-cash shift). No original parent
producer or registered primary study is executed locally. Full hosted CI may
run unchanged development/regression suites; their counts/status are reported
separately for the actual published candidate.

## Acceptance still open

#170 remains open. Full GF-M58 empirical experiment isnot_run; #835 remains
inconclusive. This validates supplied paper receipt arithmetic, not hedge
selection, prediction, calibrated uncertainty, authentic fill/borrow sources,
execution liquidity, margin/collateral, rehypothecation, withdrawal permission or
future liquidation cost. No native staggered execution capability is claimed.

S01/model owners must supply reviewed per-leg fill/partial-close, source/borrow/
collateral policies, the actual execution/receipt source, exact-version model and
checker activation plus durable CURRENT authorized port binding. Existing
registry/admission/UI owners retain those paths. Permitted point-in-time market
histories, empirical validation, genuine workspace exposure and recovery are
still required for complete original acceptance. No new API route, shared schema,
CI exception, protection change or excluded-system work is included.
