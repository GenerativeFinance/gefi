"""Regression for the historical evaluator's unused split cutoff."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.filing_sentiment import evaluate_spans as historical
from gefi_quant.filing_sentiment_evaluation_200 import VERSION, evaluate_spans

from test_filing_sentiment import evaluation


class FilingEvaluationCutoffTests(unittest.TestCase):
    def test_cutoff_is_inclusive_for_training_and_exclusive_for_holdout(self):
        c = evaluation()
        c['documents'][2]['publishedAt'] = '2023-12-31T00:00:00Z'
        c['documents'][0]['publishedAt'] = '2023-12-31T00:00:01Z'
        c['documents'][1]['publishedAt'] = '2023-12-31T00:00:01Z'
        c['registration']['registeredAt'] = '2023-12-30T00:00:00Z'
        original = deepcopy(c)
        r = evaluate_spans(c)
        self.assertEqual(c, original)
        self.assertEqual(r['evaluationVersion'], VERSION)
        self.assertEqual(r['informationCutoff'], '2023-12-31T00:00:00Z')
        # Independent counts: 1 TP, 1 FP, 2 FN, one abstention of two,
        # and 100 screened code points out of 150.
        self.assertEqual(r['spanF1'], '0.400000000000')
        self.assertEqual(r['macroF1'], '0.250000000000')
        self.assertEqual(r['abstentionRate'], '0.500000000000')
        self.assertEqual(r['sourceCoverage'], '0.666666666667')
        self.assertEqual(r['calibration'], {'status': 'unavailable', 'reason': 'UNSCORED_LEXICON'})
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_training_after_cutoff_is_refused_even_when_older_than_holdout(self):
        c = evaluation()
        c['documents'][2]['publishedAt'] = '2023-12-31T00:00:01Z'
        self.assertEqual(historical(c)['spanF1'], '0.400000000000')
        with self.assertRaisesRegex(NumericalError, 'TRAINING_AFTER_CUTOFF: documents.2.publishedAt'):
            evaluate_spans(c)

    def test_holdout_at_or_before_cutoff_is_refused_even_when_newer_than_training(self):
        c = evaluation()
        c['registration']['registeredAt'] = '2023-12-01T12:00:00Z'
        for published in ('2023-12-31T00:00:00Z', '2023-12-30T23:59:59Z'):
            with self.subTest(published=published):
                c['documents'][0]['publishedAt'] = published
                self.assertEqual(historical(c)['spanF1'], '0.400000000000')
                with self.assertRaisesRegex(NumericalError, 'HOLDOUT_BEFORE_CUTOFF: documents.0.publishedAt'):
                    evaluate_spans(c)

    def test_issuer_separation_registration_and_offset_checks_remain_enforced(self):
        for parent, field, value, code in [
            (('documents', 2), 'issuerId', 'x', 'ISSUER_LEAKAGE'),
            (('documents', 0, 'gold', 0), 'end', 101, 'INVALID_OFFSET'),
            (('registration',), 'registeredAt', '2024-02-01T00:00:00Z', 'THRESHOLD_AFTER_OUTCOME'),
        ]:
            with self.subTest(code=code):
                c = evaluation()
                record = c
                for component in parent:
                    record = record[component]
                record[field] = value
                with self.assertRaisesRegex(NumericalError, code):
                    evaluate_spans(c)
