# GF-M59 dated reference readback and limitation classification — convertible-arb-1.0.0

Refs #171. Synthetic reference checks only. Nothing in this note or its test is a market price, a market quote or
evidence of trading performance. The empirical GF-M59 experiment stays `not_run`.

## What this slice proves

`tests/test_convertible_dated_reference_readback.py` runs against the unchanged producer
`gefi_quant/convertible_arb.py` (`convertible-arb-1.0.0`). It extends `tests/test_convertible_dated_schedule.py` (#1185),
which covered one coupon date and one (ratio, spot) pair. Every reference is computed in the test: dates become years as
actual days / 365 (ACT/365F), rounded half-even to 12 decimals with `Decimal`, and bond values use closed-form continuous
discounting at r + spread. Tolerances are the ones the existing GF-M59 tests already use: 1e-12 where the producer evaluates
a closed form, and `places=9` where the value comes from the averaged lattice. No tolerance was loosened.

| Check | Schedules / grid | Result |
| --- | --- | --- |
| ACT/365F day counts and year fractions are pinned | regular 2027-03-01 valuation (136..1051 days); irregular stub 2027-11-20 to 2028-03-31 (132 days, includes 2028-02-29), then 31 Mar / 30 Sep to 2030-03-31 (121..851 days); stub coupon 4 x 132/365 = 1.446575342466 | covered |
| Coupon cash is counted once, on the day before, the day of and the day after **every** coupon date. For ratio 0 the value is the independent dated straight bond, and value plus coupons received moves across each date by one day's carry only. | both schedules, 16 + 13 scenarios | covered |
| A coupon on the maturity date with elapsed = maturity is refused with `ELAPSED_BEYOND_MATURITY` / `elapsedYears`, and the day after is refused with `VALUE_RANGE` / `scenarios.elapsedYears`. The maturity coupon's cash is therefore **not** checked by valuation. | both schedules | refused (a boundary, not a pass) |
| parity = conversionRatio x spot; `hedgeRatioShares` = treeDelta / ratio (`null` at ratio 0); `stockHedgePnl` = -treeDelta x dS; value >= parity and >= floor | ratios 0, 0.5, 0.8333, 1.25, 2.5 x spots 40, 64, 100 | covered |
| `bondFloor` equals the independent dated schedule to 1e-12 and is the same float across changes to spot, volatility, ratio, call and put; the ratio-0 lattice equals the leap-stub straight bond | both schedules, 10 variants | covered |
| Credit: for ratio 0 the scenario credit term equals the closed-form straight(spread + shift) - straight(spread). At ratio 1.25 widening is negative and smaller in size than the straight-bond move. A shifted spread below zero is refused. | shifts -150..+400 bp; -201 bp refused | covered / refused |
| Quote: `pricingResidual` = marketPrice - model value, and the model value is dirty. A clean quote leaves the whole ACT/365F accrued interest (4 x 45/365 = 0.493150684932) as residual. `bid`, `ask` and `quoteTime` inputs are refused with `INPUT_FIELDS`. | regular schedule | limitation recorded |
| Hedge: hedged P&L = value change + coupons - treeDelta x dS, with no borrow, rebate, financing or rehedge term; costs are the declared bps only; a `borrowBps` input is refused | two scenarios | limitation recorded |
| Producer version, `experimentStatus: not_run`, `permittedUse` and the accrued/soft-call limitation text are unchanged; `proof_required` is refused with `UNSUPPORTED_CAPABILITY` | — | covered |

## Limitation classification

| Area | Behaviour of the 1.0.0 producer | Test reference | Status | Decision owner |
| --- | --- | --- | --- | --- |
| Quote basis | It compares one `marketPrice` with the model's dirty value. It has no clean/accrued conversion, no bid/ask and no quote time. | `QuoteReadbackTests` | unsupported (recorded, not corrected) | #171 owner, through a successor producer version |
| Credit | Flat continuous spread on the debt component only. There is no default jump, recovery, term structure or stochastic credit. A negative shifted spread is refused. | `CreditReadbackTests` | covered (flat spread) / unsupported (default, recovery) / refused (negative) | #171 owner |
| Hedge units | `hedgeRatioShares` is the normalised fraction treeDelta / ratio, while the scenario hedge is short treeDelta shares per bond. The declaration already names this `legacyHedgeRatioShares`. | `ConversionBasisTests` | covered (meaning pinned); any rename or semantic change needs a successor version | #171 owner |
| Hedge financing | No stock borrow, short rebate or cash financing in the producer, and no dynamic rehedging. The #832 paper-stress overlay has borrow and financing outside the producer. | `HedgeReadbackTests`; `evaluation/convertible_paper_stress.py` | unsupported in the producer | #171 owner; borrow data via #85 / S07 |
| Maturity-date coupon | elapsed = maturity is refused, so the final coupon-plus-face cash flow is never valued at its payment date | `test_maturity_coincident_coupon_is_a_refusal_boundary_not_a_valuation` | refused | #171 owner, if an at-maturity readback is wanted |
| Contractual terms | Soft-call trigger, call notice, reset and dilution are not modelled; the #832 study keeps soft-call and reset `null` | declaration `convertible-arb-1.0.0.json`; `platform/evaluation/GFM59-CONVERTIBLE-PAPER-STRESS.md` | unsupported | #171 owner (successor version; none approved) |
| Data | Only synthetic terms, equity, credit and borrow inputs are used. There is no permitted point-in-time security-terms data. | — | not_run | repository owner via #85 / S07 (#1257) |
| Empirical experiment | There is no registered, admitted GF-M59 experiment. The retained #832 attempt reads `passed` / `not_admitted`. | `evaluation/results/gfm59-convertible-paper-stress/attempt-1.json` | not_run | S08 (fixtures, criteria), S09 (declaration and catalogue register), #1258 (evidence policy) |

Options for the #171 owner, each a successor version (none is approved and none is implemented here):

1. Add `market.quoteBasis` (`dirty` | `clean`) with a dated accrued-interest input. A clean quote would be converted before
   `pricingResidual` is computed.
2. Rename the output to `hedgeRatioFraction` and add `hedgeShares` = treeDelta. The 1.0.0 outputs stay readable.
3. Add an at-maturity readback that returns face plus the final coupon instead of `ELAPSED_BEYOND_MATURITY`.
4. Add a soft-call trigger (m-of-n days above a parity threshold) and reset clauses. This needs owner-supplied contractual
   semantics first.

## PR #919 (retained terms readback): status and bounded fix for its writer

Branch `codex/s13/171-retained-terms`, head `c5dd27f1`. The PR is open and `blocked`. In hosted run 49349704325 the
Platform / TypeScript API vitest step fails with `Cannot find package '@/lib/m8/convertible-terms' imported from
platform/apps/web/src/components/m8/experiment-receipt-reader.tsx`. That reader imports the new module through the web
`@/` alias on line 10, while its other `lib/m8` imports are relative. The API vitest config does not resolve `@/`.

Bounded fix, for the #919 writer or S13 only. This session does not edit the shared reader.
- In `platform/apps/web/src/components/m8/experiment-receipt-reader.tsx`, change
  `from "@/lib/m8/convertible-terms"` to `from "../../lib/m8/convertible-terms"`, which matches the file's other imports.
- Re-run the API vitest and web test/typecheck. Then check whether the `contracts`, `Audit platform` and
  `Dependency compatibility` failures on that head also occur on `main` before treating them as #919 regressions.

Update (re-read 2026-12-14): the #919 writer has since pushed head `62c668e9` ("Resolve the receipt reader imports
relatively so API reader tests load it"), which makes this relative-import change in `experiment-receipt-reader.tsx` and
`convertible-terms-summary.tsx`. Its hosted checks were queued or pending when re-read, so no hosted result is recorded for
that head here. The remaining step for its writer is the re-run and the `main` comparison above.

The PR also edits `experiment-receipt-reader.tsx` and `evidence/experiment/page.tsx`, so its merge needs S13 coordination
and the repository owner's merge.

## Still blocked

- UI availability and #919 merge: the #919 writer and S13, with the repository owner for the merge.
- Registry version, authorized run path and model page: S06 (run/export APIs), S04 (routes), #82, S09.
- Permitted dated terms, equity, credit and borrow data: #85 / S07.
- Scheduled-tier statistical work: S02.
- Proof-required runs remain `UNSUPPORTED_CAPABILITY`.
