"""Synthetic reviewer-case conformance and immutable first-attempt evidence."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))
from gfm09_reviewer_case_evidence import evaluate, frozen_inputs, observe  # noqa: E402


class VendorReviewerCaseEvidenceTests(unittest.TestCase):
    def test_retained_baseline_miss_and_all_other_frozen_checks_are_reproducible(self):
        fresh = evaluate()
        archived = json.loads((EVALUATION / "results/gfm09-reviewer-case/attempt-1.json").read_bytes())
        self.assertEqual({k: v for k, v in fresh.items() if k != "environment"},
                         {k: v for k, v in archived.items() if k != "environment"})
        self.assertEqual((fresh["status"], fresh["checksMatched"], fresh["checksScored"]), ("failed", 35, 36))
        self.assertEqual([(row["id"], row["observed"]) for row in fresh["checks"] if not row["matches"]],
                         [("name-baseline", [])])
        self.assertEqual(fresh["observation"]["historical"]["status"], "inconclusive")

    def test_substituted_fixture_and_future_source_dates_are_refused(self):
        protocol, _, fixture = frozen_inputs()
        raw = (EVALUATION / protocol["population"]["fixture"]).read_bytes()
        with self.assertRaisesRegex(ValueError, "snapshot bytes differ"):
            evaluate(raw + b" ")
        changed = deepcopy(fixture)
        changed["sources"]["fin-current"]["availableOn"] = "2026-11-21"
        with self.assertRaisesRegex(ValueError, "invalid point-in-time source metadata for fin-current"):
            observe(changed)
