"""Release and recovery evidence readers refuse records that contradict themselves, by name.

The 13 Dec CI research replayed 37 records through three readers at 86c8b37e: 13 controls behaved, and 24
deliberately incomplete or contradictory records were counted as passing (recovery 12, aggregate fixture 8,
native distribution 4). Those records are the cases here; the aggregate fixture's eight are in
test_aggregate_fixture_gate.py beside the stub runner they need. Every real record retained in the repository
that a reader accepted before is still accepted.
"""
import ast
import json
from pathlib import Path
import re
from shutil import copytree
import tempfile
import unittest
from unittest import mock

import native_profiles
from native_profiles import ARTIFACTS, REQUIREMENT, admitted_inventory, assess_native, measured_counts, package_inventory, sha
import recovery_profile
from recovery_profile import assess_recovery
from run import ROOT, counts
from test_native_profiles import ADMITTED_OWNER, journal_migrations

DRILL_SOURCE = "90e4ea4ca6376f1aac498c5f449143651a9a1133"
DRILL = ROOT / "domain/release-assessments/90e4ea4/recovery"
VERIFIER = ROOT / "services/zk-verifier"
BAD_HASH = "0" * 64
RETAINED_STEPS = {phase: f"release recovery drill {title}" for phase, title in (
    ("rollout", "fails a candidate rollout under a configuration fault and recovers the prior release state"),
    ("prior-read", "records what the prior release's own reads changed after recovery"),
    ("rollforward", "rolls the candidate forward with its approved configuration and reads the original result"),
    ("final", "keeps audit continuity after every service read"))}


def edit(field, value):
    def mutate(root):
        path = root / "drill.json"
        report = json.loads(path.read_text())
        *parents, last = field.split(".")
        target = report
        for key in parents:
            target = target[key]
        assert target[last] != value
        target[last] = value
        path.write_text(json.dumps(report))
    return mutate


def transcript(pattern, replacement):
    def mutate(root):
        path = root / "execution.txt"
        original = path.read_text()
        changed = re.sub(pattern, replacement, original, flags=re.MULTILINE)
        assert changed != original
        path.write_text(changed)
    return mutate


def exchange(first, second):
    def mutate(root):
        a, b = root / f"drill-{first}.json", root / f"drill-{second}.json"
        one, other = a.read_bytes(), b.read_bytes()
        assert one != other
        a.write_bytes(other)
        b.write_bytes(one)
    return mutate


