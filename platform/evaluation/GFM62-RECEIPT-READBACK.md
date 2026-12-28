# GF-M62 retained-receipt readback (Refs #174)

**Scope:** synthetic numerical receipt conformance only. Empirical GF-M62 stays `not_run`. This readback does not
use any permitted quote, authorized execution, routing, realized opportunity or market measurement, and it does
not claim any of them. Complete-workload proof stays unsupported.

## What was missing

Main already pinned the two retained GF-M62 receipts by digest: the closed declaration
`fx-triangular-cycle-1.0.0.json` (`archivedObservations`, `independentInputs`) and the
`fx-declaration-2026-12-07/manifest.json` file list. The registered #1002 experiment recomputes every cycle with
exact rationals, but it checks a fresh producer run, not the recorded values. Nothing on main read back the
values inside the receipts.

## What this adds

`evaluation/gfm62_receipt_readback.py` is read-only. It does not import `gefi_quant`, `gfm_experiments` or
`gfm_measures`; a static import check enforces this. It never runs the producer and never writes to a receipt,
protocol or pinned output. It does three things:

1. **Pin check.** The five source files must match their digests byte for byte. The receipts are checked against
   the declaration pins, the manifest's `independentEvidencePins`, `files` and `declarationSha256`, and the
   study's own `inputSha256`. A digest or path mismatch fails the readback.
2. **Independent recomputation.** Every recorded output is recomputed with exact `Fraction`s from its recorded
   input. The recomputation is separate from both the producer and the #1002 measure, and it follows the declared
   conventions:
   - **Bid/ask orientation.** Converting base to quote sells base at the bid: rate `bid * (1 - fee)`. Converting
     quote to base buys base at the ask: rate `(1 - fee) / ask`.
   - **Reciprocal conversion.** Only quoted pairs are used. A missing pair is never synthesised from a reciprocal
     or a cross.
   - **Quantity limits.** `bidSize` bounds the base input. `askSize` bounds the base bought before the output
     fee, so the input bound is `askSize * ask`. The binding leg is expressed in start currency.
   - **Stale legs.** `age = asOf + latency - timestamp`, and a leg is stale only when `age > maxQuoteAgeMs`
     (equal counts as fresh). Latency scenarios are absolute alternatives.
   - **Net after cost.** `netBps = (grossFactorAfterFees - 1) * 10000`. Status is `opportunity` only if no leg is
     stale, `net > minNetBps` and the executed notional is positive.
   - **Partial fills.** Final amount and P&L exclude the residual. The residual inventory stays in its own
     currency with `residualValuation = not_marked_requires_separate_quote` and no extra mark field.
3. **Field-by-field comparison.** The recorded values are compared with the recomputation:
   - per leg: from, to, quoteId, executable side, that the quote quotes that pair, and exact input and output;
   - per cycle: grossFactorAfterFees, netBps, limitingStartNotional, executedStartNotional, finalAmount,
     netPnLStartCurrency, quoteAgesMs, staleQuoteIds, maxQuoteAgeMs, latencySensitivity and status;
   - partial-fill finals, P&L and residuals;
   - opportunityCount and staleRejectionCount;
   - the decimal `value` beside each exact rational;
   - the echoed input and status labels (`not_run`, `simulated_only`, `research_simulation_only`);
   - the 25 recorded hand checks, re-evaluated against the recorded outputs;
   - every recorded refusal and `observedException`.

   Explicit reciprocal checks cover four more points. Both directions of `consistent-round-trip` have a gross
   factor of exactly 1. Each zero-fee `bid == ask` quote converts there and back to exactly 1. `no-inverse-synthesis`
   has no EUR/GBP quote and records no cycle. Its recorded code is `NO_SUPPORTED_CYCLE`, the code the frozen study
   and the #1002 protocol expect; `UNSUPPORTED_CONVERSION` is only the producer's internal per-leg error.

## Retained result

