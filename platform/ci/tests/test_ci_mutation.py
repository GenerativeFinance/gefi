"""The bounded CI mutation runner (#1235) classifies honestly and never writes the checkout it reports on.

Every case runs against a tiny fixture project, so the module stays fast. Only the last class reads the real
seed list, and it only checks that each entry still applies; it runs no mutant.
"""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ci_mutation  # noqa: E402

CALC = "def positive(x):\n    return x > 0\n\n\ndef clamp(x):\n    return min(max(x, 0), 10)\n"
TESTS = """import time, unittest
import calc


class Calc(unittest.TestCase):
    def test_positive(self):
        self.assertTrue(calc.positive(1))
        self.assertFalse(calc.positive(0))

    def test_clamp(self):
        self.assertEqual(calc.clamp(11), 10)
"""
COMMAND = {"cwd": "proj", "argv": ["{python}", "-m", "unittest", "-v", "test_calc"], "pythonpath": ["proj"],
           "infra_exit_codes": [5]}


def seed(name, find, replace, expect="killed", **extra):
    return {"id": name, "kind": extra.pop("kind", "boundary"), "status": "proposed", "file": "proj/calc.py",
            "find": find, "replace": replace, "command": extra.pop("command", "unit"), "expect": expect, **extra}


KILLED = seed("boundary:positive", "return x > 0", "return x >= 0", expected_failing=["test_positive"])
SURVIVED = seed("boundary:clamp-low", "max(x, 0)", "max(x, -1)")
CONTROL = seed("control:comment", "def clamp(x):\n", "def clamp(x):\n    # comment only\n", expect="survived",
               kind="control", accepted_reason="no-op control")


class Fixture:
    def __init__(self, seeds, commands=None, tests=TESTS):
        self.temp = tempfile.TemporaryDirectory()
        base = Path(self.temp.name)
        self.source, self.scratch = base / "src", base / "scratch"
        (self.source / "proj").mkdir(parents=True)
        self.scratch.mkdir()
        (self.source / "proj/calc.py").write_text(CALC)
        (self.source / "proj/test_calc.py").write_text(tests)
        self.seeds = base / "seeds.json"
        self.seeds.write_text(json.dumps({"schema": ci_mutation.SEED_SCHEMA, "status": "proposed", "copy": ["proj"],
                                          "commands": commands or {"unit": COMMAND}, "seeds": seeds}))

    def digest(self):
        return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((self.source / "proj").iterdir())
                if p.is_file()}

    def run(self, **options):
        options.setdefault("budget_seconds", 60)
        options.setdefault("timeout", 20)
        return ci_mutation.run(self.source, self.seeds, scratch_parent=self.scratch, **options)

    def close(self):
        self.temp.cleanup()


def outcomes(report):
    return {(r["id"], r["cache"]): (r["outcome"], r["reason"]) for r in report["results"]}


class FixtureCase(unittest.TestCase):
    def fixture(self, seeds, **options):
        fixture = Fixture(seeds, **options)
        self.addCleanup(fixture.close)
        return fixture