class RecoveryDrillRecords(unittest.TestCase):
    """The research's 17 recovery records: 5 controls and the 12 it found accepted with 15 of 15."""

    def assess(self, mutate=None, result="success"):
        # The retained receipts carry the drill suite's titles as they were at 90e4ea4; a later title edit is no defect
        # in this history. test_receipts_and_steps_follow_the_drill_script_and_suite reads the current suite.
        with tempfile.TemporaryDirectory() as temp, mock.patch.object(recovery_profile, "procedure_steps", return_value=RETAINED_STEPS):
            receipt = Path(temp) / "recovery"
            copytree(DRILL, receipt)
            # The current runner uses a dedicated Vitest integration filename.
            for path in receipt.glob("drill-*.json"):
                path.write_text(path.read_text().replace("release-recovery-drill.test.ts", "release-recovery-drill.integration.ts"))
            if mutate:
                mutate(receipt)
            return assess_recovery(receipt, {"result": result}, DRILL_SOURCE)

    def test_retained_drill_is_accepted_and_names_no_refusal(self):
        check = self.assess()
        self.assertEqual((check["status"], check["counts"], check["reason"]), ("passed", counts(15, 15), recovery_profile.REQUIREMENT))

    def test_controls_stay_refused_and_now_say_why(self):
        self.assertEqual(self.assess(result="cancelled")["reason"], "job_not_successful")
        for label, mutate, reason in (
            ("phase 6 missing", lambda d: (d / "drill-6-audit-continuity.json").unlink(), "phase_missing_or_invalid:6-audit-continuity"),
            ("migration changed prior rows", edit("rollforward.preExistingRowsChangedByMigration", ["ledger"]), "migration_changed_prior_rows"),
            ("wrong candidate revision", transcript(r"^candidate .*$", "candidate " + "0" * 40), "candidate_revision_mismatch"),
        ):
            with self.subTest(label):
                check = self.assess(mutate)
                self.assertEqual((check["status"], check["counts"], check["reason"]), ("failed", None, reason))

    def test_contradictory_records_are_refused_by_name(self):
        cases = (
            ("phase 2 and 6 receipts exchanged", exchange("2-rollout-and-recovery", "6-audit-continuity"),
             "phase_step_mismatch:2-rollout-and-recovery"),
            ("prior revision missing", transcript(r"^prior .*$", ""), "prior_revision_missing"),
            ("prior startup confirmations missing", transcript(r"^prior startup gate: passed$", ""), "prior_startup_gate_unconfirmed"),
            ("controlled rollout fault returned success", edit("rollout.smoke.runStatus", 200), "rollout_fault_not_observed"),
            ("restored state digest differs", edit("recovery.recovered.stateDigest", BAD_HASH), "restored_state_mismatch"),
            ("procedure audit digest differs", edit("recovery.procedure.snapshot.auditDigest", BAD_HASH), "procedure_snapshot_mismatch"),
            ("prior reads broke audit continuity", edit("afterPriorReads.audit.continuous", False), "audit_continuity_lost:afterPriorReads"),
            ("receipt and artifact hashes disagree", edit("rollforward.read.artifactSha256", BAD_HASH), "artifact_digest_mismatch"),
            ("review export hash changed", edit("rollforward.read.reviewExportSha256", BAD_HASH), "review_export_digest_mismatch"),
            ("anonymous read allowed", edit("rollforward.read.unauthenticated", 200), "anonymous_read_allowed"),
            ("foreign organization read allowed", edit("rollforward.read.foreignOrganization", 200), "foreign_organization_read_allowed"),
            ("final audit continuity lost", edit("final.audit.continuous", False), "audit_continuity_lost:final"),
        )
        self.assertEqual(len(cases), 12)
        for label, mutate, reason in cases:
            with self.subTest(label):
                check = self.assess(mutate)
                self.assertEqual((check["status"], check["counts"], check["reason"]), ("failed", None, reason))

    def test_neighbouring_contradictions_are_refused_too(self):
        def drop_first_audit_row(root):
            path = root / "drill.json"
            report = json.loads(path.read_text())
            del report["afterPriorReads"]["auditRowDigests"][0]
            path.write_text(json.dumps(report))

        for label, mutate, reason in (
            ("only the prior revision line removed", transcript(r"^prior [0-9a-f]{40}$", ""), "prior_revision_missing"),
            ("prior is the candidate itself", transcript(r"^prior [0-9a-f]{40}$", "prior " + DRILL_SOURCE), "prior_revision_missing"),
            ("one startup confirmation", transcript(r"^prior startup gate: passed\n\Z", ""), "prior_startup_gate_unconfirmed"),
            ("phase 3b and 4 receipts exchanged", exchange("3b-prior-read-effects", "4-rollforward"), "phase_step_mismatch:3b-prior-read-effects"),
            ("audit rows no longer extend the pre-rollout rows", drop_first_audit_row, "audit_continuity_lost:afterPriorReads"),
            ("candidate read failed", edit("rollforward.read.runStatus", 503), "candidate_read_failed"),
            ("roll-forward audit continuity lost", edit("rollforward.sincePreRollout.audit.continuous", False),
             "audit_continuity_lost:rollforward"),
        ):
            with self.subTest(label):
                self.assertEqual(self.assess(mutate)["reason"], reason)

    def test_receipts_and_steps_follow_the_drill_script_and_suite(self):
        script = (ROOT / "scripts/test-release-recovery-drill.sh").read_text()
        ran = re.findall(r"^DRILL_PHASE=([\w-]+) run_suite drill-([\w-]+) " + re.escape(recovery_profile.DRILL), script, re.MULTILINE)
        self.assertEqual({receipt: phase for phase, receipt in ran}, recovery_profile.PROCEDURE)
        self.assertEqual([receipt for _, receipt in ran], list(recovery_profile.PROCEDURE))
        steps = recovery_profile.procedure_steps()
        self.assertEqual(steps.keys(), set(recovery_profile.PROCEDURE.values()))
        self.assertEqual(len(set(steps.values())), 4)
        # Vitest's fullName: the describe title, a space, the test title, each written once in the suite.
        suite = (ROOT / "packages/db" / recovery_profile.DRILL).read_text()
        group = re.search(r'^describe\.runIf\([^\n]*?\)\("([^"]+)"', suite, re.MULTILINE).group(1)
        for phase, step in steps.items():
            self.assertTrue(step.startswith(group + " "), step)
            self.assertEqual(suite.count(f'it.runIf(phase === "{phase}")("{step[len(group) + 1:]}"'), 1, step)


