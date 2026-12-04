import copy
from datetime import date, timedelta
from fractions import Fraction
import json
import math
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion import cross_sectional_reversion
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("cross-sectional-reversion-fixtures.json").read_text())["cases"]


def synthetic(n_dates, seed, groups=3, per_group=6, unborrowable=()):
    rng, panel = random.Random(seed), []
    ids = [(f"S{g}_{i}", f"G{g}") for g in range(groups) for i in range(per_group)]
    for t in range(n_dates):
        assets = [{"id": a, "group": g, "status": "active",
                   "returnSincePrior": None if t == 0 else f"{rng.uniform(-0.04, 0.04):.6f}",
                   "borrowable": a not in unborrowable, "factorLoadings": {"beta": f"{0.5 + (k % 5) / 4:.2f}"}}
                  for k, (a, g) in enumerate(ids)]
        panel.append({"date": (date(2026, 1, 1) + timedelta(days=t)).isoformat(), "assets": assets})
    return panel


def config(panel, **kw):
    c = copy.deepcopy(CASES[0]["input"])
    c.update(panel=panel, **kw)
    return c


def pair_panel(n, seed, phi):
    rng, x, panel = random.Random(seed), 0.0, []
    previous = None
    for t in range(n):
        x = phi * x + rng.gauss(0, 0.02) if phi is not None else x + rng.gauss(0, 0.02)
        prices = {"A": math.exp(x), "B": math.exp(-x)}
        assets = [{"id": a, "group": "G", "status": "active",
                   "returnSincePrior": None if previous is None else f"{prices[a] / previous[a] - 1:.10f}",
                   "borrowable": True, "factorLoadings": {}} for a in ("A", "B")]
        previous = prices
        panel.append({"date": (date(2025, 1, 1) + timedelta(days=t)).isoformat(), "assets": assets})
    return panel


