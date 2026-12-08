"""Fixed known-reference accounting, not an empirical acceptance threshold."""
import json
from pathlib import Path
import sys
import unittest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from gfm13_composed_review_reference import evaluate

class ComposedReviewReference(unittest.TestCase):
    def test_known_labels_are_counted_once_and_failed_cases_remain_visible(self):
        corpus=json.loads((ROOT.parent/'services/quant-engine/tests/trade-doc-annotated-bundles-v1.json').read_text())
        r=evaluate(corpus)
        self.assertEqual(len(r['observations']),42)
        self.assertEqual(sum(c['labelled'] for c in r['byDocumentType'].values()),882)
        self.assertEqual(sum(c['accepted']+c['abstained'] for c in r['byDocumentType'].values()),882)
        self.assertEqual(r['discrepancies']['caught']+r['discrepancies']['missed']+r['discrepancies']['abstained'],16)
        self.assertEqual(r['discrepancies']['missed'],2)
        self.assertGreater(r['discrepancies']['false_discrepancy'],0)
        self.assertEqual(r['experimentStatus'],'not_run')
        self.assertIn('independently labelled representative bundles',r['unavailable'])
