"""GF-M39 regressions for recorded faults that the existing fund-cash tests missed (#1236, #1243).

The faults are recorded in platform/ci/financial-faults/gfm39-fund-cash.json. Expected values are derived by hand
below, never taken from the producer.
"""
import unittest

from gefi_quant.fund_cash import fund_cash_flow

AMOUNTS = ("ordinaryCallMinor", "recallCallMinor", "investmentsMinor", "recycledInvestmentMinor", "feesMinor",
           "expensesMinor", "portfolioDistributionsMinor", "lpDistributionsMinor", "recallableLpDistributionsMinor",
           "retainedForRecyclingMinor")


def fund(lps, *periods):
    rows = [{"startDate": f"{2026 + i}-01-01", "endExclusive": f"{2027 + i}-01-01",
             **{key: str(period.get(key, 0)) for key in AMOUNTS}} for i, period in enumerate(periods)]
    return fund_cash_flow({
        "currency": "USD", "minorDigits": 2, "startDate": "2026-01-01",
        "investmentPeriodEndExclusive": "2030-01-01", "recyclingEndExclusive": "2030-01-01", "recyclingLimitMinor": "0",
        "allocationPolicy": "remaining_uncalled_commitment_and_original_commitment_distributions",
        "openingPolicy": "new_fund_zero_prior_activity",
        "lps": [{"id": key, "commitmentMinor": str(c), "callFulfillmentPpm": ppm} for key, c, ppm in lps],
        "periods": rows})


def column(result, period, field):
    return {lp["lpId"]: lp[field] for lp in result["periods"][period]["lps"]}


class FundCashFaultRegressions(unittest.TestCase):
    def test_second_call_follows_the_remaining_uncalled_commitment(self):
        # Commitments 1 and 2. The first call of 1 has shares 1/3 and 2/3, so lp-b pays it and 1 stays uncalled on each
        # side. The second call of 1 is a 1/2 to 1/2 tie, which goes to the first id. Using the original commitments
        # would call lp-b again.
        result = fund([("lp-a", 1, 1_000_000), ("lp-b", 2, 1_000_000)], {"ordinaryCallMinor": 1}, {"ordinaryCallMinor": 1})
        self.assertEqual(column(result, 0, "ordinaryCallMinor"), {"lp-a": "0", "lp-b": "1"})
        self.assertEqual(column(result, 1, "ordinaryCallMinor"), {"lp-a": "1", "lp-b": "0"})
        self.assertEqual(column(result, 1, "uncalledOriginalCommitmentMinor"), {"lp-a": "0", "lp-b": "1"})

    def test_recallable_amount_follows_the_distribution_each_lp_received(self):
        # Distribution 2 on commitments 1 and 2: 2/3 and 4/3, floors 0 + 1, spare unit to lp-a. Each receives 1.
        # Recallable 1 on those equal distributions is a tie, which goes to lp-a. On commitments it would go to lp-b.
        result = fund([("lp-a", 1, 1_000_000), ("lp-b", 2, 1_000_000)],
                      {"portfolioDistributionsMinor": 2, "lpDistributionsMinor": 2, "recallableLpDistributionsMinor": 1})
        self.assertEqual(column(result, 0, "distributionMinor"), {"lp-a": "1", "lp-b": "1"})
        self.assertEqual(column(result, 0, "recallableUncalledMinor"), {"lp-a": "1", "lp-b": "0"})

    def test_recall_default_rounds_half_even_and_expenses_leave_cash(self):
        # One LP, commitment 10, pays 50% of each call.
        # Period 1: called 10, paid 5. Cash 5 + 3 distributed in - 3 distributed out - 1 fee - 2 expenses = 2.
        # Period 2: recall 3, paid 1.5 -> 2 (half even; floor gives 1, ignoring the default gives 3). Cash 2 + 2 = 4.
        # Unpaid calls: (10 - 5) + (3 - 2) = 6.
        result = fund([("lp-a", 10, 500_000)],
                      {"ordinaryCallMinor": 10, "portfolioDistributionsMinor": 3, "lpDistributionsMinor": 3,
                       "recallableLpDistributionsMinor": 3, "feesMinor": 1, "expensesMinor": 2},
                      {"recallCallMinor": 3})
        self.assertEqual([p["closingCashMinor"] for p in result["periods"]], ["2", "4"])
        self.assertEqual([p["cashResidualMinor"] for p in result["periods"]], ["0", "0"])
        self.assertEqual(column(result, 1, "actualContributionMinor"), {"lp-a": "2"})
        self.assertEqual(column(result, 1, "unpaidCallsMinor"), {"lp-a": "6"})
        self.assertEqual(result["endingRecallableUncalledMinor"], "0")


if __name__ == "__main__":
    unittest.main()
