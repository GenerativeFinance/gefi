"""Hand-derived and property checks for the #1564 reference cases, each with a deliberate failing case."""
from fractions import Fraction as F
import random
import unittest

from valuation_liquidity_reference import (ReferenceRefusal, equity_values, redemption_range, redemption_stress,
                                           research_reclassification, share_depth, value_driver)

SCHEDULE = dict(book=100, earnings=[12, 13], distributions=[4, 5], cost="1/10", growth="3/100", terminal_earnings=14)
FUND = {"cash": 0, "eligible": 100, "restricted": 0, "redemptions": {0: 600}}


class EquityIdentity(unittest.TestCase):
    def test_hand_derived_value_by_both_methods(self):
        # Book 100 -> 108 -> 116. Distributions: 4/1.1 + 5/1.21 + (14 - 0.03*116)/0.07/1.21 = 9.4/1.21 + 10.52/0.0847.
        expected = F(94, 10) / F(121, 100) + F(1052, 100) / F(847, 10000)
        result = equity_values(**SCHEDULE)
        self.assertEqual(result["distribution"], expected)
        self.assertEqual(result["residualIncome"], expected)
        self.assertEqual(result["terminalBook"], 116)

    def test_identity_holds_on_random_schedules(self):
        rng = random.Random(1564)
        for _ in range(200):
            years = rng.randint(1, 6)
            result = equity_values(rng.randint(-50, 300), [rng.randint(-40, 60) for _ in range(years)],
                                   [rng.randint(-20, 40) for _ in range(years)], F(rng.randint(5, 20), 100),
                                   F(rng.randint(-3, 4), 100), rng.randint(-20, 80))
            self.assertEqual(result["distribution"], result["residualIncome"])

    def test_omitting_the_terminal_bridge_fails_the_comparison(self):
        result = equity_values(**SCHEDULE)
        self.assertNotEqual(result["distributionWithoutBridge"], result["residualIncome"])
        self.assertEqual(result["residualIncome"] - result["distributionWithoutBridge"], F(116) / F(121, 100))
        self.assertEqual(result["terminalBridge"], F(116) / F(121, 100))

    def test_refusals(self):
        for reason, change in (("growth_not_below_discount_rate", {"growth": "1/10"}), ("schedule_shape", {"earnings": [1]}),
                               ("inexact_input:cost", {"cost": 0.1}), ("discount_rate_invalid", {"cost": -1, "growth": -2})):
            with self.subTest(reason=reason), self.assertRaisesRegex(ReferenceRefusal, reason):
                equity_values(**{**SCHEDULE, **change})


class ResearchReclassification(unittest.TestCase):
    def test_cash_flow_stays_66(self):
        self.assertEqual(research_reclassification(90, 24, 20, 12),
                         {"reportedCashFlow": 66, "adjustedProfit": 98, "adjustedInvestment": 32, "adjustedCashFlow": 66})

    def test_moving_only_one_side_changes_cash_flow(self):
        r = research_reclassification(90, 24, 20, 12)
        self.assertEqual(r["adjustedProfit"] - 24, 74)                       # investment left unadjusted
        self.assertEqual(r["adjustedProfit"] - F(1, 4) * 8 - r["adjustedInvestment"], 64)  # cash taxes wrongly recomputed at 25%

    def test_refusals(self):
        with self.assertRaisesRegex(ReferenceRefusal, "research_amount_negative"):
            research_reclassification(90, 24, -1, 0)


class ValueNeutralGrowth(unittest.TestCase):
    def test_value_is_100_at_each_growth_rate(self):
        for growth in ("0", "3/100", "7/100"):
            self.assertEqual(value_driver(10, "1/10", "1/10", growth), 100, growth)

    def test_agrees_with_an_explicit_forecast_that_never_uses_the_formula(self):
        # Capital 100 earns 10%. Each year reinvest g of capital and distribute the rest; sell at capital after 40 years.
        for growth in (F(0), F(3, 100), F(7, 100)):
            capital, factor, total = F(100), F(1), F(0)
            for _ in range(40):
                factor /= F(11, 10)
                total += (capital / 10 - growth * capital) * factor
                capital *= 1 + growth
            self.assertEqual(total + capital * factor, value_driver(10, "1/10", "1/10", growth))

    def test_growth_matters_once_the_return_differs(self):
        self.assertEqual(value_driver(10, "1/10", "1/5", "7/100"), F(650, 3))
        self.assertLess(value_driver(10, "1/10", "2/25", "7/100"), 100)

    def test_growth_at_or_above_the_discount_rate_is_refused(self):
        for growth in ("1/10", "11/100"):
            with self.assertRaisesRegex(ReferenceRefusal, "growth_not_below_discount_rate"):
                value_driver(10, "1/10", "1/10", growth)
        with self.assertRaisesRegex(ReferenceRefusal, "reinvestment_return_not_positive"):
            value_driver(10, "1/10", 0, "3/100")


