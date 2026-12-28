# GF-M28 identifiable intangible · relief from royalty

`gefi_quant.royalty_intangible.royalty_intangible` provides an indicative
relief-from-royalty measurement for one finite-lived asset. The accepted
purchase allocation, step-up and proposed journal contracts remain unchanged.

Supply the asset identity, valuation date, currency/minor digits, explicit
book value or null, and complete base, upside and downside assumptions. Each
case supplies royalty and cash-tax rates in annual ppm, a discount rate in
annual ppm, and nonnegative annual eligible revenue in minor-unit strings.
All cases use the same 1–50 end-of-year periods.

For cash flows at year `t` after valuation:

- Gross royalty avoided = `eligible revenue × royalty rate`.
- After-tax cash saving = `gross royalty × (1 − cash-tax rate)`.
- Present value = `after-tax saving / (1 + discount rate)^t`.
- Indicative value = sum of present values, rounded half-even to the minor
  unit once. Period calculations and the sum are exact rationals.
- Indicative book adjustment = rounded value less supplied book value. A
  missing carrying value leaves the adjustment null. The range is the
  observed minimum and maximum over the supplied cases.

The base worked valuation discounts 8,000 and 9,680 minor units at 10% to
`168000/11`, which displays as 15,273. The three-case range is 7,636–22,909
minor units. For the handoff, the test explicitly supplies 15,273 as a reviewed
asset-value assumption within a 20,000 acquisition and independently supplies
tax basis, deferred tax, and amortization terms. The existing allocation
then returns 4,727 goodwill, zero bridge residual and exactly 15,273 amortized
over the declared 24 months. An indicative case does not issue a valuation
approval, prescribe a tax basis, or produce a journal.

No terminal value, separate tax amortization benefit, observed royalty
selection or specialist approval is inferred. Each call records
`experimentStatus: not_run`. Requests requiring proof are blocked. The
registered GF-M28 attempt stays bound to its original producer and inputs.

Run `PYTHONPATH=. python -m unittest discover -s tests -p 'test_royalty_intangible.py' -v`
from `platform/services/quant-engine`.

## Declaration (#141)

`declarations/royalty-intangible-1.0.0.json` pins the unchanged producer and its import closure, with closed input and output schemas, a replayed example and stated prohibited uses. It records `not_run`: the registered GF-M28 study used the purchase-allocation producer, not this one.
