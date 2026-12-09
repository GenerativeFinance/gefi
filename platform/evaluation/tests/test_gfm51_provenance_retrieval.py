"""PR-tier checks of GF-M51 provenance and per-market retrieval (#163).

The full `--verify` recomputation takes about 45 s; these tests check the stored retrieval against the
retained attempts, regenerate final-seed data digests (data only, about 1 s), rescore two development
markets live, and exercise the refusals. They never score a final-seed market.
"""
import copy
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm51_provenance_retrieval as pr  # noqa: E402
import gfm51_trend_experiment as runner  # noqa: E402
import synthetic_futures_trend_dgp as dgp  # noqa: E402

PROTOCOL = json.loads(pr.PROTOCOL.read_text())
STORED = json.loads(pr.OUTPUT.read_text())
DEV, FINAL = pr.load("development"), pr.load("final")


class Provenance(unittest.TestCase):
    def test_pins_hold(self):
        self.assertEqual(pr.check_pins()["registrationCommit"], STORED["registrationCommit"])

    def test_final_dataset_digests_regenerate_without_scoring(self):
        got = pr.dataset_provenance(PROTOCOL, FINAL, dgp)
        self.assertEqual({k: v["datasetSha256"] for k, v in got.items()}, FINAL["datasetSha256"])
        self.assertEqual(got, STORED["provenance"]["final"]["partitions"])
        hold = got["holdout"]["manifest"]
        self.assertEqual(len(hold), 80)
        self.assertTrue(all(m["bars"] == 1000 and m["rolls"] == 15 for m in hold))

    def test_changed_digest_or_generator_is_refused(self):
        bad = copy.deepcopy(FINAL)
        bad["datasetSha256"]["holdout"] = "0" * 64
        with self.assertRaisesRegex(pr.RetrievalError, "dataset_digest_mismatch:final:holdout"):
            pr.dataset_provenance(PROTOCOL, bad, dgp)
        bad = copy.deepcopy(FINAL)
        bad["generatorParamsSha256"] = "0" * 64
        with self.assertRaisesRegex(pr.RetrievalError, "generator_params_mismatch"):
            pr.dataset_provenance(PROTOCOL, bad, dgp)


class Rows(unittest.TestCase):
    def test_final_rows_are_unavailable_and_never_rescored(self):
        self.assertEqual(STORED["perMarketRows"]["final"]["status"], "unavailable")
        self.assertEqual(STORED["perMarketRows"]["final"]["retainedDecision"], "inconclusive")
        self.assertEqual(STORED["newHoldoutScores"], 0)
        with self.assertRaisesRegex(pr.RetrievalError, "sealed_final_holdout_not_rescored"):
            pr.development_rows(PROTOCOL, FINAL, dgp, runner)
        forged = {**FINAL, "stage": "development"}  # final seed under a development label
        with self.assertRaisesRegex(pr.RetrievalError, "sealed_final_holdout_not_rescored"):
            pr.development_rows(PROTOCOL, forged, dgp, runner)

    def test_stored_development_rows_reconcile_with_retained_attempt(self):
        rows = STORED["perMarketRows"]["development"]["rows"]
        self.assertEqual(STORED["perMarketRows"]["development"]["parameters"], DEV["selection"]["chosen"])
        checks = pr.reconcile(PROTOCOL, DEV, rows, runner.bootstrap)
        self.assertTrue(all(c["reproduced"] for c in checks.values()))

    def test_two_development_markets_rescore_identically(self):
        ids = {"HO-M000", "NU-M007"}
        live = pr.development_rows(PROTOCOL, DEV, dgp, runner, ids=ids)["rows"]
        stored = {r["id"]: r for v in STORED["perMarketRows"]["development"]["rows"].values() for r in v}
        for rows in live.values():
            for r in rows:
                self.assertEqual(r, stored[r["id"]])

    def test_altered_row_is_refused(self):
        rows = copy.deepcopy(STORED["perMarketRows"]["development"]["rows"])
        rows["holdout"][3]["sharpeDifference"] += 1e-9
        with self.assertRaisesRegex(pr.RetrievalError, "mismatch:holdout"):
            pr.reconcile(PROTOCOL, DEV, rows, runner.bootstrap)
        rows = copy.deepcopy(STORED["perMarketRows"]["development"]["rows"])
        rows["nullHoldout"].pop()
        with self.assertRaisesRegex(pr.RetrievalError, "row_count_mismatch:nullHoldout"):
            pr.reconcile(PROTOCOL, DEV, rows, runner.bootstrap)


class Pins(unittest.TestCase):
    def test_missing_or_changed_pinned_file_is_refused(self):
        pins = json.loads(pr.PINS.read_text())
        target = "platform/evaluation/results/gfm51-trend-following/final-attempt-1.json"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for path in pins["files"]:
                (root / path).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(pr.ROOT / path, root / path)
            pr.check_pins(root)
            (root / target).write_bytes((root / target).read_bytes().replace(b'"inconclusive"', b'"passed"', 1))
            with self.assertRaisesRegex(pr.RetrievalError, "artifact_digest_mismatch"):
                pr.check_pins(root)
            (root / target).unlink()
            with self.assertRaisesRegex(pr.RetrievalError, "artifact_missing"):
                pr.check_pins(root)


if __name__ == "__main__":
    unittest.main()
