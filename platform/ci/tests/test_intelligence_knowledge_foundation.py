"""The foundation receipt never turns missing, skipped or failed evidence into a pass (#1593 to #1597, #1629)."""
import copy
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import canonical  # noqa: E402
from intelligence.knowledge import ci24, foundation  # noqa: E402
from intelligence.knowledge.admission import Refused  # noqa: E402

SHA = "a" * 40
SAMPLE = '''
import unittest
class Mixed(unittest.TestCase):
    def test_passes(self): pass
    def test_fails(self): self.fail()
    def test_errors(self): raise ValueError
    def test_skips(self): self.skipTest("no tool")
    @unittest.expectedFailure
    def test_expected(self): self.fail()
    @unittest.expectedFailure
    def test_unexpected(self): pass
    def test_one_bad_part(self):
        for part in (1, 2):
            with self.subTest(part=part): self.assertEqual(part, 2)
    def test_one_skipped_part(self):
        with self.subTest(part=1): self.skipTest("no tool")
class NoSetup(unittest.TestCase):
    @classmethod
    def setUpClass(cls): raise RuntimeError
    def test_never_ran(self): pass
'''


def passing():
    results = {}
    for module in foundation.MODULES:
        suite = unittest.defaultTestLoader.loadTestsFromName(f"tests.test_intelligence_{module}")
        results[module] = dict.fromkeys(foundation._cases(suite), "passed")
    return results


class Receipt(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path[:0] = [str(ci24.ROOT / "platform" / "ci"), str(ci24.ROOT / "platform" / "ci" / "tests")]
        cls.results = passing()

    def test_every_named_case_and_module_exists(self):
        receipt = foundation.evidence(self.results, SHA)
        self.assertFalse([test for module in self.results.values() for test in module if "_FailedTest" in test])
        self.assertEqual({name: item["not_passed"] for name, item in receipt["threats"].items() if item["not_passed"]}, {})
        self.assertTrue(receipt["all_passed"])
        self.assertEqual(receipt["tests"], sum(map(len, self.results.values())))

    def test_it_covers_the_owned_issues_and_threats_and_claims_no_review(self):
        receipt = foundation.evidence(self.results, SHA)
        self.assertEqual(sorted(map(int, receipt["issues"])), [n for n in range(1605, 1630) if n not in (1609, 1615)])
        self.assertEqual(set(receipt["threats"]), {"unauthorized_access", "bad_signatures", "malformed_artifacts", "poisoned_metadata",
                                                   "duplicate_delivery", "revoked_material", "compromised_collector"})
        self.assertTrue(all(item["works"] and item["refused"] for item in receipt["threats"].values()))
        self.assertEqual({item["independent_review"] for item in receipt["issues"].values()} | {receipt["independent_review"]}, {"pending"})

    def test_one_test_that_did_not_pass_blocks_its_issues_and_threats(self):
        name = "tests.test_intelligence_ingest_auth.Forgery.test_forged_and_wrong_key_signatures"
        for outcome in ("failed", "skipped", "missing", None):
            results = copy.deepcopy(self.results)
            if outcome:
                results["ingest_auth"][name] = outcome
            else:
                del results["ingest_auth"][name]  # renamed: the issue has one test less, and the threat still names it
            receipt = foundation.evidence(results, SHA)
            with self.subTest(outcome=outcome):
                self.assertFalse(receipt["all_passed"])
                self.assertEqual(receipt["threats"]["bad_signatures"]["outcome"], "blocked")
                self.assertEqual(receipt["issues"]["1618"]["outcome"], "blocked" if outcome else "passed")
                self.assertEqual(receipt["issues"]["1605"]["outcome"], "passed")

    def test_a_module_without_results_blocks(self):
        for empty in ({}, None):
            results = {**self.results, "backfill": empty} if empty is not None else {k: v for k, v in self.results.items() if k != "backfill"}
            self.assertEqual(foundation.evidence(results, SHA)["issues"]["1613"]["not_passed"], {"backfill": "missing"})

    def test_the_digest_covers_the_whole_receipt(self):
        receipt = foundation.evidence(self.results, SHA)
        digest = receipt.pop("receipt_sha256")
        self.assertEqual(canonical.digest(receipt), digest)
        self.assertNotEqual(foundation.evidence(self.results, "b" * 40)["receipt_sha256"], digest)


class Running(unittest.TestCase):
    def test_each_kind_of_result_is_read_for_what_it_is(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "foundation_sample.py").write_text(textwrap.dedent(SAMPLE))
            sys.path.insert(0, folder)
            self.addCleanup(sys.modules.pop, "foundation_sample", None)
            self.addCleanup(sys.path.remove, folder)
            outcomes = foundation.run_module("foundation_sample")
        by_name = {name.removeprefix("foundation_sample."): outcome for name, outcome in outcomes.items()}
        setup = by_name.pop("setUpClass (foundation_sample.NoSetup)")
        self.assertEqual((setup, by_name), ("failed", {
            "Mixed.test_passes": "passed", "Mixed.test_fails": "failed", "Mixed.test_errors": "failed", "Mixed.test_skips": "skipped",
            "Mixed.test_expected": "skipped", "Mixed.test_unexpected": "failed", "Mixed.test_one_bad_part": "failed",
            "Mixed.test_one_skipped_part": "skipped", "NoSetup.test_never_ran": "missing"}))

    def test_a_module_that_cannot_be_imported_is_a_failure(self):
        self.assertEqual(set(foundation.run_module("tests.no_such_module").values()), {"failed"})

    def test_an_edited_worker_or_contract_is_not_the_named_commit(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            worker = root / "infrastructure/cloudflare/intelligence/workers/gate.ts"
            worker.parent.mkdir(parents=True)
            worker.write_text("export {};\n")

            def git(*args):
                return subprocess.run(["git", "-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                                      check=True, capture_output=True, text=True).stdout.strip()
            git("init", "-q")
            git("add", "-A")
            git("commit", "-qm", "fixture")
            sha = git("rev-parse", "HEAD")
            ci24.verify_source(sha, root)
            git("update-index", "--assume-unchanged", str(worker.relative_to(root)))
            worker.write_text("export const open = true;\n")
            self.assertEqual(git("status", "--porcelain"), "")
            with self.assertRaisesRegex(Refused, "qualification_source_unverified"):
                ci24.verify_source(sha, root)


if __name__ == "__main__":
    unittest.main()
