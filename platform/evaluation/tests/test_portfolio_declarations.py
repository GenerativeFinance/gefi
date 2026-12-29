"""GF-M70's declaration, and GF-M02's worked example, held to its engine, its frozen study, its registered grid and exact arithmetic (#115, #182). Made-up inputs only."""
from fractions import Fraction as F
import json
import re
import unittest

from jsonschema import Draft202012Validator

from test_venture_declarations import DECLARATIONS, Declared, PLATFORM, QUANT
import build_portfolio_declarations  # its folder is on the path since the import above
from gfm_measures.allowed_weights import exact as fraction, largest_fall, limit_rows, matrix, whole_set
from gfm_measures.gf_m70 import risk


class RiskParityDeclaration(Declared, unittest.TestCase):
    NAME = "risk-parity-1.0.1"
    BUILDER = build_portfolio_declarations

    @staticmethod
    def money(supplied):
        return supplied["market"]

    def test_files_pins_and_codes(self):
        self.check_files()
        self.check_pins()
        # The checks of the market and of the limits are shared with the other portfolio engines.
        raised = {name: set(re.findall(r'NumericalError\(\s*["\']([A-Z_]+)', (QUANT / f"gefi_quant/{name}.py").read_text())) for name in ("risk_parity", "portfolio_math", "reference_common")}
        self.assertLessEqual(raised["risk_parity"] | raised["portfolio_math"], self.codes)
        self.assertEqual(set(self.declaration["errors"]["modelCodes"]) - set().union(*raised.values()), set())

    def test_every_frozen_case_conforms(self):
        self.check_frozen_cases(10, 0)

    def test_every_registered_grid_case_conforms(self):
        self.check_registered_grid()

    def test_example_by_exact_arithmetic(self):
        supplied, out = self.published["input"], self.published["output"]
        found = out["candidate"]
        weights, covariance = [fraction(row["weight"]) for row in found["composition"]], matrix(supplied["market"])
        self.assertEqual(sum(weights), 1)
        _, volatility, _, shares = risk(weights, covariance)
        # The budgets are a quarter, a quarter and a half of the risk.
        self.assertTrue(all(abs(share - due) < 1e-10 for share, due in zip(shares, (0.25, 0.25, 0.5))))
        # The mix moves by 5.83 percent in the period. To reach 6 percent, 2.88 percent of the capital is borrowed: $28,781.
        self.assertEqual([round(float(v), 4) for v in (volatility, found["requiredLeverage"])], [0.0583, 1.0288])
        self.assertEqual(round(float(fraction(found["borrowingRequiredMinor"]))), 2878123)
        self.assertEqual(sum(fraction(row) for row in found["exposuresMinor"]) - 100000000, fraction(found["borrowingRequiredMinor"]))
        self.assertEqual(out["weights"], found["grossWeights"])

    def test_every_state_the_engine_can_reach_has_a_place(self):
        """The states of a search that cannot finish or has nothing to search for, beside those in the frozen study."""
        study = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())
        seen = {case["observed"]["computationStatus"] for case in study["cases"]}
        for change in (lambda x: x["solver"].update(maxIterations=1), lambda x: x.update(requestedAssurance="proof_required"), lambda x: x.update(maxLeverage="1.02"), lambda x: x.update(targetVolatility="0"),
                       lambda x: x["limits"].update(upper=["0.1", "0.7", "0.5"]),
                       lambda x: x["market"].update(covariance=[["0"] * 3] * 3), lambda x: x["market"].update(covariance=[["0"] * 3] * 3, ridge="0.01"),
                       lambda x: x["market"].update(covariance=[["0.04"] * 3] * 3)):
            out = self.run_valid(self.changed(change))
            seen.add(out["computationStatus"])
            self.assertIsNone(out.get("weights"))
        self.assertEqual(seen, {"computed_provisional", "infeasible_exact_risk_budgets_under_limits", "infeasible_target_volatility_leverage", "unavailable_zero_target_risk_budget",
                                "unavailable_original_zero_risk", "unavailable_zero_risk", "unavailable_singular_covariance", "solver_failed", "blocked"})

    def test_structural_refusals_agree_between_schema_and_engine(self):
        market = lambda **new: lambda x: x["market"].update(new)
        self.check_structural({
            "weights in percent": market(returnUnit="percent"), "no such date": market(asOfDate="31 December"), "asset name": market(assetIds=["my shares", "bonds", "gold"]),
            "asset twice": market(assetIds=["bonds", "bonds", "gold"]), "variance as a number": market(ridge=0), "capital as a number": lambda x: x.update(capitalMinor=100),
            "negative capital": lambda x: x.update(capitalMinor="-1"), "assurance": lambda x: x.update(requestedAssurance="certified"), "too many steps": lambda x: x["solver"].update(maxIterations=20001),
            "extra limit": lambda x: x["limits"].update(minTurnover="0"), "three groups": lambda x: x["limits"].update(groups=x["limits"]["groups"] * 3),
        })

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        market = lambda **new: lambda x: x["market"].update(new)
        self.check_compared({
            "ASSET_ALIGNMENT": market(covarianceAssetIds=["bonds", "shares", "gold"]), "CURRENCY_MISMATCH": market(assetCurrencies=["USD", "EUR", "USD"]),
            "RETURN_DIMENSION": market(expectedReturns=["0.01", "0.01"]), "FUTURE_COVARIANCE": market(covarianceAsOfDate="2027-01-02"),
            "COVARIANCE_ASYMMETRIC": lambda x: x["market"]["covariance"][0].__setitem__(1, "0.003"), "COVARIANCE_NOT_PSD": lambda x: x["market"]["covariance"][0].__setitem__(0, "0"),
            "RISK_BUDGET_DIMENSION": lambda x: x.update(riskBudgets=["0.5", "0.5"]), "RISK_BUDGET_SUM": lambda x: x.update(riskBudgets=["0.25", "0.25", "0.4"]),
            "BOUND_DIMENSION": lambda x: x["limits"].update(lower=["0", "0"]), "GROUP_ASSETS": lambda x: x["limits"]["groups"][0].update(assetIds=["silver"]),
            "CURRENT_BUDGET": lambda x: x["limits"].update(currentWeights=["0.4", "0.4", "0.4"]), "TURNOVER_CONTEXT": lambda x: x["limits"].update(currentWeights=None),
            "LEVERAGE_OR_TARGET_RANGE": lambda x: x.update(maxLeverage="0"), "SOLVER_TOLERANCE": lambda x: x["solver"].update(tolerance="0.1"),
        })


