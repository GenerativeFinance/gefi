"""GF-M74 alternative data: hand-calculated limits, dates and refusals (#1236)."""

import math
import unittest
from fractions import Fraction as F

from gefi_quant.alt_data import admit_snapshots, incremental_evaluation
from gefi_quant.cash import NumericalError
from test_alt_data import admission, evaluation, exact_information_rows, licence, obs, q, row, snapshot

ONE = [obs("E1", "2025-12-31", "1", "2026-02-01")]


class Refusals(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        self.assertEqual(caught.exception.code, code)


class AdmissionLimits(Refusals):
    def reason(self, terms, collected="2026-03-01"):
        found = admit_snapshots(admission([terms], [snapshot("s", collected=collected, observations=ONE)]))
        return found["snapshots"][0]["reason"]

    def test_names_appear_once(self):
        base = admission([licence()], [snapshot("s")])
        self.refused("DUPLICATE_ID", admit_snapshots, {**base, "licences": [licence(), licence()]})
        self.refused("DUPLICATE_ID", admit_snapshots, {**base, "snapshots": [snapshot("s"), snapshot("s")]})
        self.refused("DUPLICATE_ID", admit_snapshots, {**base, "universe": ["A1", "A1"]})
        keys = [{"entityKey": "E1", "assetId": "A1"}, {"entityKey": "E1", "assetId": "A2"}]
        self.refused("DUPLICATE_ENTITY_KEY", admit_snapshots, {**base, "entityMap": keys})

    def test_covered_days(self):
        self.assertIsNone(self.reason(licence(start="2026-03-01", end="2026-03-01")))
        self.assertEqual(self.reason(licence(start="2026-03-02")), "outside_coverage")
        self.assertEqual(self.reason(licence(end="2026-02-28")), "outside_coverage")

    def test_a_licence_works_on_its_last_day(self):
        self.assertIsNone(self.reason(licence(expires="2026-07-15")))
        self.assertEqual(self.reason(licence(expires="2026-07-14")), "expired_licence")

    def test_a_value_published_on_the_collection_day(self):
        self.assertIsNone(self.reason(licence(), collected="2026-02-01"))

    def test_the_number_of_values(self):
        full = [snapshot("s%d" % i, observations=ONE * 5000) for i in range(4)]
        self.refused("OBSERVATION_LIMIT", admit_snapshots, admission([licence()], full + [snapshot("more", observations=ONE)]))

    def test_decision_and_outcome_days(self):
        # The decision falls on 15 July.
        values = [obs("E1", "2026-03-31", str(n), day) for n, day in ((1, "2026-07-15"), (2, "2026-07-16"), (3, "2026-07-17"))]
        found = admit_snapshots(admission([licence()], [snapshot("s", collected="2026-08-01", observations=values)], outcome="2026-07-16"))
        self.assertEqual(q(found["panel"][0]["value"]), 1)
        self.assertEqual((found["revisionCounts"]["afterDecisionRevisions"], found["revisionCounts"]["postOutcomeRevisions"]), (1, 1))
        self.assertEqual(admit_snapshots(admission([], [], outcome="2026-07-15"))["postOutcomeCheck"], "declared")

    def test_other_assets_do_not_count_as_coverage(self):
        c = admission([licence()], [snapshot("s", observations=ONE + [obs("E2", "2025-12-31", "2", "2026-02-01")])])
        c["universe"] = ["A1", "A3"]
        found = admit_snapshots(c)["sources"][0]
        self.assertEqual((q(found["coverage"]), q(found["missingness"])), (F(1, 2), F(1, 2)))
        self.assertEqual(found["outOfUniverseAssets"], ["A2"])


class EvaluationLimits(Refusals):
    def test_the_training_error(self):
        # The line 1.6 + 2.6x misses 1, 6, 5 and 10 by 0.6, 1.8, 1.8 and 0.6.
        found = incremental_evaluation(evaluation(exact_information_rows()))
        self.assertAlmostEqual(found["baseline"]["trainMse"], 1.8, places=12)

    def test_equal_predictions_share_a_rank(self):
        # Predictions rank 1.5, 1.5 and 3; targets rank 1, 2 and 3.
        rows = exact_information_rows()[:4]
        rows += [row(20 + i, x, y, {"s": 0}, date="2026-03-01") for i, (x, y) in enumerate([(4, 1), (4, 2), (5, 3)])]
        found = incremental_evaluation(evaluation(rows))["baseline"]
        self.assertAlmostEqual(found["spearman"], 1.5 / math.sqrt(1.5 * 2), places=12)

    def test_constant_predictions_have_no_correlation(self):
        c = evaluation(exact_information_rows())
        c["baselineFeatures"] = []
        for item in c["rows"]:
            item["baselineFeatures"] = {}
        found = incremental_evaluation(c)["baseline"]
        self.assertEqual((found["spearman"], found["spearmanStatus"]), (None, "unavailable_constant_ranks"))

    def test_without_test_rows(self):
        found = incremental_evaluation(evaluation(exact_information_rows()[:4]))
        self.assertEqual((found["computationStatus"], found["baseline"]["holdoutMse"]), ("unavailable_empty_holdout", None))
        self.assertEqual(q(found["baseline"]["coefficients"]["x"]), F(13, 5))

    def test_a_value_of_the_row_date_is_known(self):
        rows = exact_information_rows()
        rows[0]["sourceAvailableAt"]["s"] = rows[0]["date"]
        self.assertEqual(incremental_evaluation(evaluation(rows))["population"]["completeCaseTrain"], 4)
        rows[0]["sourceAvailableAt"]["s"] = None
        self.assertEqual(incremental_evaluation(evaluation(rows))["population"]["completeCaseTrain"], 3)

    def test_every_fit_uses_the_rows_complete_for_all_sources(self):
        rows = exact_information_rows()
        for i, item in enumerate(rows):
            item["sourceFeatures"]["t"] = str(i * i)
            item["sourceAvailableAt"]["t"] = "2025-12-01"
        rows[1]["sourceAvailableAt"]["t"] = "2026-12-01"
        found = incremental_evaluation(evaluation(rows, ("s", "t")))
        self.assertEqual({s["model"]["trainRows"] for s in found["sources"]}, {3})

    def test_all_rows_less_complete_rows(self):
        # One more training row without a source value: 801/169 on five rows, 117/25 on four.
        found = incremental_evaluation(evaluation(exact_information_rows() + [row(5, 1, 3, {"s": None})]))
        change = found["missingnessSensitivity"]["holdoutMseAllRowsMinusCompleteCase"]
        self.assertAlmostEqual(change, 252 / 4225, places=12)

    def test_the_last_training_day(self):
        rows = exact_information_rows() + [row(5, 1, 3, {"s": 0}, date="2026-01-31")]
        self.assertEqual(incremental_evaluation(evaluation(rows))["split"]["trainRows"], 5)


if __name__ == "__main__":
    unittest.main()
