"""Rules of the pairs trading replay and of its financing (#1236).

The replay tests give the scores directly, so that every trade follows from
the listed scores alone. Entry is at 2, exit at 0.5 and the stop at 4.
"""

import math
import unittest
from unittest import mock

from gefi_quant import pairs_trading as model
from gefi_quant.cash import NumericalError
from gefi_quant.pairs_financing import _finance_schedule, pairs_financing
from test_pairs_financing import config as financing_config
from test_pairs_financing import hand_inputs
from test_pairs_trading import config


def replay(scores, y=None, delay=1, cost=0.0):
    """Trades and results by bar for these scores, with a hedge ratio of 1."""
    n = len(scores)
    with (
        mock.patch.object(model, "rolling_fit", lambda *args: {"beta": 1.0}),
        mock.patch.object(model, "zscore", lambda y, x, t, fit: scores[t]),
    ):
        found = model.replay(y or [100.0] * n, [50.0] * n, 5, 0, n, 2, 0.5, 4, delay, cost)
    return found[0], found[1]


def summary(trades):
    return [(t["entryBar"], t["exitBar"], t["exitReason"], t["direction"]) for t in trades]


class ReplayRules(unittest.TestCase):
    def test_stop_and_return(self):
        # Bought at bar 1 and stopped at bar 2. The score of -3 at bar 2 gives no
        # new trade; after it settles at bar 3, the score at bar 4 does.
        trades, _ = replay([-2, -4, -3, -1, -2, 0, 0, 0])
        self.assertEqual(summary(trades), [(1, 2, "stop", "long_spread"), (5, 6, "exit", "long_spread")])

    def test_no_entry_beyond_the_stop(self):
        for score in (4, -4):
            self.assertEqual(replay([score, 0, 0, 0])[0], [])

    def test_one_order_at_a_time(self):
        # The order of bar 0 fills at bar 2, so the opposite score of bar 1 is ignored.
        trades, _ = replay([2, -2, 1, 1, 1, 1], delay=2)
        self.assertEqual(summary(trades), [(2, 5, "forced_end_of_evaluation", "short_spread")])

    def test_forced_close_costs_something(self):
        # Bought for 100 + 50 and sold for 110 + 50, at a cost of 1%.
        trades, by_bar = replay([-2, 1, 1, 1], y=[100.0, 100.0, 104.0, 110.0], cost=0.01)
        self.assertAlmostEqual(trades[0]["netPnl"], 10 - 1.5 - 1.6, places=12)
        for found, expected in zip(by_bar, (0, -1.5, 4, 6 - 1.6)):
            self.assertAlmostEqual(found, expected, places=12)


class FitRules(unittest.TestCase):
    def test_spread_of_the_residuals(self):
        # The noise of 1 is unrelated to x, so the squares add to 8 with 8 - 2 degrees of freedom.
        x = [10.0, 12.0] * 4 + [10.0]
        y = [20.0 + e for e in (1, 1, -1, -1) * 2] + [20.0]
        fit = model.rolling_fit(y, x, 8, 8)
        self.assertAlmostEqual(fit["beta"], 0, places=12)
        self.assertAlmostEqual(fit["residualStd"], math.sqrt(8 / 6), places=12)

    def test_a_perfect_fit_has_no_score(self):
        x = [10.0, 12.0] * 4
        self.assertIsNone(model.rolling_fit([2 * v for v in x], x, 8, 8))

    def test_three_steps_give_a_statistic(self):
        # 1, 0, 1, 0: the slope is -1 with errors 0, 1, 0, so -1 / sqrt((1 / 2) / 2) = -2.
        self.assertAlmostEqual(model.dickey_fuller([1, 0, 1, 0]), -2, places=12)
        self.assertIsNone(model.dickey_fuller([1, 0, 1]))


class RequestLimits(unittest.TestCase):
    def refused(self, code, run, c):
        with self.assertRaises(NumericalError) as caught:
            run(c)
        self.assertEqual(caught.exception.code, code)

    def test_signal(self):
        control = config()["controlPairs"][0]
        short = {**control, "y": control["y"][:-1]}
        for change, code in (
            ({"thresholds": {"entryZ": "2", "exitZ": "0.5", "stopZ": "2"}}, "THRESHOLD_ORDER"),
            ({"evaluation": {"start": 60, "end": 62}}, "EVALUATION_TOO_SHORT"),
            ({"controlPairs": [control] * 101}, "CONTROL_COUNT"),
            ({"controlPairs": [short]}, "SERIES_DIMENSION"),
        ):
            with self.subTest(code=code):
                self.refused(code, model.pairs_trading, {**config(), **change})

    def test_shortest_history_and_period(self):
        c = {**config(), "lookbackBars": 60, "evaluation": {"start": 60, "end": 63}}
        self.assertEqual(model.pairs_trading(c)["heldOut"]["bars"], 3)

    def test_share_of_controls_rejected(self):
        # One control is the related pair itself, the other compares a walk with a second walk.
        c = config()
        c["controlPairs"] = [{"id": "related", "y": c["y"][:60], "x": c["x"][:60]}, c["controlPairs"][0]]
        found = model.pairs_trading(c)["falseDiscovery"]
        self.assertEqual([p["rejectsUnitRoot"] for p in found["controls"]], [True, False])
        self.assertEqual(found["controlRejectionRate"], 0.5)

    def test_financing(self):
        self.refused("PRICE_CONVENTION", pairs_financing, {**financing_config(), "priceConvention": "raw"})
        c = financing_config()
        c["terms"]["y"]["borrowAvailable"].pop()
        self.refused("BORROW_AVAILABILITY", pairs_financing, c)


class FinancingRules(unittest.TestCase):
    def test_rates_and_turnover_by_bar(self):
        # Long one y at 10, 12, 11 and short two x at 4, 5, 6 over the three bars.
        c = hand_inputs()
        c["terms"]["x"]["borrowPerBar"] = [0.0, 0.01, 0.02, 0.03, 0.0]
        c["terms"]["y"]["fundingPerBar"] = [0.0, 0.01, 0.02, 0.03, 0.0]
        trades, rows = _finance_schedule(**c)
        self.assertAlmostEqual(trades[0]["borrowCost"], 0.08 + 0.20 + 0.36, places=12)
        self.assertAlmostEqual(trades[0]["fundingCost"], 0.10 + 0.24 + 0.33, places=12)
        self.assertEqual([row["turnover"] for row in rows], [0, 18, 0, 0, 23])

    def test_slippage_and_refused_trades(self):
        c = financing_config()
        trade = pairs_financing(c)["trades"][0]
        # Two basis points of the money traded.
        self.assertAlmostEqual(trade["entrySlippage"], trade["entryGrossNotional"] * 0.0002, places=12)
        found = pairs_financing(c)["summary"]
        self.assertEqual((found["scheduledTrades"], found["acceptedTrades"], found["refusedTrades"]), (1, 1, 0))
        found = pairs_financing({**c, "maxEntryGrossNotional": "1"})["summary"]
        self.assertEqual((found["scheduledTrades"], found["acceptedTrades"], found["refusedTrades"]), (1, 0, 1))


if __name__ == "__main__":
    unittest.main()
