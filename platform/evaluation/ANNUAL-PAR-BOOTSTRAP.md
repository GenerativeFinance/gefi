# Synthetic annual par bootstrap and accrual limits

This #1562/#172 reference assumes settlement on a coupon date, regular
annual coupons and a face value of 100. Annual coupon rates are supplied
as decimal ratios. Whole annual coupon periods are the declared time grid.
This fixture uses annual-effective zero rates and no interpolation.
It refuses missing maturities, off-cycle conventions and nonpositive
bootstrapped discount factors.

For par coupons of 4% at year one and 5% at year two, the exact discount
factors are 25/26 and 165/182:

- Year one reprices by `104 × 25/26 = 100`.
- Year two reprices by `5 × 25/26 + 105 × 165/182 = 100`.
- The two-year annual zero rate is `sqrt(182/165) − 1`, or **5.02524949%**
  rendered to eight decimal places using half-even rounding.

A separate dated simple-accrual control checks `1 + rate × actualDays/basis`
using ACT/360 or ACT/365F with exact rational arithmetic. For one ACT/365F
year, −99% produces 1/100, and −100% and more negative rates fail before
the factor can be used. No quote is priced from a nonpositive denominator.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_annual_par_bootstrap_reference.py -v
```

Four tests passed. This is an independent mathematical reference for
regular annual inputs. Irregular coupons, settlement calendars, funding
curves and empirical calibration still depend on the fixed-income owner
and permitted data. The existing GF-M60 producer and reports are unchanged.
