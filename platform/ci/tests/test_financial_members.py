import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

import financial_members as members


class FinancialMembersTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.src = Path(folder.name) / "src"
        self.dst = Path(folder.name) / "dst"
        (self.src / "gfm-admissions").mkdir(parents=True)
        for name in members.FIXED:
            (self.src / name).write_bytes(b"{}")
        (self.src / "provenance.json").write_text(json.dumps({"source_sha": "a" * 40}))

        def receipt(stem):
            (self.src / (stem + ".json")).write_bytes(b"{}")
            return {"artifact": {"id": stem, "bytes": 2, "sha256": hashlib.sha256(b"{}").hexdigest()}}

        summary = {
            "status": "passed", "sourceRevision": "a" * 40,
            "modelReferenceStudies": [{"profile": "demo", "receipt": receipt("owner-model-study-demo")}],
            "ownerStudies": [{"profile": profile, "receipt": receipt(stem)} for profile, stem in members.QUEUES.items()],
            "gfmExperiments": [{"experimentId": "GF-M17", "receipt": receipt("gfm-experiment-GF-M17")}],
            "gfmAdmissions": [{"experimentId": "GF-M17", "file": "gfm-admissions/GF-M17.json",
                               **receipt("gfm-admissions/GF-M17")["artifact"]}],
        }
        (self.src / "summary.json").write_text(json.dumps(summary))
        shutil.copytree(self.src, self.dst)
        (self.src / "local-only.tmp").write_bytes(b"temporary")
        self.expected = members.snapshot(self.src)

    def test_exact_delivery_excludes_producer_scratch(self):
        self.assertEqual(len(self.expected), 12)
        members.verify(self.dst, self.expected)
        (self.dst / "extra.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            members.verify(self.dst, self.expected)

    def test_projection_change_and_missing_study(self):
        projection = self.dst / "receipt-status-projection.json"
        projection.write_bytes(b"[]")
        with self.assertRaisesRegex(ValueError, "changed member"):
            members.verify(self.dst, self.expected)
        projection.write_bytes(b"{}")
        (self.dst / "owner-model-study-demo.json").unlink()
        with self.assertRaisesRegex(ValueError, "missing"):
            members.verify(self.dst, self.expected)

    def test_preupload_receipt_and_undeclared_profile(self):
        (self.src / "owner-queue.json").write_bytes(b"[]")
        with self.assertRaisesRegex(ValueError, "receipt mismatch"):
            members.snapshot(self.src)
        (self.src / "owner-queue.json").write_bytes(b"{}")
        (self.src / "owner-model-study-old.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            members.snapshot(self.src)

    def summary(self, change):
        document = json.loads((self.src / "summary.json").read_text())
        change(document)
        (self.src / "summary.json").write_text(json.dumps(document))

    def test_snapshot_refuses_each_inconsistent_producer_claim(self):
        def study(document, **fields):
            document["modelReferenceStudies"][0].update(fields)

        cases = {
            "expected a successful producer summary": lambda d: d.update(status="failed"),
            "wrong summary source": lambda d: d.update(sourceRevision="b" * 40),
            "duplicate member owner-model-study-demo.json": lambda d: d["modelReferenceStudies"].append(d["modelReferenceStudies"][0]),
            "invalid byte count owner-model-study-demo.json": lambda d: d["modelReferenceStudies"][0]["receipt"]["artifact"].update(bytes=True),
            "invalid byte count gfm-admissions/GF-M17.json": lambda d: d["gfmAdmissions"][0].update(bytes=0),
            "missing gfmExperiments": lambda d: d.update(gfmExperiments=[]),
            "wrong artifact owner-model-study-other": lambda d: study(d, profile="other"),
            "wrong artifact owner-model-study-../demo": lambda d: (
                study(d, profile="../demo"), d["modelReferenceStudies"][0]["receipt"]["artifact"].update(id="owner-model-study-../demo")),
            "undeclared owner study profile extended-2027-01-01": lambda d: d["ownerStudies"][1].update(profile="extended-2027-01-01"),
            "missing queue": lambda d: d["ownerStudies"].pop(),
            "wrong admission gfm-admissions/GF-M18.json": lambda d: d["gfmAdmissions"][0].update(experimentId="GF-M18"),
            "wrong admission gfm-admissions/GF-M17.json": lambda d: d["gfmAdmissions"][0].update(file="GF-M17.json"),
            "missing admission": lambda d: d["gfmAdmissions"].clear(),
            "receipt mismatch gfm-experiment-GF-M17.json": lambda d: d["gfmExperiments"][0]["receipt"]["artifact"].update(bytes=3),
        }
        original = (self.src / "summary.json").read_bytes()
        for label, change in cases.items():
            with self.subTest(label=label):
                self.summary(change)
                with self.assertRaises(ValueError) as refusal:
                    members.snapshot(self.src)
                self.assertEqual(str(refusal.exception), label)
                (self.src / "summary.json").write_bytes(original)
        self.assertEqual(members.snapshot(self.src), self.expected)

    def test_snapshot_refuses_absent_or_linked_members(self):
        report = self.src / "gfm-experiment-GF-M17.json"
        report.unlink()
        with self.assertRaisesRegex(ValueError, r"missing=\['gfm-experiment-GF-M17.json'\]"):
            members.snapshot(self.src)
        report.symlink_to(self.src / "owner-queue.json")
        with self.assertRaisesRegex(ValueError, "non-regular member gfm-experiment-GF-M17.json"):
            members.snapshot(self.src)
        report.unlink()
        report.write_bytes(b"{}")
        shutil.rmtree(self.src / "gfm-admissions")
        (self.src / "gfm-admissions").symlink_to(self.dst / "gfm-admissions", target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "unexpected admission link"):
            members.snapshot(self.src)

    def test_every_member_is_compared_including_those_outside_the_uploaded_hash_list(self):
        # uploaded-sha256.txt lists provenance, summary, coverage, experiments and admissions only; owner reports, the
        # queues, the combined reference and the status projection reach the download check through this inventory.
        outside = {"owner-model-reference.json", "owner-model-study-demo.json", "owner-queue.json",
                   "owner-queue-extended-2026-12-03.json", "receipt-status-projection.json"}
        self.assertLess(outside, set(self.expected))
        for name in sorted(self.expected):
            with self.subTest(member=name):
                path = self.dst / name
                original = path.read_bytes()
                path.write_bytes(original + b" ")
                with self.assertRaisesRegex(ValueError, f"changed member {name}"):
                    members.verify(self.dst, self.expected)
                path.unlink()
                with self.assertRaisesRegex(ValueError, "missing="):
                    members.verify(self.dst, self.expected)
                path.symlink_to(self.src / name)
                with self.assertRaisesRegex(ValueError, "unexpected link"):
                    members.verify(self.dst, self.expected)
                path.unlink()
                path.write_bytes(original)
        members.verify(self.dst, self.expected)

    def test_delivery_refuses_extras_and_an_unusable_inventory(self):
        (self.dst / "gfm-admissions/GF-M99.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, r"unexpected=\['gfm-admissions/GF-M99.json'\]"):
            members.verify(self.dst, self.expected)
        (self.dst / "gfm-admissions/GF-M99.json").unlink()
        (self.dst / "empty-directory").mkdir()
        members.verify(self.dst, self.expected)
        for inventory in (None, [], {}, {name: digest for name, digest in self.expected.items() if name != "summary.json"}):
            with self.subTest(inventory=inventory), self.assertRaisesRegex(ValueError, "invalid producer inventory"):
                members.verify(self.dst, inventory)
        with self.assertRaisesRegex(ValueError, "changed member summary.json"):
            members.verify(self.dst, dict(self.expected, **{"summary.json": None}))

    def test_command_line_round_trip_fails_closed_as_the_workflow_runs_it(self):
        script = Path(members.__file__)
        inventory = self.src.parent / "financial-members-1.json"

        def run(mode, root, path=inventory):
            return subprocess.run([sys.executable, str(script), mode, str(root), str(path)], capture_output=True, text=True)

        done = run("snapshot", self.src)
        self.assertEqual((done.returncode, done.stdout), (0, "financial snapshot checked 12 files\n"))
        self.assertEqual(json.loads(inventory.read_text()), self.expected)
        self.assertEqual(run("verify", self.dst).returncode, 0)
        # A producer directory is not a delivery: its work file is outside the upload and must not be accepted.
        self.assertNotEqual(run("verify", self.src).returncode, 0)
        (self.dst / "owner-queue.json").write_bytes(b"{} ")
        changed = run("verify", self.dst)
        self.assertNotEqual(changed.returncode, 0)
        self.assertIn("changed member owner-queue.json", changed.stderr)
        # #967: one annotation on stdout naming the member, and no Python traceback anywhere.
        self.assertEqual(changed.stdout, "::error title=financial verify::changed member owner-queue.json\n")
        self.assertNotIn("Traceback", changed.stderr + changed.stdout)
        unreadable = run("verify", self.dst, inventory.with_name("financial-members-2.json"))
        self.assertEqual(unreadable.stdout.count("::error title=financial verify::"), 1)
        self.assertNotIn("Traceback", unreadable.stderr)
        # A missing inventory (the snapshot step did not run) or a failed summary never verifies or records anything.
        self.assertNotEqual(run("verify", self.dst, inventory.with_name("financial-members-2.json")).returncode, 0)
        self.summary(lambda d: d.update(status="failed"))
        inventory.unlink()
        self.assertNotEqual(run("snapshot", self.src).returncode, 0)
        self.assertFalse(inventory.exists())


class FinancialMembersWiringTests(unittest.TestCase):
    """platform-ci.yml wiring, checked as text: one job, snapshot after a successful producer, verify after download."""

    TEXT = (Path(members.__file__).resolve().parents[2] / ".github/workflows/platform-ci.yml").read_text()
    INVENTORY = '"$RUNNER_TEMP/financial-members-$GITHUB_RUN_ATTEMPT.json"'

    def step(self, marker):
        """The workflow step holding `marker`, which must occur once, and its offset in the file."""
        self.assertEqual(self.TEXT.count(marker), 1, marker)
        at = self.TEXT.index(marker)
        start = self.TEXT.rindex("\n      - ", 0, at)
        # A step ends at the next step, or at the blank line before the next job.
        end = min(index for index in (self.TEXT.find("\n      - ", at), self.TEXT.find("\n\n", at), len(self.TEXT)) if index != -1)
        return self.TEXT[start:end], start

    def test_snapshot_and_verify_share_one_job_and_one_job_local_inventory(self):
        snapshot, at_snapshot = self.step(f"ci/financial_members.py snapshot . {self.INVENTORY}")
        verify, at_verify = self.step(f'ci/financial_members.py" verify . {self.INVENTORY}')
        job = self.TEXT.index("\n  financial:\n")
        self.assertLess(job, at_snapshot)
        self.assertLess(at_snapshot, at_verify)
        # No other job starts between the two steps: $RUNNER_TEMP and the attempt are the same runner's.
        # GitHub job ids may also contain capitals, digits and hyphens.
        self.assertIsNone(re.search(r"\n  [A-Za-z0-9_-]+:\n", self.TEXT[at_snapshot:at_verify]))
        # Default step condition (success()): a failed lane, annotation or bundle check never records an inventory,
        # and the download check never runs without one.
        for block in (snapshot, verify):
            self.assertNotIn("if:", block)
            self.assertNotIn("continue-on-error", block)
        self.assertLess(self.TEXT.index("run: python ci/run.py financial\n"), at_snapshot)
        # The inventory is outside both the uploaded directory and the directory the artifact is extracted into.
        self.assertIn("path: ${{ runner.temp }}/financial-conformance-download", self.TEXT)
        self.assertNotIn("financial-conformance", self.INVENTORY)

    def test_snapshot_follows_the_last_evidence_write_and_precedes_the_upload(self):
        snapshot, at = self.step(f"ci/financial_members.py snapshot . {self.INVENTORY}")
        self.assertTrue(snapshot.rstrip().endswith(self.INVENTORY))
        for written in ("financial_provenance.py write provenance.json", "> uploaded-sha256.txt", "> verified-bundles.jsonl"):
            self.assertIn(written, snapshot)
            self.assertLess(snapshot.index(written), snapshot.index("financial_members.py snapshot"))
        self.assertLess(at, self.TEXT.index("name: financial-conformance-summary"))

    def test_verify_runs_on_the_downloaded_copy_after_the_existing_checks(self):
        verify, _ = self.step(f'ci/financial_members.py" verify . {self.INVENTORY}')
        self.assertIn("- name: Verify downloaded financial evidence bytes", verify)
        self.assertTrue(verify.rstrip().endswith(self.INVENTORY))
        order = ['cd "$RUNNER_TEMP/financial-conformance-download"', "sha256sum --check --strict uploaded-sha256.txt",
                 'financial_provenance.py" check provenance.json', 'financial_members.py" verify .']
        self.assertEqual(sorted(order, key=verify.index), order)

    def test_upload_selectors_are_exactly_the_members_the_inventory_expects(self):
        # A path added to the upload without a matching entry here would be refused as an unexpected member only
        # after a full hosted run; a path removed from it would be reported missing.
        upload, _ = self.step("name: Upload the conformance evidence when the suite wrote a summary")
        prefix = "platform/ci-results/financial-conformance/"
        listed = upload[upload.index("path: |"):upload.index("if-no-files-found")]
        selectors = re.findall(rf"\n {{12}}{re.escape(prefix)}(\S+)", listed)
        self.assertEqual(len(selectors), len(set(selectors)))
        self.assertEqual(len(selectors), len(listed.strip().splitlines()) - 1)
        self.assertEqual(set(selectors), members.FIXED | {name + ".json" for name in members.QUEUES.values()} | set(members.PATTERNS))


if __name__ == "__main__":
    unittest.main()
