from datetime import date
import json
import unittest

from gfm38_receipt_timing import PROTOCOL, cohort, project, sample_blocks, score


class RunwayReceiptTimingTests(unittest.TestCase):
    def setUp(self):
        self.spec = json.loads(PROTOCOL.read_text())

    def test_registered_populations_are_disjoint_and_mature(self):
        sets = {stage: list(cohort(stage, self.spec)) for stage in ("train", "development", "final")}
        ids = [row["id"] for rows in sets.values() for row in rows]
        self.assertEqual(len(set(ids)), len(ids))
        self.assertLess(max(date.fromisoformat(row["availableOn"]) for row in sets["train"]),
                        date.fromisoformat(sets["development"][0]["origin"]))

    def test_block_sampling_filters_conditional_and_same_day_or_future_labels(self):
        history = [
            {"condition": "stable", "delays": [0, 9], "availableOn": "2025-01-01"},
            {"condition": "stable", "delays": [0, 3], "availableOn": "2024-12-31"},
            {"condition": "strained", "delays": [35, 35], "availableOn": "2024-12-31"},
        ]
        self.assertEqual(sample_blocks(history, "2025-01-01", "stable", 10, 7), [[0, 3]] * 10)
        self.assertEqual(sample_blocks(history, "2025-01-01", None, 10, 7),
                         sample_blocks(history[1:], "2025-01-01", None, 10, 7))

    def test_horizon_excludes_late_cash_without_losing_receivables(self):
        row = {"origin": "2025-01-01", "openingMinor": 60000, "invoiceMinor": [5000] * 12}
        immediate = project(row, [0] * 12, self.spec)
        late = project(row, [44] * 12, self.spec)
        self.assertEqual(immediate["closingMinor"], [49000, 38000, 27000])
        self.assertEqual(late["closingMinor"], [29000, 18000, 7000])
        self.assertEqual(late["pendingMinor"], 20000)
        self.assertEqual(late["crossing"], "2025-02-28")
        self.assertEqual(score([late], late)["breachBrier"], 0)
