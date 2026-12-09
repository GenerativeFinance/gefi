import json
import shutil
import tempfile
import unittest
from pathlib import Path

import gfm61_scenario_retrieval as g


class ScenarioRetrievalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol, cls.report = g.load()

    def view(self, deal, as_of):
        return g.retrieve(self.protocol, self.report, deal, as_of)

    def test_retained_report_reproduces_byte_for_byte(self):
        self.assertEqual(g.main(["--verify"]), 0)
        retained = json.loads(g.OUTPUT.read_text())
        self.assertEqual(retained["futureInformationLeaks"], 0)
        self.assertEqual(retained["unavailableRenderedAsValue"], 0)
        self.assertEqual(retained["artifactSha256"], g.PINS)

    def test_no_view_leaks_information_published_after_its_date(self):
        for deal in self.protocol["deals"]:
            for day in g.dates_for(deal, self.report["deals"][deal["id"]]):
                view = self.view(deal["id"], day)
                self.assertEqual(g.leaks(self.protocol, view), [], f"{deal['id']}@{day}")
                self.assertEqual(g.numeric_unavailable(view), [], f"{deal['id']}@{day}")

    def test_signal_appears_only_from_its_cutoff(self):
        record = self.report["deals"]["completed"]
        before = self.view("completed", (g.date.fromisoformat(record["signalCutoff"]) - g.timedelta(days=1)).isoformat())
        self.assertEqual(before["signal"], {"status": "unavailable", "reason": "before_signal_cutoff"})
        at = self.view("completed", record["signalCutoff"])
        self.assertEqual(at["signal"]["status"], "retained")
        self.assertEqual(at["signal"]["sha256"], record["signalSha256"])

    def test_pre_announcement_source_stays_visibly_unavailable(self):
        record = self.report["deals"]["pre-public-announcement"]
        self.assertIsNone(record["signal"])
        for day in ("2027-01-01", record["signalCutoff"], self.protocol["labelCutoff"], "2028-12-31"):
            signal = self.view("pre-public-announcement", day)["signal"]
            self.assertEqual(signal, {"status": "unavailable", "reason": "no_public_announcement"})
            self.assertNotIn("spread", signal)

    def test_label_cutoff_reproduces_retained_scored_and_unscored_sets(self):
        cutoff = self.protocol["labelCutoff"]
        scored = sorted(d["id"] for d in self.protocol["deals"] if self.view(d["id"], cutoff)["scoring"]["status"] == "retained")
        self.assertEqual(scored, sorted(c["dealId"] for c in self.report["brier"]["cases"]))
        for case in self.report["brier"]["cases"]:
            self.assertEqual(self.view(case["dealId"], cutoff)["scoring"]["brier"], case["brier"])

    def test_late_label_never_becomes_scored(self):
        late = self.view("delayed-unresolved", "2027-10-01")
        self.assertEqual(late["terminal"]["status"], "completed")
        self.assertEqual(late["scoring"], {"status": "unavailable", "reason": "terminal_label_after_evaluation_cutoff"})
        self.assertEqual(self.view("delayed-unresolved", "2027-09-30")["terminal"]["status"], "unavailable")

    def test_digest_mismatch_and_unknown_deal_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "report.json"
            shutil.copy(g.REPORT, copy)
            copy.write_text(copy.read_text().replace('"passed"', '"failed"', 1))
            with self.assertRaisesRegex(g.RetrievalError, "artifact_digest_mismatch:report"):
                g.load(report_path=copy)
            with self.assertRaisesRegex(g.RetrievalError, "artifact_missing:report"):
                g.load(report_path=Path(tmp) / "absent.json")
        with self.assertRaisesRegex(g.RetrievalError, "unknown_deal:nope"):
            self.view("nope", "2027-06-01")
        with self.assertRaises(ValueError):
            self.view("completed", "not-a-date")


if __name__ == "__main__":
    unittest.main()
