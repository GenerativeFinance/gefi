"""Regressions found in the review of INT-06, INT-07, INT-09, INT-11 and INT-12. Run from `platform/ci`:

    PYTHONPATH=.:tests python3 -m unittest tests.test_intelligence_repair_evaluation_hardening
"""
import copy
from dataclasses import replace
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import test_intelligence_continual_adaptation_lifecycle as lifecycle_tests
import test_intelligence_continual_adaptation_promotion as promotion
import test_intelligence_engineering_evaluation_level_ledger as level_tests
import test_intelligence_engineering_evaluation_review as review_tests
import test_intelligence_local_runtime_qualification as qualification_tests
import test_intelligence_local_runtime_registry as registry_tests
from intelligence.continual_adaptation import curriculum
from intelligence.continual_adaptation.contracts import Refused
from intelligence.continual_adaptation.repair_lessons import withdrawals
from intelligence.engineering_evaluation import custody
from intelligence.engineering_evaluation.common import Denied
from intelligence.engineering_evaluation.evidence_links import EvidenceLinks, void_scores
from intelligence.engineering_evaluation.level_ledger import LevelLedger
from intelligence.repair import history
from intelligence.repair.retrieval import retrieve
from intelligence.repo_index import graph, incremental, index, migrations, source, store
from local_runtime import qualification, registry, runtime
from local_runtime.common import Refusal


def temporary(case):
    directory = tempfile.TemporaryDirectory()
    case.addCleanup(directory.cleanup)
    return Path(directory.name)


class Levels(unittest.TestCase):
    def setUp(self):
        self.ledger = LevelLedger(temporary(self) / "levels.sqlite", **level_tests.ROLES)
        self.plan = level_tests.plan(level_tests.population())

    def record(self, observation, subject="agent"):
        return self.ledger.record(evaluator="evaluator", subject=subject, plan=self.plan, observation=observation)

    def promote(self, assessment, subject="agent"):
        return self.ledger.promote(human="human", subject=subject, assessment=assessment["assessment_digest"], level=2)

    def test_repeated_missing_evidence_lowers_the_level_every_time(self):
        for wall in (1, 2, 3):
            self.promote(self.record(level_tests.observe(self.plan, wall=wall)))
            self.assertEqual(self.ledger.current("agent"), 2)
            self.record(None)
            self.assertIsNone(self.ledger.current("agent"))

    def test_the_same_failing_run_counts_for_every_subject(self):
        bad = level_tests.observe(self.plan, lambda rows: rows[0].update(security_violations=1))
        self.promote(self.record(level_tests.observe(self.plan)))
        self.record(bad, "other")
        self.record(bad)
        self.assertIsNone(self.ledger.current("agent"))

    def test_passing_evidence_still_counts_once_and_a_later_gap_supersedes_it(self):
        good = level_tests.observe(self.plan)
        self.record(None)
        assessment = self.record(good)
        for subject in ("agent", "other"):
            with self.assertRaisesRegex(Denied, "level_evidence_already_recorded"):
                self.record(good, subject)
        self.record(None)
        with self.assertRaisesRegex(Denied, "level_assessment_superseded"):
            self.promote(assessment)


