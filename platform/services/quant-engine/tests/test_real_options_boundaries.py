"""GF-M20 limits, exercise rules and yields, with expected values worked out here."""
import unittest
from math import comb, exp, sqrt

from gefi_quant.cash import NumericalError
from gefi_quant.real_options import real_options


def terms(**change):
    return {"currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01", "expiryDate": "2027-01-01",
            "assetValueMinor": "120", "exerciseCostMinor": "100", "salvageMinor": "0", "expansionMultiplierPpm": 1000000,
            "annualRiskFreeRatePpm": 50000, "annualYieldPpm": 0, "annualVolatilityPpm": 0, "steps": 4, "action": "delay",
            "exercisePolicy": "terminal_only",
            "pricingMeasure": "assumed_spanned_asset_risk_neutral_not_physical_probability", **change}


def abandon(**change):
    return terms(**{"action": "abandon", "exerciseCostMinor": "0", "assetValueMinor": "100", "salvageMinor": "150",
                    "annualVolatilityPpm": 200000, **change})


def end_only(payoff, asset, rate, growth, vol, steps):
    """One-year value as a sum over the number of up moves, without stepping back through the tree."""
    up = exp(vol * sqrt(1 / steps))
    p = (exp(growth / steps) - 1 / up) / (up - 1 / up)
    return exp(-rate) * sum(comb(steps, k) * p**k * (1 - p)**(steps - k) * payoff(asset * up**(2 * k - steps))
                            for k in range(steps + 1))


class RealOptionBoundaryTests(unittest.TestCase):
    def refused(self, code, request):
        with self.assertRaises(NumericalError) as raised:
            real_options(request)
        self.assertEqual(raised.exception.code, code)

    def test_horizon_and_step_limits(self):
        self.refused("INVALID_INTEGER", terms(expiryDate="2026-01-01"))
        self.assertEqual(real_options(terms(expiryDate="2026-01-02"))["computationStatus"], "computed")
        # 3,650 days after 1 January 2026 is 30 December 2035.
        self.assertEqual(real_options(terms(expiryDate="2035-12-30"))["computationStatus"], "computed")
        self.refused("INVALID_INTEGER", terms(expiryDate="2035-12-31"))
        self.assertEqual(real_options(terms(steps=512))["steps"], 512)
        self.refused("INVALID_INTEGER", terms(steps=513))

    def test_amounts_and_choices_outside_the_policy(self):
        for change in ({"assetValueMinor": "0"}, {"assetValueMinor": "1000000001"}, {"exerciseCostMinor": "1000000001"},
                       {"action": "sell"}, {"exercisePolicy": "monthly"}, {"pricingMeasure": "physical"}):
            with self.subTest(change):
                self.refused("REAL_OPTION_DOMAIN_POLICY", terms(**change))
        self.refused("REAL_OPTION_DOMAIN_POLICY", abandon(salvageMinor="1000000001"))
        self.assertEqual(real_options(abandon(salvageMinor="1000000000"))["computationStatus"], "computed")
        with self.assertRaises(NumericalError):
            real_options(terms(currency="usd"))

    def test_terms_of_another_action_are_refused(self):
        self.refused("AMBIGUOUS_ACTION_TERMS", terms(expansionMultiplierPpm=2000000))
        self.refused("AMBIGUOUS_ACTION_TERMS", terms(salvageMinor="1"))
        self.refused("AMBIGUOUS_ACTION_TERMS", abandon(exerciseCostMinor="1"))

    def test_certain_growth_net_of_yield(self):
        # 5% interest less 10% yield leaves 120 x exp(-0.05); the payoff after one year is discounted at 5%.
        waited = exp(-0.05) * (120 * exp(-0.05) - 100)
        result = real_options(terms(annualYieldPpm=100000))
        self.assertAlmostEqual(result["optionValueMinor"], waited, places=10)
        self.assertEqual(result["rootAction"], "continue")
        self.assertEqual(result["underlyingStaticNpvMinor"], 20.0)
        # Investing now gives 20, which is more than waiting.
        early = real_options(terms(annualYieldPpm=100000, exercisePolicy="every_lattice_step"))
        self.assertEqual((early["optionValueMinor"], early["rootAction"]), (20.0, "delay"))

    def test_worthless_option_is_not_used(self):
        result = real_options(terms(assetValueMinor="80", annualRiskFreeRatePpm=0, exercisePolicy="every_lattice_step"))
        self.assertEqual((result["optionValueMinor"], result["rootAction"]), (0.0, "continue"))

    def test_yield_in_the_tree(self):
        result = real_options(terms(annualYieldPpm=30000, annualVolatilityPpm=200000))
        self.assertAlmostEqual(result["optionValueMinor"],
                               end_only(lambda v: max(0, v - 100), 120, 0.05, 0.02, 0.2, 4), places=10)

    def test_end_only_abandonment_is_never_early(self):
        waited = end_only(lambda v: max(0, 150 - v), 100, 0.05, 0.05, 0.2, 4)
        self.assertLess(waited, 50)
        result = real_options(abandon())
        self.assertAlmostEqual(result["optionValueMinor"], waited, places=10)
        self.assertEqual(result["rootAction"], "continue")
        early = real_options(abandon(exercisePolicy="every_lattice_step"))
        self.assertEqual((early["optionValueMinor"], early["rootAction"]), (50.0, "abandon"))

    def test_range_of_values_where_the_asset_is_given_up(self):
        # A quarter moves the asset by exp(0.1). After two quarters 150 beats all three possible values.
        middle = real_options(abandon(exercisePolicy="every_lattice_step"))["decisionBoundary"][1]
        self.assertEqual((middle["step"], middle["timeYears"]), (2, 0.5))
        self.assertAlmostEqual(middle["minimumExerciseStateMinor"], 100 * exp(-0.2), places=10)
        self.assertAlmostEqual(middle["maximumExerciseStateMinor"], 100 * exp(0.2), places=10)


if __name__ == "__main__":
    unittest.main()