class OptimiserExample(unittest.TestCase):
    """The declaration of GF-M02 has its own test (test_portfolio_liquidity_declarations.py). This one holds its worked example."""

    def test_example_is_current_valid_and_the_best_allowed_mix(self):
        example = json.loads((DECLARATIONS / "portfolio-optimiser-1.0.0-example.json").read_text())
        self.assertEqual(dict(build_portfolio_declarations.documents())["portfolio-optimiser-1.0.0-example.json"], example)
        declaration = json.loads((DECLARATIONS / "portfolio-optimiser-1.0.0.json").read_text())
        for name in ("input", "output"):
            Draft202012Validator(declaration[f"{name}Schema"]).validate(example[name])
        supplied, out = example["input"], example["output"]
        weights, market, rows = [fraction(row["weight"]) for row in out["weights"]], supplied["market"], limit_rows(supplied["limits"], supplied["market"]["assetIds"])
        self.assertEqual((sum(weights), fraction(out["oneWayTurnover"])), (1, F(1, 10)))
        # No allowed mix is better: from these weights, a move toward any corner of the allowed set does not lower the objective.
        self.assertEqual(largest_fall(weights, matrix(market), F(supplied["riskAversion"]), [F(v) for v in market["expectedReturns"]], whole_set(rows)), 0)


if __name__ == "__main__":
    unittest.main()
