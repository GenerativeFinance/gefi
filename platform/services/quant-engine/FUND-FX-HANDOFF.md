# GF-M40 dated currency-conversion slice — fund-fx-1.0.0

Refs #152. `gefi_quant.fund_fx.fund_performance_fx` covers the issue's "validate
... currency conversions" input step. Slice 1 (`fund-performance-1.0.0`) requires FX
to be resolved upstream and rejects mixed currencies with `FX_REQUIRED`. This
module converts dated flows and residual values into the reporting currency using
caller-supplied rates. It then calls the unchanged `fund_performance` and embeds
its full output under `fundPerformance`. Slice 1, slice 2 (`fund-pme-1.0.0`) and
their tests, handoffs and receipts are not modified.

Config: `{performance, sourceCurrencies, fx, conversionPolicy, requestedAssurance}`.
- `performance` is the slice-1 config with one extra series field,
  `residualCurrency`. `currency`/`minorDigits` are the reporting currency.
- `sourceCurrencies` is `{code: minorDigits}` for every non-reporting currency.
- `fx` is `{sourceId, quoteConvention: reporting_major_per_source_major, rates:
  [{currency, date, rate}]}`. Rates are decimal strings > 0. At most 20,000 rates.
- `conversionPolicy` is `{flowRateDate: flow_date, residualRateDate: as_of_date |
  mark_date, rounding: half_even_per_amount}`.

Decision rules:
- Each record uses the rate on exactly its own date. There is no interpolation, no
  carry of an earlier rate, no inverse quote and no cross rate. Reporting-currency
  records convert at identity and need no rate.
- Residual value converts at the as-of-date or mark-date rate, as the caller
  declares. The NAV mark itself is still carried to as-of as in slice 1.
- `reportingMinor = sourceMinor × rate × 10^(reportingDigits − sourceDigits)` is
  exact (Fraction). Contribution, distribution and residual are each rounded
  half-even to an int64 minor unit. Every amount reports exact, rounded and
  `roundingResidualMinor` (rounded − exact, |r| ≤ 1/2). Series totals give exact
  paid-in, distributed and residual value, the summed and maximum residual, and the
  IDs of nonzero amounts that rounded to zero.
- `ratioRoundingEffect` compares DPI/RVPI/TVPI from unrounded exact amounts with
  slice 1's reported ratios (`delta` = reported − exact). If a positive exact
  paid-in rounds to zero, it is `not_comparable` / `paid_in_rounded_to_zero`. It is
  never shown as zero performance.
- Any missing required rate makes that series `unavailable_missing_fx_rate`, with
  `rateCoverage.missingRates`. The top-level status is then
  `unavailable_missing_fx_rate`, and `fundPerformance` and
  `convertedPerformanceConfig` are null.
- Slice 1 first validates IDs, amounts, dates, bases and mark freshness on the
  source amounts, so invalid records raise even when conversion stops.
- Rates dated after `asOfDate` are validated, ignored and listed in
  `fx.ignoredAfterAsOf`.
- `convertedPerformanceConfig` is a valid slice-1 config and can be passed to
  `fund_pme`. The test suite exercises this.

Failure codes: `FX_CURRENCY_UNDECLARED`, `FX_REPORTING_CURRENCY`,
`NONPOSITIVE_FX_RATE`, `DUPLICATE_FX_RATE`, `FX_QUOTE_CONVENTION`,
`FX_CONVERSION_POLICY`, `FX_RATE_LIMIT` and `FX_CURRENCY_LIMIT`. Slice-1 codes pass
through unchanged. `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Units: rates are reporting major per source major units. Money is int64 minor units
or exact-fraction minor units. Ratios are exact fractions.

Not claimed: rate provenance, fixing time, bid/ask/mid choice and source quality
are caller-declared and not registry-verified. The IRR effect of rounding is not
separately quantified. Hedging and FX-gain attribution are out of scope. No
predictive or investment utility is claimed. GF-M40 stays `not_run`, and
complete-workload proof is unsupported.

Evidence: `tests/test_fund_fx.py` has 13 methods with hand references:
- EUR 1.10/1.20/1.25 gives TVPI 27/20, with USD net 134/115.
- JPY half-even rounding gives 8271.15→8271, 2.5→2 and 3.5→4.
- The DPI rounding delta is 7/33. A contribution rounds to zero from 0.4 cents.
- With a mark-date rate, TVPI is 72/55.
- USD→JPY gives 18579.225→18579.
- A 10% USD IRR comes from FX alone.
- Other cases: identity conversion, ignored rates after as-of, invalid inputs,
  immutability and the proof block.

The unrecorded reference study `fund-fx-2026-12-04` has 8 cases. The integrator
records receipts. Full quant suite (pytest): 974 passed, up from 961 before. Gates
#81 (contracts), #73 (result schema/evidence) and #67 (CI tiers) remain open.
