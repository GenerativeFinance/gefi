"""GF-M51 lag, transaction-cost and drawdown invariants against an independent restatement (Refs #163).

The main suite checks lag 2 against lag 1 on one rule, cost = turnover x rate in total, and never checks a drawdown
value. This file restates the declared accounting independently from the bar closes and the producer's own signal
column, for every lag 1..6 and both bounds, every rule, both exposure policies and both breakout hold policies:

* exposure over (t, t+1] is the held signal closed at bar t - lag + 1, and flat before;
* each interval's net return is w_t * r_{t+1} - |w_t - w_{t-1}| * cost, with the first entry charged from flat;
* the research equity column compounds exactly those net returns, and maxDrawdown is the largest peak-to-trough
  fall of that column measured from the initial unit of capital;
* buy-and-hold pays exactly one unit of entry turnover.

Test code only; `gefi_quant.trend_following` and `gefi_quant.directional_common` are unchanged.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.trend_following import trend_following

BASE = json.loads(Path(__file__).with_name("trend-following-fixtures.json").read_text())["cases"][0]["input"]
TOL = F(1, 10**11)  # outputs are 12-place decimal strings
RULES = ({"rule": "moving_average_crossover", "fastBars": 3, "slowBars": 9},
         {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 5},
         {"rule": "channel_breakout", "fastBars": 1, "slowBars": 6})


def text(value):
    value = F(value)
    assert 10_000 % value.denominator == 0, value  # closes are exact to four places
    whole, part = divmod(value * 10_000, 10_000)
    return f"{whole}.{int(part):04d}"


def series(closes, start=date(2026, 1, 5)):
    return [{"date": (start + timedelta(days=i)).isoformat(), "contractId": "X", "close": text(c), "rollFromClose": None}
            for i, c in enumerate(closes)]


def walk(n, seed):
    rng, p, out = random.Random(seed), F(100), []
    for _ in range(n):
        p *= 1 + F(rng.randint(-300, 310), 10_000)
        out.append(F(round(p * 10_000), 10_000))
    return out


def config(closes, **kw):
    c = copy.deepcopy(BASE)
    c.update(bars=series(closes), regimes=[], sensitivityGrid=[], walkForward=None, **kw)
    return c


def held_signals(signals, rule, long_only, hold):
    """Independent restatement of the declared position state from the producer's signal column."""
    out, state = [], 0
    for s in signals:
        if rule == "channel_breakout" and hold and s not in (None, 0):
            state = s
        v = state if rule == "channel_breakout" and hold else (0 if s is None else s)
        out.append(max(v, 0) if long_only else v)
    return out


def replay(closes, weights, cost):
    """Per-interval net returns and the compounded curve, from closes only."""
    closes = [F(c) for c in closes]
    nets, curve, prev = [], [F(1)], F(0)
    for t in range(len(closes) - 1):
        r = closes[t + 1] / closes[t] - 1
        nets.append(weights[t] * r - abs(weights[t] - prev) * cost)
        prev = weights[t]
        curve.append(curve[-1] * (1 + nets[-1]))
    return nets, curve


def drawdown(curve):
    peak, worst = curve[0], F(0)
    for v in curve:
        peak = max(peak, v)
        worst = max(worst, 1 - v / peak)
    return worst


