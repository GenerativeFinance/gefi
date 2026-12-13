"""#123: the workspace alert-review fixture is an exact projection of the retained trace."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import gfm10_alert_review_fixture as fixture

COMMITTED = Path(__file__).resolve().parents[2] / "apps/web/src/lib/m8/fraud-alert-review-fixture.json"


class AlertReviewFixtureTest(unittest.TestCase):
    def test_committed_fixture_matches_retained_trace(self):
        self.assertEqual(json.loads(COMMITTED.read_text()), fixture.build_fixture())

    def test_delayed_label_is_unadmitted_and_ledger_is_retained(self):
        built = fixture.build_fixture()
        alerts = {a["transactionId"]: a for a in built["alerts"]}
        self.assertEqual(list(alerts), ["T_H", "T_M", "T_B"])
        late = alerts["T_B"]
        self.assertIsNone(late["labelAtEvaluationEnd"])
        self.assertEqual(late["delayedLabel"], {"label": "fraud", "labelledAt": built["evaluationEnd"]})
        self.assertEqual((late["ruleScore"], late["reasons"], late["subgraphEdgeIds"]), (0, [], []))
        self.assertEqual(built["retainedLedger"],
                         {"effectiveAlerts": 3, "truePositives": 1, "falsePositiveReviewVolume": 1, "alertedUnlabelled": 1})
        self.assertEqual(built["escalation"], "not_supported_research_only")

    def test_cited_evidence_edges_precede_each_alerted_payment(self):
        result, _ = fixture.load_retained()
        row = next(r for r in result["rows"] if r["caseId"] == fixture.CASE_ID)
        self.assertEqual(row["mechanicalIntervention"]["changedEdges"], [])
        case = next(c for c in json.loads((fixture.ROOT / "fixtures" / "gfm10-development-trace-v1.json").read_text())["cases"]
                    if c["id"] == fixture.CASE_ID)
        edge_at = {e["id"]: e["at"] for e in case["input"]["edges"]}
        payment_at = {t["transactionId"]: t["at"] for t in row["targets"]}
        cited = 0
        for alert in fixture.build_fixture()["alerts"]:
            for edge in {e for r in alert["reasons"] for e in r["supportingEdgeIds"]} | set(alert["subgraphEdgeIds"]):
                self.assertLess(edge_at[edge], payment_at[alert["transactionId"]], (alert["transactionId"], edge))
                cited += 1
        self.assertGreater(cited, 0)

    def _copy(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        for name in ("result.json", "receipt.json"):
            shutil.copy(fixture.ATTEMPT / name, tmp / name)
        return tmp

    def test_refuses_changed_result(self):
        attempt = self._copy()
        data = json.loads((attempt / "result.json").read_text())
        data["rows"][12]["observed"]["ranking"][2]["label"] = "fraud"
        (attempt / "result.json").write_text(json.dumps(data, indent=2))
        with self.assertRaisesRegex(fixture.RetainedEvidenceMismatch, "result bytes"):
            fixture.build_fixture(attempt)

    def test_refuses_changed_receipt(self):
        attempt = self._copy()
        (attempt / "receipt.json").write_bytes((attempt / "receipt.json").read_bytes() + b" ")
        with self.assertRaisesRegex(fixture.RetainedEvidenceMismatch, "receipt bytes"):
            fixture.build_fixture(attempt)


if __name__ == "__main__":
    unittest.main()
