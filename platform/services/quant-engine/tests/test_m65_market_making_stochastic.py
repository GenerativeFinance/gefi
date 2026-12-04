"""GF-M65 second slice: seeded intensity-fill Monte Carlo with common random numbers."""
from copy import deepcopy
import math
import unittest

from gefi_quant.market_making_stochastic import market_making_stochastic
from reference_study import execute


def base():
    return {"instrumentId": "SYN", "tickSize": "0.01", "quoteSize": 1, "inventoryLimit": 10, "riskAversion": "0.1", "volatility": "2",
            "intensityA": "140", "liquidityK": "1.5", "horizonSeconds": "1", "steps": 200, "initialCash": "0", "initialInventory": 0,
            "midModel": {"type": "arithmetic_brownian", "startMid": "100"}, "paths": 200, "seed": 42,
            "strategies": [{"id": "as", "type": "avellaneda_stoikov"}, {"id": "sym", "type": "symmetric_fixed", "halfSpread": "0.75"}],
            "requestedAssurance": "none"}


def flat(steps=200):
    c = base(); c["midModel"] = {"type": "supplied_path", "prices": ["100"] * (steps + 1), "sourceId": "flat-path"}
    return c


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    eq = lambda p, v: {"path": p, "expected": v}
    tol = lambda p, v, t: {"path": p, "expected": v, "absoluteTolerance": t}
    c = base(); c["intensityA"] = "0"; c["initialInventory"] = 3; c["midModel"] = {"type": "supplied_path", "prices": ["100"] * 200 + ["101.5"], "sourceId": "jump"}
    add("no-arrivals", c, "A = 0: no fills; P&L = 3 * (101.5 - 100) = 4.5 on every path.",
        eq("strategies.0.fillsPerPath", 0.0), tol("strategies.0.pnl.mean", 4.5, 1e-12), tol("strategies.0.pnl.standardDeviation", 0.0, 1e-12),
        eq("strategies.1.fillRatePerPostedQuote", 0.0))
    p = 1 - math.exp(-140 * math.exp(-1.5 * 0.75) * 0.005)
    add("flat-mid-fill-rate", flat(),
        f"Flat mid, symmetric half spread 0.75 (on tick): per-side per-step fill probability 1-exp(-140 e^(-1.125) 0.005) = {p:.6f}; "
        "every fill captures 0.75 and inventory P&L is zero. Tolerance is 5 binomial standard errors.",
        tol("strategies.1.fillRatePerPostedQuote", p, 5 * math.sqrt(p * (1 - p) / 80_000)),
        eq("strategies.1.maxAbsCashConservationResidual", 0.0), eq("strategies.1.maxAbsInventoryConservationResidual", 0))
    c = base(); c["paths"], c["steps"] = 20_000, 100
    add("work-limit", c, "20000 paths x 100 steps x 2 strategies exceeds the 2,000,000 bound.", eq("errorCode", "WORK_LIMIT"))
    c = base(); c["initialInventory"] = 11
    add("initial-inventory-limit", c, "Initial inventory outside the limit.", eq("errorCode", "INITIAL_INVENTORY_LIMIT"))
    return rows


class StochasticMarketMakingTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "market_making_stochastic", "entry": "market_making_stochastic", "cases": cases()})), 4)

    def test_seeded_determinism(self):
        a, b = market_making_stochastic(base()), market_making_stochastic(base())
        self.assertEqual(a["strategies"], b["strategies"])
        c = base(); c["seed"] = 43
        self.assertNotEqual(market_making_stochastic(c)["strategies"][0]["pnl"], a["strategies"][0]["pnl"])

    def test_common_random_numbers_give_zero_difference_for_identical_strategies(self):
        c = base(); c["strategies"] = [{"id": "x", "type": "avellaneda_stoikov"}, {"id": "y", "type": "avellaneda_stoikov"}]
        d = market_making_stochastic(c)["pairedDifferences"][0]["pnlDifference"]
        self.assertEqual((d["mean"], d["standardDeviation"]), (0.0, 0.0))

    def test_inventory_limit_and_conservation(self):
        c = base(); c["inventoryLimit"] = 1
        for s in market_making_stochastic(c)["strategies"]:
            self.assertLessEqual(s["meanMaxAbsInventory"], 1)
            self.assertLessEqual(abs(s["terminalInventory"]["max"]), 1)
            self.assertLess(s["maxAbsCashConservationResidual"], 1e-9)

    def test_inventory_skew_reduces_terminal_inventory_dispersion(self):
        # A-S skews quotes against inventory; the symmetric baseline does not.
        r = market_making_stochastic(base())
        self.assertLess(r["strategies"][0]["terminalInventory"]["standardDeviation"], r["strategies"][1]["terminalInventory"]["standardDeviation"])

    def test_flat_mid_pnl_is_pure_spread_capture(self):
        for s in market_making_stochastic(flat())["strategies"]:
            self.assertAlmostEqual(s["pnl"]["mean"], s["spreadCapture"]["mean"], places=9)
            self.assertAlmostEqual(s["pnl"]["min"], s["spreadCapture"]["min"], places=9)

    def test_input_unchanged(self):
        c = base(); before = deepcopy(c)
        market_making_stochastic(c)
        self.assertEqual(c, before)


if __name__ == "__main__":
    unittest.main()