class Reviews(review_tests.IndependentReviewTests):
    def candidate(self, patch, proposer="agent", head=review_tests.HEAD):
        return replace(review_tests.CANDIDATE, proposer=proposer, head_sha=head, patch_sha256=hashlib.sha256(patch).hexdigest())

    def run_of(self, patch, candidate, run, tests=("passed", "passed")):
        return self.record(candidate=candidate, patch=patch,
                           manifest=review_tests.observed(run=run, candidate=candidate, tests=tests))

    def test_the_same_change_under_another_digest_is_refused(self):
        self.record(manifest=review_tests.observed(tests=("failed", "passed")))
        for suffix in (b"\n", b"\n\n"):
            patch = review_tests.PATCH + suffix
            with self.assertRaisesRegex(Denied, "candidate_patch_changed"):
                self.run_of(patch, self.candidate(patch, "other"), f"run{len(suffix)}x")

    def test_a_proposer_of_the_head_cannot_approve_it_under_another_base(self):
        ledger = review_tests.review.ReviewLedger(self.path, **{**review_tests.ROLES, "human_approvers": {"human", "agent"}})
        self.ledger = ledger
        self.record()
        patch, base = b"same head, other base", "c" * 40
        candidate = replace(self.candidate(patch, "other"), base_sha=base)
        receipt = self.run_of(patch, candidate, "run-2")
        with self.assertRaisesRegex(Denied, "independent_human_required"):
            self.approve(receipt, human="agent", candidate=candidate, patch=patch, current_base_sha=base)

    def test_a_proposer_cannot_withdraw_the_failure_of_their_own_change(self):
        candidate = self.candidate(review_tests.PATCH, "reviewer")
        failed = self.run_of(review_tests.PATCH, candidate, "run-1", ("failed", "passed"))
        with self.assertRaisesRegex(Denied, "independent_reviewer_required"):
            self.ledger.withdraw(actor="reviewer", receipt=failed)

    def test_a_leak_voids_a_pass_but_does_not_clear_a_failure(self):
        failed = self.record(manifest=review_tests.observed(tests=("failed", "passed")))
        passed = self.record(manifest=review_tests.observed(run="run-2"))
        folder = temporary(self)
        links = EvidenceLinks(folder / "links.sqlite", evaluators={"evaluator"}, revokers={"revoker"})
        links.bind(evaluator="evaluator", evidence=failed, rests_on=["1" * 64])
        levels = LevelLedger(folder / "levels.sqlite", **level_tests.ROLES)

        def void(identities):
            affected = links.withdraw(actor="revoker", identities=identities)
            for _ in range(2):  # safe to repeat
                void_scores(affected, reviews=self.ledger, reviewer="reviewer", levels=levels, revoker="revoker")

        void(["1" * 64])
        with self.assertRaisesRegex(Denied, "failed_observation_unresolved"):
            self.approve(passed)
        self.ledger.withdraw(actor="reviewer", receipt=failed)  # an explicit, independent decision
        self.approve(passed)
        links.bind(evaluator="evaluator", evidence=passed, rests_on=["2" * 64])
        void(["2" * 64])
        with self.assertRaisesRegex(Denied, "independent_receipt_unavailable"):
            self.approve(passed)


for name in [name for name in dir(review_tests.IndependentReviewTests) if name.startswith("test")]:
    setattr(Reviews, name, None)  # the shared cases already run in their own module


class Custody(unittest.TestCase):
    def test_a_prompt_cannot_carry_the_answer_of_another_version(self):
        answer = b"answer-12345678"
        for first, second in (((b"q1", answer), (b"worked example: " + answer, b"another-answer")),
                              ((b"worked example: " + answer, b"another-answer"), (b"q1", answer))):
            fixtures = custody.Custody({"custodian"})
            for version, (prompt, solution) in enumerate((first, second)):
                arguments = dict(caller="custodian", task="t", version=f"v{version}", prompt=prompt, solution=solution,
                                 evaluators={"evaluator"})
                if version:
                    with self.assertRaisesRegex(Denied, "solution_disclosed_by_prompt"):
                        fixtures.register(**arguments)
                else:
                    fixtures.register(**arguments)


