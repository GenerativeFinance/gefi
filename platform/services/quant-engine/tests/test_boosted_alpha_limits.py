"""Rules of the boosted model and of its evaluation that had no test (#1236).

The fixture has four assets a day with x = 0, 1, 0, 1 and labels of 2x, so one
split at 0.5 predicts every label exactly. Days 10 to 12 are the test.
"""

import math
import unittest
from datetime import date
from fractions import Fraction as F
from unittest import mock

from gefi_quant import boosted_alpha as model
from gefi_quant import boosted_alpha_evaluation as evaluation
from gefi_quant.cash import NumericalError
from test_boosted_alpha import config, iso
from test_boosted_alpha_evaluation import config as evaluation_config


def fold(c):
    return model.boosted_alpha(c)["folds"][0]


def relabel(c, days, label):
    for row in c["rows"]:
        if row["decisionDate"] in map(iso, days):
            row["label"] = label(row)


class ModelRules(unittest.TestCase):
    def refused(self, code, c):
        with self.assertRaises(NumericalError) as caught:
            model.boosted_alpha(c)
        self.assertEqual(caught.exception.code, code)

    def test_refusals(self):
        c = config()
        c["featureSchema"] *= 2
        self.refused("FEATURE_SCHEMA", c)
        c = config()
        c["rows"][0]["featureAvailableAt"]["x"] = None
        self.refused("FEATURE_AVAILABILITY", c)
        for rates, rounds in ((("0",), (1,)), (("1", "1.0"), (1,)), (("1",), (1, 1))):
            self.refused("HYPERPARAMETER_GRID", config(lr=rates, rounds=rounds))
        self.refused("BASELINE_POLICY", {**config(), "baseline": "zero"})
        c = config()
        c["folds"] *= 2
        self.refused("DUPLICATE_FOLD", c)

    def test_training_and_test_stay_apart(self):
        def row(number, day):
            return {"i": number, "t": date(2026, 1, day), "start": date(2026, 1, day + 1), "end": date(2026, 1, day + 2)}

        window = (date(2026, 1, 10), date(2026, 1, 12), date(2026, 1, 20))
        model.assert_separated([row(0, 1)], [row(1, 10)], *window)
        # The same row on both sides, and a training row in the gap after the test.
        for training, test in ((row(1, 1), row(1, 10)), (row(0, 15), row(1, 10))):
            with self.assertRaises(NumericalError) as caught:
                model.assert_separated([training], [test], *window)
            self.assertEqual(caught.exception.code, "SPLIT_OVERLAP")

    def test_best_split_counts_both_sides(self):
        # Splits after 1, 2 and 3 values lower the squared error by 5.33, 4 and 6.45.
        found = model.fit([[1.0], [2.0], [3.0], [4.0]], [2.0, 0.0, 0.2, -2.2], 1.0, 1)
        self.assertEqual(found["stumps"][0]["threshold"], 3.5)

    def test_a_value_at_the_split_goes_left(self):
        found = model.fit([[0.0], [1.0]], [0.0, 2.0], 1.0, 1)
        self.assertEqual(model.explain(found, [0.5])[0], 0)

    def test_the_search_does_not_see_the_check(self):
        # Trained on 0 and 2 while every label of the check is 5: (25 + 9) / 2.
        c = config()
        relabel(c, [6], lambda row: "5")
        self.assertEqual(fold(c)["search"]["selected"]["validationMse"], 17)

    def test_equal_errors_take_the_lower_rate(self):
        c = config(lr=("1", "0.5"))
        relabel(c, range(1, 13), lambda row: "3")
        self.assertEqual(fold(c)["search"]["selected"]["learningRate"], "0.5")

    def test_the_baseline_is_the_training_mean(self):
        c = config()
        relabel(c, range(10, 13), lambda row: "7")
        self.assertEqual(fold(c)["holdout"]["baseline"]["prediction"], 1)

    def test_parts_that_do_not_add_up_are_shown(self):
        explain = model.explain
        with mock.patch.object(model, "explain", lambda *args: (explain(*args)[0] + 0.5, explain(*args)[1])):
            self.assertEqual(fold(config())["holdout"]["contributionIdentityMaxAbsResidual"], 0.5)

    def test_rank_correlation_by_date(self):
        # Three assets are enough. The order is right on one day and reversed on the next.
        rows = [{"t": date(2026, 1, day), "y": y} for day in (1, 2) for y in (1, 2, 3)]
        found = model._rank_ic(rows, [1, 2, 3, 3, 2, 1])
        self.assertEqual((found["count"], found["mean"]), (2, 0))
        self.assertAlmostEqual(found["std"], math.sqrt(2), places=12)


class EvaluationRules(unittest.TestCase):
    def refused(self, code, c):
        with self.assertRaises(NumericalError) as caught:
            evaluation.boosted_alpha_evaluation(c)
        self.assertEqual(caught.exception.code, code)

    def test_refusals(self):
        self.refused("POSITION_POLICY", evaluation_config(cost="1.01"))
        # The list is refused before the model looks at the rows.
        c = evaluation_config(ablation=[f"f{i}" for i in range(51)])
        c["rows"][0]["labelEnd"] = iso(5)
        self.refused("ABLATION", c)

    def test_both_runs_use_the_same_rows(self):
        run = model.boosted_alpha

        def changed(c):
            found = run(c)
            if len(c["featureSchema"]) == 1:
                found["folds"][0]["outerSplit"]["retained"] -= 1
            return found

        with mock.patch.object(evaluation, "boosted_alpha", changed):
            self.refused("ABLATION_SPLIT_MISMATCH", evaluation_config())

    def test_change_of_the_rank_correlation(self):
        # z = 0, 1, 1, 1 ranks as 1, 3, 3, 3 against labels ranked 1.5, 3.5, 1.5, 3.5:
        # 2 / sqrt(3 * 4). The full model ranks every label correctly.
        c = evaluation_config(ablation=["x"])
        for row in c["rows"]:
            row["features"]["z"] = "0" if row["assetId"] == "A" else "1"
        found = evaluation.boosted_alpha_evaluation(c)["featureAblation"]["folds"][0]["features"][0]["holdout"]
        self.assertAlmostEqual(found["meanIcDelta"], 1 / math.sqrt(3) - 1, places=12)

    def path(self, scores, top, bottom):
        entries = [{"decisionDate": "d", "assetId": a, "score": s, "label": F(0)} for a, s in zip("ABCD", scores)]
        return evaluation.position_path(entries, F(top), F(bottom), F(0))["dates"][0]

    def test_each_side_has_its_own_share(self):
        found = self.path((1, 2, 3, 4), "0.5", "0.25")
        self.assertEqual((found["long"], found["short"]), (["C", "D"], ["A"]))

    def test_ties_at_either_side_are_shown(self):
        shown = [self.path(s, "0.25", "0.25")["boundaryScoreTie"] for s in ((1, 1, 2, 3), (1, 2, 3, 3), (1, 2, 2, 3))]
        self.assertEqual(shown, [True, True, False])


if __name__ == "__main__":
    unittest.main()