FORMERLY_REQUIRED = (
    "test_changed_normal_binary", "test_crates_missing_license_text_ship_the_recovered_upstream_text",
    "test_exact_built_normal_service_and_worker_integrity", "test_first_party_components_do_not_adopt_recovered_third_party_text",
    "test_mismatched_build_identity", "test_missing_recovered_notice_in_archive_and_inventory",
    "test_missing_required_notice", "test_private_key_disguised_as_notice", "test_prohibited_dataset_fixture_even_when_declared",
    "test_prohibited_model_checkpoint_fixture", "test_recovered_notice_must_match_pinned_crate_commit_and_text",
    "test_required_release_gate_fails_unresolved_real_distribution", "test_restricted_input_inclusion",
    "test_unknown_packaged_file", "test_unlisted_locked_component", "test_witness_inclusion",
)
SCANNER = ("test_candidate_revision_scanner_loads", "test_modified_scanner_at_the_candidate_revision_is_refused",
           "test_scanner_from_another_revision_is_refused")
STALE_CANDIDATE = (
    "a matched candidate binds to its own revision and bytes", "stale tar bytes beside an older inventory are refused",
    "same-length different tar bytes are refused",
    "an inventory from another build is refused even when the report matches the tar",
    "a report from another candidate is refused", "an inventory, build receipt or report naming another revision is refused",
    "rules from a different revision than the candidate are refused",
    "modified, added or missing rule files are refused at the candidate revision", "missing evidence is refused, not assessed",
)


def python_transcript(methods, classes=None):
    """`python3 -m unittest -v` output as the hosted Python 3.12 job writes it into package-tests.txt."""
    owner = classes or {}
    lines = "".join(f"{name} (test_package.{owner.get(name, 'ExactPackageTests')}.{name}) ... ok\n" for name in methods)
    return f"{lines}\n{'-' * 70}\nRan {len(methods)} tests in 1.0s\n\nOK\n"


def spec_transcript(names, failed=()):
    """`node --test` output on the hosted Node 24.22.3 job (run 48791483907 wrote exactly these marks)."""
    lines = "".join(f"{'✖' if name in failed else '✔'} {name} (52.464812ms)\n" for name in names)
    return (f"{lines}ℹ tests {len(names)}\nℹ suites 0\nℹ pass {len(names) - len(failed)}\nℹ fail {len(failed)}\n"
            "ℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 1729.082069\n")


def tap_transcript(names, skipped=()):
    """The same run piped under Node 22, which defaults to TAP."""
    lines = "".join(f"# Subtest: {name}\nok {index} - {name}{' # SKIP' if name in skipped else ''}\n  ---\n"
                    f"  duration_ms: 101.43124\n  type: 'test'\n  ...\n" for index, name in enumerate(names, 1))
    return (f"TAP version 13\n{lines}1..{len(names)}\n# tests {len(names)}\n# suites 0\n# pass {len(names) - len(skipped)}\n"
            f"# fail 0\n# cancelled 0\n# skipped {len(skipped)}\n# todo 0\n# duration_ms 1868.556089\n")


class NativeRecords(unittest.TestCase):
    revision = "a" * 40

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def write(self, lane, name, data):
        path = self.root / f"{ARTIFACTS[lane]}-{self.revision}" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
        return path

    def check(self, lane, tier="release"):
        jobs = {name: {"result": "success"} for name in ARTIFACTS}
        return next(c for c in assess_native(self.root, jobs, self.revision, tier) if c["name"] == lane)


