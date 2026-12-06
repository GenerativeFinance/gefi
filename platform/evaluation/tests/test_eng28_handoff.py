"""ENG-28 (#87) Session 02 handoff and post-hoc analysis 1: reproduction and fail-closed checks."""
import copy
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent / "services" / "quant-engine")]

import eng28_handoff as handoff  # noqa: E402
import eng28_failure_report as failures  # noqa: E402
import eng28_posthoc as posthoc  # noqa: E402

COMMITTED = HERE / "results" / "eng28" / "handoff"


class Eng28Handoff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h, cls.checks = handoff.load_and_build()

    def test_every_check_passes_with_counts(self):
        ids = {c["checkId"]: c["count"] for c in self.checks}
        self.assertTrue(all(c["status"] == "passed" for c in self.checks))
        self.assertEqual(ids["final-units-match-retained"], 976)
        self.assertEqual(ids["final-exclusions-verbatim"], 144)
        self.assertEqual(len({d["entity"] for d in self.h["units"] if d["stage"] == "final"}), 153)

    def test_output_reproduces_committed_files_byte_for_byte(self):
        committed = json.loads((COMMITTED / "manifest.json").read_text())
        with tempfile.TemporaryDirectory() as tmp:
            manifest = handoff.write(self.h, self.checks, Path(tmp))
            self.assertEqual(manifest, committed)
            for name in ("split.json", "units.json"):
                self.assertEqual((Path(tmp) / name).read_bytes(), (COMMITTED / name).read_bytes(), name)
            records = (Path(tmp) / "snapshot-records.jsonl").read_bytes()
            self.assertEqual(hashlib.sha256(records).hexdigest(), committed["files"]["snapshot-records.jsonl"])

    def test_known_unit_history_and_targets(self):
        unit = next(d for d in self.h["units"] if d["id"] == "e080@2025-07")
        self.assertEqual(unit["originAt"], "2025-07-01T00:00:00Z")
        self.assertEqual(unit["history"]["through"], "2025-06")
        self.assertEqual(unit["history"]["latestAvailableAt"], "2025-07-01T00:00:00Z")
        self.assertEqual(unit["targetRecordIds"], [f"e080-2025-{m:02d}" for m in range(7, 13)])
        record = next(r for r in self.h["records"] if r["id"] == "e080-2025-06")
        self.assertEqual((record["eventTime"], record["availableAt"]), ("2025-06-30T23:59:59Z", "2025-07-01T00:00:00Z"))

    def test_a_target_read_as_later_history_stays_in_test(self):
        # e080-2025-08 is a target of the 2025-07 origin and history of the 2026-01 origin.
        self.assertIn("e080-2025-08", self.h["split"]["test"])
        self.assertNotIn("e080-2025-08", self.h["split"]["context"])

    def _fails(self, mutate, check):
        h = copy.deepcopy(self.h)
        mutate(h)
        with self.assertRaisesRegex(ValueError, check):
            handoff.verify(h)

    def test_history_available_after_the_origin_fails(self):
        def late(h):
            for r in h["records"]:
                if r["id"] == "e080-2025-06":
                    r["availableAt"] = "2025-07-02T00:00:00Z"
        self._fails(late, "history-available-by-origin")

    def test_a_target_moved_to_context_fails(self):
        def move(h):
            h["split"]["test"].remove("e080-2025-08")
            h["split"]["context"].append("e080-2025-08")
        self._fails(move, "targets-stay-in-test")

    def test_a_dropped_or_relabelled_exclusion_fails(self):
        self._fails(lambda h: h["excludedUnits"]["final"].pop(), "final-exclusions-verbatim")
        self._fails(lambda h: h["excludedUnits"]["final"][0].update(reason="other"), "final-exclusions-verbatim")

    def test_a_development_entity_in_the_holdout_fails(self):
        def leak(h):
            rid = next(r for r in h["split"]["validation"] if r.startswith("e000-"))
            h["split"]["validation"].remove(rid)
            h["split"]["context"].append(rid)
        self._fails(leak, "no-entity-on-both-sides")

    def test_records_not_partitioned_fail(self):
        self._fails(lambda h: h["split"]["excluded"].pop(), "partition")


