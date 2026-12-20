import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from intelligence.repair import benchmark, retrieval
from intelligence import manifest
from intelligence.repair.history import Target, observe


class FixtureRetrieval(unittest.TestCase):
    def setUp(self):
        self.target = benchmark.TARGET
        self.revision = benchmark.REVISION

    def lookup(self, lessons, **options):
        arguments = {"target": self.target, "revision": self.revision, "revoked": set(),
                     "admitted": {row["receipt"]["receipt_sha256"] for row in lessons}, "locate": benchmark._locator}
        return retrieval.retrieve(lessons, **(arguments | options))

    def test_revision_and_authorization_distinguish_negative_and_positive_states(self):
        labels = ["proposed", "merged", "failed", "verified"]
        lessons = [benchmark._lesson("case", label, label, "current") for label in labels]
        stale = benchmark._lesson("case", "stale", "verified", "stale")
        foreign = benchmark._lesson("case", "foreign", "verified", "other_symbol")
        good = lessons[-1]["receipt"]["receipt_sha256"]
        result = self.lookup([*lessons, stale, foreign, lessons[-1]])
        self.assertEqual(result["correction"], good)
        self.assertEqual([item["state"] for item in result["items"]],
                         ["independently_reproduced_correction", "unsuccessful_repair", "merged_fix", "proposed_fix"])
        self.assertEqual(result["excluded"], {"context_mismatch": 2, "duplicate": 1})
        self.assertIsNone(self.lookup(lessons, revoked={good})["correction"])
        self.assertEqual(self.lookup(lessons, revoked=None)["state"], "authority_unavailable")
        self.assertEqual(self.lookup(lessons, admitted=set())["excluded"], {"unadmitted": 4})
        self.assertEqual(self.lookup(lessons, locate=lambda *_: None)["state"], "context_unavailable")

    def test_mutated_receipt_is_excluded_even_when_its_original_digest_is_admitted(self):
        entry = benchmark._lesson("case", "candidate", "merged", "current")
        entry["receipt"]["state"] = "independently_reproduced_correction"
        result = self.lookup([entry])
        self.assertEqual(result["excluded"], {"invalid": 1})
        self.assertEqual(result["items"], [])

    def test_observed_failure_can_be_displayed_without_granting_correction(self):
        attribution = {"repository": "GenerativeFinance/gefi", "sha": self.revision,
                       "run_id": "100", "run_attempt": 1, "job": "python"}
        report = {"lane": "python", "revision": self.revision, "status": "failed", "dirty": False,
                  "source_sha256": "e" * 64, "producer": {"run_id": "100", "run_attempt": "1", "job": "python"},
                  "checks": [{"name": self.target.check, "status": "failed", "reason": "test_failed: fixture log"}]}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "python.json").write_text(json.dumps(report))
            (root / manifest.MANIFEST_NAME).write_text(json.dumps(manifest.build(root, "python", attribution)))
            receipt = observe(root, attribution, self.target, conclusion="failure")
        outcome = self.lookup([{"receipt": receipt, "locator": benchmark._locator(self.revision, self.target)}])
        self.assertEqual(outcome["items"][0]["state"], "observed_failure")
        self.assertIsNone(outcome["correction"])
        self.assertNotIn("fixture log", json.dumps(outcome))

    def test_preregistered_study_matches_the_hand_authored_outcomes(self):
        plan = json.loads(benchmark.PLAN.read_bytes())
        result = benchmark.evaluate(plan)
        self.assertEqual(result["measurements"]["receipt_aware"],
                         {"correct": 8, "sample_size": 8, "known_failed_suggestion_count": 0,
                          "wrong_suggestion_count": 0, "unresolved_repair_count": 0})
        self.assertEqual(result["measurements"]["baseline"],
                         {"correct": 1, "sample_size": 8, "known_failed_suggestion_count": 2,
                          "wrong_suggestion_count": 7, "unresolved_repair_count": 4})
        self.assertEqual(result["human_resolution_time"], "unmeasured")


class GitApplicability(unittest.TestCase):
    def test_real_symbol_is_commit_pinned_and_changed_source_does_not_match(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)

            def git(*args):
                return subprocess.check_output(["git", "-C", directory, *args], stderr=subprocess.DEVNULL, text=True).strip()

            git("init", "-q")
            git("config", "user.name", "fixture")
            git("config", "user.email", "fixture@example.test")
            path = root / "platform" / "example.py"
            path.parent.mkdir()
            path.write_text("def target():\n    return 1\n", encoding="utf-8")
            git("add", str(path))
            git("commit", "-qm", "First fixture")
            first = git("rev-parse", "HEAD")
            target = Target("python", "suite", "test-target", "platform/example.py", "target")
            original = retrieval.git_locator(root, first, target)
            self.assertIsNotNone(original)
            path.write_text("def target():\n    return 2\n", encoding="utf-8")
            git("commit", "-qam", "Change fixture")
            second = git("rev-parse", "HEAD")
            self.assertNotEqual(original["blob"], retrieval.git_locator(root, second, target)["blob"])
            self.assertEqual(original, retrieval.git_locator(root, first, target))