class DistributionRecords(NativeRecords):
    """The research's 8 distribution records, held to the suite as it stood at 86c8b37e (19 Python, 9 Node cases)."""

    def setUp(self):
        super().setUp()
        self.suite = self.root / "distribution"
        self.suite.mkdir()
        self.declare(FORMERLY_REQUIRED, SCANNER)
        (self.suite / "candidate.test.mts").write_text(
            "import test from 'node:test';\n" + "".join(f"test('{name}',()=>{{\n}});\n" for name in STALE_CANDIDATE))
        patcher = mock.patch.object(native_profiles, "DISTRIBUTION", self.suite)
        patcher.start()
        self.addCleanup(patcher.stop)
        digest = "b" * 64
        for name, data in (
            ("report.json", {"integrity": "passed", "releaseEligibility": "blocked", "normalBinarySha256": "c" * 64,
                             "artifactSha256": digest, "artifactBytes": 100}),
            ("inventory.json", {"candidate": {"sha256": digest, "bytes": 100}}),
            ("release-gate.json", {"candidateDigest": digest, "status": "blocked", "requiredGateSatisfied": False}),
        ):
            self.write("native_distribution", name, {"sourceRevision": self.revision, **data})
        self.owner = {name: "CandidateScannerBindingTests" for name in SCANNER}
        self.python, self.node = sorted(FORMERLY_REQUIRED + SCANNER), list(STALE_CANDIDATE)

    def declare(self, exact, scanner):
        def group(name, methods):
            return f"class {name}(unittest.TestCase):\n" + "".join(f"    def {method}(self):\n        pass\n\n" for method in methods)
        (self.suite / "test_package.py").write_text(
            "import unittest\n\n\n" + group("ExactPackageTests", exact) + "\n" + group("CandidateScannerBindingTests", scanner))

    def inspect(self, python=None, node=None):
        self.write("native_distribution", "package-tests.txt", python_transcript(self.python if python is None else python, self.owner))
        self.write("native_distribution", "candidate-tests.txt", spec_transcript(self.node) if node is None else node)
        check = self.check("native_distribution")
        return check["status"], check["counts"], check["reason"]

    def test_frozen_suite_is_the_reviewed_inventory_of_19_python_and_9_node_cases(self):
        python, node = package_inventory()
        self.assertEqual((len(python), len(node)), (19, 9))
        self.assertEqual(python - set(FORMERLY_REQUIRED), set(SCANNER))

    def test_controls(self):
        self.assertEqual(self.inspect(), ("passed", counts(28, 28), REQUIREMENT))
        formerly = sorted(FORMERLY_REQUIRED)[0]
        self.assertEqual(self.inspect([name for name in self.python if name != formerly]),
                         ("failed", None, f"package_python_cases_missing:{formerly}"))
        self.assertEqual(self.inspect([*self.python, formerly]), ("failed", None, "package_python_cases_repeated"))
        self.assertEqual(self.inspect([]), ("failed", None, "package_python_cases_missing:" + ",".join(self.python)))

    def test_transcripts_without_scanner_binding_cases_are_refused_by_name(self):
        ordinary = sorted(FORMERLY_REQUIRED)
        self.assertEqual(self.inspect(ordinary), ("failed", None, "package_python_cases_missing:" + ",".join(sorted(SCANNER))))
        for case in SCANNER:
            with self.subTest(case):
                self.assertEqual(self.inspect([name for name in self.python if name != case]),
                                 ("failed", None, f"package_python_cases_missing:{case}"))

    def test_a_case_added_to_the_suite_is_required_of_the_next_transcript(self):
        self.assertEqual(self.inspect()[0], "passed")
        self.declare(FORMERLY_REQUIRED + ("test_added_after_the_reader_was_written",), SCANNER)
        self.assertEqual(self.inspect(), ("failed", None, "package_python_cases_missing:test_added_after_the_reader_was_written"))
        self.assertEqual(self.inspect([*self.python, "test_not_in_this_suite"])[2],
                         "package_python_cases_missing:test_added_after_the_reader_was_written")
        self.declare(FORMERLY_REQUIRED, SCANNER)
        self.assertEqual(self.inspect([*self.python, "test_not_in_this_suite"]),
                         ("failed", None, "package_python_cases_unknown:test_not_in_this_suite"))

    def test_node_cases_are_collected_from_either_reporter(self):
        self.assertEqual(self.inspect(node=spec_transcript(self.node)), ("passed", counts(28, 28), REQUIREMENT))
        self.assertEqual(self.inspect(node=tap_transcript(self.node)), ("passed", counts(28, 28), REQUIREMENT))

    def test_incomplete_or_failed_node_runs_are_refused_by_name(self):
        dropped = self.node[1]
        rest = [name for name in self.node if name != dropped]
        for label, node, reason in (
            ("one case removed (spec)", spec_transcript(rest), f"package_node_cases_missing:{dropped}"),
            ("one case removed (TAP)", tap_transcript(rest), f"package_node_cases_missing:{dropped}"),
            ("unknown case", spec_transcript([*self.node, "a case this candidate does not declare"]),
             "package_node_cases_unknown:a case this candidate does not declare"),
            ("repeated case", spec_transcript([*rest, rest[0]]), "package_node_cases_repeated"),
            ("failed case", spec_transcript(self.node, failed={dropped}), "package_node_transcript_inconsistent"),
            ("skipped case", tap_transcript(self.node, skipped={dropped}), "package_node_transcript_inconsistent"),
            ("two runs in one file", spec_transcript(self.node) + spec_transcript(self.node), "package_node_transcript_inconsistent"),
            ("no summary", "".join(f"✔ {name} (1ms)\n" for name in self.node), "package_node_transcript_inconsistent"),
            ("empty", "", "package_node_transcript_inconsistent"),
        ):
            with self.subTest(label):
                self.assertEqual(self.inspect(node=node), ("failed", None, reason))
        (self.root / f"{ARTIFACTS['native_distribution']}-{self.revision}" / "candidate-tests.txt").unlink()
        self.assertEqual(self.check("native_distribution")["reason"], "evidence_unreadable:FileNotFoundError")

    def test_a_suite_that_cannot_be_read_refuses_every_record(self):
        for name, text in (("test_package.py", "class Broken(:\n"), ("test_package.py", "import unittest\n"),
                           ("candidate.test.mts", "// no cases\n")):
            with self.subTest(name=name, text=text):
                original = (self.suite / name).read_text()
                (self.suite / name).write_text(text)
                self.assertEqual(self.inspect(), ("failed", None, f"case_inventory_unreadable:{name}"))
                (self.suite / name).write_text(original)

    def test_inspection_still_requires_the_blocked_release_decision(self):
        self.assertEqual(self.inspect()[0], "passed")
        for name, change in (("report.json", {"releaseEligibility": "eligible"}), ("release-gate.json", {"status": "passed"}),
                             ("release-gate.json", {"requiredGateSatisfied": True})):
            with self.subTest(change=change):
                path = self.root / f"{ARTIFACTS['native_distribution']}-{self.revision}" / name
                original = path.read_text()
                path.write_text(json.dumps({**json.loads(original), **change}))
                self.assertEqual(self.check("native_distribution")["status"], "failed")
                path.write_text(original)
        self.assertEqual(self.check("native_distribution")["status"], "passed")


