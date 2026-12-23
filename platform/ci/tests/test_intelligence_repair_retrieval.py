import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from intelligence.repair import benchmark, retrieval
from intelligence import manifest
from intelligence.repair.history import Target, observe, repair, replay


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

    def outcome(self, passed, evidence, revision="9" * 40, **extra):
        """A repair of the same failure, hand-built so each component digest is known."""
        def run(commit, ok, digest):
            return replay(target=self.target, revision=commit, fixture_sha256="a" * 64, environment_sha256="b" * 64,
                          evidence_sha256=digest * 64, executor="fixture-replay",
                          counts={"collected": 1, "passed": int(ok), "failed": int(not ok), "skipped": 0})
        receipt = repair(run(self.revision, False, "1"), candidate_revision=revision, author="fixture-author",
                         after=run(revision, passed, evidence), reviewer="fixture-review", **extra)
        return {"receipt": receipt, "locator": benchmark._locator(self.revision, self.target)}

    def test_revoking_any_evidence_a_lesson_rests_on_withholds_the_lesson(self):
        lesson = self.outcome(True, "2", merge={"revision": "9" * 40, "pull_request": 1, "record_sha256": "c" * 64},
                              cause={"category": "timing", "evidence_sha256": "d" * 64})
        receipt = lesson["receipt"]
        self.assertEqual(self.lookup([lesson])["correction"], receipt["receipt_sha256"])
        rests_on = {"before": receipt["before"]["receipt_sha256"], "after": receipt["after"]["receipt_sha256"], "before log": "1" * 64,
                    "after log": "2" * 64, "fixture": "a" * 64, "environment": "b" * 64, "merge": "c" * 64, "cause": "d" * 64}
        for name, digest in rests_on.items():
            with self.subTest(name):
                result = self.lookup([lesson], revoked={digest})
                self.assertEqual((result["items"], result["correction"], result["excluded"]), ([], None, {"revoked_evidence": 1}))
        self.assertEqual(self.lookup([lesson], revoked=["e" * 64])["correction"], receipt["receipt_sha256"])

    def test_a_fix_that_also_failed_is_contested_even_when_the_failure_is_past_the_limit(self):
        fixed, failed = self.outcome(True, "2"), self.outcome(False, "3")
        other = self.outcome(True, "4", revision="8" * 40)
        digest = fixed["receipt"]["receipt_sha256"]
        for limit, omitted in ((10, 0), (1, 1)):
            result = self.lookup([fixed, failed], limit=limit)
            self.assertEqual((result["correction"], result["contested"], result["omitted"]), (None, [digest], omitted))
        # An uncontested correction of the same failure is still served, and a revoked failure contests nothing.
        self.assertEqual(self.lookup([fixed, failed, other])["correction"], other["receipt"]["receipt_sha256"])
        withdrawn = self.lookup([fixed, failed], revoked={failed["receipt"]["receipt_sha256"]})
        self.assertEqual((withdrawn["correction"], withdrawn["contested"]), (digest, []))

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
