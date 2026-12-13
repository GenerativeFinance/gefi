import json
import statistics
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import gfm51_market_readback as rb
import gfm51_provenance_retrieval as retrieval


class MarketReadbackTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.record = rb.load()

    def test_mixed_request_keeps_order_partitions_and_explicit_absence(self):
        out = rb.read(self.record, "development", ["NU-M079", "ZZ-M999", "HO-M000", "TR-M001"])
        self.assertEqual([(v["id"], v["partition"]) for v in out],
                         [("NU-M079", "nullHoldout"), ("ZZ-M999", None), ("HO-M000", "holdout"), ("TR-M001", "training")])
        absent = out[1]
        self.assertEqual(absent["row"], {"status": "unavailable", "reason": "market_not_declared"})
        self.assertEqual(absent["provenance"], {"status": "unavailable", "reason": "market_not_declared"})
        self.assertEqual(out[3]["row"], {"status": "unavailable", "reason": "training_rows_not_retained"})
        self.assertEqual(out[0]["world"], "null")
        self.assertEqual(out[2]["seed"], self.record["provenance"]["development"]["seed"])

    def test_development_rows_read_back_reproduce_the_retained_aggregates(self):
        for name in rb.HELD_OUT:
            part = self.record["provenance"]["development"]["partitions"][name]
            ids = [m["id"] for m in part["manifest"]]
            out = rb.read(self.record, "development", ids)
            values = [v["row"]["sharpeDifference"] for v in out]
            self.assertEqual(statistics.mean(values), self.record["perMarketRows"]["development"]["reconciliation"][name]["mean"])
            self.assertTrue(all(v["partitionDatasetSha256"] == part["datasetSha256"] for v in out))

    def test_final_stage_returns_provenance_only_and_never_a_row(self):
        partitions = self.record["provenance"]["final"]["partitions"]
        ids = [m["id"] for part in partitions.values() for m in part["manifest"]]
        self.assertEqual(len(ids), 200)
        for view in rb.read(self.record, "final", ids):
            self.assertEqual(view["row"], {"status": "unavailable", "reason": "sealed_final_rows_not_retained"})
            self.assertEqual(len(view["provenance"]["barsSha256"]), 64)
        self.assertEqual(self.record["newHoldoutScores"], 0)

    def test_same_id_in_another_stage_is_a_provenance_mismatch(self):
        final = rb.read(self.record, "final", ["HO-M000"])[0]["provenance"]["barsSha256"]
        development = rb.read(self.record, "development", ["HO-M000"])[0]["provenance"]["barsSha256"]
        self.assertNotEqual(final, development)
        with self.assertRaisesRegex(rb.ReadbackError, "market_provenance_mismatch:development:HO-M000"):
            rb.read(self.record, "development", ["NU-M000", "HO-M000"], expected={"HO-M000": final})
        ok = rb.read(self.record, "development", ["HO-M000"], expected={"HO-M000": development})
        self.assertIn("sharpe", ok[0]["row"])

    def test_malformed_requests_are_refused(self):
        with self.assertRaisesRegex(rb.ReadbackError, "unknown_stage:validation"):
            rb.read(self.record, "validation", ["HO-M000"])
        with self.assertRaisesRegex(rb.ReadbackError, "duplicate_market_ids"):
            rb.read(self.record, "development", ["HO-M000", "HO-M000"])
        with self.assertRaisesRegex(rb.ReadbackError, "expected_digest_for_unrequested_market"):
            rb.read(self.record, "development", ["HO-M000"], expected={"HO-M001": "0" * 64})

    def test_changed_retained_file_or_attempt_pins_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "provenance-retrieval.json"
            copy.write_text(retrieval.OUTPUT.read_text().replace('"newHoldoutScores": 0', '"newHoldoutScores": 1'))
            with self.assertRaisesRegex(rb.ReadbackError, "artifact_digest_mismatch"):
                rb.load(copy)
            with self.assertRaisesRegex(rb.ReadbackError, "artifact_missing"):
                rb.load(Path(tmp) / "absent.json")
        pins = json.loads(retrieval.PINS.read_text())
        pins["files"] = {**pins["files"], "platform/evaluation/results/gfm51-trend-following/final-attempt-1.json": "0" * 64}
        with mock.patch.object(retrieval, "check_pins", return_value=pins):
            with self.assertRaisesRegex(rb.ReadbackError, "attempt_pins_changed"):
                rb.load()


if __name__ == "__main__":
    unittest.main()