class CurrentSuiteRecords(NativeRecords):
    """The same reader against the candidate's real suites, whatever cases they declare today."""

    def test_inventories_are_the_suites_own_declarations(self):
        folder = native_profiles.DISTRIBUTION
        python, node = package_inventory()
        source = (folder / "test_package.py").read_text()
        # A second reading of the same file: indented method definitions, not the syntax tree the reader walks.
        self.assertEqual(python, set(re.findall(r"^    def (test_\w+)\(self", source, re.MULTILINE)))
        self.assertEqual(len(node), len(re.findall(r"^test\(", (folder / "candidate.test.mts").read_text(), re.MULTILINE)))
        self.assertTrue(python and node)
        verified, refused = admitted_inventory()
        consumer = native_profiles.ADMITTED_CONSUMER.read_text()
        self.assertEqual(len(verified) + len(refused), consumer.count("cases.push(") - 1 + consumer.count("await rejected("))
        self.assertTrue(verified and refused and not verified & refused)

    def test_full_inventory_passes_and_every_single_omission_is_named(self):
        python, node = (sorted(names) for names in package_inventory())
        digest = "b" * 64
        for name, data in (
            ("report.json", {"integrity": "passed", "releaseEligibility": "blocked", "normalBinarySha256": "c" * 64,
                             "artifactSha256": digest, "artifactBytes": 100}),
            ("inventory.json", {"candidate": {"sha256": digest, "bytes": 100}}),
            ("release-gate.json", {"candidateDigest": digest, "status": "blocked", "requiredGateSatisfied": False}),
        ):
            self.write("native_distribution", name, {"sourceRevision": self.revision, **data})
        self.write("native_distribution", "package-tests.txt", python_transcript(python))
        self.write("native_distribution", "candidate-tests.txt", spec_transcript(node))
        total = len(python) + len(node)
        self.assertEqual(self.check("native_distribution")["counts"], counts(total, total))
        tree = ast.parse((native_profiles.DISTRIBUTION / "test_package.py").read_text())
        classes = [{item.name for item in node_.body if isinstance(item, ast.FunctionDef) and item.name.startswith("test_")}
                   for node_ in tree.body if isinstance(node_, ast.ClassDef)]
        for omitted in [{name} for name in python] + [group for group in classes if group]:
            with self.subTest(omitted=sorted(omitted)):
                self.write("native_distribution", "package-tests.txt", python_transcript([n for n in python if n not in omitted]))
                self.assertEqual(self.check("native_distribution")["reason"], "package_python_cases_missing:" + ",".join(sorted(omitted)))
        self.write("native_distribution", "package-tests.txt", python_transcript(python))
        for omitted in node:
            with self.subTest(omitted=omitted):
                self.write("native_distribution", "candidate-tests.txt", spec_transcript([n for n in node if n != omitted]))
                self.assertEqual(self.check("native_distribution")["reason"], f"package_node_cases_missing:{omitted}")