class CrossSectionalReversionTests(unittest.TestCase):
    def test_hand_cases(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                assert_subset(case["expected"], cross_sectional_reversion(case["input"]), 0)

    def test_group_and_dollar_neutral_every_rebalance(self):
        r = cross_sectional_reversion(config(synthetic(60, 52, unborrowable={"S1_0", "S2_3"}), lookbackDates=5, holdingDates=3,
                                             costBpsPerUnitTurnover=5, borrowFeeBpsPerDate=1))
        self.assertGreater(len(r["rebalances"]), 10)
        for row in r["rebalances"]:
            self.assertTrue(all(Fraction(v) == 0 for v in row["groupNetExposure"].values()))
            self.assertEqual(Fraction(row["netExposure"]), 0)
            self.assertIn(Fraction(row["grossExposure"]), (0, 1))
            for asset in ("S1_0", "S2_3"):
                self.assertGreaterEqual(Fraction(row["weights"].get(asset, "0")), 0)

    def test_signal_to_trade_lag_and_no_post_formation_information(self):
        panel = synthetic(30, 9)
        base = cross_sectional_reversion(config(panel, lookbackDates=3, holdingDates=4))
        lagged = cross_sectional_reversion(config(panel, lookbackDates=3, holdingDates=4, signalToTradeLagDates=2))
        first, second = base["rebalances"][0], lagged["rebalances"][0]
        self.assertEqual(first["weights"], second["weights"])
        self.assertEqual([p["date"] for p in panel].index(second["tradeDate"]),
                         [p["date"] for p in panel].index(first["tradeDate"]) + 1)
        changed = copy.deepcopy(panel)
        cut = [p["date"] for p in panel].index(first["formationDate"])
        for snap in changed[cut + 1:]:
            for a in snap["assets"]:
                a["returnSincePrior"] = "0.300000"
        other = cross_sectional_reversion(config(changed, lookbackDates=3, holdingDates=4))["rebalances"][0]
        self.assertEqual(first["weights"], other["weights"])
        self.assertEqual(first["groupRelativeDeviations"], other["groupRelativeDeviations"])

    def test_delisting_and_unavailable_history(self):
        panel = synthetic(12, 4, groups=1, per_group=4)
        r0 = cross_sectional_reversion(config(panel, lookbackDates=2, holdingDates=5))
        held = sorted(r0["rebalances"][0]["weights"])
        victim = held[0]
        trade = [p["date"] for p in panel].index(r0["rebalances"][0]["tradeDate"])
        for t, snap in enumerate(panel):
            if t == trade + 2:
                next(a for a in snap["assets"] if a["id"] == victim).update(status="delisted", returnSincePrior="-0.300000")
            if t > trade + 2:
                snap["assets"] = [a for a in snap["assets"] if a["id"] != victim]
        r = cross_sectional_reversion(config(panel, lookbackDates=2, holdingDates=5))
        row = next(d for d in r["dated"] if d["delisted"])
        self.assertEqual(row["delisted"], [victim])
        self.assertNotEqual(Fraction(row["netExposure"]), 0)
        bad = copy.deepcopy(panel)
        bad[-1]["assets"].append(dict(bad[0]["assets"][0], id=victim, returnSincePrior="0.01"))
        with self.assertRaises(NumericalError):
            cross_sectional_reversion(config(bad, lookbackDates=2, holdingDates=5))
        gap = synthetic(8, 5, groups=1, per_group=3)
        gap[3]["assets"][0].update(status="unavailable", returnSincePrior=None)
        r = cross_sectional_reversion(config(gap, lookbackDates=2, holdingDates=1))
        formed = {row["formationDate"]: row for row in r["rebalances"]}
        self.assertNotIn("S0_0", formed[gap[3]["date"]]["groupRelativeDeviations"])
        self.assertNotIn("S0_0", formed[gap[4]["date"]]["groupRelativeDeviations"])

    def test_half_life_estimated_only_when_stationarity_supported(self):
        cfg = {"minimumObservations": 100, "tStatisticThreshold": "-3.5"}
        mean_reverting = cross_sectional_reversion(config(pair_panel(400, 1, 0.8), halfLife=cfg))["halfLife"]
        self.assertEqual(mean_reverting["status"], "estimated_conditional_on_declared_threshold")
        self.assertTrue(1 < mean_reverting["halfLifeDates"] < 8)
        walk = cross_sectional_reversion(config(pair_panel(400, 2, None), halfLife=cfg))["halfLife"]
        self.assertEqual(walk["status"], "flagged_unsupported_stationarity")
        self.assertIsNone(walk["halfLifeDates"])
        short = cross_sectional_reversion(config(pair_panel(40, 1, 0.8), halfLife=cfg))["halfLife"]
        self.assertEqual(short["status"], "flagged_insufficient_observations")

    def test_nested_walk_forward_does_not_see_test_period(self):
        panel = synthetic(70, 21)
        wf = {"candidates": [{"lookbackDates": k, "holdingDates": h} for k in (1, 3, 5) for h in (1, 3)],
              "folds": [{"id": "f1", "trainEndIndex": 39, "testEndIndex": 69}]}
        first = cross_sectional_reversion(config(panel, walkForward=wf))["walkForward"]["folds"][0]
        changed = copy.deepcopy(panel)
        for snap in changed[40:]:
            for a in snap["assets"]:
                a["returnSincePrior"] = "-0.020000" if a["id"].endswith("0") else "0.010000"
        second = cross_sectional_reversion(config(changed, walkForward=wf))["walkForward"]["folds"][0]
        self.assertEqual(first["selected"], second["selected"])
        self.assertEqual(first["trainNetReturn"], second["trainNetReturn"])

    def test_policies_and_assurance(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(cross_sectional_reversion(c)["code"], "UNSUPPORTED_CAPABILITY")
        for mutate in (lambda x: x.update(neutralisation="none"),
                       lambda x: x.update(returnPolicy="raw_close_mixed_currency"),
                       lambda x: x.update(signalToTradeLagDates=0),
                       lambda x: x["panel"][1]["assets"][0].update(returnSincePrior="-1.5")):
            bad = copy.deepcopy(CASES[0]["input"])
            mutate(bad)
            with self.assertRaises(NumericalError):
                cross_sectional_reversion(bad)


if __name__ == "__main__":
    unittest.main()
