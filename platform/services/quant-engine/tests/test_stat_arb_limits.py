"""Rules of the two statistical arbitrage replays that had no test (#1236).

Inputs come from the existing tests. Hand-made returns give expected values
that can be checked without running the models.
"""

import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.stat_arb import benjamini_hochberg, fit_names, stat_arb, weights_at
from gefi_quant.stat_arb_causal import diagnostics, stat_arb_causal
from test_stat_arb import config
from test_stat_arb_causal import config as causal_config
from test_stat_arb_causal import hand_replay

MODELS = ((stat_arb, config), (stat_arb_causal, causal_config))


def fold(train, test):
    return {"train": dict(zip(("start", "end"), train)), "test": dict(zip(("start", "end"), test))}


class SharedRules(unittest.TestCase):
    def refused(self, code, change, models=MODELS):
        for run, request in models:
            c = request()
            change(c)
            with self.subTest(model=run.__name__, code=code), self.assertRaises(NumericalError) as caught:
                run(c)
            self.assertEqual(caught.exception.code, code)

    def test_prices(self):
        def prices(values, delisting="0"):
            return lambda c: c["assets"][0].update(prices=values(c["assets"][0]["prices"]), delistingReturn=delisting)

        self.refused("RELISTING_NOT_SUPPORTED", prices(lambda p: [*p[:100], None, *p[101:]]))
        self.refused("NONPOSITIVE_PRICE", prices(lambda p: [*p[:100], "0", *p[101:]]))
        self.refused("LISTING_AFTER_START_NOT_SUPPORTED", prices(lambda p: [None] * len(p)))
        self.refused("MARKET_GAP", lambda c: c["market"].__setitem__(-1, None))
        self.refused("DUPLICATE_ID", lambda c: c["assets"].append(c["assets"][0]))
        self.refused("MULTIPLE_TESTING_CONTROL", lambda c: c["multipleTesting"].update(control="holm"))
        self.refused("BORROW_AVAILABILITY", lambda c: c["assets"][0]["borrowAvailable"].pop(), MODELS[1:])

    def test_periods(self):
        def folds(*values):
            return lambda c: c.update(folds=list(values))

        # The check takes 30 bars, and the first fit needs more than 10 before it.
        self.refused("FOLD_TOO_SHORT", folds(fold((5, 45), (120, 180))))
        self.refused("FOLD_TOO_SHORT", folds(fold((0, 120), (120, 180))))  # no history for the signal
        self.refused("FOLD_TOO_SHORT", folds(fold((5, 120), (120, 121))))
        self.refused("FOLD_TOO_SHORT", folds(fold((5, 120), (120, 122))), MODELS[1:])  # the order takes a bar
        overlapping = folds(fold((5, 120), (120, 180)), fold((5, 120), (150, 200)))
        self.refused("TEST_RANGES_OVERLAP", overlapping, MODELS[:1])
        self.refused("TRAIN_TEST_OVERLAP", overlapping, MODELS[1:])
        self.refused("FOLD_TOO_SHORT", lambda c: c.update(innerValidationBars=5, fillDelayBars=4), MODELS[1:])
        for run, request in MODELS:
            c = {**request(), "folds": [fold((5, 46), (120, 180))]}
            self.assertEqual(run(c)["computationStatus"], "computed_provisional")

    def test_chosen_limit(self):
        for run, request in MODELS:
            c = request()
            for found in run(c)["folds"]:
                scores = {s["threshold"]: list(s.values())[1] for s in found["candidateScores"]}
                self.assertEqual(found["selectedThreshold"], max(scores, key=scores.get))
            # Both limits let every name trade, so the results are equal and the lower limit is chosen.
            for order in (["0", "0.000000001"], ["0.000000001", "0"]):
                found = run({**c, "thresholdCandidates": order})["folds"][0]
                self.assertEqual(found["selectedThreshold"], 0)

    def test_multiple_testing_controls(self):
        for run, request in MODELS:
            for control in ("none", "bonferroni", "benjamini_hochberg"):
                c = request()
                c["multipleTesting"] = {"alpha": "0.5", "control": control}
                found = run(c)["folds"][1]
                chances = [f["pValueMeanReversion"] for f in found["fits"].values()]
                # Five of six names are below 0.5, but only three below the shared limit of 0.5 / 6.
                shared = sum(v <= 0.5 / 6 for v in chances)
                self.assertEqual((len(chances), sum(v <= 0.5 for v in chances), shared), (6, 5, 3))
                if run is stat_arb:
                    results = found["multipleTesting"]
                    self.assertEqual(results["bonferroni"]["candidates"], shared)
                    self.assertEqual(found["outOfSample"]["netReturn"], results[control]["netReturn"])
                    nets = [results[name]["netReturn"] for name in results]
                else:
                    results = found["multipleTestingSensitivity"]
                    self.assertEqual(results["bonferroni"]["candidateCount"], shared)
                    nets = [results[name]["metrics"]["netPnlFractionOfInitialCapital"] for name in results]
                    self.assertEqual(sum(r["netPnl"] for r in found["rows"]), nets[list(results).index(control)])
                self.assertNotEqual(nets[0], nets[1])


