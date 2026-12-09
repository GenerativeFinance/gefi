"""Refusal and mismatch reporting of the counted aggregate fixture check (#78). Standard library only.

The native fixture itself needs the pinned upstream release binary, so it runs in the genuine tier;
these cases cover what must fail there without one.
"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import unittest
import aggregate_fixture_gate as gate

FIXTURE = gate.load_fixture()


class ReferenceTests(unittest.TestCase):
    def test_independent_reference_is_the_public_36_over_4(self):
        updates, expected = FIXTURE.independent_reference()
        self.assertEqual(updates, [10, 10, 6])
        self.assertEqual(expected, {"model": 9, "weighted_sum": 36, "denominator": 4, "accepted_clients": 3,
                                    "recipients": 3, "threshold": 2, "reference_match": True})

    def test_matching_report_has_no_mismatch(self):
        _, expected = FIXTURE.independent_reference()
        self.assertEqual(FIXTURE.reference_mismatches({**expected, "seconds": {}}, expected), [])

    def test_mismatch_names_field_expected_and_observed(self):
        _, expected = FIXTURE.independent_reference()
        report = {**expected, "model": 10, "weighted_sum": 40}
        del report["threshold"]
        mismatches = FIXTURE.reference_mismatches(report, expected)
        self.assertEqual(mismatches, [{"field": "model", "expected": 9, "observed": 10},
                                      {"field": "weighted_sum", "expected": 36, "observed": 40},
                                      {"field": "threshold", "expected": 2, "observed": None}])
        self.assertEqual(FIXTURE.describe_mismatches(mismatches),
                         "independent reference mismatch: model expected 9 observed 10; "
                         "weighted_sum expected 36 observed 40; threshold expected 2 observed null")

    def test_type_substitution_is_a_mismatch(self):
        _, expected = FIXTURE.independent_reference()
        for field, value in (("reference_match", 1), ("accepted_clients", 3.0), ("model", "9")):
            with self.subTest(field=field):
                self.assertEqual([m["field"] for m in FIXTURE.reference_mismatches({**expected, field: value}, expected)], [field])

    def test_non_object_report_mismatches_every_field(self):
        _, expected = FIXTURE.independent_reference()
        self.assertEqual(len(FIXTURE.reference_mismatches([], expected)), len(expected))


class RunnerRefusalTests(unittest.TestCase):
    def test_checkout_at_another_revision_is_refused_before_any_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            upstream = root / "upstream"
            upstream.mkdir()
            git = ["git", "-C", str(upstream), "-c", "user.email=fixture@example.invalid", "-c", "user.name=fixture"]
            subprocess.run([*git[:3], "init", "-q"], check=True)
            (upstream / "README").write_text("not the pinned upstream\n")
            subprocess.run([*git, "add", "README"], check=True)
            subprocess.run([*git, "commit", "-q", "-m", "synthetic"], check=True)
            (upstream / gate.BINARY).parent.mkdir(parents=True)
            (upstream / gate.BINARY).write_bytes(b"")
            result = subprocess.run([sys.executable, str(gate.FIXTURE), "--upstream", str(upstream), "--output", str(root / "out")],
                                    capture_output=True, text=True, timeout=60)
            self.assertEqual(result.returncode, 2)
            self.assertIn("exact clean upstream revision required", result.stderr)
            self.assertFalse((root / "out").exists())


class GateTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.upstream = self.root / "upstream"

    def tearDown(self):
        self.directory.cleanup()

    def stub_fixture(self, report, exit_code, measurements=None, sleep=0):
        """A fixture runner that keeps the real reference but emits the given native report, measurements and exit code."""
        stub = self.root / "stub_fixture.py"
        stub.write_text(textwrap.dedent(f"""
            import importlib.util, json, sys
            from pathlib import Path
            spec = importlib.util.spec_from_file_location("real", {str(gate.FIXTURE)!r})
            real = importlib.util.module_from_spec(spec); spec.loader.exec_module(real)
            PIN, independent_reference, reference_mismatches = real.PIN, real.independent_reference, real.reference_mismatches
            if __name__ == "__main__":
                out = Path(sys.argv[sys.argv.index("--output") + 1]); out.mkdir()
                import time; time.sleep({sleep})
                (out / "stdout.json").write_text({json.dumps(report)!r})
                if {measurements is not None}: (out / "measurements.json").write_text({json.dumps(measurements)!r})
                sys.exit({exit_code})
        """))
        return stub

    def binary(self):
        path = self.upstream / gate.BINARY
        path.parent.mkdir(parents=True)
        path.write_bytes(b"")

    def test_missing_binary_is_blocked_and_counted_as_failed(self):
        entry, evidence = gate.check(self.upstream, self.root / "out")
        self.assertEqual(entry["status"], "blocked")
        self.assertEqual(entry["counts"], {"collected": 1, "passed": 0, "failed": 1, "skipped": 0})
        self.assertIn("missing", entry["reason"])
        self.assertEqual(evidence, {})
        self.assertFalse((self.root / "out").exists())

    def test_reused_output_fails(self):
        self.binary()
        (self.root / "out").mkdir()
        entry, _ = gate.check(self.upstream, self.root / "out")
        self.assertEqual(entry["status"], "failed")
        self.assertIn("fresh", entry["reason"])

    def test_reference_mismatch_fails_and_reports_values(self):
        self.binary()
        _, expected = FIXTURE.independent_reference()
        stub = self.stub_fixture({**expected, "model": 10, "reference_match": False}, 1)
        entry, _ = gate.check(self.upstream, self.root / "out", fixture_path=stub)
        self.assertEqual(entry["status"], "failed")
        self.assertEqual(entry["counts"]["failed"], 1)
        self.assertEqual(entry["mismatches"], [{"field": "model", "expected": 9, "observed": 10},
                                               {"field": "reference_match", "expected": True, "observed": False}])

    def test_exit_zero_without_retained_measurements_is_not_passed(self):
        self.binary()
        _, expected = FIXTURE.independent_reference()
        stub = self.stub_fixture(expected, 0)
        entry, _ = gate.check(self.upstream, self.root / "out", fixture_path=stub)
        self.assertEqual(entry["mismatches"], [])
        self.assertEqual(entry["status"], "failed")

    def passing_measurements(self, **overrides):
        _, expected = FIXTURE.independent_reference()
        return {"upstreamRevision": FIXTURE.PIN, "expected": expected, "binarySha256": "0" * 64, "reportSha256": "1" * 64,
                "nativeExitCode": 0, "transport": "not exercised", "productionAcceptance": "unavailable", **overrides}

    def test_exact_synthetic_run_passes_with_scope_and_evidence(self):
        self.binary()
        _, expected = FIXTURE.independent_reference()
        entry, evidence = gate.check(self.upstream, self.root / "out",
                                     fixture_path=self.stub_fixture(expected, 0, self.passing_measurements()))
        self.assertEqual(entry["status"], "passed")
        self.assertEqual(entry["counts"], {"collected": 1, "passed": 1, "failed": 0, "skipped": 0})
        self.assertEqual(entry["mismatches"], [])
        self.assertTrue(entry["scope"].startswith("single-process fixture"))
        self.assertEqual(evidence["transport"], "not exercised")
        self.assertEqual(evidence["productionAcceptance"], "unavailable")

    def test_measurements_from_another_upstream_revision_fail(self):
        self.binary()
        _, expected = FIXTURE.independent_reference()
        entry, _ = gate.check(self.upstream, self.root / "out", fixture_path=self.stub_fixture(
            expected, 0, self.passing_measurements(upstreamRevision="f" * 40)))
        self.assertEqual(entry["status"], "failed")
        self.assertEqual(entry["mismatches"], [])

    def test_native_failure_with_a_matching_report_fails(self):
        self.binary()
        _, expected = FIXTURE.independent_reference()
        entry, _ = gate.check(self.upstream, self.root / "out",
                              fixture_path=self.stub_fixture(expected, 1, self.passing_measurements()))
        self.assertEqual(entry["status"], "failed")
        self.assertEqual(entry["exit_code"], 1)
        self.assertEqual(entry["mismatches"], [])

    def test_wall_deadline_fails(self):
        self.binary()
        _, expected = FIXTURE.independent_reference()
        entry, _ = gate.check(self.upstream, self.root / "out",
                              fixture_path=self.stub_fixture(expected, 0, self.passing_measurements(), sleep=5), timeout=1)
        self.assertEqual(entry["status"], "failed")
        self.assertIn("deadline", entry["reason"])
        self.assertEqual(entry["counts"]["failed"], 1)

    def test_absent_native_report_is_not_passed(self):
        self.binary()
        stub = self.root / "stub_fixture.py"
        stub.write_text(f"import importlib.util,sys\nspec=importlib.util.spec_from_file_location('real',{str(gate.FIXTURE)!r})\n"
                        "real=importlib.util.module_from_spec(spec);spec.loader.exec_module(real)\n"
                        "PIN,independent_reference,reference_mismatches=real.PIN,real.independent_reference,real.reference_mismatches\n"
                        "if __name__=='__main__': sys.exit(2)\n")
        entry, _ = gate.check(self.upstream, self.root / "out", fixture_path=stub)
        self.assertEqual(entry["status"], "failed")
        self.assertIsNone(entry["mismatches"])
        self.assertIn("no native report", entry["reason"])


if __name__ == "__main__":
    unittest.main()
