"""The GF-M10 (#123) alert decision histories are an exact projection of the retained trace."""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gfm10_alert_history_fixture as history  # noqa: E402

FIXTURE = Path(__file__).resolve().parents[2] / "apps" / "web" / "src" / "lib" / "m8" / "fraud-alert-history-fixture.json"


class AlertHistoryFixtureTest(unittest.TestCase):
    def test_committed_fixture_is_the_projection_of_the_retained_trace(self):
        self.assertEqual(json.loads(FIXTURE.read_text()), history.build_fixture())

    def test_decision_time_evidence_never_contains_a_bridge_at_or_after_the_decision(self):
        fixture = history.build_fixture()
        bridges = {item["id"]: item for item in fixture["histories"] if item["bridge"]}
        self.assertEqual(set(bridges), {"bridge-before", "bridge-at-decision", "bridge-after"})
        for item in bridges.values():
            used = {edge for point in item["decision"]["points"] for edge in point["supportingEdgeIds"]}
            admitted_before = item["bridge"]["at"] < item["decision"]["at"]
            self.assertEqual("TRAIN_BRIDGE" in used, admitted_before, item["id"])
            self.assertEqual(item["separationAtDecision"]["status"],
                             "holdout_connected_to_training" if admitted_before else "disconnected_holdout_verified")
            # The later cutoff sees the bridge in every case; the decision's score is the same either way.
            self.assertEqual(item["separationLater"]["status"], "holdout_connected_to_training")
            self.assertEqual(item["separationLater"]["pathEdgeIds"], ["TRAIN_BRIDGE", "H_D"])
            self.assertEqual(item["decision"]["ruleScore"], 5)
            if not admitted_before:
                self.assertEqual(item["separationAtDecision"]["withheldPathEdgeIds"], ["TRAIN_BRIDGE", "H_D"])

    def test_the_late_adjudication_is_unknown_at_evaluation(self):
        late = history.build_fixture()["histories"][-1]
        self.assertEqual(late["id"], "late-label")
        self.assertIsNone(late["decision"]["label"])
        self.assertFalse(late["decision"]["labelAvailable"])
        self.assertEqual(late["lateLabel"], {"label": "fraud", "labelledAt": late["evaluationEnd"]})

    def test_changed_retained_bytes_are_refused(self):
        for name in ("result.json", "receipt.json"):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                attempt = Path(directory) / "attempt-1"
                shutil.copytree(history.ATTEMPT, attempt)
                path = attempt / name
                path.write_bytes(path.read_bytes() + b" ")
                with self.assertRaisesRegex(history.RetainedEvidenceMismatch, "pinned digest"):
                    history.build_fixture(attempt)

    def test_a_label_admitted_before_evaluation_end_is_not_presented_as_late(self):
        original = history.load_retained

        def early(attempt=history.ATTEMPT):
            result, receipt = original(attempt)
            for row in result["rows"]:
                if row["caseId"] == "late-label-at-evaluation-end":
                    row["mechanicalIntervention"]["changedLabels"][0]["labelledAt"] = "2026-11-02T09:29:59Z"
            return result, receipt

        with mock.patch.object(history, "load_retained", early):
            with self.assertRaisesRegex(history.RetainedEvidenceMismatch, "exactly at evaluation end"):
                history.build_fixture()


if __name__ == "__main__":
    unittest.main()
