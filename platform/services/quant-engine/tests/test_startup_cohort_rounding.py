"""#144: GF-M31 cohort rounding scenarios K01-K04, pinned to startup-1.0.0.

startup-1.0.0 rounds each customer cohort to whole customers (half to even) every month, so the same paying customers
can give different funding needs depending on how they are grouped. Whether that is the intended whole-customer policy
or a new version should project fractional survivors is an owner decision on #144 (comment 7683714265); nothing here
presumes the answer. These tests commit the four scenarios as named cases with their exact 1.0.0 customer paths and
funding figures, so any change to 1.0.0 behaviour fails here, and a new version is compared against them.

The funding figure is also re-derived in the test from the customer path alone (cash = opening + sum of monthly price x
active - operating expense, with 100 % margin, no delay, no hires and no funding), without reading the producer's cash
rows. Standard library only.
"""
import unittest

from gefi_quant.startup import startup_model

PRICE, OPEX, OPENING, THRESHOLD, MONTHS = 100_000, 950_000, 2_000_000, 1_000_000, 12

# name: (opening customers, customers won in month 1, active path, funding to threshold in minor units)
SCENARIOS = {
    "K01": (10, 0, [10, 9, 8, 7, 6, 5, 4, 4, 4, 4, 4, 4], 3_500_000),
    "K02": (5, 5, [10, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8], 600_000),
    "K03": (4, 0, [4] * 12, 5_600_000),
    "K04": (1, 0, [1] * 12, 9_200_000),
}


def config(opening, won):
    periods = [{"leads": won if month == 0 else 0, "conversionPpm": 1_000_000, "operatingExpenseMinor": str(OPEX)}
               for month in range(MONTHS)]
    return {
        "currency": "USD", "minorDigits": 2, "startDate": "2026-01-01",
        "openingCashMinor": str(OPENING), "thresholdMinor": str(THRESHOLD), "openingInvoices": [],
        "openingCustomers": opening, "monthlyPriceMinor": str(PRICE), "churnPpm": 100_000, "grossMarginPpm": 1_000_000,
        "collectionDelayDays": 0, "periods": periods, "hires": [], "funding": [], "scenarioId": "base",
        "sourceObservedOn": "2026-01-01", "maxAgeDays": 0, "stalePolicy": "block",
        "contractPolicy": "monthly_postpaid_no_deferred_revenue", "financingPolicy": "equity_only_no_debt",
    }


def funding_from_path(path):
    cash, lowest = OPENING, OPENING
    for active in path:
        cash += active * PRICE - OPEX
        lowest = min(lowest, cash)
    return max(0, THRESHOLD - lowest)


class CohortRoundingScenarios(unittest.TestCase):
    def test_scenarios_reproduce_their_exact_startup_1_0_0_paths_and_funding(self):
        for name, (opening, won, path, funding) in SCENARIOS.items():
            with self.subTest(scenario=name):
                result = startup_model(config(opening, won))
                self.assertEqual(result["modelVersion"], "startup-1.0.0")
                self.assertEqual([row["activeCustomers"] for row in result["periods"]], path)
                self.assertEqual(result["additionalFundingToThresholdMinor"], str(funding))
                self.assertEqual(funding_from_path(path), funding)

    def test_the_policy_question_stays_visible(self):
        # K01 and K02 have the same ten paying customers in month 1 and the same churn; only the grouping differs.
        k01, k02 = SCENARIOS["K01"], SCENARIOS["K02"]
        self.assertEqual((k01[2][0], k02[2][0]), (10, 10))
        self.assertEqual(k01[3] - k02[3], 2_900_000)
        # A cohort of four or fewer never loses a customer at 10 % monthly churn under whole-customer rounding.
        self.assertEqual(set(SCENARIOS["K03"][2]) | set(SCENARIOS["K04"][2]), {1, 4})


if __name__ == "__main__":
    unittest.main()
