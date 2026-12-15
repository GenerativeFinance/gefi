"""GF-M39 exact-reference allocation and rounding cases (#1243).

Two cases through ``fund_cash_flow``:

* an int64-scale capital call whose two pro-rata remainders differ by 1/D with
  D = 2**63 - 1, below binary64 resolution at 0.5, so only exact ranking in
  ``largest_remainder`` gives the spare unit to the right LP; and
* fractional call-fulfilment rates whose paid contributions land exactly on
  half a minor unit, pinning round-half-to-even (``cash.round_even``).

Expected values are derived by hand below, not taken from the engine.
"""

from fractions import Fraction
import unittest

from gefi_quant.fund_cash import fund_cash_flow

# Shared int64 construction. D = 2**63 - 1 (= I64_MAX), X = 2**61, Y = D - X,
# T = D - 2. Because 2**63 = D + 1, T*X = 2**61*D - 2**62, so
#   T*X/D = 2**61 - 2**62/D = (2**61 - 1) + (2**62 - 1)/D,
# i.e. X's remainder is (D-1)/(2D) = 1/2 - 1/(2D) and Y's is 1/2 + 1/(2D).
# One unit is left over; exact ranking gives it to Y:
#   X -> 2**61 - 1,  Y -> T - (2**61 - 1) = D - 1 - 2**61.
# float(1/2 - 1/(2D)) == float(1/2 + 1/(2D)) == 0.5, so a float ranking sees a
# tie and the id order ("lp-a" < "lp-b") hands the unit to X instead.
D = 2**63 - 1
X = 2**61
Y = D - X
T = D - 2


def _config(lps, call):
    period = {
        "startDate": "2026-01-01",
        "endExclusive": "2027-01-01",
        "ordinaryCallMinor": str(call),
        "recallCallMinor": "0",
        "investmentsMinor": "0",
        "recycledInvestmentMinor": "0",
        "feesMinor": "0",
        "expensesMinor": "0",
        "portfolioDistributionsMinor": "0",
        "lpDistributionsMinor": "0",
        "recallableLpDistributionsMinor": "0",
        "retainedForRecyclingMinor": "0",
    }
    return {
        "currency": "USD",
        "minorDigits": 2,
        "startDate": "2026-01-01",
        "investmentPeriodEndExclusive": "2030-01-01",
        "recyclingEndExclusive": "2030-01-01",
        "recyclingLimitMinor": "0",
        "allocationPolicy": "remaining_uncalled_commitment_and_original_commitment_distributions",
        "openingPolicy": "new_fund_zero_prior_activity",
        "lps": [
            {"id": key, "commitmentMinor": str(c), "callFulfillmentPpm": f}
            for key, c, f in lps
        ],
        "periods": [period],
    }


class FundCashExactAllocationTests(unittest.TestCase):
    def test_int64_call_allocation_ranks_remainders_exactly(self):
        # The construction itself, checked in exact arithmetic.
        self.assertEqual(Fraction(T * X, D) - (2**61 - 1), Fraction(D - 1, 2 * D))
        self.assertEqual(Fraction(T * Y, D) - (D - 2 - 2**61), Fraction(D + 1, 2 * D))
        self.assertEqual(float(Fraction(D - 1, 2 * D)), float(Fraction(D + 1, 2 * D)))
        result = fund_cash_flow(
            _config([("lp-a", X, 1_000_000), ("lp-b", Y, 1_000_000)], T)
        )
        period = result["periods"][0]
        rows = {lp["lpId"]: lp for lp in period["lps"]}
        self.assertEqual(rows["lp-a"]["ordinaryCallMinor"], str(2**61 - 1))
        self.assertEqual(rows["lp-b"]["ordinaryCallMinor"], str(D - 1 - 2**61))
        self.assertEqual(rows["lp-a"]["ordinaryCallMinor"], "2305843009213693951")
        self.assertEqual(rows["lp-b"]["ordinaryCallMinor"], "6917529027641081854")
        # Full fulfilment: paid equals called; each LP keeps exactly one unit uncalled.
        self.assertEqual(rows["lp-a"]["actualContributionMinor"], "2305843009213693951")
        self.assertEqual(rows["lp-b"]["actualContributionMinor"], "6917529027641081854")
        self.assertEqual(rows["lp-a"]["uncalledOriginalCommitmentMinor"], "1")
        self.assertEqual(rows["lp-b"]["uncalledOriginalCommitmentMinor"], "1")
        self.assertEqual(period["actualContributionsMinor"], str(T))
        self.assertEqual(period["closingCashMinor"], "9223372036854775805")
        self.assertEqual(result["endingUnfundedOriginalCommitmentMinor"], "2")

    def test_fractional_fulfilment_rounds_half_to_even(self):
        # Commitments 300 and 500, call 10: exact shares 10*300/800 = 3.75 and
        # 10*500/800 = 6.25. Floors 3 + 6 = 9, one spare unit to the larger
        # remainder (0.75, lp-a): calls 4 and 6.
        # Fulfilment 625,000 ppm on 4 -> 2.5 -> half-even 2 (half-up 3).
        # Fulfilment 250,000 ppm on 6 -> 1.5 -> half-even 2 (floor 1).
        self.assertEqual(Fraction(4 * 625_000, 1_000_000), Fraction(5, 2))
        self.assertEqual(Fraction(6 * 250_000, 1_000_000), Fraction(3, 2))
        result = fund_cash_flow(
            _config([("lp-a", 300, 625_000), ("lp-b", 500, 250_000)], 10)
        )
        period = result["periods"][0]
        rows = {lp["lpId"]: lp for lp in period["lps"]}
        self.assertEqual(rows["lp-a"]["ordinaryCallMinor"], "4")
        self.assertEqual(rows["lp-b"]["ordinaryCallMinor"], "6")
        self.assertEqual(rows["lp-a"]["actualContributionMinor"], "2")
        self.assertEqual(rows["lp-b"]["actualContributionMinor"], "2")
        # Unpaid calls: 4 - 2 = 2 and 6 - 2 = 4; unfunded commitment 300 - 2, 500 - 2.
        self.assertEqual(rows["lp-a"]["unpaidCallsMinor"], "2")
        self.assertEqual(rows["lp-b"]["unpaidCallsMinor"], "4")
        self.assertEqual(rows["lp-a"]["unfundedOriginalCommitmentMinor"], "298")
        self.assertEqual(rows["lp-b"]["unfundedOriginalCommitmentMinor"], "498")
        self.assertEqual(period["actualContributionsMinor"], "4")


if __name__ == "__main__":
    unittest.main()
