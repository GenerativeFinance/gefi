import json
from pathlib import Path
import unittest

from intelligence.engineering_evaluation import study

_PAST_SOURCE = "5eb310b29695dc058c1b275b821336400a1fdefd"
_RETAINED = Path(study.__file__).with_name("evidence") / "l2-synthetic-v1-observed.json"


class FrozenQualificationStudyTests(unittest.TestCase):
    def test_exact_report_replay(self):
        actual = study.run_study(study.FIXTURE.read_bytes(), _PAST_SOURCE)
        self.assertEqual(actual, json.loads(_RETAINED.read_bytes()))
        self.assertEqual(len(actual["results"]), 6)
        self.assertTrue(all(item["matched"] for item in actual["results"]))
        self.assertTrue(all(item["observed"]["promotion_authorized"] is False for item in actual["results"]))

    def test_changed_predeclared_result_fails_the_drill(self):
        fixture = json.loads(study.FIXTURE.read_bytes())
        fixture["controls"][0]["expected_highest"] = 5
        modified = study.run_study(json.dumps(fixture).encode(), _PAST_SOURCE)
        self.assertEqual(modified["status"], "failed")
        self.assertFalse(modified["results"][0]["matched"])