class Generations(unittest.TestCase):
    setUp, prepare, approve = (getattr(promotion.PromotionTests, name) for name in ("setUp", "prepare", "approve"))

    def test_withdrawing_a_parent_or_its_design_withdraws_the_child(self):
        for what in ("generation", "design"):
            promotion.PromotionTests.setUp(self)
            parent = self.prepare("b")
            self.approve(parent)
            child = self.prepare("c", parent={**promotion.BASE, "retrieval": "b" * 64}, start=100)
            self.approve(child)
            identity = parent["generation"] if what == "generation" else parent["admitted_design"]["digest"]
            state = self.store.current()
            self.assertEqual(state["generation"], child["generation"])
            self.store.withdraw(actor="revoker", identity=identity, expected_epoch=state["epoch"])
            self.assertEqual(self.store.current()["generation"], self.root)

    def test_a_revoked_task_or_series_cannot_shape_the_curriculum(self):
        reports = lifecycle_tests.reports_of("a" * 64, fails=True)[1]
        lesson = curriculum.Lesson("valuation", lifecycle_tests.admitted(), lifecycle_tests.REPRODUCED, "approved-financial-reference")

        def build(revoked):
            return curriculum.build_curriculum(
                reports, [lesson], admitted_reports={report["digest"] for report in reports}, holdout=set(),
                reproduced_receipts={lifecycle_tests.REPRODUCED}, reviewers={"evaluator", "curator"}, revoked=revoked)

        build(set())
        for identity in (reports[0]["population"][0]["task_digest"], reports[0]["series_digest"]):
            with self.assertRaisesRegex(Refused, "gap_report_not_independently_admitted"):
                build({identity})


class Repairs(unittest.TestCase):
    target = history.Target("python", "python-ci-tests", "chk", "platform/ci/x.py", "f")
    fix = "9" * 40

    def replayed(self, revision, passed, evidence):
        return history.replay(target=self.target, revision=revision, fixture_sha256="a" * 64, environment_sha256="b" * 64,
                              evidence_sha256=evidence * 64, executor="runner",
                              counts={"collected": 1, "passed": int(passed), "failed": int(not passed), "skipped": 0})

    def attempt(self, before, passed, evidence, author="alice", reviewer=None):
        return history.repair(self.replayed(before * 40, False, evidence[0]), candidate_revision=self.fix, author=author,
                              after=self.replayed(self.fix, passed, evidence[1]), reviewer=reviewer)

    def test_a_fix_that_failed_from_another_revision_is_not_served(self):
        def locate(revision, target):
            return {"commit": revision, "path": target.path, "symbol": target.symbol}

        good, bad = self.attempt("1", True, "12", reviewer="bob"), self.attempt("2", False, "34", author="carol")
        admitted = {receipt["receipt_sha256"] for receipt in (good, bad)}
        lessons = [{"receipt": good, "locator": locate("1" * 40, self.target)},
                   {"receipt": bad, "locator": locate("2" * 40, self.target)}]
        served = retrieve(lessons, target=self.target, revision="1" * 40, admitted=admitted, revoked=set(), locate=locate)
        self.assertEqual((served["correction"], served["contested"]), (None, [good["receipt_sha256"]]))
        self.assertIn(good["receipt_sha256"], withdrawals([good, bad], admitted=admitted, revoked=set(), holdout=set()))
        revoked = {bad["receipt_sha256"]}
        served = retrieve(lessons, target=self.target, revision="1" * 40, admitted=admitted, revoked=revoked, locate=locate)
        self.assertEqual(served["correction"], good["receipt_sha256"])

    def test_letter_case_does_not_make_a_second_person(self):
        with self.assertRaisesRegex(ValueError, "reviewer_not_independent"):
            self.attempt("1", True, "12", reviewer="Alice")
        self.assertNotEqual(self.attempt("1", True, "12", author="Runner", reviewer="bob")["state"],
                            "independently_reproduced_correction")

    def test_a_check_stopped_by_cancellation_is_not_a_failure(self):
        check = {"name": "c", "status": "failed", "reason": "command_failed:-15", "counts": None}
        self.assertEqual(history._classify(check, "cancelled"), ("cancelled", None))
        self.assertEqual(history._classify(check, "failure"), ("observed_failure", "command_failed"))


