# GF-M65 inventory-limit receipt readback

Refs #177. This bounded delivery adds model-specific readback within the canonical TypeScript app, plus independent small Python numerical controls. It does not change the accepted producer, repeat the paired fill study as a new attempt, create a shared result contract or enable execution. All inputs and findings are public authored synthetic numerical evidence. Keep #177 open.

## Revisions and source evidence

Main base `1b07b925c7b99dc8866fe386c11c2e007bf211c2` contains #817 merge `989e49766d8668907c4061ff384aebbbce5dc9e2`. Its exact head is `9a8577cbf20875cf48d8a7f61599da85db67b825`. The source producer remains `avellaneda-stoikov-replay-1.0.0`, with `market_making.py` SHA-256 `a22e489e1b8b76232d9cc239a8cb2c8510e523d9703b4e037e689dac7983e77d` and the original import closure. Declaration #730 at `2fef6a805ea18e43814181f0db9a089ee23f9196` is reused.

| Frozen source | SHA-256 |
|---|---|
| `protocols/gfm65-paper-quoting-v1.json` | `e05b1e9ca45fb4400d783eb29e5b2352e15a2106de430942a486e4a7d7872362` |
| `results/gfm65-paper-quoting-v1.json` | `e9d6294b720f39f2cca10f5d2c9b1c6be374608ce52ebe5440b18b6e3569534b` |
| `services/quant-engine/declarations/avellaneda-stoikov-replay-1.0.0.json` | `35b2c4304fd38d133432766e61f14fae5be5ab8c9c1a28a71eb6243a2cab37a0` |
| New `fixtures/gfm65-inventory-reader-v1.json` | `86a6c6d96467b40c3ede4b43aa33f8db0053e6e8ab7b4aac03c3488cfbd384e0` |
| New `results/gfm65-inventory-reader/producer-controls.json` | `8759e577bdc72c5fced8ef8fee7c5a3274f4a7e434aa386010ad3df24e2a8c40` |

The new independent expectations were committed at `98e72d1e` before producer execution. Numerical observations and their recorder/tests were committed at `b96fd3a8a615e7801e8894de990dd88b9691f9ce`. Exact web source and reader-recorder revision tested in the production browser: `44e9f2c94d33f5fd930288c44ce2f155fb1f8eeb`. The model-specific web payload SHA-256 is `180819b236b2f906255d9f244530c5696bf98b4b3d51296039232f7af9979ef2`.

## Consumer behavior

Open **Evaluation → Inspect paper quote limits and refusals**, route `/evaluation/quoting-reference`. Choose one of ten original paired records or four separately labeled controls. Draft selection retains the previously displayed identity until **Inspect receipt** is submitted. Enter submits and focuses the displayed receipt heading. A nonexistent `?record=absent` has a recoverable unavailable state; it never becomes an empty fill result.

Every quote proposal retains ID, side, original state, exact price, decision clock, terminal/refusal clock and unit quantities. The reader binds the original inventory cap, configuration SHA-256 and instrument to those decisions. It matches each exact proposal time to a unique input event, and reconstructs inventory at the proposal from the retained initial position and earlier/current-event signed fills. Missing or ambiguous clock context refuses readback.

Policy-triggered quote refreshes show the prior same-side proposal, its exact price, whether price changed, current inventory and event identity. An **inventory-event refresh** means a fill preceded the proposal at that event; it does not attribute the entire price difference to inventory alone. Remaining horizon, mid and inventory can change together. The archive has no isolated causal attribution or externally forced-quote-change flag. Original reservation-price/spread diagnostics are displayed as recorded floating values, not newly recomputed prices.

Three levels stay separate:

| Level | Meaning | Time and fill treatment |
|---|---|---|
| Configuration refused | `INITIAL_INVENTORY_LIMIT` or missing required configuration | Before event replay; no market-event time, quote, fill ledger, financial output or fill-rate denominator. Missing cap is unavailable, not zero. |
| Quote-policy refusal | `suppressed_inventory_limit`, `rejected_invalid_price`, `rejected_self_cross` | Original proposal/refusal clock and configured cap remain visible. A refused proposal was never posted. |
| Trade non-fill | Recorded market trade has zero allocated fills under the declared policy | Exact trade time, received/filled/unfilled units and available reason. This is not configuration refusal. |

All 19 original quote-policy refusals are carried through. Original #817 independent audit reasons (including `strict_through_at_touch` and `no_live_quote_on_side`) remain attributed to that audit. Native producer controls contain fills and quotes but **no per-trade outcome-reason field**. Their zero allocations are visible, while the missing reason remains `reason_unavailable_in_native_output`; the reader does not copy the hand-written expected reason into an observed producer field.

`inventoryLimit` and positions are integer instrument units, time is exact seconds relative to the supplied tape origin, prices are synthetic currency per instrument unit, and cash/P&L is synthetic currency units. No authenticated wall-clock origin or ISO currency is supplied. Exact rational monetary/clock strings never pass through JavaScript Number. A quote still unfilled at tape end keeps null terminal time, not an invented cancellation or fill.

## Independently reconciled two-limit controls

Both controls use mid 100 at t=0, sells at 90 at t=1 and t=2, and mid 100 at t=3. Quote size 1, initial cash/position 0, tick 0.01, risk aversion 0.1, volatility 1, liquidity K 1.5, horizon 10 seconds and zero cancellation latency are fixed. Only the cap changes. One touch variant is used; no fitted parameter, historical sample, holdout or paired-fill rescore is introduced.