class AdmittedArtifactRecords(NativeRecords):
    """A receipt with eight placeholder case names and no verifier call was counted as 8 of 8."""

    def admitted(self, **changes):
        verified, refused = admitted_inventory()
        cases = ([{"name": name, "stage": "native_verification", "nativeVerificationBegan": True} for name in sorted(verified)]
                 + [{"name": name, "verificationDispatched": False, "nativeVerificationBegan": False, "outcome": "rejected"}
                    for name in sorted(refused)])
        detail = {"sourceRevision": self.revision, "status": "passed", "skipped": 0}
        proof = self.write("native_artifact", "public-proof.bin", "proof")
        report = {**detail, "cases": cases, "verificationDispatches": len(verified), "normalBinarySha256": "c" * 64,
                  "artifactSha256": sha(proof), **changes}
        report = {"ownerSourceRevision": ADMITTED_OWNER, "migrations": journal_migrations(15), **report}
        written = self.write("native_artifact", "report.json", {key: value for key, value in report.items() if value is not None})
        self.write("native_artifact", "receipt.json", {**detail, "requiredGateSatisfied": True, "cases": len(report["cases"]),
                                                       "ownerSourceRevision": ADMITTED_OWNER, "migrations": 15,
                                                       "artifacts": {"report.json": sha(written)}})
        check = self.check("native_artifact", "genuine")
        return check["status"], check["counts"], check["reason"]

    def test_placeholder_names_or_no_verifier_call_are_refused_by_name(self):
        verified, refused = admitted_inventory()
        expected = sorted(verified | refused)
        self.assertEqual(self.admitted(), ("passed", counts(len(expected), len(expected)), REQUIREMENT))
        real = json.loads((self.root / f"{ARTIFACTS['native_artifact']}-{self.revision}" / "report.json").read_text())["cases"]
        placeholders = [{"name": f"case-{index}"} for index in range(len(expected))]
        self.assertEqual(self.admitted(cases=placeholders, verificationDispatches=None),
                         ("failed", None, "native_artifact_cases_missing:" + ",".join(expected)))
        renamed = [{**real[0], "name": "case-0"}, *real[1:]]
        self.assertEqual(self.admitted(cases=renamed)[2], f"native_artifact_cases_missing:{real[0]['name']}")
        began_nowhere = [{**case, "nativeVerificationBegan": False} for case in real]
        began_everywhere = [{**case, "nativeVerificationBegan": True} for case in real]
        for label, changes, reason in (
            ("zero verification calls", {"verificationDispatches": 0}, "native_artifact_verification_dispatches_mismatch"),
            ("verification count absent", {"verificationDispatches": None}, "evidence_unreadable:KeyError"),
            ("more calls than verified cases", {"verificationDispatches": len(expected)}, "native_artifact_verification_dispatches_mismatch"),
            ("boolean count", {"verificationDispatches": True}, "native_artifact_verification_dispatches_mismatch"),
            ("no case reached the verifier", {"cases": began_nowhere}, "native_artifact_verification_dispatches_mismatch"),
            ("a rejected case reached the verifier", {"cases": began_everywhere}, "native_artifact_verification_dispatches_mismatch"),
        ):
            with self.subTest(label):
                self.assertEqual(self.admitted(**changes), ("failed", None, reason))

    def test_changed_proof_bytes_are_still_refused(self):
        self.assertEqual(self.admitted()[0], "passed")
        (self.root / f"{ARTIFACTS['native_artifact']}-{self.revision}" / "public-proof.bin").write_text("different proof")
        self.assertEqual(self.check("native_artifact", "genuine")["status"], "failed")