class HandMadeCases(unittest.TestCase):
    def test_benjamini_hochberg(self):
        # The limits are 0.01 and 0.02 for two values, and a value at its limit counts.
        self.assertEqual(benjamini_hochberg([0.01, 0.5], 0.02), {0})
        # The first value misses its limit of 0.025, but the second is within 0.05.
        self.assertEqual(benjamini_hochberg([0.03, 0.04], 0.05), {0, 1})

    def test_fits(self):
        market = [None] + [0.01, -0.01] * 5
        noise = [None] + [0.02, 0.01, -0.03, 0.01, 0.0] * 2
        self.assertEqual(list(fit_names(["a"], {"a": noise}, market, 0, 11)), ["a"])  # ten returns
        self.assertEqual(fit_names(["a"], {"a": noise}, market, 0, 10), {})
        self.assertEqual(fit_names(["a"], {"a": market}, market, 0, 11), {})  # no error to compare with

    def test_weights(self):
        fits = {k: {"alpha": 0.0, "beta": 0.0, "residualStd": 1.0} for k in "ac"}
        rets = {"a": [None, 1.0, 1.0], "c": [None, -1.0, -1.0]}
        flat = [None, 0.0, 0.0]
        # One bar gives scores of 1 and -1; two bars give 2 / sqrt(2) = 1.41.
        self.assertEqual(weights_at(2, fits, rets, flat, 1, 1.0), {"a": -0.5, "c": 0.5})
        self.assertEqual(len(weights_at(2, fits, rets, flat, 2, 1.4)), 2)
        self.assertEqual(weights_at(2, fits, rets, flat, 2, 1.5), {})
        self.assertEqual(weights_at(2, fits, {"a": rets["a"], "c": rets["a"]}, flat, 1, 1.0), {})

    def test_yearly_figures(self):
        # The mean is 2 and the sample deviation the root of 2; four periods double both figures.
        found = diagnostics([1.0, 3.0], 4)
        self.assertAlmostEqual(found["annualizedVolatilityIIDDiagnostic"], 2 * math.sqrt(2), places=12)
        self.assertAlmostEqual(found["annualizedSharpeToZeroIIDDiagnostic"], 2 * math.sqrt(2), places=12)

    def test_no_signal_from_before_the_period(self):
        # The bar before the period would sell a, which cannot be borrowed.
        args, _ = hand_replay(start=2)
        args["borrow_available"]["a"] = [False] * 5
        row = hand_replay(**args)[1][0]
        self.assertEqual((row["reason"], row["unavailableBorrowIds"]), ("awaiting_delayed_signal", []))

    def test_only_shorts_need_shares(self):
        args, _ = hand_replay()
        args["borrow_available"]["c"] = [False] * 5  # c is bought
        _, rows = hand_replay(**args)
        self.assertIsNone(rows[1]["reason"])

    def test_weight_limit(self):
        self.assertIsNone(hand_replay(max_weight=0.5)[1][1]["reason"])
        # One name rises and two fall half as much: short 0.5, long 0.25 each.
        rets = {"a": [None, 0.4, 0, 0, 0], "b": [None, -0.2, 0, 0, 0], "c": [None, -0.2, 0, 0, 0]}
        rows = hand_replay(rets=rets, max_weight=0.4)[1]
        self.assertEqual(rows[1]["reason"], "name_exposure_limit")


if __name__ == "__main__":
    unittest.main()
