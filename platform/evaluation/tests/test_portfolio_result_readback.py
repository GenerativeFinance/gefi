"""Independent GF-M02 result-contract references, not a new performance study."""
import copy
import json
import unittest
from fractions import Fraction as F
from unittest.mock import patch

from jsonschema import Draft202012Validator, ValidationError
import portfolio_result_readback as r


def fraction(v):
    return F(int(v["numerator"]), int(v["denominator"]))


class PortfolioResultReadback(unittest.TestCase):
    def test_frozen_three_cases_and_declared_outputs(self):
        report = r.build()
        self.assertEqual(report["schemaValidation"], "passed")
        self.assertEqual(len(report["cases"]), 3)
        self.assertEqual(report["preservedOriginal"]["status"], "passed")
        self.assertEqual(report["preservedOriginal"]["newHoldoutScores"], 0)

    def test_analytic_solution_independent_derivative_and_budget(self):
        c = r.build()["cases"][0]
        w = [fraction(x["weight"]) for x in c["output"]["weights"]]
        self.assertEqual(F(26, 100)*w[0]-F(18, 100), 0)
        self.assertEqual(sum(w), 1)
        self.assertEqual(F(4, 100)*w[0]**2+F(9, 100)*w[1]**2, F(9, 325))
        self.assertEqual(sum(fraction(x["exposureMinor"]) for x in c["output"]["weights"]), 1300)

    def test_infeasible_constraint_set_keeps_all_financial_values_unavailable(self):
        c = r.build()["cases"][1]
        self.assertEqual(sum(map(F, c["input"]["limits"]["upper"])), F(4, 5))
        self.assertEqual(c["output"]["computationStatus"], "infeasible")
        for key in ("weights", "objective", "constraintReport"):
            self.assertIsNone(c["output"][key])
        for key in ("variance", "effectiveVariance", "budgetResidual", "oneWayTurnover"):
            self.assertNotIn(key, c["output"])

    def test_near_singular_exact_solution_and_declared_zero_tolerances(self):
        c = r.build()["cases"][2]
        out = c["output"]
        w = fraction(out["weights"][0]["weight"])
        self.assertEqual(w, F(2, 3))
        epsilon = F(1, 10**12)
        self.assertEqual(2*epsilon*w-4*epsilon*(1-w), 0)
        self.assertEqual(fraction(out["variance"]), F(1, 25)+2*epsilon/3)
        self.assertEqual((out["psdTolerance"], out["symmetryTolerance"], out["regularization"]), ("0", "0", "0"))
        self.assertAlmostEqual(out["volatility"], float(fraction(out["variance"]))**.5, delta=1e-15)

    def test_near_singular_one_tick_sensitivity_is_visible_not_a_stability_claim(self):
        supplied = copy.deepcopy(r.build()["cases"][2]["input"])
        supplied["market"]["covariance"][0][0] = "0.040000000002"
        out = r.portfolio_optimiser(supplied)
        self.assertEqual([fraction(x["weight"]) for x in out["weights"]], [F(1, 2), F(1, 2)])

    def test_existing_declaration_refuses_fabricated_failure_values_and_approximate_weights(self):
        report = r.build()
        validator = Draft202012Validator(json.loads(r.DECLARATION.read_bytes())["outputSchema"])
        infeasible = copy.deepcopy(report["cases"][1]["output"])
        infeasible["weights"] = report["cases"][0]["output"]["weights"]
        with self.assertRaises(ValidationError):
            validator.validate(infeasible)
        bad = copy.deepcopy(report["cases"][0]["output"])
        bad["weights"][0]["weight"] = 9/13
        with self.assertRaises(ValidationError):
            validator.validate(bad)

    def test_export_does_not_invoke_original_experiment_or_synthetic_population(self):
        import gfm02_portfolio_experiment as original
        with patch.object(original, "run", side_effect=AssertionError("no final scoring")), \
             patch.object(original.dgp, "population", side_effect=AssertionError("no final generation")):
            self.assertEqual(r.build()["preservedOriginal"]["status"], "passed")


if __name__ == "__main__":
    unittest.main()