`evaluation/results/gfm62-receipt-readback/readback.json` was written by
`python3 evaluation/gfm62_receipt_readback.py --write`, run from `platform/` on Python 3.13.18. The git head was
base `7ea8ec5531817c3022e870ff180d952d09533ff6`, with the new readback files not yet committed, so
`workingTreeCleanAtRecording` is false. The module digest `moduleSha256` identifies the source that ran.

| Count | Value |
| --- | --- |
| Study cases / declaration scenarios | 7 / 9 |
| Computed outputs / refusals (incl. 2 observedException, 1 blocked proof request, 1 no cycle) | 12 / 4 |
| Cycles / legs / partial-fill rows | 24 / 72 / 14 |
| Recorded hand checks re-evaluated | 25 |
| Fields compared | 1368 |
| Mismatches / pin failures | **0 / 0** |

Fields compared, by kind: amount 168, display-value 316, enumeration 24, hand-check 25, legs 240, metadata 77,
net-after-cost 72, partial 66, quantity-limit 48, reciprocal 80, residual-unmarked 28, side 72, stale 96,
status 56.

The receipt files read (SHA-256), unchanged:

- `fx-triangular-2026-12-04-observed.json`: `6d6dabbe626002b01f4e9148e9d749b6e19ac37dc13b8a51d22407f3f8be0ec2`
- `fx-triangular-2026-12-04-inputs.json`: `5fabb29cf2ad6b9cde1509ca7f6704bc924b702f7546f46b89226b518d26b9f8`
- `fx-declaration-2026-12-07/observed-scenarios.json`: `e4cbbcca0b618e2bb35b0a19dc59736a93744cbf50b8a3105ef6f5c4faf89ab9`
- `fx-declaration-2026-12-07/manifest.json`: `2bd1008161d784b5af7f1b348f68a55872cefd168f2d76d01c91a31456727db6`
- `declarations/fx-triangular-cycle-1.0.0.json`: `83246512c475a0922cc049a41948670c560abd489844c0f9e8430d4424da8a04`

The recorded synthetic passed checks are preserved as they are. No receipt, protocol, declaration, producer or
attempt was changed.

## Tests

`evaluation/tests/test_gfm62_receipt_readback.py` is collected by the existing `python-evaluation-tests` group in
`ci/run.py`. It has 12 tests:

- the full-population readback, with the exact counts above and a check that no source file changed on disk;
- the retained result equals a fresh readback;
- the side, reciprocal and limit conventions on a synthetic quote;
- the stale boundary: `age == maxQuoteAgeMs` reads back as fresh, and relabelling it stale is detected.

Tamper negatives run on in-memory copies only. Each must be detected:

- a swapped bid/ask side, both as a label and as a bid-priced output;
- an ask limit inflated by using the post-fee output;
- a stale row relabelled as an opportunity;
- an altered net-after-cost bps value, or a drifted display value;
- an invented residual mark, either as a valuation label or as an extra field;
- a cycle formed without a quoted pair;
- a digest mismatch on each receipt.

The receipts hold no `age == max` row, so the boundary is covered only by that in-memory test.

## Still blocked, and who decides

- Permitted synchronized three-leg FX quotes and fee terms, with data rights and a snapshot. Decided by the
  repository owner (#85; data classes #1255/#1257); dataset rights sit with S07.
- An authorized run path, with durable manifest/attempt/result/artifact binding and registry version activation.
  Owned by S06 (run/export APIs) and S04 (API/persistence, #82), with registry integration by S09/S13.
- A preregistered empirical study with split, cutoff, baseline and thresholds, under the owner's #1257 threshold
  policy. Owned by the evaluation/reference-admission owner. Until then empirical GF-M62 stays `not_run`.
- A JS clock bound and the partial-scenario identity policy, needed before API adoption. Owned by S01/S02.
- Genuine shared UI availability and failure states on the model page. Owned by S12/S11/S13.
- A declaration for the depth ladder `fx-triangular-depth-1.0.0`, if that entry is exposed. Owned by S09, with
  the owner deciding on exposure.
- Complete-workload proof stays unsupported, and live execution or routing stays prohibited (#1250).

Any future mismatch would be recorded as a failed readback finding. The receipt would not be edited; a behaviour
correction needs an owner-approved successor producer version.