class ClassificationTests(FixtureCase):
    def test_killed_survived_and_the_no_op_control_in_both_cache_states(self):
        # Two same-size mutants in one warm copy: without distinct mtimes the second ran the first one's .pyc.
        # (clamp-low was reported killed in the warm state before write_mutant_mtime kept them apart.)
        fixture = self.fixture([KILLED, SURVIVED, CONTROL])
        before = fixture.digest()
        report = fixture.run()
        self.assertEqual(outcomes(report), {
            ("boundary:positive", "clean"): ("killed", "tests_failed"),
            ("boundary:positive", "warm"): ("killed", "tests_failed"),
            ("boundary:clamp-low", "clean"): ("survived", "tests_passed"),
            ("boundary:clamp-low", "warm"): ("survived", "tests_passed"),
            ("control:comment", "clean"): ("survived", "tests_passed"),
            ("control:comment", "warm"): ("survived", "tests_passed")})
        self.assertEqual(report["counts"]["clean"], {"killed": 1, "survived": 2, "not_run": 0, "error": 0})
        self.assertEqual(report["totals"], {"killed": 2, "survived": 4, "not_run": 0, "error": 0})
        killed = next(r for r in report["results"] if r["id"] == "boundary:positive")
        self.assertEqual(killed["named_tests_failed"], {"test_positive": True})
        self.assertEqual(report["unexpected"], ["boundary:clamp-low@clean:survived", "boundary:clamp-low@warm:survived"])
        self.assertEqual([a["id"] for a in report["accepted_survivors"]], ["control:comment", "control:comment"])
        self.assertTrue(report["completed"])
        self.assertTrue(report["source_unchanged"])
        self.assertEqual((report["informational"], report["required"]), (True, False))
        self.assertEqual(fixture.digest(), before)
        self.assertEqual(list(fixture.scratch.iterdir()), [], "scratch copies are removed")

    def test_a_failure_in_a_different_test_is_not_a_kill_in_either_cache_state(self):
        tests = TESTS.replace("test_positive(self)", "test_positive_extra(self)")
        report = self.fixture([KILLED], tests=tests).run()
        self.assertEqual({v for v in outcomes(report).values()}, {("error", "expected_test_failures_unverified")})
        self.assertEqual(report["totals"], {"killed": 0, "survived": 0, "not_run": 0, "error": 2})
        self.assertTrue(all(v["named_tests_failed"] == {"test_positive": False} for v in report["results"]))

    def test_only_exact_assertion_names_match_the_unittest_and_tap_evidence(self):
        output = "\n".join((
            "test_boundary_extra (test_module.Case.test_boundary_extra) ... FAIL",
            "test_missing_setup (test_module.Case.test_missing_setup) ... ERROR",
            "test_valid (test_module.Case.test_valid) (sample=1) ... FAIL",
            "not ok 2 - valuation keeps the prior attempt",
            "    not ok 1 - nested case",
        ))
        names = ["test_boundary", "test_missing_setup", "test_valid", "valuation keeps the prior attempt", "nested case"]
        self.assertEqual(ci_mutation.named_tests_failed(output, names), dict(zip(names, (False, False, True, True, True))))

    def test_a_mutant_that_does_not_apply_exactly_once_is_not_run(self):
        report = self.fixture([seed("absent", "return x < 0", "return x"),
                               seed("twice", "    return ", "    return not ")]).run(caches=("clean",))
        self.assertEqual(outcomes(report), {("absent", "clean"): ("not_run", "mutant_did_not_apply:occurrences=0"),
                                            ("twice", "clean"): ("not_run", "mutant_did_not_apply:occurrences=2")})
        self.assertEqual(report["totals"]["killed"], 0)
        self.assertFalse(report["completed"])

    def test_a_missing_prerequisite_is_not_run_and_names_what_is_missing(self):
        commands = {"unit": COMMAND, "node": {**COMMAND, "requires_executables": ["gefi-no-such-tool"],
                                              "requires_paths": ["proj/node_modules/.bin/tsx"]}}
        report = self.fixture([seed("ts", "return x > 0", "return x", command="node")], commands=commands).run()
        result = report["results"][0]
        self.assertEqual((result["outcome"], result["reason"]), ("not_run", "prerequisite_missing"))
        self.assertEqual(result["missing"], ["executable:gefi-no-such-tool", "path:proj/node_modules/.bin/tsx"])
        self.assertEqual(report["totals"], {"killed": 0, "survived": 0, "not_run": 2, "error": 0})

    def test_a_failing_baseline_makes_every_mutant_not_run(self):
        broken = TESTS + "\n    def test_broken(self):\n        self.fail('baseline')\n"
        report = self.fixture([KILLED, CONTROL], tests=broken).run()
        self.assertEqual({v for v in outcomes(report).values()}, {("not_run", "baseline_failed")})
        self.assertEqual(report["totals"]["killed"], 0)
        self.assertFalse(report["baselines"]["unit@clean"]["passed"])

    def test_a_timeout_is_an_error_with_its_reason_not_a_kill(self):
        slow = TESTS.replace("self.assertTrue(calc.positive(1))", "self.assertTrue(calc.positive(1))\n"
                             "        if calc.positive(0): time.sleep(30)")
        report = self.fixture([KILLED], tests=slow).run(caches=("clean",), timeout=1.5)
        result = report["results"][0]
        self.assertEqual((result["outcome"], result["reason"]), ("error", "timeout"))
        self.assertEqual(report["totals"], {"killed": 0, "survived": 0, "not_run": 0, "error": 1})

    def test_an_exhausted_budget_is_not_run(self):
        report = self.fixture([KILLED, CONTROL]).run(budget_seconds=0)
        self.assertEqual({v for v in outcomes(report).values()}, {("not_run", "budget_exhausted")})

    def test_an_infrastructure_exit_code_is_an_error(self):
        empty = {"unit": {**COMMAND, "argv": ["{python}", "-m", "unittest", "discover", "-s", ".", "-p", "nothing_*.py"]}}
        fixture = self.fixture([KILLED], commands=empty)
        report = fixture.run(caches=("warm",))
        # No tests at all: unittest exits 5 and the baseline already fails, so the mutant is not run.
        self.assertEqual(outcomes(report)[("boundary:positive", "warm")], ("not_run", "baseline_failed"))
        runner = ci_mutation.Runner(fixture.source, json.loads(fixture.seeds.read_text()),
                                    budget=ci_mutation.Budget(60), timeout=20, scratch_parent=fixture.scratch)
        runner.baselines[("unit", "warm")] = {"passed": True}
        self.assertEqual(outcomes({"results": runner.run_warm([KILLED])})[("boundary:positive", "warm")],
                         ("error", "infra_exit_code:5"))