class Eng28Posthoc(unittest.TestCase):
    def setUp(self):
        self.raw = posthoc.SOURCE.read_bytes()
        self.result = json.loads(self.raw)
        self.protocol = json.loads(posthoc.PROTOCOL.read_text())

    def test_reproduces_committed_posthoc_and_stored_secondary(self):
        out = posthoc.analyse(self.result, self.protocol, hashlib.sha256(self.raw).hexdigest())
        committed = json.loads(posthoc.OUTPUT.read_text())
        # The replay identifies its current reader and retains the historical archive bytes.
        self.assertEqual(out["code"].pop("eng28_posthoc.py"), posthoc._blob(Path(posthoc.__file__)))
        committed["code"].pop("eng28_posthoc.py")
        observed_t = out["comparison"]["posthoc_entity_cluster"]["clusterRobustT"]
        committed_t = committed["comparison"]["posthoc_entity_cluster"]["clusterRobustT"]
        self.assertTrue(posthoc.same_tail_probability(observed_t.pop("pValue"), committed_t.pop("pValue")))
        self.assertEqual(out, committed)
        self.assertEqual(out["storedReproduced"]["mismatches"], [])
        self.assertFalse(out["registered"])
        self.assertEqual(out["comparison"]["posthoc_entity_cluster"]["bootstrap"]["clusters"], 153)
        self.assertEqual(out["comparison"]["posthoc_entity_cluster"]["status"], "passed")

    def test_relative_tail_tolerance_preserves_extreme_nonzero_probabilities(self):
        self.assertTrue(posthoc.same_tail_probability(1.585829190887084e-67, 1.5858291908870842e-67))
        self.assertFalse(posthoc.same_tail_probability(0.0, 1.585829190887084e-67))
        self.assertFalse(posthoc.same_tail_probability(None, 1.585829190887084e-67))
        self.assertFalse(posthoc.same_tail_probability(1.585829190887084e-66, 1.585829190887084e-67))

    def test_a_stored_result_that_does_not_reproduce_is_refused(self):
        result = copy.deepcopy(self.result)
        result["secondaryComparison"]["bootstrap"]["lower"] = -0.5
        with self.assertRaisesRegex(ValueError, "does not reproduce"):
            posthoc.analyse(result, self.protocol, "0" * 64)


class Eng28FailureReport(unittest.TestCase):
    def test_reproduces_committed_report_and_document(self):
        report = failures.load()
        self.assertEqual(report, json.loads(failures.OUTPUT.read_text()))
        self.assertEqual(failures.markdown(report), failures.DOC.read_text())

    def test_counts_against_the_retained_attempt(self):
        r = failures.load()
        self.assertEqual(r["underperformance"]["overall"]["units"], 976)
        self.assertEqual(round(r["underperformance"]["overall"]["estimate"] * 976), 156)
        self.assertEqual(r["adverseCash"]["observedCrossings"]["units"], 11)
        self.assertEqual(r["adverseCash"]["observedCrossings"]["entities"], 6)
        self.assertEqual(r["adverseCash"]["evidenceStatus"], "too_few_entities")
        self.assertIsNone(r["underperformance"]["byGroup"]["historyLength"]["under 36 months"]["interval"])

    def test_known_answer_cluster_interval(self):
        units = [{"entity": f"x{k}"} for k in range(30)]
        flags = iter([1.0] * 6 + [0.0] * 24)
        marked = [dict(u, f=next(flags)) for u in units]
        c = failures.cluster_interval(marked, lambda u: u["f"])
        self.assertAlmostEqual(c["estimate"], 0.2)
        self.assertLess(c["interval"][0], 0.2)
        self.assertGreater(c["interval"][1], 0.2)
        self.assertIsNone(failures.cluster_interval(marked[:19], lambda u: u["f"])["interval"])
        self.assertEqual([round(x, 4) for x in failures.wilson(11, 11)], [0.7412, 1.0])


if __name__ == "__main__":
    unittest.main()
