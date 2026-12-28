"""GF-M03 filing-sentiment-evaluation-2.1.0: each filing and span counts once (#116). Synthetic annotations."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.filing_sentiment_evaluation_200 import evaluate_spans as previous
from gefi_quant.filing_sentiment_evaluation_210 import VERSION, evaluate_spans
from test_filing_sentiment import evaluation


class FilingEvaluationDuplicateTests(unittest.TestCase):
    def refuse(self, c, code, field):
        with self.assertRaises(NumericalError) as caught:
            evaluate_spans(c)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))

    def test_unique_documents_keep_the_2_0_0_scores(self):
        c = evaluation()
        before = deepcopy(c)
        result = evaluate_spans(c)
        self.assertEqual(c, before)
        self.assertEqual(result, {**previous(c), "evaluationVersion": VERSION})

    def test_a_repeated_filing_no_longer_raises_the_score(self):
        c = evaluation()
        c["documents"][0]["predicted"].pop()  # filing a: one true positive, one miss; filing b: one miss
        self.assertEqual(previous(c)["spanF1"], "0.500000000000")
        c["documents"].append(deepcopy(c["documents"][0]))
        self.assertEqual(previous(c)["spanF1"], "0.571428571429")  # 2*2/(2*2+3)
        self.refuse(c, "DUPLICATE_FILING", "documents.3.filingId")

    def test_a_filing_cannot_be_in_both_splits_under_another_issuer(self):
        c = evaluation()
        c["documents"][2]["filingId"] = "a"
        self.assertEqual(previous(c)["testDocuments"], 2)
        self.refuse(c, "DUPLICATE_FILING", "documents.2.filingId")

    def test_repeated_spans_and_abstained_predictions_are_refused(self):
        for side in ("predicted", "gold"):
            c = evaluation()
            c["documents"][0][side].append(deepcopy(c["documents"][0][side][0]))
            self.refuse(c, "DUPLICATE_SPAN", f"documents.0.{side}")
        c = evaluation()
        c["documents"][1]["predicted"] = deepcopy(c["documents"][1]["gold"])
        self.assertEqual(previous(c)["spanF1"], previous(evaluation())["spanF1"])
        self.refuse(c, "ABSTAINED_WITH_SPANS", "documents.1.predicted")

    def test_one_position_may_carry_two_labels(self):
        c = evaluation()
        c["documents"][0]["gold"].append({**c["documents"][0]["gold"][0], "label": "risk"})
        self.assertEqual(evaluate_spans(c)["spanF1"], previous(c)["spanF1"])

    def test_earlier_refusals_come_first(self):
        c = evaluation()
        c["documents"][0]["publishedAt"] = "2023-12-31T00:00:00Z"
        self.refuse(c, "HOLDOUT_BEFORE_CUTOFF", "documents.0.publishedAt")


if __name__ == "__main__":
    unittest.main()
