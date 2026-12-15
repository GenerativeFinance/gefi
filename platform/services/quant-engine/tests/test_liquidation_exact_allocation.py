"""GF-M19 exact-reference allocation and rounding cases (#1243).

Two cases through ``liquidation``:

* an int64-scale estate shared pro rata by two same-rank claims whose
  remainders differ by 1/D with D = 2**63 - 1, below binary64 resolution at
  0.5, so only exact ranking in ``largest_remainder`` pays the spare unit to
  the right claim; and
* fractional asset recovery rates landing exactly on half a minor unit,
  pinning round-half-to-even (``cash.round_even``), followed by a fractional
  pro-rata claim split.

Expected values are derived by hand below, not taken from the engine.
"""

from fractions import Fraction
import unittest

from gefi_quant.liquidation import liquidation

# Shared int64 construction. D = 2**63 - 1 (= I64_MAX), X = 2**61, Y = D - X,
# T = D - 2. Because 2**63 = D + 1, T*X = 2**61*D - 2**62, so
#   T*X/D = (2**61 - 1) + (2**62 - 1)/D,
# i.e. X's remainder is 1/2 - 1/(2D) and Y's is 1/2 + 1/(2D). One unit is
# left over; exact ranking gives it to Y:
#   X -> 2**61 - 1,  Y -> D - 1 - 2**61.
# In binary64 both remainders are 0.5, so a float ranking ties and the id
# order ("claim-a" < "claim-b") pays the unit to X instead.
D = 2**63 - 1
X = 2**61
Y = D - X
T = D - 2


def _config(opening, assets, claims):
    return {
        "currency": "USD",
        "minorDigits": 2,
        "valuationDate": "2026-01-01",
        "distributionDate": "2026-12-31",
        "openingCashMinor": str(opening),
        "estateCostsMinor": "0",
        "priorityPolicy": "supplied_rank_contested_reserved_at_rank",
        "assets": [
            {
                "id": key,
                "bookMinor": str(book),
                "recoveryPpm": ppm,
                "saleCostsMinor": "0",
                "realisationDate": "2026-06-01",
            }
            for key, book, ppm in assets
        ],
        "claims": [
            {"id": key, "priority": 0, "allowedClaimMinor": str(a), "contested": False}
            for key, a in claims
        ],
    }


class LiquidationExactAllocationTests(unittest.TestCase):
    def test_int64_same_rank_claims_rank_remainders_exactly(self):
        self.assertEqual(Fraction(T * X, D) - (2**61 - 1), Fraction(D - 1, 2 * D))
        self.assertEqual(Fraction(T * Y, D) - (D - 2 - 2**61), Fraction(D + 1, 2 * D))
        self.assertEqual(float(Fraction(D - 1, 2 * D)), float(Fraction(D + 1, 2 * D)))
        # Allowed claims total D > cash T, so the whole estate T is shared.
        result = liquidation(_config(T, [], [("claim-a", X), ("claim-b", Y)]))
        rows = {row["id"]: row for row in result["claims"]}
        self.assertEqual(rows["claim-a"]["paidMinor"], "2305843009213693951")
        self.assertEqual(rows["claim-b"]["paidMinor"], "6917529027641081854")
        self.assertEqual(rows["claim-a"]["paidMinor"], str(2**61 - 1))
        self.assertEqual(rows["claim-b"]["paidMinor"], str(D - 1 - 2**61))
        # Each claim is short by exactly one unit: X - (2**61 - 1) = 1, Y - (D - 1 - 2**61) = 1.
        self.assertEqual(rows["claim-a"]["unpaidUnreservedMinor"], "1")
        self.assertEqual(rows["claim-b"]["unpaidUnreservedMinor"], "1")
        self.assertEqual(result["paidMinor"], str(T))
        self.assertEqual(result["retainedResidualMinor"], "0")
        self.assertEqual(result["conservationResidualMinor"], "0")

    def test_fractional_recovery_rounds_half_to_even_then_pro_rata(self):
        # Recovery 500,000 ppm: book 5 -> 2.5 -> half-even 2 (half-up 3);
        # book 3 -> 1.5 -> half-even 2 (floor 1). Net estate cash 2 + 2 = 4.
        # Claims 7 and 4 at one rank (total 11 > 4): exact shares 28/11 = 2.545...
        # and 16/11 = 1.454...; floors 2 + 1 = 3, spare unit to the larger
        # remainder (6/11, claim-a): paid 3 and 1.
        self.assertEqual(Fraction(5 * 500_000, 1_000_000), Fraction(5, 2))
        self.assertEqual(Fraction(3 * 500_000, 1_000_000), Fraction(3, 2))
        result = liquidation(
            _config(
                0,
                [("plant", 5, 500_000), ("stock", 3, 500_000)],
                [("claim-a", 7), ("claim-b", 4)],
            )
        )
        gross = {row["id"]: row["grossRecoveryMinor"] for row in result["assets"]}
        self.assertEqual(gross, {"plant": "2", "stock": "2"})
        self.assertEqual(result["netEstateCashMinor"], "4")
        rows = {row["id"]: row for row in result["claims"]}
        self.assertEqual(rows["claim-a"]["paidMinor"], "3")
        self.assertEqual(rows["claim-b"]["paidMinor"], "1")
        self.assertEqual(rows["claim-a"]["unpaidUnreservedMinor"], "4")
        self.assertEqual(rows["claim-b"]["unpaidUnreservedMinor"], "3")
        self.assertEqual(
            rows["claim-a"]["cashRecoveryRatio"], {"numerator": "3", "denominator": "7"}
        )


if __name__ == "__main__":
    unittest.main()
