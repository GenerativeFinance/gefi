# GF-M59: the value with a call does not settle

**Status.** The registered GF-M59 experiment passed: the engine does what its declaration says. It did not ask whether the declared method gives one answer as the tree grows. It does not when the bond has a call and a credit spread, so `convertible-arb-1.0.1` has no declaration and cannot be run in a project. Found on 27 December 2026, after the experiment.

**Example.** Face 100, 1.25 shares at 72, volatility 0.32, rate 3%, dividend 1%, five years, callable at 110 from year 3, no coupons, one tree:

| Steps | Value, spread 2.5% | Ends in shares | Called for cash | Value, spread 0 |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 103.310 | 0.520 | 0 | 108.164 |
| 200 | 103.116 | 0.523 | 0 | 107.946 |
| 250 | 102.100 | 0.379 | 0.147 | 108.134 |
| 251 | 102.277 | 0.402 | 0.127 | 108.139 |
| 300 | 103.181 | 0.521 | 0 | 108.033 |
| 600 | 103.196 | 0.525 | 0 | 108.000 |

The probabilities come from the separate calculation in `gfm_measures/gf_m59.py`.

**Cause.** The method discounts shares at the interest rate and cash at the interest rate plus the spread. Where conversion is worth almost the call price, both ways to end pay about 110, but the call is discounted as cash. The place of the nodes decides which one happens. More steps do not remove this, because the two amounts become equal at the limit.

**Second effect.** A coupon belongs to the tree step before its date, and a call acts before that coupon. When the call starts on a coupon day, only a tree with a step on exactly that day takes the coupon from the holder. With coupons of 2.5 a year, trees of 100 and 102 steps then give 110.615 and 111.840. With the call from year 3.02 they give 111.672 and 111.840.

**Size of the error.** About 1 to 2 per 100 in these examples. With those coupons and 50 to 300 steps, the hedge from moved share prices changes from 0.57 to 1.04 shares, while the hedge from the tree stays at 0.80. Without a call, trees of 100 to 600 steps stay within 0.4 per 100.

**Test.** `services/quant-engine/tests/test_convertible_call_convergence.py`

## Decision for the owner

1. **A new method in version 1.1.0 (recommended).** One value for each node, with a yearly chance of default and a recovery rate as inputs, instead of two parts with two discount rates. Being called and converting then count the same when they pay the same. A coupon is paid before anything else on its day. This needs a new plan with a criterion on the number of steps.
2. **Refuse a call in this method.** Smaller, but most convertible bonds have one.
3. **Leave GF-M59 without a version that projects can run.**

For 1 and 2 the registered plan names version 1.0.1. The owner has to say whether GF-M59 may get a second plan for another version, with the first plan and its result kept.
