import json
from pathlib import Path
import unittest

from intelligence.continual_adaptation import study

SOURCE = "b6105db9f551ae73da84458d70557e75f842aea5"
REPORT = Path(study.__file__).with_name("evidence") / "synthetic-retrieval-v1-observed.json"


class StudyTests(unittest.TestCase):
    def test_exact_two_wave_report_reproduces(self):
        report = study.run_study(study.FIXTURE.read_bytes(), SOURCE)
        self.assertEqual(report, json.loads(REPORT.read_bytes()))
        self.assertEqual((report["outcome"], report["model_performance"]), ("passed", "not_run"))
        for method, gains in (("improved-retrieval", 9), ("knowledge-organization", 3)):
            waves = report["observed"][method]["waves"]
            self.assertEqual([r["counts"]["gain"] for r in waves], [gains, gains])
            self.assertTrue(all(r["counts"]["protected_loss"] == 0 for r in waves))

    def test_changed_expected_outcome_is_detected_without_rewriting_observed_pairs(self):
        fixture = json.loads(study.FIXTURE.read_bytes())
        fixture["expected"]["improved-retrieval"]["gain"] = 10
        report = study.run_study(json.dumps(fixture).encode(), SOURCE)
        self.assertEqual(report["outcome"], "failed")
        self.assertEqual(report["observed"]["improved-retrieval"]["waves"][0]["counts"]["gain"], 9)
