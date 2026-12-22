# GF-M82 two-curve bullet reference

This versioned research calculation uses aligned periodic zero-rate tenors
for discounting and for projecting a single floating index. Each tenor has
an explicit signed integer shock in annual nominal basis points. A one-basis-
point change is 100 ppm. At period `t` with `m` periods per year, the discount
factor is `(1 + z_t/(1,000,000*m))^(-t)`. The projection forward is the prior
projection factor divided by the current one, minus one. The first floating
coupon is the supplied current rate. Later coupons use the projection forward
and the periodic margin.

Each EVE includes signed discounted coupon and terminal principal. Each
NII includes only signed undiscounted interest through the declared horizon.
The benchmark covers bullet principal, one projection index, and run-off.
It assumes no replacement, day-count stub, deposit behavior, prepayment,
optionality, interpolation, or curve construction. It does not prescribe
a supervisory shock or determine an institution's regulatory measure.

The independent two-period book has a 10,000 minor-unit floating asset and
6,000 minor-unit one-period fixed funding. The base NII is 680. A +100 bp
projection-only scenario adds 100 to two-period NII and exactly
250,000/2,601 minor units to EVE. Its first-period NII remains 280.
A discount-only shock changes EVE while preserving the 680 NII.
Setting projection and discount curves equal reproduces the existing
`irrbb-1.0.0` EVE and NII exactly for both the base and a signed tenor shock.

- [Basel Framework SRP31, Interest rate risk in the banking book](https://www.bis.org/basel_framework/chapter/SRP/31.htm)
- [Existing fixed/floating study and reset-margin assumptions](../docs/financial/irrbb-fixed-floating-replay.md)

From `platform` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_irrbb_two_curve_reference.py -v
```
