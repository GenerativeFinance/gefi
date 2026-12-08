# GF-M65 retained cancellation lifecycle — Refs #177

Continues existing #924 from `aaf186c41cf8b1c797d527ee2e31e9c58f4490d3`, refreshed with main
`209dbde2054a62e0e4e741f6fc237f3af53fa164` in isolated `codex/s13/177-inventory-receipt`.
#817's producer `avellaneda-stoikov-replay-1.0.0`, quote policy, protocol, report, outcomes and historical
receipts are unchanged. No paired replay, holdout scoring, price generation or order submission is invoked.

## What the existing receipt can establish

The native quote carries `postedAt`, state and `endedAt`, but **does not carry a cancellation-request field**.
The additive `makingQuoteCancellation` contract-reader projection reconstructs that request from the retained
input and fill events under the exact pinned policy. It reports the first later refresh while a quote remains
live, before the quoting horizon. A full fill removes that quote before the same event's refresh. A partial
fill can request cancellation of the remainder. Repeated refreshes do not move the first deadline.

`scheduledEffectiveAt = reconstructed request time + configured cancellation latency`.

The request is labeled `reconstructed_from_retained_input_and_fills`; it is not a native request log or an
exchange acknowledgement. `effectiveCancellationAt` is supplied only when the retained terminal quote state
is `cancelled` and its exact terminal clock agrees with that schedule. A fill superseding the cancellation
has a terminal fill clock and **no** effective cancellation. Pending quotes retain a schedule but no fabricated
terminal clock. The quote horizon stops new quoting; it does not automatically cancel existing quotes.

The existing `makingReceiptView` adds this typed temporal projection per quote. Original quote/fill/financial
fields, the bounded archive and its digest are unchanged. This follow-up exercises the **contract reader**, not
a new browser journey or native API. The existing UI remains unchanged; its older creation/terminal display
and browser evidence do not establish a newly displayed cancellation-request field.

## Independent references and observed results

Temporal contract fragments were frozen at `9a82d324413065c5edaa79b3dd53a00e83b2ef73` before the reader ran:
`fixtures/gfm65-cancellation-lifecycle-v1.json`, SHA-256
`7acf9795bf51058c30eeeab6289a5b0f8f3a50bdd2990bab220b92bba564627b`.
These are manually specified, unadmitted fragments, **not** invented financial producer outputs or new attempts.

| Reference | Creation | Request | Scheduled | Observed effective cancellation | Observed fill | State at quoting horizon |
| --- | --- | --- | --- | --- | --- | --- |
| Independent pending quote | 0 | 1 | 3 | unavailable | none | pending at 2 |
| Independent partial fill | 0 | 1 | 3 | 3 | one of two units at 2 | cancelled by 4 |
| Independent full fill | 0 | 1 | 3 | unavailable | entire quote at 2 | filled at 2 |
| Independent horizon-only | 0 | no request | unavailable | unavailable | none | live at 1 |
| #817 delayed-price-jump/touch, touch-q1 | 0 | 1 | 3 | 3 | none | cancelled |
| #817 delayed-price-jump/touch, touch-q2 | 0 | 1 | 3 | unavailable | entire quote at 2 | filled |
| #817 post-horizon-stale-fill/touch, touch-q1 | 0 | 1 | 3 | unavailable | none | pending at 2 |

All clocks are exact seconds relative to the synthetic tape origin. In the partial reference, the t=2 fill's
refresh does not reset cancellation to t=4. Expiry precedes the t=3 trade, so a fill exactly at t=3 is refused
by the reader's consistency check. The retained horizon tape ends at 2.5 before the t=3 deadline; its pending
state is not treated as cancelled. All source P&L/fill outcomes remain as recorded.

Negative checks cover fill at expiry, mismatched terminal clock, pending after observed expiry, missing refresh
trigger, missing creation/terminal clock, contradictory quantity, ambiguous duplicate event clocks, fill/event
clock mismatch, fill on a refused proposal and an absent selected quote. Missing simulation or cancellation
latency remains unavailable. Zero latency and exact clocks above JavaScript's safe-integer range are checked.
Inputs and all original fields survive JSON round-trip unchanged. No floating conversion of clocks is used.

## Commands and acceptance limits

From `platform/apps/web`, Node 24.22.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/market-making-cancellation.test.mjs src/lib/m8/market-making-receipt.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/check-market-making-cancellation.mjs > /tmp/gfm65-cancellation-readback.json
npm test
npm run typecheck
npm run lint
```

The read-only checker writes stdout, never the original recorder's historical target. Fresh full expected/
observed records and source/runtime identities are retained under `results/gfm65-cancellation-readback/`.
Clean tested source `0ab566f8ccdf83a922a5e536f6b9c883b510b3d0`: **67/67 expected/observed checks**,
**25/25 focused tests** (9 new and 16 preserved), **475/475 normal-entry web tests**, zero failures/skips.
Typecheck passes; lint has zero errors and the existing unused-`dashes` warning. Retained checksums cover the
fresh readback and verification record. Git identities verify unchanged producer/protocol/report/extract,
historical reader/browser evidence and UI component.
No empirical evaluation is performed. Full GF-M65 stays `not_run`, with #177 open.

Remaining integration: the producer's native request/effective-event logging and authenticated clock origin
are absent; the reconstructed trace cannot replace them or a venue acknowledgement. Same-clock ambiguous
events conservatively return unavailable. No reviewed instrument authority, permitted market tape, calibrated
queue/fill/cancel policy, independent empirical uncertainty/tails or current authorized activation/durable
manifest/attempt/result/artifact/rights binding is supplied. The existing public reference is not an admitted
project run. A later owner can expose these projection fields in the UI with its own browser evidence.