class TrendLagCostDrawdown(unittest.TestCase):
    def close(self, value, expected, msg=None):
        self.assertLessEqual(abs(F(value) - expected), TOL, msg or (value, expected))

    def test_every_declared_lag_uses_only_the_signal_closed_lag_minus_one_bars_earlier(self):
        closes = walk(90, 163)
        checked = 0
        for params in RULES:
            for policy in ("long_short_unit", "long_only_unit"):
                for hold in ("hold_until_opposite", "signal_bar_only"):
                    for lag in (1, 2, 3, 4, 6, 20):
                        out = trend_following(config(closes, parameters=params, executionLagBars=lag, exposurePolicy=policy,
                                                     breakoutHoldPolicy=hold))
                        signals = [b["signal"] for b in out["bars"]]
                        held = held_signals(signals, params["rule"], policy == "long_only_unit", hold == "hold_until_opposite")
                        expected = [F(held[t - lag + 1]) if t - lag + 1 >= 0 else F(0) for t in range(len(closes))]
                        got = [F(b["exposureOverNextInterval"]) for b in out["bars"]]
                        self.assertEqual(got, expected, (params["rule"], policy, hold, lag))
                        # No exposure can exist before the first closed signal plus lag - 1 bars.
                        first = next(t for t, s in enumerate(signals) if s is not None)
                        self.assertTrue(all(w == 0 for w in got[:first + lag - 1]), (params["rule"], lag))
                        checked += 1
        self.assertEqual(checked, 3 * 2 * 2 * 6)
        for lag in (0, 21, "1", 1.0, True):
            with self.subTest(lag=lag), self.assertRaises(NumericalError):
                trend_following(config(closes, parameters=RULES[1], executionLagBars=lag))

    def test_a_longer_lag_is_the_same_path_delayed_never_an_earlier_one(self):
        closes = walk(120, 5)
        one = trend_following(config(closes, parameters=RULES[0], executionLagBars=1))["bars"]
        for lag in (2, 5):
            later = trend_following(config(closes, parameters=RULES[0], executionLagBars=lag))["bars"]
            self.assertEqual([b["signal"] for b in later], [b["signal"] for b in one])
            self.assertEqual([b["exposureOverNextInterval"] for b in later[lag - 1:]],
                             [b["exposureOverNextInterval"] for b in one[:len(one) - lag + 1]])

    def test_costs_are_charged_per_unit_change_including_the_first_entry(self):
        closes = walk(150, 31)
        for params in RULES:
            gross = None
            previous_net = None
            for bps in (0, 5, 25, 100):
                out = trend_following(config(closes, parameters=params, costBpsPerUnitTurnover=bps))
                weights = [F(b["exposureOverNextInterval"]) for b in out["bars"]]
                nets, curve = replay(closes, weights, F(bps, 10_000))
                for t, b in enumerate(out["bars"]):
                    self.close(b["researchEquity"], curve[t], (params["rule"], bps, t))
                self.close(out["strategy"]["netReturn"], curve[-1] - 1)
                turnover = sum(abs(a - b) for a, b in zip(weights, [F(0)] + weights[:-2]))  # last bar holds nothing
                self.close(out["strategy"]["turnover"], turnover)
                self.close(out["costTotal"], turnover * F(bps, 10_000))
                # Gross is unchanged by cost; net is non-increasing in cost.
                if gross is None:
                    gross = out["strategy"]["grossReturn"]
                    self.assertEqual(out["strategy"]["grossReturn"], out["strategy"]["netReturn"])
                self.assertEqual(out["strategy"]["grossReturn"], gross)
                if previous_net is not None:
                    self.assertLessEqual(F(out["strategy"]["netReturn"]), previous_net)
                previous_net = F(out["strategy"]["netReturn"])
                # Buy-and-hold enters once from flat and never trades again.
                self.close(out["baseline"]["turnover"], F(1))
                hold_nets, hold_curve = replay(closes, [F(1)] * len(closes), F(bps, 10_000))
                self.close(out["baseline"]["netReturn"], hold_curve[-1] - 1)

    def test_drawdown_hand_cases(self):
        # Buy-and-hold research equity 1.2, .9, 1.08, .72, 1.5: the worst fall is .72 / 1.2 = 40%.
        out = trend_following(config([100, 120, 90, 108, 72, 150], parameters=RULES[1], costBpsPerUnitTurnover=0))
        self.assertEqual(out["baseline"]["maxDrawdown"], "0.400000000000")
        # A 100 bps entry cost scales the whole path after entry, so the ratio (and the drawdown) is unchanged.
        out = trend_following(config([100, 120, 90, 108, 72, 150], parameters=RULES[1], costBpsPerUnitTurnover=100))
        self.assertEqual(out["baseline"]["maxDrawdown"], "0.400000000000")
        self.assertEqual(out["baseline"]["netReturn"], "0.487500000000")  # 1.19 x .75 x 1.2 x 2/3 x 150/72 - 1
        # The initial unit of capital is the first peak: a series that only falls draws down from 1.
        out = trend_following(config([100, 80, 90, 85], parameters=RULES[1], costBpsPerUnitTurnover=0))
        self.assertEqual(out["baseline"]["maxDrawdown"], "0.200000000000")
        # A strategy that is flat throughout warm-up never draws down.
        out = trend_following(config([100, 80, 90, 85], parameters={"rule": "time_series_momentum", "fastBars": 1,
                                                                    "slowBars": 10}))
        self.assertEqual(out["strategy"]["maxDrawdown"], "0.000000000000")
        self.assertEqual(out["strategy"]["turnover"], "0.000000000000")

    def test_drawdown_equals_the_largest_fall_of_the_reported_equity_column(self):
        for seed in (1, 2, 3):
            closes = walk(200, seed)
            for params in RULES:
                out = trend_following(config(closes, parameters=params, costBpsPerUnitTurnover=10))
                weights = [F(b["exposureOverNextInterval"]) for b in out["bars"]]
                _, curve = replay(closes, weights, F(10, 10_000))
                self.close(out["strategy"]["maxDrawdown"], drawdown(curve), (seed, params["rule"]))
                _, hold = replay(closes, [F(1)] * len(closes), F(10, 10_000))
                self.close(out["baseline"]["maxDrawdown"], drawdown(hold), (seed, "buy_and_hold"))


if __name__ == "__main__":
    unittest.main()