class WarmTests(FixtureCase):
    def test_warm_restores_each_file_byte_for_byte_with_its_mtime(self):
        fixture = self.fixture([KILLED, CONTROL])
        report = fixture.run(caches=("warm",))
        expected = hashlib.sha256(CALC.encode()).hexdigest()
        self.assertEqual([r["restored_sha256"] for r in report["results"]], [expected, expected])

    def test_a_failed_restore_is_an_error_and_later_mutants_are_not_run(self):
        def bad_restore(path, original, stat):
            path.write_bytes(original + b"# left behind\n")

        fixture = self.fixture([KILLED, CONTROL, SURVIVED])
        report = fixture.run(caches=("warm",), restorer=bad_restore)
        self.assertEqual(outcomes(report), {
            ("boundary:positive", "warm"): ("error", "restore_failed"),
            ("control:comment", "warm"): ("not_run", "prior_restore_failed"),
            ("boundary:clamp-low", "warm"): ("not_run", "prior_restore_failed")})
        self.assertEqual(report["results"][0]["measured"], "killed")
        self.assertEqual(report["totals"], {"killed": 0, "survived": 0, "not_run": 2, "error": 1})
        self.assertTrue(report["source_unchanged"])

    def test_cache_states_that_disagree_are_named(self):
        counts, totals, differing = ci_mutation.summarise([
            {"id": "a", "cache": "clean", "outcome": "killed"}, {"id": "a", "cache": "warm", "outcome": "survived"},
            {"id": "b", "cache": "clean", "outcome": "killed"}, {"id": "b", "cache": "warm", "outcome": "killed"}])
        self.assertEqual(differing, ["a"])
        self.assertEqual(totals, {"killed": 3, "survived": 1, "not_run": 0, "error": 0})


class CommandLineTests(FixtureCase):
    def main(self, *argv):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            code = ci_mutation.main(list(argv))
        return code, json.loads(out.getvalue())

    def test_exit_is_zero_unless_strict_and_a_mismatch_was_measured(self):
        fixture = self.fixture([SURVIVED])
        common = ("--source", str(fixture.source), "--seeds", str(fixture.seeds), "--cache", "clean")
        code, report = self.main(*common)
        self.assertEqual((code, report["unexpected"]), (0, ["boundary:clamp-low@clean:survived"]))
        self.assertEqual(self.main(*common, "--strict")[0], 1)

    def test_an_unreadable_seed_list_is_reported_and_still_exits_zero(self):
        fixture = self.fixture([KILLED])
        fixture.seeds.write_text("{")
        code, report = self.main("--source", str(fixture.source), "--seeds", str(fixture.seeds))
        self.assertEqual(code, 0)
        self.assertFalse(report["completed"])
        self.assertTrue(report["failure"].startswith("seed_list_unreadable"))

    def test_the_age_of_the_last_successful_run_is_carried_forward(self):
        fixture = self.fixture([KILLED])
        previous = fixture.scratch.parent / "previous.json"
        previous.write_text(json.dumps({"completed": True, "generated_at": "2026-12-07T03:17:00Z"}))
        report = fixture.run(caches=("clean",), budget_seconds=0, previous=previous)
        self.assertFalse(report["completed"])
        self.assertEqual(report["last_successful_run_at"], "2026-12-07T03:17:00Z")
        self.assertGreater(report["previous_successful_run_age_seconds"], 0)


