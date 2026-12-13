"""GF-M52 target weighting after a constituent exit (model-local; Refs #164).

The producer's declared exit policy: a held name that delists earns its delisting return on that date, then its
weight moves to cash. The remaining names keep their trade-date target weights (no renormalisation), so net exposure
moves by minus the exiting weight until the next rebalance, which trades from the reduced book. The main suite only
checks that net exposure becomes non-zero; this file pins each step against an independent recomputation.
"""
from fractions import Fraction as F
import unittest

from gefi_quant.cross_sectional_reversion import cross_sectional_reversion
from test_cross_sectional_reversion import config, synthetic

TOL = F(1, 10**11)  # outputs are 12-decimal strings


def run(panel):
    return cross_sectional_reversion(config(panel, lookbackDates=2, holdingDates=5))


def weights(rebalance):
    return {k: F(v) for k, v in rebalance["weights"].items()}


class CrossSectionalReversionExit(unittest.TestCase):
    def setUp(self):
        self.panel = synthetic(12, 4, groups=1, per_group=4)
        base = run(self.panel)
        self.first = weights(base["rebalances"][0])
        self.victim = sorted(self.first)[0]
        self.dates = [p["date"] for p in self.panel]
        self.trade = self.dates.index(base["rebalances"][0]["tradeDate"])
        self.exit = self.trade + 2
        for t, snap in enumerate(self.panel):
            if t == self.exit:
                next(a for a in snap["assets"] if a["id"] == self.victim).update(status="delisted", returnSincePrior="-0.300000")
            if t > self.exit:
                snap["assets"] = [a for a in snap["assets"] if a["id"] != self.victim]
        self.result = run(self.panel)
        self.dated = {d["date"]: d for d in self.result["dated"]}

    def close(self, value, expected):
        self.assertLessEqual(abs(F(value) - expected), TOL, (value, expected))

    def test_formation_before_the_exit_is_unchanged(self):
        # A later delisting cannot change an earlier target.
        self.assertEqual(weights(self.result["rebalances"][0]), self.first)
        self.assertEqual(sum(self.first.values()), 0)
        self.assertGreater(self.first[self.victim], 0)

    def test_the_exiting_name_earns_its_delisting_return_then_leaves(self):
        row = self.dated[self.dates[self.exit]]
        self.assertEqual(row["delisted"], [self.victim])
        returns = {a["id"]: F(a["returnSincePrior"]) for a in self.panel[self.exit]["assets"]}
        self.assertEqual(returns[self.victim], F(-3, 10))
        self.close(row["grossReturn"], sum(w * returns[a] for a, w in self.first.items()))

    def test_remaining_weights_are_not_renormalised_until_the_next_rebalance(self):
        second_trade = self.dates.index(self.result["rebalances"][1]["tradeDate"])
        for t in range(self.exit, second_trade + 1):
            row = self.dated[self.dates[t]]
            self.close(row["netExposure"], -self.first[self.victim])
            self.assertEqual(F(row["turnover"]), 0)
            if t > self.exit:
                returns = {a["id"]: F(a["returnSincePrior"]) for a in self.panel[t]["assets"]}
                self.assertNotIn(self.victim, returns)
                self.close(row["grossReturn"], sum(w * returns[a] for a, w in self.first.items() if a != self.victim))

    def test_the_next_rebalance_trades_from_the_reduced_book(self):
        second = weights(self.result["rebalances"][1])
        self.assertNotIn(self.victim, second)
        held = {a: w for a, w in self.first.items() if a != self.victim}
        expected = sum(abs(second.get(a, 0) - held.get(a, 0)) for a in second.keys() | held.keys())
        row = self.dated[self.dates[self.dates.index(self.result["rebalances"][1]["tradeDate"]) + 1]]
        self.close(row["turnover"], expected)
        self.close(row["netExposure"], sum(second.values()))


if __name__ == "__main__":
    unittest.main()
