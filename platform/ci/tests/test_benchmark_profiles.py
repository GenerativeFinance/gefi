"""CI contract fixtures only: no timing/load subprocess runs in ordinary PR tests."""
from contextlib import redirect_stdout
from copy import deepcopy
from fractions import Fraction
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import benchmark_profiles as profiles
import run
import hft_exact_clock_benchmark as benchmark
from aggregate import required_lanes


PROFILE = "gfm66-exact-clock-benchmark-v1"
ARCHIVE = run.ROOT / "evaluation/results/gfm66-exact-clock-benchmark-v1.json"


class BenchmarkProfileTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.results = Path(self.temporary.name)
        self.original = ARCHIVE.read_bytes()
        self.identity = {"revision": "unit-fixture-not-an-execution", "dirty": False,
                         "source_sha256": "a" * 64, "runtimes": {"python": "fixture"}}
        self.commands = []

    def execute_fixture(self, command, *, cwd, timeout):
        self.commands.append((command, cwd, timeout))
        if "--out" in command:
            Path(command[-1]).write_bytes(self.original)
        return 0, "unit fixture; no benchmark process"

    def invoke(self, enabled=False, execute=None, root=None):
        with redirect_stdout(io.StringIO()):
            code = profiles.run_profile(PROFILE, enabled, root=root or run.ROOT, results=self.results,
                                        execute=execute or self.execute_fixture, identity=lambda: self.identity)
        return code, json.loads((self.results / "benchmark.json").read_text())

    def test_disabled_profile_is_discoverable_skipped_and_unmeasured_without_invocation(self):
        def forbidden(*args, **kwargs):
            self.fail("a disabled benchmark invoked a child")
        summary = self.results / "job-summary.md"
        with patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(summary)}):
            code, receipt = self.invoke(execute=forbidden)
        self.assertEqual(code, 0)
        self.assertEqual((receipt["status"], receipt["executionStatus"], receipt["measurementStatus"]),
                         ("not_run", "skipped", "unmeasured"))
        self.assertIsNone(receipt["performance"])
        self.assertIsNone(receipt["artifact"])
        self.assertIsNone(receipt["thresholds"])
        self.assertEqual(receipt["workload"], {"inputEvents": 432, "samples": 64, "observationDelays": 2, "sampleDelayRows": 128})
        self.assertIn("**unmeasured**", summary.read_text())
        self.assertEqual(list(self.results.rglob("report.json")), [])

    def test_enabled_lane_uses_existing_runner_and_retains_exact_bytes_with_environment(self):
        code, receipt = self.invoke(True)
        self.assertEqual(code, 0)
        self.assertEqual(receipt["status"], "passed")
        self.assertEqual(receipt["measurementStatus"], "measured")
        self.assertEqual(len(self.commands), 2)
        for (command, cwd, timeout), mode in zip(self.commands, ("--out", "--verify")):
            self.assertEqual(command[:3], [sys.executable, "evaluation/hft_exact_clock_benchmark.py", mode])
            self.assertEqual(cwd, run.ROOT)
            self.assertEqual(timeout, 30)
        artifact = self.results / receipt["artifact"]["path"]
        self.assertEqual(artifact.read_bytes(), self.original)
        self.assertEqual(receipt["artifact"]["sha256"], profiles.digest(ARCHIVE))
        self.assertEqual(receipt["performance"], json.loads(self.original)["performance"])
        self.assertEqual(receipt["profileBinding"]["clockMode"], "canonical_decimal_strings_ns")
        self.assertEqual(receipt["empiricalStatus"], "not_run")

    def test_zero_exit_without_artifact_fails_instead_of_reusing_archive(self):
        code, receipt = self.invoke(True, lambda *args, **kwargs: (0, "no output"))
        self.assertEqual(code, 1)
        self.assertEqual(receipt["status"], "failed")
        self.assertIn("without a retained artifact", receipt["reason"])
        self.assertIsNone(receipt["performance"])
        self.assertEqual(ARCHIVE.read_bytes(), self.original)

    def test_timeout_or_failure_retains_its_own_partial_output_without_accepting_performance(self):
        def interrupted(command, **kwargs):
            Path(command[-1]).write_text('{"interrupted":true}\n')
            return 124, "bounded timeout"
        code, receipt = self.invoke(True, interrupted)
        self.assertEqual(code, 124)
        self.assertEqual(receipt["executionStatus"], "failed")
        self.assertEqual(receipt["measurementStatus"], "unmeasured")
        self.assertIsNone(receipt["performance"])
        self.assertEqual((self.results / receipt["artifact"]["path"]).read_text(), '{"interrupted":true}\n')

    def test_invalid_retained_evidence_is_not_reported_measured(self):
        def bad_verify(command, **kwargs):
            if "--out" in command:
                Path(command[-1]).write_bytes(self.original)
                return 0, ""
            return 1, "mismatch"
        code, receipt = self.invoke(True, bad_verify)
        self.assertEqual(code, 1)
        self.assertEqual(receipt["verification_exit_code"], 1)
        self.assertIsNone(receipt["performance"])

    def test_artifact_change_during_readback_is_refused(self):
        def changed(command, **kwargs):
            if "--out" in command:
                Path(command[-1]).write_bytes(self.original)
            else:
                report = json.loads(self.original)
                report["performance"]["environment"]["system"] = "substituted-host-class"
                Path(command[-1]).write_text(json.dumps(report))
            return 0, ""
        code, receipt = self.invoke(True, changed)
        self.assertEqual(code, 1)
        self.assertIsNone(receipt["performance"])
        self.assertIn("changed during verification", receipt["reason"])

    def test_each_invocation_retains_prior_skipped_and_measured_results(self):
        _, skipped = self.invoke()
        first = {p: p.read_bytes() for p in self.results.rglob("summary.json")}
        _, measured = self.invoke(True)
        self.assertNotEqual(skipped["measurementStatus"], measured["measurementStatus"])
        self.assertEqual(len(list(self.results.rglob("summary.json"))), 2)
        for path, data in first.items():
            self.assertEqual(path.read_bytes(), data)
        self.assertEqual(ARCHIVE.read_bytes(), self.original)

    def test_host_speed_or_rss_does_not_become_a_success_threshold(self):
        report = deepcopy(json.loads(self.original))
        report["performance"]["memory"]["peakRssBytes"] *= 100
        # The real verifier checks timing arithmetic; scale all observations and
        # their exact derived summary consistently, without sampling this host.
        for row in report["performance"]["throughput"]:
            row["wallNs"] *= 100
        report["performance"]["medianWallNs"] *= 100
        rate = report["performance"]["inputEventsPerSecond"]
        slower = Fraction(int(rate["exact"]["numerator"]), int(rate["exact"]["denominator"])) / 100
        report["performance"]["inputEventsPerSecond"] = benchmark.number(slower)
        self.assertEqual(benchmark.verify(benchmark.load_protocol(), report, report["deterministic"]), report["measured"])
        def slow_fixture(command, **kwargs):
            if "--out" in command:
                Path(command[-1]).write_text(json.dumps(report))
            return 0, "verified unit-fixture observation"
        code, receipt = self.invoke(True, slow_fixture)
        self.assertEqual(code, 0)
        self.assertEqual(receipt["performance"], report["performance"])
        self.assertIsNone(receipt["thresholds"])

    def test_missing_or_changed_profile_sources_fail_before_any_process(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            code, receipt = self.invoke(True, root=root)
            self.assertEqual(code, 1)
            self.assertEqual(self.commands, [])
            profile = profiles.PROFILES[PROFILE]
            script = root / profile["script"]
            script.parent.mkdir(parents=True)
            script.write_text("raise RuntimeError('not the registered runner')")
            code, receipt = self.invoke(True, root=root)
            self.assertEqual(code, 1)
            self.assertIn("pinned profile", receipt["reason"])
            self.assertEqual(self.commands, [])

    def test_normal_runner_requires_an_explicit_known_profile(self):
        for arguments in (["benchmark"], ["benchmark", "--profile", "missing"], ["python", "--enable-benchmark"]):
            with self.subTest(arguments=arguments), patch.object(sys, "argv", ["run.py", *arguments]), \
                    redirect_stdout(io.StringIO()), patch("sys.stderr", new=io.StringIO()):
                with self.assertRaises(SystemExit) as error:
                    run.main()
                self.assertEqual(error.exception.code, 2)

    def test_normal_runner_dispatches_the_discovered_optional_profile(self):
        with patch.object(sys, "argv", ["run.py", "benchmark", "--profile", PROFILE]), \
                patch.object(profiles, "run_profile", return_value=0) as selected:
            self.assertEqual(run.main(), 0)
            self.assertEqual(selected.call_args.args, (PROFILE, False))

    def test_ordinary_pr_lanes_do_not_invoke_benchmark_or_require_its_result(self):
        self.assertNotIn("benchmark", required_lanes("pr"))
        with patch.object(sys, "argv", ["run.py", "python"]), \
                patch.object(run, "python_tests", return_value=0) as ordinary, \
                patch.object(profiles, "run_profile", side_effect=AssertionError("must stay opt-in")):
            self.assertEqual(run.main(), 0)
            ordinary.assert_called_once_with()

    def test_workflow_is_manual_default_disabled_and_retains_skips_and_failures(self):
        workflow = (run.ROOT.parent / ".github/workflows/hft-benchmark.yml").read_text()
        triggers = workflow.split("on:\n", 1)[1].split("permissions:", 1)[0]
        self.assertIn("workflow_dispatch:", triggers)
        self.assertNotIn("pull_request:", triggers)
        self.assertNotIn("push:", triggers)
        self.assertNotIn("schedule:", triggers)
        self.assertIn("default: false", triggers)
        self.assertIn("if: always()", workflow)
        self.assertIn("platform/ci-results/benchmarks/", workflow)
        self.assertIn("timeout-minutes: 5", workflow)


if __name__ == "__main__":
    unittest.main()