class LocalRuntime(unittest.TestCase):
    def test_a_revocation_that_cannot_match_is_refused(self):
        weights = registry.weight_digest(registry_tests.DENSE)
        model = registry_tests.DENSE["model_id"]
        for fields in ({"weight_digest": weights.upper()}, {"weight_digest": "sha256:" + weights}, {"weight_digest": 5},
                       {"model_id": model, "revision": "main"}, {"model_id": [model]}, {"qualification": "a" * 64},
                       {"weight_digest": weights, "revision": "a" * 40}, {"file_sha256": []}, {"file_sha256": weights},
                       {"model_id": model, "weights_digest": weights}, {}):
            with self.subTest(fields=fields), self.assertRaisesRegex(Refusal, "revocations_malformed"):
                registry_tests.routed(registry_tests.DENSE, revocations=registry_tests.revocations({"reason": "leak", **fields}))

    def test_a_renamed_copy_of_revoked_weights_is_revoked(self):
        copied = copy.deepcopy(registry_tests.DENSE)
        copied["model_id"] = "renamed-model"
        for item in copied["weights"]:
            item["path"] = "copy-" + item["path"]
        entries = registry.Registry()
        entries.register(registry_tests.DENSE)
        entries.register(copied)
        for fields in ({"weight_digest": registry.weight_digest(registry_tests.DENSE)}, {"model_id": registry_tests.DENSE["model_id"]},
                       {"file_sha256": [registry_tests.DENSE["weights"][0]["sha256"]]}):
            decision = entries.prereview("renamed-model", copied["revision"], observed_weights=registry.validate_entry(copied)["weights"],
                                         revocations=registry_tests.revocations({"reason": "leak", **fields}))
            self.assertEqual(decision["reasons"], ["model_revoked:leak"])

    def test_wrong_types_are_refused(self):
        with self.assertRaisesRegex(Refusal, "runtime_unknown"):
            runtime.validate_spec({"schema": runtime.SCHEMA, "kind": [], "version": "1", "backend": "cpu", "offline": True})
        with self.assertRaisesRegex(Refusal, "observed_weights_malformed"):
            registry_tests.routed(registry_tests.DENSE, observed_weights=["x"])

    def test_renaming_an_exposed_task_does_not_hide_the_exposure(self):
        task = qualification_tests.SUITE["tasks"][0]
        renamed = copy.deepcopy(qualification_tests.SUITE)
        renamed["tasks"][0]["task_id"] = "renamed"
        receipt = qualification_tests.run(
            suite=renamed, exposure=qualification_tests.attestation([qualification.content_digest(task)]))
        self.assertEqual(receipt["status"], "contaminated")


