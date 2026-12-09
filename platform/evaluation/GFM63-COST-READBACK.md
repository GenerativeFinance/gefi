# GF-M63 retained roll costs — Refs #175

Continues owned #923 from `0924a5280ab9296de8bb6212e28aa71ba0eb5bab`, refreshed with main
`209dbde2054a62e0e4e741f6fc237f3af53fa164` in isolated `codex/s13/175-contract-exit-reader`.
The registered #812 strategy, source fixtures, accepted producers and complete retained attempt are unchanged.
**No replay or holdout rescoring occurs.** The selected `held-signed-zero-marks` episode is a public authored
synthetic later-period case, not blinded or empirical out-of-sample evidence.

## Consumer discrepancy and correction

The earlier projection preserved gross/total-cost/net correctly but omitted the six-line fee/funding breakdown
and raw signed bid/ask marks. The local consumer projection is now explicitly **v2** and carries those retained
fields, exact unit metadata and the narrower attribution result. The producer versions and shared contracts
do not change. `calendarFinancialReadback` reconciles whole-case and per-segment costs/P&L using BigInt
rationals, and the existing `calendarContractView` returns that projection as `financial`.

Missing or contradictory cost fields return unavailable, never zero. A blocked or excluded case has no completed
P&L, even if some costs are known. Ledger currency, underlying unit and minor digits must match the whole case.
The source-signed quotes remain decimal strings; no Number conversion or positive-price shift is introduced.
This is contract-reader acceptance, not a new UI or authorized-run path. The existing UI component is unchanged;
the old browser evidence is preserved and is not new browser acceptance for these additional reader fields.

## Independently reconciled selected case

Expected arithmetic was frozen before consumer execution at `46c379bf` in
`fixtures/gfm63-cost-readback-v1.json`, SHA-256
`d632d4586449fb1fe377954ffda9037298ab620ff126894fb4368a9e53cd06e1`.
These are fixed bookkeeping references, not a new quantitative experiment or population.

All amounts below are USD major units, with 2 minor digits; contract multipliers are 1,000 bbl/contract.

- NEAR short: −1,000 × (−1 − (−2)) = −1,000 USD.
- FAR long over both segments: 1,000 × (2 − 1) = +1,000 USD.
- NEXT short after roll: −1,000 × (−2 − 0) = +2,000 USD.
- Gross = **2,000 USD**.

| Retained cost line | First segment | Second segment | Whole case |
| --- | ---: | ---: | ---: |
| Entry crossing | 20 | 0 | 20 |
| Exit crossing | 0 | 20 | 20 |
| Fees | 8 | 4 | 12 |
| Slippage | 20 | 10 | 30 |
| Margin funding | 4 | 2 | 6 |
| Roll crossing cost | 20 | 0 | 20 |
| Total | 72 | 36 | **108** |

Segment net −1,072 + 2,964 = **1,892 USD**, also gross 2,000 − total costs 108.
Financing is the explicit total scenario amount **6 USD**, not an interest rate or a finding of funding feasibility.

The retained attribution producer includes crossing and fees only: 60 + 12 = 72 USD, net **1,928 USD**.
Its 36 USD difference from strategy net is exactly omitted slippage 30 + funding 6. Both results retain their
own cost scope; attribution net is never substituted for strategy net and roll crossing is counted once.

Signed quote references survive byte-for-byte: NEAR entry bid/ask −2.01/−1.99; NEXT roll −0.01/+0.01
(zero mid); NEXT exit −2.01/−1.99 USD/bbl. The four retained curve-slope fractions are exactly
**1095/62, 365/31, 365/31, 1460/31 USD/bbl/calendar-year**. Their denominators are not dollar or return
denominators. Spread is USD/bbl; position units are bbl; multiplier is bbl/contract. No slope is labeled an APR.
All four log-carry records remain `unavailable`, value `null`, reason `NONPOSITIVE_FUTURES_PRICE`.

## Reproduction and evidence

From `platform/apps/web`, Node 24.22.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/calendar-cost-readback.test.mjs src/lib/m8/calendar-contracts.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/check-calendar-cost-readback.mjs > /tmp/gfm63-cost-readback.json
npm test
npm run typecheck
npm run lint
```

The checker reads retained outputs only and writes stdout. It never invokes the producer, strategy runner or
scorer, nor overwrites the earlier recorder target. Complete expected/observed comparisons, source/runtime
identity, actual test results and checksums are retained under `results/gfm63-cost-readback/`.
Clean tested source `5ec2e47a4644a137f1166ea89b87c11c6b1e3951`: **53/53 expected/observed checks**,
**22/22 focused tests** (6 new and 16 preserved), **472/472 normal web tests**, zero failures/skips.
Typecheck passes; lint has zero errors and the existing unused-`dashes` warning. A recursive comparison verifies
all **1,440 prior payload values** remain identical apart from the explicit schema version; only financial
fields were added. Preserved Git object identities and two fresh evidence checksums are recorded.
Negative controls include missing fees, changed funding, currency/underlying/minor-digit mismatch, missing
boundary mark, wrong slope denominator, false carry availability, missing result and changed result identity.
All nine source records retain their original financial values and classifications; v1's source extract is
available at the prior #923 head and its historical observation/browser files remain byte-identical.

#812 report SHA-256 remains `647d4e20ca63c283994386be18ceb0f0a4ac747717f8dd5fa61799c031efdf1c`.
Registration `c7bbb238b558c3f6395b82cfa93fbe20cdc46e75`, strategy and all prior attempts/outcomes are preserved.
Scoped synthetic mechanics remain `passed`; shared admission remains `not_admitted`; empirical GF-M63 stays
`not_run`. #175 remains open for qualified contract/session/settlement metadata, reviewed roll-window authority,
permitted point-in-time market data and independent empirical validation, measured costs/liquidation/funding
and margin feasibility, and authorized durable model/snapshot/run/attempt/result/artifact/rights binding.
