"""GF-M50 exact-reference allocation and rounding cases (#1243).

Two cases through ``model_securitization`` with an explicit one-period
(365-day) pool schedule and the ``pro_rata_until_trigger_v1`` waterfall:

* int64-scale pro-rata principal: two tranches whose remainders differ by 1/D
  with D = 2**63 - 1, below binary64 resolution at 0.5, so only exact ranking
  in ``largest_remainder`` pays the spare unit to the right tranche; and
* fractional coupon accrual landing exactly on half a minor unit, pinning
  round-half-to-even (``_accrue`` -> ``cash.round_even``), plus a fractional
  pro-rata principal split.

Expected values are derived by hand below, not taken from the engine.
"""

from fractions import Fraction
import unittest

from gefi_quant.securitization import model_securitization

# Shared int64 construction. D = 2**63 - 1 (= I64_MAX), X = 2**61, Y = D - X,
# T = D - 2. Because 2**63 = D + 1, T*X/D = (2**61 - 1) + (2**62 - 1)/D, so
# X's remainder is 1/2 - 1/(2D) and Y's is 1/2 + 1/(2D). Exact ranking gives
# the spare unit to Y: X -> 2**61 - 1, Y -> D - 1 - 2**61. In binary64 both
# remainders are 0.5; a float ranking ties and the id order ("A" < "B") pays
# the unit to X instead.
D = 2**63 - 1
X = 2**61
Y = D - X
T = D - 2


def _config(pool_opening, interest, principal, tranches):
    return {
        "currency": "USD",
        "minorDigits": 2,
        "closingDate": "2027-01-01",
        "waterfallVersion": "pro_rata_until_trigger_v1",
        "dayCountConvention": "actual_365_fixed",
        "fees": {"servicingFeePpmAnnual": 0, "trusteeFeeMinorPerPeriod": "0"},
        "reserve": {"openingMinor": "0", "targetMinor": "0"},
        "triggers": [],
        "requestedAssurance": "none",
        "tranches": [
            {"id": key, "priority": i + 1, "openingBalanceMinor": str(b), "couponPpmAnnual": c}
            for i, (key, b, c) in enumerate(tranches)
        ],
        "pool": {
            "kind": "explicit_schedule",
            "openingBalanceMinor": str(pool_opening),
            "periods": [
                {
                    "date": "2028-01-01",  # 365 days after closing
                    "interestMinor": str(interest),
                    "scheduledPrincipalMinor": str(principal),
                    "prepaymentMinor": "0",
                    "defaultMinor": "0",
                    "recoveries": [],
                }
            ],
        },
    }


class SecuritizationExactAllocationTests(unittest.TestCase):
    def test_int64_pro_rata_principal_ranks_remainders_exactly(self):
        self.assertEqual(Fraction(T * X, D) - (2**61 - 1), Fraction(D - 1, 2 * D))
        self.assertEqual(Fraction(T * Y, D) - (D - 2 - 2**61), Fraction(D + 1, 2 * D))
        self.assertEqual(float(Fraction(D - 1, 2 * D)), float(Fraction(D + 1, 2 * D)))
        # Notes X + Y = D = pool; zero coupons and fees; principal collection T is
        # shared pro rata by outstanding balance. Pool ends at D - T = 2, notes at
        # 1 + 1, so no writedown.
        result = model_securitization(_config(D, 0, T, [("A", X, 0), ("B", Y, 0)]))
        period = result["periods"][0]
        self.assertEqual(period["principalMode"], "pro_rata")
        rows = {row["trancheId"]: row for row in period["tranches"]}
        self.assertEqual(rows["A"]["principalPaidMinor"], "2305843009213693951")
        self.assertEqual(rows["B"]["principalPaidMinor"], "6917529027641081854")
        self.assertEqual(rows["A"]["principalPaidMinor"], str(2**61 - 1))
        self.assertEqual(rows["B"]["principalPaidMinor"], str(D - 1 - 2**61))
        self.assertEqual(rows["A"]["closingBalanceMinor"], "1")
        self.assertEqual(rows["B"]["closingBalanceMinor"], "1")
        self.assertEqual(rows["A"]["writedownMinor"], "0")
        self.assertEqual(rows["B"]["writedownMinor"], "0")
        self.assertEqual(period["residualMinor"], "0")

    def test_fractional_coupon_accrual_rounds_half_to_even(self):
        # Coupon 500,000 ppm for 365/365 of a year: tranche A balance 5 accrues
        # 2.5 -> half-even 2 (half-up 3); tranche B balance 3 accrues 1.5 ->
        # half-even 2 (floor 1). Pool interest 100 pays both in full; the rest
        # (100 - 4 = 96) is residual (reserve target 0).
        # Principal 5 shared pro rata over balances 5 and 3: 25/8 = 3.125 and
        # 15/8 = 1.875; floors 3 + 1 = 4, spare unit to B (0.875): A 3, B 2.
        self.assertEqual(Fraction(5 * 500_000 * 365, 365 * 1_000_000), Fraction(5, 2))
        self.assertEqual(Fraction(3 * 500_000 * 365, 365 * 1_000_000), Fraction(3, 2))
        result = model_securitization(
            _config(8, 100, 5, [("A", 5, 500_000), ("B", 3, 500_000)])
        )
        period = result["periods"][0]
        rows = {row["trancheId"]: row for row in period["tranches"]}
        self.assertEqual(rows["A"]["interestDueMinor"], "2")
        self.assertEqual(rows["B"]["interestDueMinor"], "2")
        self.assertEqual(rows["A"]["interestPaidMinor"], "2")
        self.assertEqual(rows["B"]["interestPaidMinor"], "2")
        self.assertEqual(rows["A"]["principalPaidMinor"], "3")
        self.assertEqual(rows["B"]["principalPaidMinor"], "2")
        self.assertEqual(rows["A"]["closingBalanceMinor"], "2")
        self.assertEqual(rows["B"]["closingBalanceMinor"], "1")
        self.assertEqual(period["residualMinor"], "96")


if __name__ == "__main__":
    unittest.main()