class SeedListTests(unittest.TestCase):
    def test_the_repository_seed_list_is_proposed_and_every_entry_applies_exactly_once(self):
        plan = ci_mutation.load_seeds(ci_mutation.DEFAULT_SEEDS)
        self.assertEqual(plan["status"], "proposed")
        self.assertTrue({"boundary", "authorization", "provenance", "control"} <= {s["kind"] for s in plan["seeds"]})
        for entry in plan["seeds"]:
            with self.subTest(entry["id"]):
                self.assertEqual(entry["status"], "proposed")
                self.assertTrue(entry["owner"])
                self.assertTrue(any(entry["file"].startswith(p) for p in plan["copy"]), "target is copied")
                text = (ci_mutation.REPO / entry["file"]).read_text(encoding="utf-8")
                self.assertEqual(text.count(entry["find"]), 1)
                if entry["expect"] == "survived":
                    self.assertTrue(entry.get("accepted_reason"))

    def test_the_seed_list_covers_the_lane_gate_the_aggregate_decision_and_the_evidence_checks(self):
        # S02-T17: the assertions Platform / Required rests on are seeded, each with a mutant that must be killed.
        plan = ci_mutation.load_seeds(ci_mutation.DEFAULT_SEEDS)
        killed = {}
        for entry in plan["seeds"]:
            if entry["expect"] == "killed":
                killed.setdefault(entry.get("assertion"), set()).add(entry["file"])
        self.assertIn("platform/ci/lane_gate.py", killed.get("lane-gate", set()))
        self.assertIn("platform/ci/aggregate.py", killed.get("aggregate-decision", set()))
        self.assertTrue(killed.get("evidence-check"), "an evidence check is seeded")

    def test_every_python_command_passes_unmutated_in_a_scratch_copy_of_the_seed_list(self):
        # A copy list that misses a file the tests read makes every seed on that command not_run (baseline_failed):
        # honest, but it measures nothing. Each Python command runs in well under a second.
        plan = ci_mutation.load_seeds(ci_mutation.DEFAULT_SEEDS)
        runner = ci_mutation.Runner(ci_mutation.REPO, plan, budget=ci_mutation.Budget(240), timeout=120)
        for name, command in plan["commands"].items():
            if command["argv"][0] != "{python}":
                continue
            with self.subTest(command=name):
                value = runner.baseline(name, "clean", None)
                self.assertTrue(value["passed"], value.get("tail"))

    def test_every_named_failing_test_exists_in_the_module_its_command_runs(self):
        # A renamed test would otherwise leave a seed expecting a failure from a test that no longer runs.
        plan = ci_mutation.load_seeds(ci_mutation.DEFAULT_SEEDS)
        for entry in plan["seeds"]:
            argv = plan["commands"][entry["command"]]["argv"]
            if "-p" not in argv:
                continue
            module = (ci_mutation.REPO / "platform/ci/tests" / argv[argv.index("-p") + 1]).read_text(encoding="utf-8")
            filters = [argv[i + 1] for i, part in enumerate(argv) if part == "-k"]
            for name in entry["expected_failing"]:
                with self.subTest(seed=entry["id"], test=name):
                    self.assertIn(f"def {name}(", module)
                    if filters:
                        self.assertTrue(any(f in name or f"class {f}(" in module for f in filters), "the -k filter runs it")
            for name in filters:
                with self.subTest(seed=entry["id"], filter=name):
                    self.assertTrue(f"def {name}(" in module or f"class {name}(" in module, "the -k filter names a test")


if __name__ == "__main__":
    unittest.main()
