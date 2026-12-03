from copy import deepcopy
from pathlib import Path
import json
import sys
from unittest import TestCase

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from financial_owner_evidence import QUEUE, compare_cells, validate_cases


class FinancialOwnerEvidenceTests(TestCase):
    def test_requires_every_unique_observation(self):
        report = json.loads(QUEUE.read_bytes())
        self.assertEqual(len(validate_cases(report["cases"], report)), 39)
        incomplete = deepcopy(report)
        incomplete["cases"][-1] = incomplete["cases"][0]
        with self.assertRaisesRegex(ValueError, "duplicate"):
            validate_cases(incomplete["cases"], incomplete)

    def test_rejects_a_changed_or_unverified_observation(self):
        report = json.loads(QUEUE.read_bytes())
        rows = deepcopy(report["cases"])
        rows[0]["inputUnchanged"] = False
        with self.assertRaisesRegex(ValueError, "differ"):
            validate_cases(rows, report)

    def test_rejects_substituted_number_and_missing_ratio(self):
        variant = {"checks": [
            {"cell": "Forecast!C41", "pythonExact": "481", "observedSpreadsheet": 481, "absoluteTolerance": 0},
            {"cell": "Forecast!C48", "pythonExact": "n.a.", "observedSpreadsheet": "n.a.", "absoluteTolerance": 0},
        ]}
        self.assertEqual(compare_cells({"Forecast": {"C41": 481, "C48": "n.a."}}, variant), (2, 1))
        for values in ({"C41": 480, "C48": "n.a."}, {"C41": 481, "C48": 0}):
            with self.assertRaisesRegex(ValueError, "differs|changed"):
                compare_cells({"Forecast": values}, variant)