| Control | Fills | Exact cash | Final position | Mark-to-mid P&L | Original posted-size fill rate | Bid refusal times |
|---|---:|---:|---:|---:|---:|---|
| Cap 1 | 1 at 98.85 | −98.85 | +1 | 1.15 | 1/4 | t=1, t=3 |
| Cap 2 | 1 at 98.85; 1 at 98.00 | −196.85 | +2 | 3.15 | 2/6 = 1/3 | t=2, t=3 |

At t=1 the reservation is 99.1 and total spread 2.190770422751423…; outward tick placement gives bid 98.00 and ask 100.20. Under cap 1 the bid is suppressed, while under cap 2 it is posted and later fills. After the second fill under cap 2, the t=2 reservation is 98.4 and spread 2.090770422751423…; the ask is 99.45. At the final mid 100, cash + position × mid reconciles exactly. These are four-event arithmetic controls; no fees, empirical execution quality or investment profitability were evaluated.

The other two controls set initial inventory 2 against cap 1, or omit the cap. They retain `configuration_refused` as a **local diagnostic/readback state**, not a new `ExperimentResult.status`. Both have null output and null event time. No shared status schema changed.

## Archived study preservation and admission boundary

#817 registration `232fbc64ce98761bc9dbce3b092e82ac043b1d7a`, attempt `paired-quote-fixtures-001`, ten original runs, all quote/fill/P&L outcomes and per-case output digests remain unchanged. Delayed-jump touch retains total −5.85; strict through retains zero fills and zero P&L. Saturation retains touch −6.85 and through −7.00. The all-refused tape retains null fill rate; the instant-cancel tape retains an actual zero fill rate with posted quotes; the horizon case retains an unavailable markout. No archived zero is converted to missing or missing value to zero.

The new builder/reader/recorder read #817 bytes only and make **zero calls** to its producer or study runner. The tiny Python controls execute the unchanged producer on their new four-event inputs only. Existing repository CI may independently run its already-collected archive-verification tests; that is not a new attempt or a replacement outcome. Full empirical GF-M65 stays **not_run**.

The existing shared reader (`checkExperimentReceipt`) was inspected and tested: it correctly rejects the raw #817 report, which lacks a bound `RunManifest`, `ExperimentPlan`, `ExperimentResult`, attempt and artifact-receipt bundle. This read-only model-specific projection is **not shared admission** and creates no alternate registry, mutable ledger or issuer. Authorized workspace activation, permitted dataset rights and durable per-attempt artifact admission remain with their owners.

## Actual checks and reproduction

On CPython 3.11.16 macOS, from repository root:

```sh
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p test_m65_inventory_receipt.py -v
```

**4/4** focused methods passed. Two valid configurations and two pre-replay refusals matched **83/83** independent checks. Source/import closure and declaration pins verified. To generate a new retained diagnostic in a fresh checkout, use `build_m65_inventory_receipt.py` with the same PYTHONPATH; it deliberately refuses to overwrite an existing observation file. No old study-scoring command is needed.

From `platform/apps/web`, Node 24.22.3 and frozen dependencies:

```sh
node scripts/build-market-making-receipt.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/market-making-receipt.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
node --import ./scripts/ts-extension-hook.mjs scripts/record-market-making-receipt.mjs
npm run build:pages
```

**16/16** focused reader tests and **373/373** normal web tests passed. Typecheck, lint and production build passed; lint has one existing unrelated unused `dashes` warning. The recorder retained complete readback for **14 records** (10 archive, 4 controls), including 19 archived quote refusals, with zero producer/study calls. Missing/modified source/version/configuration/clock/unit/fill/P&L evidence is refused. Exact large-money and repeating-rational tests avoid unsafe numeric conversion. Input and retained output immutability is checked.

Connected Chrome against the local **production** build passed **147/147** assertions in **29** observations at 1440/1024/390, no overflow or console errors. Success/recovery covers both caps, expanded exact clock/cap/position/refusal details, configuration refusal, missing cap, distinct null/zero fill rate, negative archived outcomes, missing result recovery, keyboard selection/submit/disclosure focus, pending-selection identity and evaluation index/return navigation. `results/gfm65-inventory-reader/` retains raw observations and desktop/tablet/phone screenshots. Pages packaging passed with OpenNext 1.20.19 and locked Wrangler 4.171.0: 223 assets, worker 7,433.58 KiB / 1,631.57 KiB gzip, offline dry-run successful; no deployment was performed by that command. Hosted CI/preview readback is reported separately against the exact pushed head.

The additional normal tsx regression `tsx --test ../../ci/tests/model-declarations.test.mts` from `platform/apps/api` reproduces the existing #773 discovery error: `declaration_invalid:trade-document-review-1.0.0-input.json:kind` (4 tests, 3 passed / 1 failed). Shared declaration discovery and the raw document fixture are unchanged. This blocker must not be hidden as an environment failure or bypassed by weakening discovery.

## Remaining issue criteria

The unchanged model declaration and numerical controls cover their existing bounded semantics. This slice supplies meaningful collected receipt tests and truthful shared-web presentation, but **does not satisfy full #177 acceptance**. Needed: permitted point-in-time quotes/trades; empirically defensible fill, queue and cancellation assumptions; independent registered market population with uncertainty/tails; authenticated time/currency/source policy as applicable; reviewed configuration/instrument authority; authorized workspace execution, durable shared result/attempt/receipt admission and product availability. No exchange connectivity or order placement was added. Use `Refs #177` and leave the issue open.
