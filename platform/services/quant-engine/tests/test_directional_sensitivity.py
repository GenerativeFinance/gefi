import copy
from datetime import date, timedelta
from fractions import Fraction
import json
import math
from pathlib import Path
import random
import unittest

from gefi_quant.breakout import breakout_sensitivity
from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion import cross_sectional_reversion, reversion_cost_sensitivity
from gefi_quant.trend_following import trend_cost_sensitivity, trend_following
from record_model_evidence import assert_subset


def load(name):
    return json.loads(Path(__file__).with_name(name).read_text())["cases"]


TREND = load("trend-cost-sensitivity-fixtures.json")
REVERSION = load("reversion-cost-sensitivity-fixtures.json")
BREAKOUT = load("breakout-sensitivity-fixtures.json")


def trending_bars(n, seed, drift=0.004):
    rng, p, out = random.Random(seed), 100.0, []
    for i in range(n):
        p *= 1 + drift + rng.gauss(0, 0.006)
        out.append({"date": (date(2026, 1, 1) + timedelta(days=i)).isoformat(), "contractId": "X",
                    "close": f"{p:.4f}", "rollFromClose": None})
    return out


class TrendSensitivityTests(unittest.TestCase):
    def test_hand_break_even(self):
        assert_subset(TREND[0]["expected"], trend_cost_sensitivity(TREND[0]["input"]), 0)

    def test_break_even_brackets_the_sign_change_and_grid_is_monotone(self):
        c = copy.deepcopy(TREND[0]["input"])
        c.update(bars=trending_bars(250, 51), walkForward=None, costGridBps=[0, 5, 20, 80, 320],
                 parameters={"rule": "moving_average_crossover", "fastBars": 5, "slowBars": 30})
        r = trend_cost_sensitivity(c)
        nets = [Fraction(cell["netReturn"]) for cell in r["costGrid"]]
        self.assertEqual(nets, sorted(nets, reverse=True))
        be = r["breakEvenCost"]
        self.assertEqual(be["status"], "computed")
        base = {k: v for k, v in c.items() if k != "costGridBps"}
        below = trend_following({**base, "costBpsPerUnitTurnover": math.floor(be["breakEvenBps"])})
        above = trend_following({**base, "costBpsPerUnitTurnover": math.ceil(be["breakEvenBps"]) + 1})
        self.assertGreater(Fraction(below["strategy"]["netReturn"]), 0)
        self.assertLess(Fraction(above["strategy"]["netReturn"]), 0)

    def test_overlapping_folds_are_not_compounded_and_grids_validated(self):
        c = copy.deepcopy(TREND[0]["input"])
        c["walkForward"]["folds"][1]["testStart"] = "2027-03-03"
        c["walkForward"]["folds"][1]["trainEnd"] = "2027-03-02"
        summary = trend_cost_sensitivity(c)["walkForwardSummary"]
        self.assertEqual(summary["compounding"], "not_compounded_overlapping_or_unordered")
        self.assertIsNone(summary["compoundedTestNetReturn"])
        for grid in ([10, 0], [], [0, 0], [20000]):
            bad = copy.deepcopy(TREND[0]["input"])
            bad["costGridBps"] = grid
            with self.assertRaises(NumericalError):
                trend_cost_sensitivity(bad)
        bad = copy.deepcopy(TREND[0]["input"])
        bad["requestedAssurance"] = "proof_required"
        self.assertEqual(trend_cost_sensitivity(bad)["code"], "UNSUPPORTED_CAPABILITY")


class ReversionSensitivityTests(unittest.TestCase):
    def test_hand_grid_and_break_even(self):
        assert_subset(REVERSION[0]["expected"], reversion_cost_sensitivity(REVERSION[0]["input"]), 0)

    def test_break_even_brackets_and_borrow_fee_is_monotone(self):
        c = copy.deepcopy(REVERSION[0]["input"])
        r = reversion_cost_sensitivity(c)
        be = r["breakEvenTradingCost"]["breakEvenBps"]
        base = {k: v for k, v in c.items() if k not in ("costGridBps", "borrowFeeGridBps")}
        below = cross_sectional_reversion({**base, "costBpsPerUnitTurnover": math.floor(be)})
        above = cross_sectional_reversion({**base, "costBpsPerUnitTurnover": math.ceil(be) + 1})
        self.assertGreater(Fraction(below["strategy"]["netReturn"]), 0)
        self.assertLess(Fraction(above["strategy"]["netReturn"]), 0)
        for cost in (0, 10):
            nets = [Fraction(cell["netReturn"]) for cell in r["grid"] if cell["costBpsPerUnitTurnover"] == cost]
            self.assertEqual(nets, sorted(nets, reverse=True))
        bad = copy.deepcopy(c)
        bad["borrowFeeGridBps"] = list(range(0, 41))
        bad["costGridBps"] = [0, 1, 2]
        with self.assertRaises(NumericalError):
            reversion_cost_sensitivity(bad)


class BreakoutSensitivityTests(unittest.TestCase):
    def test_hand_grid_baseline_and_break_even(self):
        assert_subset(BREAKOUT[0]["expected"], breakout_sensitivity(BREAKOUT[0]["input"]), 0)

    def test_every_cell_retained_and_cost_is_linear(self):
        c = copy.deepcopy(BREAKOUT[0]["input"])
        c.update(confirmationBarsGrid=[1, 2, 3], outcomeHorizonBarsGrid=[2, 4], costBpsRoundTripGrid=[0, 25, 100])
        r = breakout_sensitivity(c)
        defined = [(k, h) for h in (2, 4) for k in (1, 2, 3) if h >= k]
        self.assertEqual(len(r["cells"]), len(defined) * 3)
        self.assertEqual({(x["confirmationBars"], x["outcomeHorizonBars"]) for x in r["breakEven"]}, set(defined))
        by = {}
        for cell in r["cells"]:
            by.setdefault((cell["confirmationBars"], cell["outcomeHorizonBars"]), []).append(cell)
        for rows in by.values():
            means = [row["meanCostAdjustedReturn"] for row in rows]
            if means[0] is None:
                self.assertTrue(all(m is None for m in means))
                continue
            for row in rows:
                self.assertEqual(Fraction(means[0]) - Fraction(row["meanCostAdjustedReturn"]),
                                 Fraction(row["costBpsRoundTrip"], 10_000))

    def test_as_of_truncation_and_invalid_grids(self):
        c = copy.deepcopy(BREAKOUT[0]["input"])
        c["asOfIndex"] = 5
        r = breakout_sensitivity(c)
        self.assertEqual(r["asOf"], c["bars"][5]["date"])
        self.assertTrue(all(cell["outcomesObserved"] <= 1 for cell in r["cells"]))
        for mutate in (lambda x: x.update(confirmationBarsGrid=[2, 1]),
                       lambda x: x.update(outcomeHorizonBarsGrid=[]),
                       lambda x: x.update(costBpsRoundTripGrid=[5, 5])):
            bad = copy.deepcopy(BREAKOUT[0]["input"])
            mutate(bad)
            with self.assertRaises(NumericalError):
                breakout_sensitivity(bad)


if __name__ == "__main__":
    unittest.main()
