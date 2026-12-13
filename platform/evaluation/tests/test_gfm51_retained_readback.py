"""Retained evidence only: no final population generation, producer call or scoring."""
import copy
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import gfm51_retained_readback as r

P = json.loads((r.ROOT / r.PROTOCOL).read_bytes())
REPORT = json.loads((r.ROOT / r.RESULTS / "final-attempt-1.json").read_bytes())


class RetainedReadback(unittest.TestCase):
    def changed(self, change, code):
        value = copy.deepcopy(REPORT)
        change(value)
        with self.assertRaisesRegex(ValueError, code):
            r.audit_attempt(P, value)

    def test_pinned_bytes_and_both_attempts_read_without_scoring(self):
        out = r.readback()
        self.assertEqual(out["finalDecision"], "inconclusive")
        self.assertEqual(out["newHoldoutScores"], 0)
        self.assertEqual([a["stage"] for a in out["attempts"]], ["development", "final"])
        self.assertTrue(all(a["admission"] == "not_admitted" and a["startedAt"] is None for a in out["attempts"]))
        self.assertEqual(out["sourceHistory"], "not_checked_requires_full_git_history")
        recorded = json.loads((r.ROOT / r.RESULTS / "retained-readback.json").read_bytes())
        self.assertEqual(recorded["sourceHistory"], "verified")
        recorded["sourceHistory"] = out["sourceHistory"]
        self.assertEqual(out, recorded)

    def test_every_missing_and_changed_artifact_is_refused(self):
        pins = json.loads(r.PINS.read_bytes())["files"]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for path in pins:
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(r.ROOT / path, target)
            for path in pins:
                target = root / path
                original = target.read_bytes()
                target.unlink()
                # Missing attempt files also alter the frozen attempt set.
                with self.assertRaisesRegex(ValueError, "artifact_missing|retained_attempt_set"):
                    r.readback(root, verify_git=False)
                target.write_bytes(original + b" ")
                with self.assertRaisesRegex(ValueError, "artifact_digest_mismatch"):
                    r.readback(root, verify_git=False)
                target.write_bytes(original)
            self.assertEqual(r.readback(root, verify_git=False)["finalDecision"], "inconclusive")
            (root / r.RESULTS / "final-attempt-2.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "retained_attempt_set"):
                r.readback(root, verify_git=False)

    def test_training_nomination_and_candidate_population(self):
        for change, code in [
            (lambda x: x["selection"].update(chosen=x["selection"]["grid"][0]["parameters"]), "selection_identity"),
            (lambda x: x["holdout"]["parameters"].update(slowBars=120), "selection_identity"),
            (lambda x: x["selection"]["grid"][0].update(markets=39), "training_population"),
            (lambda x: x["selection"]["grid"].reverse(), "candidate_grid"),
            (lambda x: x["selection"].update(rule="maximize held-out return"), "selection_rule"),
        ]:
            with self.subTest(code=code):
                self.changed(change, code)

    def test_population_version_protocol_and_environment_mismatches(self):
        cases = [
            (lambda x: x["population"]["holdout"].update(markets=79), "population_count"),
            (lambda x: x.update(seed=5101), "seed_identity"),
            (lambda x: x.update(protocolSha256="0"*64), "protocol_digest"),
            (lambda x: x.update(protocolId="another-study"), "protocol_identity"),
            (lambda x: x["producerVersions"].update({"gefi_quant.trend_following": "trend-following-2.0.0"}), "version_identity"),
            (lambda x: x.update(environment={}), "environment_missing"),
            (lambda x: x.update(treeDirty=True), "dirty_attempt"),
        ]
        for change, code in cases:
            with self.subTest(code=code):
                self.changed(change, code)

    def test_retained_status_cannot_be_promoted_to_pass(self):
        self.changed(lambda x: x["contract"]["states"].update(computation="passed"), "retained_decision")
        self.changed(lambda x: x["contract"]["criterionOutcomes"].update({"sharpe-difference": "passed"}), "criterion_decision")

    def test_missing_or_mismatched_metric_and_interval(self):
        self.changed(lambda x: x["contract"]["metrics"].pop(), "metric_count")
        idx = next(i for i, m in enumerate(REPORT["contract"]["metrics"]) if m["id"] == "sharpe-difference")
        self.changed(lambda x: x["contract"]["metrics"][idx].update(interval=[0.01, 0.3]), "metric_projection")
        self.changed(lambda x: x["metrics"]["sharpe-difference"].update(denominator=79), "metric_projection")
        self.changed(lambda x: x["bootstrap"].update(seed=51), "bootstrap_identity")

    def test_window_and_membership_are_declared_not_observed(self):
        out = r.audit_attempt(P, REPORT)
        self.assertEqual(out["chosen"], {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 250})
        self.assertEqual(out["declaredWindow"]["firstExposureIndex"], 250)
        self.assertEqual(out["declaredWindow"]["scoredIntervalsPerMarket"], 749)
        self.assertEqual(out["declaredMembership"]["holdout"]["ids"], [f"HO-M{i:03d}" for i in range(80)])
        groups = [set(v["ids"]) for v in out["declaredMembership"].values()]
        self.assertFalse(any(a & b for i, a in enumerate(groups) for b in groups[i+1:]))
        self.assertIn("no archived per-market rows", out["membershipEvidence"])
        self.assertIn("not recomputed", out["intervalEvidence"])

    def test_primary_interval_and_smallest_positive_threshold_are_preserved(self):
        out = r.audit_attempt(P, REPORT)
        self.assertEqual(out["primary"]["value"], 0.057642915458113925)
        self.assertEqual(out["primary"]["interval"], [-0.16637651784937882, 0.29085863921150834])
        criterion = P["criteria"][0]
        metric = out["primary"]
        self.assertEqual(criterion["threshold"], float.fromhex("0x0.0000000000001p-1022"))
        self.assertEqual(r.outcome(criterion, metric), "inconclusive")
        self.assertEqual(r.outcome(criterion, {**metric, "value": 0, "interval": [-0.1, 0]}), "failed")
        self.assertEqual(r.outcome(criterion, {**metric, "interval": [5e-324, 0.1]}), "passed")

    def test_cost_and_baseline_assumptions_are_not_expanded(self):
        out = r.audit_attempt(P, REPORT)
        self.assertEqual(out["costs"]["costBpsPerUnitTurnover"], 5)
        self.assertEqual(out["costs"]["ratePerUnitTurnover"], "1/2000")
        self.assertIn("same window", out["costs"]["baselineEntry"])
        self.assertIn("financing", out["costs"]["notMeasured"])

    def test_input_immutability(self):
        before = copy.deepcopy((P, REPORT))
        r.audit_attempt(P, REPORT)
        self.assertEqual((P, REPORT), before)

    def test_readback_cannot_generate_or_rescore_the_final_holdout(self):
        import gfm51_trend_experiment as original
        refusal = AssertionError("retained-only readback must not execute models")
        with patch.object(original, "run", side_effect=refusal), \
             patch.object(original, "score_market", side_effect=refusal), \
             patch.object(original, "bootstrap", side_effect=refusal), \
             patch.object(original.dgp, "population", side_effect=refusal), \
             patch.object(original.dgp, "market", side_effect=refusal), \
             patch.object(original.tf, "trend_following", side_effect=refusal):
            self.assertEqual(r.readback()["finalDecision"], "inconclusive")


if __name__ == "__main__":
    unittest.main()
