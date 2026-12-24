"""Boundaries of the risk parity allocation, its costs and its later results (#1236).

The inputs come from the existing tests: two assets with volatilities of 0.2
and 0.3, which equal risk shares hold as 0.6 and 0.4.
"""

import math
import unittest
from fractions import Fraction as F

from gefi_quant.cash import NumericalError
from gefi_quant.risk_parity import risk_parity
from gefi_quant.risk_parity_costs import risk_parity_costs
from gefi_quant.risk_parity_realised_110 import _evaluate_until_breach, risk_parity_realised
from test_risk_parity import config, weights
from test_risk_parity_costs import config as cost_config
from test_risk_parity_costs import stress, terms, value
from test_risk_parity_realised import config as realised_config
from test_risk_parity_realised import fr


class AllocationLimits(unittest.TestCase):
    def refused(self, code, c):
        with self.assertRaises(NumericalError) as caught:
            risk_parity(c)
        self.assertEqual(caught.exception.code, code)

    def test_ranges(self):
        for tolerance in ("0", "0.0000011"):
            solver = {"maxIterations": 100, "tolerance": tolerance}
            self.refused("SOLVER_TOLERANCE", {**config(), "solver": solver})
        self.refused("LEVERAGE_OR_TARGET_RANGE", {**config(), "maxLeverage": "4.01"})
        self.assertEqual(risk_parity({**config(), "maxLeverage": "4"})["computationStatus"], "computed_provisional")

    def test_leverage_at_the_limit(self):
        # Without a target the leverage is exactly 1.
        self.assertEqual(risk_parity({**config(), "maxLeverage": "1"})["computationStatus"], "computed_provisional")

    def test_opposite_assets(self):
        # Two assets with equal risk shares are held in inverse proportion to
        # their volatility, whatever their correlation.
        c = config()
        c["market"]["covariance"] = [["0.04", "-0.03"], ["-0.03", "0.09"]]
        result = risk_parity(c)
        self.assertEqual(result["solverStatus"], "converged")
        self.assertAlmostEqual(weights(result)[0], 0.6, places=9)

    def test_ridge_sets_the_weights_but_not_the_target(self):
        # Variances 0.04 and 0.09 become 0.16 and 0.21; the target of 0.1 uses the first pair.
        c = {**config(), "targetVolatility": "0.1"}
        c["market"]["ridge"] = "0.12"
        result = risk_parity(c)
        first = math.sqrt(0.21) / (math.sqrt(0.16) + math.sqrt(0.21))
        self.assertAlmostEqual(weights(result)[0], first, places=9)
        volatility = math.sqrt(0.04 * first**2 + 0.09 * (1 - first) ** 2)
        self.assertAlmostEqual(result["candidate"]["requiredLeverage"], 0.1 / volatility, places=8)
        self.assertAlmostEqual(result["comparisons"]["equalWeight"]["risk"]["variance"], 0.0325, places=12)

    def test_a_target_of_zero(self):
        result = risk_parity({**config(), "targetVolatility": "0"})
        self.assertEqual(result["computationStatus"], "unavailable_zero_target_risk_budget")
        self.assertIsNone(result["weights"])

    def test_turnover_counts_one_side(self):
        c = config()
        c["limits"]["currentWeights"] = ["0.5", "0.5"]
        self.assertAlmostEqual(risk_parity(c)["candidate"]["oneWayTurnover"], 0.1, places=9)


class CostLimits(unittest.TestCase):
    def test_borrowing_starts_with_the_period(self):
        with self.assertRaises(NumericalError) as caught:
            risk_parity_costs({**cost_config(), "borrowingTerms": terms(start="2026-01-02")})
        self.assertEqual(caught.exception.code, "FINANCING_PERIOD_CONTEXT")

    def test_stress_with_related_assets(self):
        # Equal weights: 0.25*(0.04+0.06) and 0.25*(0.06+0.36), so shares of 10/52 and 42/52.
        c = {**cost_config(), "stressCovariance": stress((("0.04", "0.06"), ("0.06", "0.36")))}
        found = risk_parity_costs(c)["baselines"]["equalWeight"]["stress"]
        shares = [F(int(v["numerator"]), int(v["denominator"])) for v in found["riskShares"]]
        self.assertEqual(shares, [F(5, 26), F(21, 26)])

    def test_trades_include_leverage(self):
        # From 0.5 and 0.5 to 0.6 and 0.4, both times the leverage.
        c = cost_config(targetVolatility="0.2")
        c["allocation"]["limits"]["currentWeights"] = ["0.5", "0.5"]
        c["transactionCostRate"] = "0.1"  # the highest rate allowed
        turnover = risk_parity_costs(c)["turnover"]
        leverage = 0.2 / math.sqrt(0.0288)
        traded = 10000 * (0.6 * leverage - 0.5 + abs(0.4 * leverage - 0.5))
        self.assertAlmostEqual(value(turnover["tradedNotionalMinor"]), traded, places=5)
        self.assertAlmostEqual(value(turnover["transactionCostMinor"]), traded / 10, places=5)

    def test_no_capital(self):
        c = cost_config(capitalMinor="0")
        c["allocation"]["limits"]["currentWeights"] = ["0.5", "0.5"]
        self.assertIsNone(risk_parity_costs(c)["turnover"]["oneWayGrossTurnover"])


class RealisedLimits(unittest.TestCase):
    def test_a_loss_beyond_the_highest_value(self):
        # Money doubles, then falls by 150%: from 2 to -1, which is 1.5 times the highest value.
        rows = [[F(1, 4)] * 2, [F(-3, 8)] * 2]
        found = _evaluate_until_breach([F(2)] * 2, rows, [[F(0)] * 2] * 2, ["2026-01-31", "2026-02-28"])
        self.assertEqual((found["status"], fr(found["maxDrawdown"])), ("capital_exhausted", F(3, 2)))

    def test_the_prediction_leaves_the_ridge_out(self):
        c = realised_config()
        c["allocation"]["market"]["ridge"] = "0.12"
        found = risk_parity_realised(c)["baselines"]["equalWeight"]
        self.assertEqual(fr(found["predictedVariance"]), F("0.0325"))

    def test_no_allocation(self):
        c = realised_config()
        c["allocation"]["limits"]["upper"][0] = "0.5"
        found = risk_parity_realised(c)
        self.assertEqual(found["computationStatus"], "proposal_not_available_baselines_only")
        self.assertIsNone(found["proposal"])
        self.assertEqual(found["baselines"]["equalWeight"]["status"], "computed")

    def test_the_allocation_needs_no_proof(self):
        c = realised_config(requestedAssurance="proof_required")
        with self.assertRaises(NumericalError) as caught:
            risk_parity_realised(c)
        self.assertEqual(caught.exception.code, "ALLOCATION_ASSURANCE")


if __name__ == "__main__":
    unittest.main()