RETAINED_VERIFIED = {"admitted_real_proof_positive", "newly_authorized_genuine_consumption_recovery"}
RETAINED_REFUSED = {"substituted_proof_bytes", "receipt_from_another_attempt", "correct_digest_wrong_owner",
                    "correct_digest_wrong_context", "revoked_before_consumption", "revoked_after_external_read"}


class RetainedRecords(unittest.TestCase):
    """Real hosted records kept in the repository. The readers accepted these before and still do."""

    def test_hosted_admitted_and_resource_records_are_still_counted(self):
        evidence = VERIFIER / "evidence"
        admitted = sorted(evidence.glob("*/hosted-*/admitted"))
        resources = sorted(path.parent for path in evidence.glob("*/hosted-*/**/receipt.json") if (path.parent / "native/report.json").is_file())
        self.assertEqual((len(admitted), len(resources)), (2, 4))
        # Held to the consumer that produced them, so a case later added to consume.mts does not fail this history.
        produced_by = mock.patch.object(native_profiles, "admitted_inventory", return_value=(RETAINED_VERIFIED, RETAINED_REFUSED))
        for lane, folders, expected in (("native_artifact", admitted, 8), ("native_resources", resources, 49)):
            for folder in folders:
                with self.subTest(folder=str(folder.relative_to(ROOT))), produced_by:
                    revision = json.loads((folder / "receipt.json").read_text())["sourceRevision"]
                    self.assertEqual(measured_counts(folder, revision, lane), counts(expected, expected))

    def test_historical_distribution_refusals_stay_blocked_and_are_not_release_evidence(self):
        folders = [ROOT / "domain/release-assessments/90e4ea4/package", *sorted((VERIFIER / "distribution/evidence").glob("*-*"))]
        self.assertEqual(len(folders), 3)
        for folder in folders:
            with self.subTest(folder=str(folder.relative_to(ROOT))):
                build, gate = (json.loads((folder / name).read_text()) for name in ("report.json", "release-gate.json"))
                self.assertEqual((build["releaseEligibility"], gate["status"], gate["requiredGateSatisfied"]), ("blocked", "blocked", False))
                # They predate the candidate-bound inventory and the current suites, so no reader counts them.
                with self.assertRaises(OSError):
                    measured_counts(folder, gate["sourceRevision"], "native_distribution")


if __name__ == "__main__":
    unittest.main()
