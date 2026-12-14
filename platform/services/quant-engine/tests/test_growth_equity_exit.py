from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.growth_equity_exit import growth_equity_exit_scenarios


def exit_example():
    path = Path(__file__).with_name("growth-equity-fixtures.json")
    entry = json.loads(path.read_text())["cases"][0]["input"]
    del entry["exitDate"], entry["exitEquityProceedsMinor"]

    def case(weight, growth, margin, debt):
        return {"weightPpm": weight, "revenueSteps": [{"asOfDate": "2028-01-01", "growthPerStepPpm": growth}],
                "ebitdaMarginPpm": margin, "exitMultiple": "5", "availableCashMinor": "100", "grossDebtMinor": debt,
                "otherDebtLikeClaimsMinor": "0", "exitFeesMinor": "50"}

    return {"entry": entry, "openingRevenueMinor": "1000", "seed": 142, "draws": 128, "requestedAssurance": "none",
            "cases": {"base": case(500_000, 200_000, 200_000, "150"), "upside": case(250_000, 500_000, 300_000, "150"),
                      "downside": case(250_000, -500_000, 200_000, "600")}}


class GrowthEquityExitTests(unittest.TestCase):
    def test_independent_value_bridges_and_waterfall_preference(self):
        config = exit_example()
        original = deepcopy(config)
        result = growth_equity_exit_scenarios(config)
        self.assertEqual(config, original)
        for label, revenue, enterprise, signed, payout in (
            ("base", "1200", "1200", "1100", "200"),
            ("upside", "1500", "2250", "2150", "358"),
            ("downside", "500", "500", "-50", "0"),
        ):
            with self.subTest(case=label):
                case = result["cases"][label]
                self.assertEqual(case["projection"][0]["revenueMinor"], revenue)
                self.assertEqual(case["bridge"]["enterpriseValueMinor"], enterprise)
                self.assertEqual(case["bridge"]["signedEquityMinor"], signed)
                transaction = case["transaction"]
                self.assertEqual(transaction["investorExitProceedsMinor"], payout)
                self.assertEqual(transaction["investorAsConvertedOwnership"], {"numerator": "1", "denominator": "6"})
                self.assertEqual(transaction["fundingResidualMinor"], "0")
                self.assertIsNotNone(transaction["investorIrr"])
        self.assertEqual(result["cases"]["downside"]["bridge"]["uncoveredSeniorClaimsMinor"], "50")
        self.assertEqual(result["knownLossWeightPpm"], 250_000)

    def test_unavailable_and_issuer_shortfall_dont_count_as_zero_returns(self):
        config = exit_example()
        config["cases"]["downside"]["ebitdaMarginPpm"] = -200_000
        result = growth_equity_exit_scenarios(config)
        self.assertEqual(result["cases"]["downside"]["status"], "unavailable_negative_ebitda")
        self.assertIsNone(result["cases"]["downside"]["transaction"])
        self.assertEqual((result["unavailableWeightPpm"], result["knownLossWeightPpm"]), (250_000, 0))

        config["entry"]["issuerFeesMinor"] = "251"
        result = growth_equity_exit_scenarios(config)
        self.assertEqual(result["unavailableWeightPpm"], 1_000_000)
        self.assertEqual(result["cases"]["base"]["issuerFundingGapMinor"], "1")

    def test_seeded_sampling_preserves_the_case_mix_and_never_changes_values(self):
        config = exit_example()
        first = growth_equity_exit_scenarios(config)
        self.assertEqual(first, growth_equity_exit_scenarios(config))
        self.assertEqual(sum(case["drawCount"] for case in first["cases"].values()), 128)
        self.assertEqual(first["knownLossDraws"], first["cases"]["downside"]["drawCount"])
        self.assertEqual(first["knownLossWeightPpm"], 250_000)

    def test_invalid_time_weight_or_overridden_exit_and_failed_proof_policy(self):
        error_cases = {
            "OPERATING_DATE_ORDER": lambda c: c["cases"]["base"]["revenueSteps"][0].update(asOfDate=c["entry"]["entryDate"]),
            "JOINT_WEIGHT_TOTAL": lambda c: c["cases"]["base"].update(weightPpm=499_999),
            "EXIT_ASSUMPTIONS_MUST_BE_SCOPED_TO_CASE": lambda c: c["entry"].update(exitEquityProceedsMinor="1"),
        }
        for expected, mutate in error_cases.items():
            config = exit_example()
            mutate(config)
            with self.subTest(expected=expected), self.assertRaisesRegex(NumericalError, expected):
                growth_equity_exit_scenarios(config)
        blocked = growth_equity_exit_scenarios({**exit_example(), "requestedAssurance": "proof_required"})
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