class Repository(unittest.TestCase):
    def setUp(self):
        self.path = str(temporary(self))
        self.git("init", "-q")

    def git(self, *args):
        return subprocess.run(["git", "-C", self.path, "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                              check=True, capture_output=True).stdout.decode().strip()

    def commit(self, files):
        for name, text in files.items():
            path = os.path.join(os.fsencode(self.path), os.fsencode(name))
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as handle:
                handle.write(text.encode())
        self.git("add", "-A")
        self.git("commit", "-qm", "x")
        return self.git("rev-parse", "HEAD")

    def test_a_dependency_outside_the_selection_is_not_called_valid(self):
        first = self.commit({"a/x.py": "from b.y import f\ndef go():\n    return f()\n", "b/__init__.py": "",
                             "b/y.py": "from b.z import g\ndef f():\n    return g()\n", "b/z.py": "def g():\n    return 1\n"})
        second = self.commit({"b/z.py": "def g():\n    return 2\n"})
        for include, expected in ((("",), "dependency_changed"), (("a/",), "dependency_unanalysed")):
            old = incremental.build_generation(self.path, first, include)
            new = incremental.build_generation(self.path, second, include, previous=old)
            claim = {"id": "c", "evidence": index.find(old["index"], "go")}
            self.assertEqual(incremental.invalidate_claims(self.path, [claim], old, new)[0]["status"], expected)

    def test_recovery_after_a_rollback_does_not_undo_it(self):
        served = store.Store(str(temporary(self)))
        a, b, c = (served.publish(incremental.build_generation(self.path, self.commit({"a.py": f"x = {n}\n"}))) for n in range(3))
        self.assertEqual(served.rollback(), b)
        served.recover()
        self.assertEqual((served.history(), served.rollback()), ([a, b, c], a))

    def calls(self, files):
        built = graph.build_graph(self.path, self.commit(files))
        return [(edge["from"], line) for edge in built["edges"] if edge["kind"] == "call" for line in edge["lines"]]

    def test_python_names_that_a_scope_rebinds_are_not_calls_into_the_import(self):
        text = ("from m import post\n\ndef real():\n    return post()\n\ndef a(post):\n    return post()\n\ndef b():\n    post = 1\n"
                "    return post()\n\ndef c():\n    global post\n    post = post()\n\nd = [post() for post in ()]\n")
        self.assertEqual(self.calls({"m.py": "def post():\n    pass\n", "u.py": text}), [("u.py", 4), ("u.py", 15)])

    def test_typescript_rebindings_and_declarations_are_not_calls_into_the_import(self):
        text = "\n".join((
            'import { post, Kind } from "./m";',
            "post();",                                                  # 2: a call
            "export function run(post: () => void) { post(); }",
            "const f = (post: any) => post();",
            "const g = post => { post(); };",
            "class A { post() { return 1; } }",
            "interface B { post(): void }",
            "function h() { const { post } = other(); post(); }",
            "function i(kind: Kind) { return Kind(kind); }",            # 9: a call
            "const j = ok ? post() : null;",                            # 10: a call
            "for (const [k, v] of rows) post(k);",                      # 11: a call
            "test('x', async () => { post(await k()); });", ""))        # 12: a call
        module = "export function post() {}\nexport function Kind() {}\n"
        self.assertEqual(sorted(self.calls({"t/m.ts": module, "t/u.ts": text})), [("t/u.ts", line) for line in (2, 9, 10, 11, 12)])

    def test_a_relative_import_above_the_repository_is_unresolved(self):
        built = graph.build_graph(self.path, self.commit({"x.py": "def h():\n    pass\n", "p/q.py": "from ....x import h\nh()\n"}))
        self.assertEqual({edge["status"] for edge in built["edges"]}, {"unresolved"})

    def test_a_sqlite_table_rebuild_is_not_an_error(self):
        built = migrations.build_migrations(self.path, self.commit({
            "db/migrations/0001_a.sql": "CREATE TABLE t (id int, a int);\nCREATE INDEX i ON t (a);\n",
            "db/migrations/0002_b.sql": "CREATE TABLE t_new (id int, a int);\nDROP TABLE t;\nALTER TABLE t_new RENAME TO t;\n"
                                        "CREATE INDEX i ON t (a);\n"}))
        self.assertEqual([found["kind"] for found in built["sets"][0]["findings"]], ["drop_table", "rename_table"])

    def test_unreadable_files_are_recorded_and_not_raised(self):
        commit = self.commit({"ok.py": "x = 1\n", "deep.py": "x = " + "-" * 200_000 + "1\n", "nul.py": "x = 1\0\n",
                              "cr.py": "a = 1\rdef f():\r    return 1\r", "package.json": "[]",
                              "db/meta/_journal.json": '{"entries": [{"idx": 0, "when": 1, "tag": 7}]}'})
        states = {record["path"]: record["status"] for record in index.build_index(self.path, commit)["files"]}
        self.assertEqual([states[name] for name in ("ok.py", "deep.py", "nul.py", "cr.py")], ["ok"] + ["parse_error"] * 3)
        self.assertEqual(graph.build_graph(self.path, commit)["manifestProblems"][0]["status"], "manifest_unreadable")
        found = migrations.build_migrations(self.path, commit)["sets"][0]["findings"]
        self.assertEqual([item["kind"] for item in found], ["journal_unreadable"])

    def test_a_path_that_is_not_utf8_has_a_typed_refusal(self):
        commit = self.commit({b"\xff.py": "x = 1\n"})
        with self.assertRaises(source.SourceError) as caught:
            index.build_index(self.path, commit)
        self.assertEqual(caught.exception.code, "path_not_utf8")


if __name__ == "__main__":
    unittest.main()
