import copy
from datetime import date, timedelta
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.directional_common import account
from gefi_quant.trend_following import trend_following
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("trend-following-fixtures.json").read_text())["cases"]


def series(closes, start=date(2026, 1, 5)):
    return [{"date": (start + timedelta(days=i)).isoformat(), "contractId": "X", "close": c, "rollFromClose": None}
            for i, c in enumerate(closes)]


def config(bars, **kw):
    c = copy.deepcopy(CASES[0]["input"])
    c.update(bars=bars, regimes=[], **kw)
    return c


def walk(n, seed):
    rng, p, out = random.Random(seed), Fraction(100), []
    for _ in range(n):
        p *= 1 + Fraction(rng.randint(-200, 210), 10_000)
        out.append(f"{float(p):.4f}")
    return out


class TrendFollowingTests(unittest.TestCase):
    def test_hand_momentum_roll_and_costs(self):
        assert_subset(CASES[0]["expected"], trend_following(CASES[0]["input"]), 0)

    def test_future_bar_perturbation_cannot_change_past_exposure(self):
        closes = walk(160, 51)
        for rule in ({"rule": "moving_average_crossover", "fastBars": 5, "slowBars": 20},
                     {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 10},
                     {"rule": "channel_breakout", "fastBars": 1, "slowBars": 15}):
            base = trend_following(config(series(closes), parameters=rule))["bars"]
            for cut in (40, 90, 150):
                changed = closes[:cut + 1] + [f"{float(x) * 3:.4f}" for x in closes[cut + 1:]]
                other = trend_following(config(series(changed), parameters=rule))["bars"]
                self.assertEqual(base[:cut + 1], other[:cut + 1], (rule["rule"], cut))

    def test_shifted_timestamps_shift_positions_and_leakage_is_detectable(self):
        closes = walk(80, 7)
        rule = {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 3}
        base = trend_following(config(series(closes), parameters=rule))["bars"]
        shifted = trend_following(config(series([closes[0]] + closes, date(2026, 1, 4)), parameters=rule))["bars"]
        self.assertEqual([b["signal"] for b in base[3:]], [b["signal"] for b in shifted[4:]])
        lagged = trend_following(config(series(closes), parameters=rule, executionLagBars=2))["bars"]
        self.assertEqual([b["exposureOverNextInterval"] for b in base[:-1]],
                         [b["exposureOverNextInterval"] for b in lagged[1:]])
        # On a strictly alternating series a lagged momentum rule must lose; a leaked rule that
        # uses the next return wins every interval. Equal outcomes would reveal look-ahead.
        alternating = ["100", "110"] * 20
        honest = trend_following(config(series(alternating), parameters={"rule": "time_series_momentum", "fastBars": 1, "slowBars": 1},
                                        costBpsPerUnitTurnover=0))
        self.assertLess(Fraction(honest["strategy"]["grossReturn"]), 0)
        rets = [None] + [Fraction(alternating[i]) / Fraction(alternating[i - 1]) - 1 for i in range(1, 40)]
        leaked = [Fraction(0)] + [Fraction(1 if rets[t + 1] > 0 else -1) for t in range(1, 39)] + [Fraction(0)]
        self.assertGreater(account(leaked, rets, Fraction(0), 0)["grossReturn"], 0)

    def test_contract_roll_continuity(self):
        c = copy.deepcopy(CASES[0]["input"])
        scaled = copy.deepcopy(c)
        for b in scaled["bars"][3:]:
            b["close"] = str(Fraction(b["close"]) * 3)
        self.assertEqual(trend_following(c)["strategy"], trend_following(scaled)["strategy"])
        for mutate in (lambda x: x["bars"][3].update(rollFromClose=None),
                       lambda x: x["bars"][2].update(rollFromClose="99"),
                       lambda x: x.update(priceAdjustmentPolicy="raw_unadjusted"),
                       lambda x: x["bars"][2].update(date="2027-01-05")):
            bad = copy.deepcopy(c)
            mutate(bad)
            with self.assertRaises(NumericalError):
                trend_following(bad)

    def test_cost_equals_turnover_times_rate_and_baseline_reported(self):
        r = trend_following(config(series(walk(200, 3)), parameters={"rule": "moving_average_crossover", "fastBars": 3, "slowBars": 12},
                                   costBpsPerUnitTurnover=25))
        self.assertEqual(Fraction(r["costTotal"]), Fraction(r["strategy"]["turnover"]) * Fraction(25, 10_000))
        self.assertEqual(r["baseline"]["id"], "buy_and_hold_unit")
        self.assertEqual(r["output"], "research_simulation_no_orders")

    def test_walk_forward_selects_on_train_only_and_keeps_losing_folds(self):
        closes = walk(120, 11)
        bars = series(closes)
        wf = {"selectionCriterion": "train_net_return_then_grid_order",
              "candidates": [{"rule": "time_series_momentum", "fastBars": 1, "slowBars": k} for k in (2, 5, 10)],
              "folds": [{"id": "f1", "trainStart": bars[0]["date"], "trainEnd": bars[59]["date"],
                         "testStart": bars[60]["date"], "testEnd": bars[89]["date"]},
                        {"id": "f2", "trainStart": bars[30]["date"], "trainEnd": bars[89]["date"],
                         "testStart": bars[90]["date"], "testEnd": bars[119]["date"]}]}
        first = trend_following(config(bars, walkForward=wf))["walkForward"]
        self.assertEqual(first["foldsRetainedIncludingLosses"], 2)
        changed = closes[:61] + [f"{float(x) * (0.9 if i % 2 else 1.1):.4f}" for i, x in enumerate(closes[61:])]
        second = trend_following(config(series(changed), walkForward=wf))["walkForward"]
        self.assertEqual(first["folds"][0]["selected"], second["folds"][0]["selected"])
        self.assertEqual(first["folds"][0]["trainNetReturn"], second["folds"][0]["trainNetReturn"])
        overlap = copy.deepcopy(wf)
        overlap["folds"][0]["testStart"] = bars[59]["date"]
        with self.assertRaises(NumericalError):
            trend_following(config(bars, walkForward=overlap))

    def test_policy_and_assurance_boundaries(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(trend_following(c)["code"], "UNSUPPORTED_CAPABILITY")
        for mutate in (lambda x: x["parameters"].update(rule="neural_forecast"),
                       lambda x: x.update(executionLagBars=0),
                       lambda x: x.update(parameters={"rule": "moving_average_crossover", "fastBars": 5, "slowBars": 5})):
            bad = copy.deepcopy(CASES[0]["input"])
            mutate(bad)
            with self.assertRaises(NumericalError):
                trend_following(bad)


if __name__ == "__main__":
    unittest.main()
