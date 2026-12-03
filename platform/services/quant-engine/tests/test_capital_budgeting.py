import copy
from decimal import Decimal, localcontext
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.capital_budgeting import capital_budget
from gefi_quant.discounting import npv, periodic_irrs
from record_model_evidence import assert_subset

CASES = json.loads(
    Path(__file__).with_name("capital-budgeting-fixtures.json").read_text()
)["cases"]


class CapitalTests(unittest.TestCase):
    def test_hand_known_npv_and_selection(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                observed = capital_budget(case["input"])
                assert_subset(case["expected"], observed, 0)
                self.assertEqual(observed["capitalResidualMinor"], "0")

    def test_independent_decimal_discounting(self):
        with localcontext() as context:
            context.prec = 60
            for rate in [-200000, 0, 100000, 500000]:
                flows = [-1000, 10, -30, 1600]
                reference = sum(
                    Decimal(c) / (1 + Decimal(rate) / 1_000_000) ** i
                    for i, c in enumerate(flows)
                )
                value = npv(flows, rate)
                self.assertLess(
                    abs(
                        Decimal(value.numerator) / Decimal(value.denominator)
                        - reference
                    ),
                    Decimal("1e-50"),
                )

    def test_all_irr_roots_including_double_and_negative(self):
        for flows, expected in [
            ([-100, 230, -132], [0.1, 0.2]),
            ([-100, 200, -100], [0]),
            ([-100, 90], [-0.1]),
            ([0, -100, 110, 0], [0.1]),
            ([-2, 9, -12, 4], [-0.5, 1.0]),
        ]:
            result = periodic_irrs(flows)
            self.assertEqual(len(result["roots"]), len(expected))
            for root, known in zip(result["roots"], expected):
                self.assertAlmostEqual(root["ratePerPeriod"], known, delta=1e-12)
                lo, hi = root["lowerRate"], root["upperRate"]
                self.assertLessEqual(
                    Fraction(int(hi["numerator"]), int(hi["denominator"]))
                    - Fraction(int(lo["numerator"]), int(lo["denominator"])),
                    Fraction(1, 10**12),
                )

    def test_capital_sensitivity_and_infeasible_dependency(self):
        config = copy.deepcopy(CASES[3]["input"])
        config["capitalBudgetMinor"] = "49"
        self.assertEqual(capital_budget(config)["selectedProjectIds"], [])
        config = copy.deepcopy(CASES[0]["input"])
        config["discountRatePpmPerPeriod"] = 500000
        self.assertEqual(capital_budget(config)["selectedProjectIds"], [])

    def test_invalid_domains_dates_and_missing(self):
        for mutate in [
            lambda c: c.pop("cashFlowBasis"),
            lambda c: c.update(discountRatePpmPerPeriod=-1000000),
            lambda c: c["projects"][0]["cashFlows"][1].update(date="2026-12-31"),
            lambda c: c["projects"][0].update(requires=["unknown"]),
            lambda c: c["projects"][0].update(capitalCommitmentMinor=None),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                capital_budget(config)


if __name__ == "__main__":
    unittest.main()
