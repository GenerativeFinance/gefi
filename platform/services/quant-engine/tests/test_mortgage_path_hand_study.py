"""The frozen hand study of mortgage-hazard-1.1.0, and rules that hold for any path (#121)."""
import copy
import json
import random
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.mortgage_dated_path import project_mortgage_path
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/mortgage-path-hand-2026-12-27-inputs.json").read_text())


class MortgagePathHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 10)

    def test_random_paths_keep_every_loan_in_one_state_and_later_months_do_not_matter(self):
        rng, computed = random.Random(121), 0
        for _ in range(150):
            deal = copy.deepcopy(SPEC["cases"][0]["input"])
            months = rng.randint(2, 40)
            deal["loan"].update(balanceMinor=str(rng.randint(1, 10 ** 9)), propertyValueMinor=str(rng.randint(10 ** 6, 10 ** 10)), remainingTermMonths=rng.randint(months, 480), loanAgeMonths=rng.randint(0, 480))
            for event in ("default", "prepay"):
                deal["model"][event] = {"intercept": f"{rng.uniform(-8, 2):.2f}", "age": f"{rng.uniform(-.02, .02):.3f}", "ltv": f"{rng.uniform(-2, 2):.2f}", "incentive": f"{rng.uniform(-.5, .5):.2f}"}
            deal["scenario"]["months"] = [{"month": f"{2024 + (11 + k) // 12}-{(11 + k) % 12 + 1:02d}", "marketRatePercent": f"{rng.uniform(0, 12):.3f}", "housePriceIndex": f"{rng.uniform(60, 150):.2f}"} for k in range(months)]
            deal["horizonMonths"] = months
            try:
                out = project_mortgage_path(deal)
            except NumericalError as error:
                self.assertEqual(error.code, "LINEAR_PREDICTOR_RANGE")
                continue
            computed += 1
            for row in out["periods"]:
                shares = sum(Fraction(row[key]) for key in ("survival", "cumulativeDefault", "cumulativePrepay"))
                self.assertLessEqual(abs(shares - 1), Fraction(3, 2 * 10 ** 12))  # three numbers, each rounded to 12 decimals
            deal["scenario"]["months"].pop()
            deal["horizonMonths"] -= 1
            self.assertEqual(project_mortgage_path(deal)["periods"], out["periods"][:-1])
        self.assertGreater(computed, 120)


if __name__ == "__main__":
    unittest.main()
