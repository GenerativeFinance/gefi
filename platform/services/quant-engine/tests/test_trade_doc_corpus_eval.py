"""GF-M13 annotated synthetic bundles (trade-doc-corpus-1.0.0): existing layers vs baselines, by document type.

The committed corpus must equal the generator output byte for byte, and the committed result must equal a fresh
evaluation. Counts are recorded observations, not thresholds: a change that moves them updates this file and
TRADE-DOC-CORPUS-EVAL-HANDOFF.md together.
"""
import hashlib
import json
import os
import unittest
from gefi_quant.trade_doc_corpus import corpus, VERSION
from gefi_quant.trade_doc_corpus_eval import evaluate_file

HERE = os.path.dirname(os.path.abspath(__file__))
CORPUS = os.path.join(HERE, 'trade-doc-annotated-bundles-v1.json')
RESULT = os.path.join(HERE, 'results', 'trade-doc-annotated-bundles-v1-eval.json')
CORPUS_SHA256 = 'ac01ba9c44eed792d9bf0945f4672e316c1220136670fef2ac7d63c738b079db'
INV, BL, LC, INSP = 'commercial_invoice', 'bill_of_lading', 'letter_of_credit', 'inspection_certificate'


class TradeDocCorpusEvalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = evaluate_file(CORPUS)

    def test_corpus_is_generator_output_and_result_reproduces(self):
        with open(CORPUS, 'rb') as f:
            raw = f.read()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), CORPUS_SHA256)
        regenerated = json.dumps(corpus(), indent=1, sort_keys=True, ensure_ascii=False) + '\n'
        self.assertEqual(regenerated.encode(), raw)
        self.assertEqual(json.loads(raw)['generator'], VERSION)
        with open(RESULT) as f:
            self.assertEqual(json.load(f), json.loads(json.dumps(self.r)))

    def test_pages_against_page_count_baseline_by_document_type(self):
        # (TP, FP, FN, TN) per document type, 42 bundles x 4 documents.
        tally = {pol: {t: (c['tp'], c['fp'], c['fn'], c['tn']) for t, c in by.items()}
                 for pol, by in self.r['pages'].items()}
        self.assertEqual(tally['model'], {BL: (5, 1, 0, 36), INV: (7, 0, 0, 35), INSP: (1, 0, 0, 41), LC: (5, 1, 0, 36)})
        self.assertEqual(tally['page_count_only'],
                         {BL: (3, 0, 2, 37), INV: (2, 0, 5, 35), INSP: (0, 0, 1, 41), LC: (2, 0, 3, 37)})
        # Both model false positives are re-scanned pages: same page, new fingerprint -> missing + unknown.
        fps = [x for x in self.r['pageRows'] if not x['labelled']]
        self.assertEqual([(x['bundleId'], x['modelFindings']) for x in fps],
                         [('B37', ['missing_page', 'unknown_page']), ('B39', ['missing_page', 'unknown_page'])])

    def test_fields_by_document_type(self):
        def row(pol, t):
            c = self.r['fields'][pol][t]
            return c['fields'], c['accepted'], c['correctAccepted'], c['abstentions'], c['unnecessaryReviews']
        self.assertEqual(row('model', BL), (210, 206, 202, 4, 3))
        self.assertEqual(row('baseline', BL), (210, 210, 205, 0, 0))
        self.assertEqual(row('model', INV), (252, 245, 244, 7, 1))
        self.assertEqual(row('model', LC), (336, 335, 334, 1, 1))
        self.assertEqual(row('model', INSP), (84, 83, 83, 1, 0))

    def test_discrepancies_and_extraction_dependence(self):
        self.assertEqual(self.r['discrepancyLabels'], 16)
        self.assertEqual(self.r['discrepanciesPooled'], {'caught': 11, 'abstained': 3, 'missed': 2,
                                                         'false_discrepancy': 6, 'unnecessary_review': 8,
                                                         'justified_review': 3})
        rows = self.r['discrepancyRows']
        # Every false discrepancy and every miss is fed by an injected, confidently extracted wrong value.
        for x in rows:
            if x['outcome'] in ('false_discrepancy', 'missed'):
                self.assertTrue(x['injectedExtractionErrorsFeedingRule'], x)
        missed = [(x['bundleId'], x['ruleId']) for x in rows if x['outcome'] == 'missed']
        self.assertEqual(missed, [('B41', 'INV-BL-QTY'), ('B42', 'BL-LC-SHIPDATE')])

    def test_party_checks_against_true_identity(self):
        self.assertEqual(self.r['parties'], {'different_entity:issue': 1, 'different_entity:review_required': 1,
                                             'same_entity:accepted': 114, 'same_entity:issue': 1,
                                             'same_entity:review_required': 9})
        self.assertIn('ocr', self.r['dependsOn'])


if __name__ == '__main__':
    unittest.main()
