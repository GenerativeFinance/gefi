"""GF-M53 breakouts and GF-M54 reversals: limits, ties and rates (#1236)."""

import copy
import unittest
from datetime import date, timedelta

from gefi_quant.breakout import breakout_sensitivity, breakout_signals
from gefi_quant.cash import NumericalError
from gefi_quant.reversal_detector import features_at, purge, reversal_detector, turning_points
from test_breakout import CASES
from test_reversal_detector import config as reversal_config

FLAT = (11, 9, 10)


def bars(*rows, volume="100"):
    day = date(2026, 1, 1)
    return [dict(date=(day + timedelta(days=i)).isoformat(), high=str(r[0]), low=str(r[1]), close=str(r[2]),
                 volume=str(r[3]) if len(r) > 3 else volume) for i, r in enumerate(rows)]


def breakout(*rows, **changes):
    return {**copy.deepcopy(CASES[0]["input"]), "bars": bars(*rows), "lookbackBars": 2, "confirmationBars": 2,
            "outcomeHorizonBars": 2, "minimumVolumeRatio": None, "volatilityRegimeUpperBounds": [],
            "asOfIndex": None, "costBpsRoundTrip": 0, **changes}


class Refusals(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        self.assertEqual(caught.exception.code, code)


class BreakoutLimits(Refusals):
    # Breakouts at bar 2 (level 11, holds at 12 and 12.5), bar 5 (level 13, fails at 13) and bar 7 (still open).
    THREE = (FLAT, FLAT, (13, 10, 13), (13, 12, 12), (13, 12, 12.5), (14, 13, 14), (14, 13, 13), (15, 13, 15))

    def grid(self, *rows, **changes):
        grids = {"confirmationBarsGrid": [1], "outcomeHorizonBarsGrid": [2], "costBpsRoundTripGrid": [0]}
        return {**breakout(*rows), **grids, **changes}

    def test_requests(self):
        self.refused("PRICE_ADJUSTMENT_POLICY", breakout_signals, breakout(FLAT, FLAT, FLAT, priceAdjustmentPolicy="other"))
        self.refused("BAR_LIMIT", breakout_signals, breakout(*[FLAT] * 5001))
        self.refused("NEGATIVE_VOLUME", breakout_signals, breakout(FLAT, FLAT, (11, 9, 10, -1)))
        for bounds in (["0"], [f"0.{i}" for i in range(1, 10)]):
            c = breakout(FLAT, FLAT, FLAT, volatilityRegimeUpperBounds=bounds)
            self.refused("VOLATILITY_REGIME_BOUNDS", breakout_signals, c)

    def test_a_close_at_the_lower_level(self):
        self.assertEqual(breakout_signals(breakout(FLAT, FLAT, (10, 9, 9)))["events"], [])
        found = breakout_signals(breakout(FLAT, FLAT, (10, 8, 8.9)))["events"]
        self.assertEqual([e["direction"] for e in found], ["down"])

    def test_states_and_rates(self):
        found = breakout_signals(breakout(*self.THREE))
        self.assertEqual([e["signalState"] for e in found["events"]], ["confirmed", "failed", "pending"])
        rates = found["metrics"]["all"]
        # One of the two settled breakouts was confirmed, two bars after it began.
        self.assertEqual([float(rates[k]) for k in ("precision", "falseBreakoutRate", "meanConfirmationDelayBars")], [0.5, 0.5, 2])
        self.assertIsNone(found["metrics"]["volumeQualified"])

    def test_a_volume_at_the_minimum(self):
        c = breakout(FLAT, FLAT, (13, 10, 13, 120), minimumVolumeRatio="1.2")
        self.assertIs(breakout_signals(c)["events"][0]["volumeQualified"], True)

    def test_a_variation_at_the_bound(self):
        # Returns of 10%, 0 and -10% have a standard deviation of exactly 10%.
        c = breakout((10, 10, 10), (11, 10.5, 11), (11, 10.5, 11), (11, 9.9, 9.9), lookbackBars=3,
                     volatilityRegimeUpperBounds=["0.1"])
        self.assertEqual(breakout_signals(c)["events"][0]["volatilityRegimeIndex"], 0)

    def test_the_size_of_a_grid(self):
        twenty = list(range(1, 21))
        self.refused("GRID_ORDER", breakout_sensitivity, self.grid(FLAT, FLAT, FLAT, outcomeHorizonBarsGrid=list(range(1, 22))))
        c = self.grid(FLAT, FLAT, FLAT, confirmationBarsGrid=twenty, outcomeHorizonBarsGrid=twenty, costBpsRoundTripGrid=[0, 1])
        self.refused("GRID_LIMIT", breakout_sensitivity, c)

    def test_a_mean_of_zero_has_no_break_even_cost(self):
        found = breakout_sensitivity(self.grid(FLAT, FLAT, (13, 10, 13), (13, 12, 12), (13, 12, 13)))["breakEven"][0]
        self.assertEqual((float(found["meanDirectionalReturn"]), found["breakEvenCost"]["status"]),
                         (0, "no_positive_return_before_costs"))


class ReversalLimits(Refusals):
    """The zigzag turns every 6 bars: bottoms (100) at 36, 48 and 60, tops (106) at 42, 54 and 66."""

    def run_with(self, signals, start=36, end=60, **evaluation):
        c = reversal_config()
        c["signals"] = [{"direction": "top", "probability": "0.1"} for _ in c["signals"]]
        for bar, (direction, probability) in signals.items():
            c["signals"][bar] = {"direction": direction, "probability": probability}
        c["partitions"] = [{"id": "train", "role": "train", "start": 0, "end": 24},
                           {"id": "test", "role": "test", "start": start, "end": end}]
        c["evaluation"].update(evaluation)
        return reversal_detector(c)

    def test_equal_prices(self):
        def turns(*args):
            return [(t["bar"], t["direction"], t["confirmationBar"]) for t in turning_points(*args)]
        # A second low of 8 neither starts a new bottom nor ends the first; a rise of exactly 12.5% confirms it.
        self.assertEqual(turns([10, 9, 8, 8, 9], 0.125, 2, 4), [(2, "bottom", 4)])
        self.assertEqual(turns([1, 2, 16, 8], 0.5, 2, 4), [(2, "top", 3)])

    def test_features(self):
        # Over 10, 12, 15, 9 the last bar is one half: -40% now against +50% before.
        found = features_at([10, 12, 15, 9], 3, 3)
        expected = {"lookbackReturn": -0.1, "distanceFromHigh": -0.4, "distanceFromLow": 0, "momentumChange": -0.9}
        self.assertEqual({k: round(v, 12) for k, v in found.items()}, expected)

    def test_partitions_and_signals(self):
        train = {"id": "a", "role": "train", "start": 0, "end": 5}
        self.refused("PARTITION_ROLES", purge, [train, {**train, "id": "b", "start": 5, "end": 9}], 9, 1, 1, 0)
        self.refused("INPUT_FIELDS", purge, [train, {"id": "b", "role": "other", "start": 5, "end": 9}], 9, 1, 1, 0)
        self.refused("SIGNAL_DIRECTION", self.run_with, {36: ("up", "0.9")})

    def test_the_training_rate_stops_at_the_partition(self):
        # The top at 6 is confirmed at 10. Bars 4 to 9 have features.
        def rate(end):
            c = reversal_config()
            c["partitions"] = [{"id": "train", "role": "train", "start": 0, "end": end},
                               {"id": "test", "role": "test", "start": 36, "end": 60}]
            return reversal_detector(c)["trainingBaseRate"]
        self.assertEqual((rate(10), rate(11)), (0, 1 / 7))

    def test_bars_without_features_abstain(self):
        c = reversal_config()
        c["partitions"] = [{"id": "test", "role": "test", "start": 0, "end": 20},
                           {"id": "train", "role": "train", "start": 40, "end": 60}]
        found = reversal_detector(c)
        self.assertEqual((found["abstainedBars"], found["scoredBars"]), (4, 16))

    def test_a_signal_of_the_wrong_direction(self):
        found = self.run_with({36: ("top", "0.9")}, end=42)["evaluation"]
        self.assertAlmostEqual(found["brierScore"], (0.81 + 5 * 0.01) / 6, places=12)
        self.assertEqual((found["overall"]["precision"], found["overall"]["recall"]), (0, 0))
        # The bottom at 36 is found, but the top next to it is still wrong.
        found = self.run_with({36: ("bottom", "0.9"), 37: ("top", "0.9")}, end=42)["evaluation"]["overall"]
        self.assertEqual((found["precision"], found["recall"]), (0.5, 1))

    def test_the_highest_probability_and_the_threshold(self):
        found = self.run_with({36: ("bottom", "1")}, end=42, threshold="1")["evaluation"]
        self.assertEqual((found["overall"]["signals"], found["calibration"][-1]["count"]), (1, 1))

    def test_the_nearest_turn_is_matched(self):
        # Bar 43 is 7 bars after the bottom at 36 and 5 before that at 48; bar 42 is 6 from both.
        for bar, tolerance, lag in ((43, 7, -5), (42, 6, 6)):
            found = self.run_with({bar: ("bottom", "0.9")}, matchToleranceBars=tolerance)["evaluation"]["leadLag"]
            self.assertEqual((found["values"], found["early"], found["late"]), ([lag], int(lag < 0), int(lag > 0)))

    def test_trades(self):
        # Bought one bar after the bottom at 36, at 101, and sold 6 bars later at 105.
        trade = self.run_with({36: ("bottom", "0.9")}, signalDelayBars=1)["evaluation"]["trades"][0]
        self.assertAlmostEqual(trade["grossReturn"], 105 / 101 - 1, places=12)
        # The last bar is 71: a signal at 65 ends there and one at 66 does not.
        found = self.run_with({65: ("top", "0.9"), 66: ("top", "0.9")}, end=72)["evaluation"]["overall"]
        self.assertEqual((found["completeTrades"], found["incompleteTrades"]), (1, 1))


if __name__ == "__main__":
    unittest.main()
