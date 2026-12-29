"""Rules of the sentiment signal and of its outcomes that had no test (#1236).

Inputs come from the existing tests. The signal is decided on 2 March 2026 at
14:00. Issuer AAA has sources of 5 and 26 hours old and BBB one of 76 hours.
"""

import math
import unittest
from fractions import Fraction as F
from unittest import mock

from gefi_quant import sentiment_outcomes
from gefi_quant.cash import NumericalError
from gefi_quant.sentiment_outcomes import near_duplicate_split, sentiment_net_outcomes, shingles
from gefi_quant.sentiment_signal import evaluate_signal, holdout_split, sentiment_signal, spearman
from test_sentiment_outcomes import corpus, outcomes, pos, q, split
from test_sentiment_outcomes import doc as outcome_doc
from test_sentiment_signal import by_issuer, config, evaluation, lab, window


class Refusals(unittest.TestCase):
    def refused(self, code, run, request, change):
        c = request()
        change(c)
        with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
            run(c)
        self.assertEqual(caught.exception.code, code)

    def test_signal(self):
        def version(**changes):
            return lambda c: c["documents"][2]["versions"][1].update(changes)

        for code, change in (
            ("LICENSE_FLAG", lambda c: c["documents"][0]["license"].update(licensed=1)),
            ("INVALID_TEXT", version(text="  ")),
            ("DUPLICATE_VERSION", version(versionId="v1")),
            ("VERSION_ORDER", version(publishedAt="2026-03-01T12:00:00Z")),
            ("UNKNOWN_DOCUMENT", lambda c: c["labels"].append(lab("d9", "v1", "neutral", "0"))),
            ("AGREEMENT_THRESHOLD_RANGE", lambda c: c.update(agreementThreshold="1.01")),
        ):
            self.refused(code, sentiment_signal, config, change)

    def test_evaluation(self):
        for code, change in (
            ("DUPLICATE_ITEM", lambda c: c["classifications"].append(c["classifications"][0])),
            ("INVALID_LABEL", lambda c: c["classifications"][0].update(gold="good")),
            ("UNKNOWN_ISSUER", lambda c: c["forwardReturns"].append(window("ZZZ", "0"))),
            ("DUPLICATE_RETURN", lambda c: c["forwardReturns"].append(window("AAA", "0"))),
        ):
            self.refused(code, evaluate_signal, evaluation, change)

    def test_outcomes(self):
        unknown = [{"issuerId": "ZZZ", "weight": "0.1"}]
        self.refused("UNKNOWN_ISSUER", sentiment_net_outcomes, outcomes, lambda c: c.update(previousPositions=unknown))
        self.refused("GROSS_CAP_RANGE", sentiment_net_outcomes, outcomes, lambda c: c["positionRule"].update(grossCap="11"))
        with mock.patch.object(sentiment_outcomes, "MAX_COMPARED_VERSIONS", 5):  # six licensed texts
            self.refused("COMPARISON_WORKLOAD", near_duplicate_split, split, lambda c: None)


class SignalRules(unittest.TestCase):
    def signals(self, **changes):
        return by_issuer(sentiment_signal({**config(), **changes}))

    def test_limits_count_as_inside(self):
        self.assertEqual(self.signals(lookbackHours=76)["BBB"]["status"], "computed_provisional")
        self.assertEqual(self.signals(maxStaleHours=76)["BBB"]["flags"], [])
        self.assertEqual(self.signals(maxStaleHours=75)["BBB"]["flags"], ["stale"])
        self.assertEqual(self.signals(agreementThreshold="1")["BBB"]["flags"], ["stale"])

    def test_the_newest_source_sets_the_age(self):
        self.assertEqual(self.signals(maxStaleHours=5, agreementThreshold="0.5")["AAA"]["flags"], [])

    def test_a_source_without_a_label_is_not_used(self):
        c = config()
        c["labels"].pop()
        found = sentiment_signal(c)
        self.assertEqual(by_issuer(found)["DDD"]["status"], "no_sources")
        self.assertIn("missing_representative_label", [x["status"] for x in found["clusters"]])

    def test_majority_and_neutral_labels(self):
        self.assertEqual(self.signals()["AAA"]["majorityLabels"], ["negative", "positive"])
        c = config()
        c["labels"][2].update(label="neutral", score="0")
        found = by_issuer(sentiment_signal(c))["AAA"]
        self.assertEqual((found["agreement"], found["flags"]), (0.5, []))

    def test_split_at_the_cutoff(self):
        def run(cutoff):
            c = {"documents": config()["documents"], "holdoutIssuerIds": ["BBB"], "requestedAssurance": "none"}
            return holdout_split({**c, "cutoff": cutoff})

        # The first text of d1 appeared at 09:00, and its copy d2 at 10:00.
        sides = {x["representativeDocumentId"]: x["side"] for x in run("2026-03-02T09:00:00Z")["clusters"]}
        self.assertEqual((sides["d1"], sides["d7"]), ("test", "train"))
        self.assertEqual(run("2026-03-02T10:00:00Z")["trainVersionsWithheldAtOrAfterCutoff"], 2)
        self.assertEqual(run("2026-03-02T10:00:01Z")["trainVersionsWithheldAtOrAfterCutoff"], 1)


