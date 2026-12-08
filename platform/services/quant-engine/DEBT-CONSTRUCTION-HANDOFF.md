# GF-M48 construction interest capitalization

Run `gefi_quant.debt_construction.construction_capitalization` with the complete
caller-supplied construction financing terms. The version is
`debt-construction-capitalization-1.0.0`. The existing `debt-1.0.0` schedule,
registered GF-M48 outcomes, and sources pinned by other model declarations retain
their original identities.

## Contract

Declare one currency and its minor-digit exponent, opening cash and drawn
principal, facility commitment, an annual fixed coupon in ppm, day-count rule,
maturity date, and requested assurance. Supply 1–120 contiguous Gregorian
`[startDate,endExclusive)` periods, each 1–366 days and ending before maturity.
Each period contains a requested start-of-period draw, construction capex, and
sponsor cash funding. All money fields are exact signed-64-bit minor-unit
strings. Inputs other than currency/date/assurance and the coupon and exponent
are nonnegative money. The coupon is 0–1,000,000 ppm. Calendar and day-count
conventions are shared with `debt.year_fraction`.

For opening principal `P`, commitment `C`, requested draw `D`, annual coupon
`r` and exact year fraction `Y`:

- Actual draw = `min(D, C − P)`. The difference remains a denied draw.
- Accrual = `roundHalfEven((P + actual draw) × r × Y / 1,000,000)`.
- Capitalization = `min(accrual, C − P − actual draw)`. Only the current coupon
  capitalizes. The remaining coupon is due in cash that period.
- Closing principal = `P + actual draw + capitalization`. The newly capitalized
  amount starts earning coupon in the next period.
- Cash before interest = `opening cash + sponsor funding + actual draw − capex`.
  Pay cash interest only from positive available cash. The funding gap is the
  capex cash deficit plus unpaid cash interest. The first gap returns a blocked
  result with the computed prefix and a null operating handoff.

The funded handoff gives the first operating date, exact opening cash, drawn
principal, and zero unpaid coupon and fees. The operating consumer must supply
the remaining facility and action terms to the existing debt engine. Preserve
the case currency, commitment, lender terms and timing in that configuration.
Use `construction-capitalization` results as contractual scenarios on the
provided terms. Analysis here covers one fixed-rate construction facility.
Amortization, sweeping, additional facilities, fees, and arrears or maturity
remedies belong to their separately defined financing contracts.

`configurationSha256` identifies the supplied configuration. `experimentStatus`
is `not_run` on each call. `proof_required` returns `UNSUPPORTED_CAPABILITY`.
Project admission, service authorization, model activation, and evidence
retrieval remain with the existing application path.

## Reproduction

From `platform/services/quant-engine`, run
`PYTHONPATH=. python -m unittest discover -s tests -p 'test_debt*.py' -v`.
The supplemental fixture cases are invented contractual scenarios. They include
two-month compounding, commitment-limited interest, a blocked construction path,
two half-even ties, and 80 seeded independent Decimal accrual reconciliations.