class SharedDepth(unittest.TestCase):
    def test_two_funds_cannot_each_use_the_full_depth(self):
        alone = redemption_stress({"a": FUND}, [60], 10, 0)
        self.assertEqual((alone["depthUsed"], alone["funds"]["a"]["unmetByDay"]), ([60], [0]))
        both = redemption_stress({"a": FUND, "b": FUND}, [60], 10, 0)
        self.assertEqual(both["depthUsed"], [60])
        self.assertEqual([both["funds"][n]["unitsSold"] for n in "ab"], [[30], [30]])
        self.assertEqual([both["funds"][n]["unmetByDay"] for n in "ab"], [[300], [300]])
        # The deliberate error: adding two stand-alone results spends the same 60 units twice and hides 600 of unmet cash.
        self.assertEqual(2 * alone["depthUsed"][0], 120)

    def test_settlement_delays_cash_but_not_the_obligation(self):
        result = redemption_stress({"a": FUND}, [60, 0, 0], 10, 2)["funds"]["a"]
        self.assertEqual(result["unmetByDay"], [600, 600, 0])
        short = redemption_stress({"a": FUND}, [60], 10, 2)["funds"]["a"]
        self.assertEqual((short["unmetByDay"], short["unsettledProceeds"]), ([600], 600))

    def test_sales_round_up_to_cover_and_are_not_repeated_while_unsettled(self):
        fund = {**FUND, "redemptions": {0: 601}}
        result = redemption_stress({"a": fund}, [70, 70, 70], 10, 2)["funds"]["a"]
        self.assertEqual((result["unitsSold"], result["unmetByDay"], result["cash"]), ([61, 0, 0], [601, 601, 0], 9))

    def test_restricted_holdings_are_not_sold(self):
        fund = {**FUND, "eligible": 20, "restricted": 80}
        self.assertEqual(redemption_stress({"a": fund}, [100], 10, 0)["funds"]["a"]["unmetByDay"], [400])

    def test_conservation_and_caps_on_random_cases(self):
        rng = random.Random(15640)
        binding = 0
        for _ in range(300):
            days = rng.randint(1, 5)
            depth = [rng.randint(0, 40) for _ in range(days)]
            price, lag = rng.randint(1, 9), rng.randint(0, 2)
            funds = {f"f{i}": {"cash": rng.randint(0, 80), "eligible": rng.randint(0, 60), "restricted": rng.randint(0, 20),
                               "redemptions": {d: rng.randint(0, 150) for d in range(days)}} for i in range(rng.randint(1, 4))}
            result = redemption_stress(funds, depth, price, lag)
            for used, capacity in zip(result["depthUsed"], depth):
                self.assertLessEqual(used, capacity)
                binding += used == capacity and used > 0
            for name, r in result["funds"].items():
                sold, owed = sum(r["unitsSold"]), sum(funds[name]["redemptions"].values())
                self.assertEqual(sold + r["eligibleLeft"], funds[name]["eligible"])
                self.assertEqual(funds[name]["cash"] + sold * price, r["cash"] + r["unsettledProceeds"] + owed - r["unmetByDay"][-1])
                self.assertTrue(r["unmetByDay"][-1] == 0 or r["cash"] == 0)  # cash is never held back from a due redemption
        self.assertGreater(binding, 100)

    def test_depth_split_is_exact_and_deterministic(self):
        self.assertEqual(share_depth({"b": 1, "a": 1, "c": 1}, 2), {"a": 1, "b": 1, "c": 0})
        self.assertEqual(share_depth({"a": 5, "b": 0}, 10), {"a": 5, "b": 0})
        rng = random.Random(3)
        for _ in range(300):
            demand = {k: rng.randint(0, 30) for k in "abcd"}
            depth = rng.randint(0, 80)
            split = share_depth(demand, depth)
            self.assertEqual(sum(split.values()), min(depth, sum(demand.values())))
            self.assertTrue(all(0 <= split[k] <= demand[k] for k in demand))

    def test_price_proxy_uncertainty_is_reported_as_a_range(self):
        self.assertEqual(redemption_range({"a": FUND}, [60], 8, 10, 0), {"a": [(0, 120)]})
        with self.assertRaisesRegex(ReferenceRefusal, "price_range_reversed"):
            redemption_range({"a": FUND}, [60], 10, 8, 0)

    def test_refusals(self):
        for reason, args in (("redemption_outside_horizon", ({"a": {**FUND, "redemptions": {1: 5}}}, [60], 10, 0)),
                             ("whole_number_required:price", ({"a": FUND}, [60], 0, 0)),
                             ("whole_number_required:depth", ({"a": FUND}, [-1], 10, 0)),
                             ("fund_shape", ({"a": {"cash": 1}}, [60], 10, 0)), ("empty_case", ({}, [60], 10, 0))):
            with self.subTest(reason=reason), self.assertRaisesRegex(ReferenceRefusal, reason):
                redemption_stress(*args)


if __name__ == "__main__":
    unittest.main()