class EvaluationRules(unittest.TestCase):
    def test_precision_and_missing_classes(self):
        c = evaluation()
        pairs = [("positive", "positive"), ("positive", "negative"), ("positive", "negative"), ("neutral", "negative")]
        c["classifications"] = [{"itemId": f"i{n}", "predicted": p, "gold": g} for n, (p, g) in enumerate(pairs)]
        rows = {r["label"]: r for r in evaluate_signal(c)["classification"]["perClass"]}
        # Three positive predictions, one correct. No item is neutral, so that class has no score.
        self.assertEqual((rows["positive"]["precision"], rows["positive"]["recall"]), (1 / 3, 1))
        self.assertEqual((rows["neutral"]["status"], rows["neutral"]["f1"]), ("no_support", None))

    def test_equal_ranks(self):
        # Ranks 1.5, 1.5, 3 against 1, 2, 3: 1.5 / sqrt(1.5 * 2).
        self.assertAlmostEqual(spearman([1, 1, 2], [1, 2, 3]), math.sqrt(3) / 2, places=12)
        self.assertIsNone(spearman([1, 1, 1], [1, 2, 3]))

    def test_coverage_does_not_depend_on_returns(self):
        c = evaluation()
        del c["forwardReturns"][1:]
        self.assertEqual(evaluate_signal(c)["attributionCoverage"]["value"], 0.75)

    def test_largest_change_without_one_source(self):
        # 0.1 without the wire, nothing without the portal and 0.6 without the desk.
        self.assertAlmostEqual(evaluate_signal(evaluation())["sourceRemoval"]["maxAbsoluteSignalChange"], 0.6, places=12)

    def test_a_delay_can_change_the_version(self):
        c = evaluation(2)
        c["signal"]["documents"][2]["versions"][1]["publishedAt"] = "2026-03-02T13:00:00Z"
        self.assertEqual(evaluate_signal(c)["publicationDelay"]["selectedVersionChanges"], ["d3"])


class SplitRules(unittest.TestCase):
    def test_parts_of_a_text(self):
        self.assertEqual(shingles("one two three", 2), {("one", "two"), ("two", "three")})

    def test_cutoff(self):
        c = {**split("1"), "cutoff": "2026-03-01T12:00:00Z"}  # when n4 appeared
        sides = {x["representativeDocumentId"]: x["side"] for x in near_duplicate_split(c)["clusters"]}
        self.assertEqual((sides["n1"], sides["n4"]), ("train", "test"))

    def test_training_leaves_later_texts_out(self):
        first = "2026-03-01T15:00:00Z"
        for later in ("2026-03-02T00:00:00Z", "2026-03-02T01:00:00Z"):  # at and after the cutoff
            added = outcome_doc("n8", ["FFF"], first, (first, "Foxtrot opens a mine"), (later, "Foxtrot shuts a mill"))
            found = near_duplicate_split(split("1", docs=[*corpus(), added]))
            self.assertEqual(found["trainVersionsWithheldAtOrAfterCutoff"], 1)

    def test_any_copy_can_be_held_out(self):
        docs = corpus()
        docs[1]["issuerIds"] = ["BBB"]
        groups = {g["representativeDocumentId"]: g for g in near_duplicate_split(split("1", docs=docs))["groups"]}
        self.assertEqual((groups["n1"]["side"], groups["n1"]["kind"]), ("test", "exact_duplicate_cluster"))

    def test_the_same_text_on_both_sides_is_refused(self):
        # With a broken comparison, the later text of n8 equals the training text n4.
        first = "2026-03-01T15:00:00Z"
        later = ("2026-03-01T16:00:00Z", "gamma plant restarts after outage")
        docs = [*corpus(), outcome_doc("n8", ["BBB"], first, (first, "Beta update"), later)]
        with mock.patch.object(sentiment_outcomes, "jaccard", lambda a, b: F(0)):
            with self.assertRaises(NumericalError) as caught:
                near_duplicate_split(split("0.9", docs=docs))
        self.assertEqual(caught.exception.code, "CLUSTER_LEAKAGE")


class OutcomeRules(unittest.TestCase):
    def test_a_score_of_zero_gives_no_position(self):
        c = outcomes()
        c["signal"]["labels"][1].update(label="neutral", score="0")
        found = sentiment_net_outcomes(c)
        self.assertEqual([pos(found)[i]["weightExact"] for i in ("AAA", "BBB")], [q(1), q(0)])
        self.assertEqual((found["counts"]["zeroScore"], found["counts"]["positioned"]), (1, 1))
        self.assertEqual(pos(found)["AAA"]["contributionExact"], q("0.05"))

    def test_largest_values(self):
        c = outcomes(cap="10", rate="0.1")
        c["forwardReturns"][0]["return"] = "-1"
        # Weights of 5 and -5: 5 * -1 + -5 * -0.02, less a tenth of 10.
        self.assertEqual(sentiment_net_outcomes(c)["netOutcome"]["netReturnExact"], q("-5.9"))


if __name__ == "__main__":
    unittest.main()
