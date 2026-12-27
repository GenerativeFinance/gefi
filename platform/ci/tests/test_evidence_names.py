"""A passing count is not enough: a PostgreSQL report must name its database case and a crate each of its targets.

Both defects were measured on the validators as they stood. A deposit readback report holding only the input check
passed as 1 of 1 (main reports 2 of 2), and a verifier whose observation target ran nothing stayed a passing crate
on the strength of its unit tests.
"""
import json
import re
import sys
import tomllib
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import run  # noqa: E402
import rust_targets  # noqa: E402
from aggregate import MEASURED  # noqa: E402

DEPOSIT = "test-deposit-evidence.sh"
RLS = "test-row-level-security.sh"
# The case a suite runs with or without a database, by suite; the other case is in run.POSTGRES_LIVE_CASES.
INPUT_CHECKS = {
    "tests/deposit-retention-evidence.test.ts": "GF-M83 retained deposit evidence binds both declared producers to their pinned bytes",
    "tests/deposit-readback-restart.test.ts": "GF-M83 deposit readback after a database restart refuses a malformed selection before reading any store",
}
# A case registered under a plain `if`: with the condition false it is absent from the report, not reported skipped.
CONDITIONAL = re.compile(r"^\s*if \(.*\)\s*(?:\{\s*\n\s*)?(?:it|describe)\b", re.M)

# `cargo test --locked -- --format terse` as the Rust job printed it on main (86c8b37e, run 49008571398), less the
# compile lines and timestamps. linux_native_limits.rs is behind a feature this command does not enable.
CARGO_ON_MAIN = {
    "secure-aggregation": """\
     Running unittests src/main.rs (services/secure-aggregation/target/debug/deps/gefi_secagg-4e33445549f34c59)

running 4 tests
....
test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s
""",
    "zk-verifier": """\
     Running unittests src/lib.rs (services/zk-verifier/target/debug/deps/gefi_zk_verifier-7cee455269ddc952)

running 11 tests
...........
test result: ok. 11 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 8.48s

     Running unittests src/main.rs (services/zk-verifier/target/debug/deps/gefi_zk_verifier-23cf77a63c323ef3)

running 4 tests
....
test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.20s

     Running tests/linux_native_limits.rs (services/zk-verifier/target/debug/deps/linux_native_limits-2c2230ff139f8b69)

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

     Running tests/linux_observation_sequence.rs (services/zk-verifier/target/debug/deps/linux_observation_sequence-ff12a5c8579e6396)

running 1 test
.
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 10.76s

   Doc-tests gefi_zk_verifier

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
""",
    "service-contracts": """\
     Running unittests src/lib.rs (packages/service-contracts/target/debug/deps/gefi_service_contracts-d355c16b12a7af01)

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

     Running tests/conformance.rs (packages/service-contracts/target/debug/deps/conformance-e0a009fb6ed31b91)

running 2 tests
..
test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.20s

   Doc-tests gefi_service_contracts

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
""",
}
OBSERVATION = "tests/linux_observation_sequence.rs"
OBSERVATION_RAN = "running 1 test\n.\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 10.76s"
OBSERVATION_IDLE = "running 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s"


def reports_of(check):
    """Every report name a PostgreSQL check reads, as postgres_checks builds them."""
    return [check, *(f"{check}-{phase}" for phase in run.POSTGRES_EXTRA_PHASES.get(check, ())),
            *([f"{check}-restore"] if check in run.POSTGRES_WITH_RESTORE else [])]


class PostgresLiveCases(unittest.TestCase):
    def fixture_checks(self, script, cases):
        """Run the collector over passing Vitest cases supplied by one fixture script."""
        def execute(command, *, env, timeout):
            if command[-1] != f"scripts/{script}":
                return 0, ""
            for report, names in cases.items():
                suite = run.POSTGRES_SUITES[report]
                Path(env["GEFI_POSTGRES_REPORT_DIR"], f"{report}.json").write_text(json.dumps({
                    "numTotalTests": len(names), "numPassedTests": len(names), "numFailedTests": 0, "numPendingTests": 0,
                    "testResults": [{"name": "/workspace/packages/db/" + suite, "assertionResults": [
                        {"fullName": name, "status": "passed"} for name in names]}]}))
            return 0, ""
        with patch.object(run, "execute", side_effect=execute):
            return {check["name"]: check for check in run.postgres_checks() if check["script"] == script}

    def healthy(self):
        return {report: [INPUT_CHECKS[suite], *run.POSTGRES_LIVE_CASES[report]]
                for report, suite in run.POSTGRES_FIXTURES[DEPOSIT].items()}

    def test_reports_naming_both_cases_pass_as_main_reports_them(self):
        checks = self.fixture_checks(DEPOSIT, self.healthy())
        self.assertEqual(set(checks), set(run.POSTGRES_FIXTURES[DEPOSIT]))
        for check in checks.values():
            self.assertEqual((check["status"], check["counts"]), ("passed", run.counts(2, 2)), check)

    def test_a_report_of_the_input_check_alone_fails_its_own_check_only(self):
        # What vitest writes when the script loses the database or handoff variable: one case, passed, exit 0.
        for report, suite in run.POSTGRES_FIXTURES[DEPOSIT].items():
            with self.subTest(report=report):
                checks = self.fixture_checks(DEPOSIT, {**self.healthy(), report: [INPUT_CHECKS[suite]]})
                failed = checks.pop(report)
                self.assertEqual((failed["status"], failed["counts"], failed["exit_code"]), ("failed", run.counts(1, 1), 0))
                self.assertEqual(failed["reason"], run.failures.clip(
                    f"not_run:live case absent from the report: {run.POSTGRES_LIVE_CASES[report][0]}"))
                self.assertTrue(failed["reason"].startswith(run.ABSENT_REASONS))
                self.assertEqual({check["status"] for check in checks.values()}, {"passed"})

    def test_another_passing_case_does_not_stand_in_for_the_live_case(self):
        report = "postgres-deposit-readback-restored"
        stand_in = [INPUT_CHECKS[run.POSTGRES_SUITES[report]], "GF-M83 deposit readback after a database restart returns something"]
        self.assertEqual(self.fixture_checks(DEPOSIT, {**self.healthy(), report: stand_in})[report]["status"], "failed")
        # The live case of the writer suite is not the readback's either.
        writer = [INPUT_CHECKS[run.POSTGRES_SUITES[report]], *run.POSTGRES_LIVE_CASES["postgres-deposit-evidence"]]
        self.assertEqual(self.fixture_checks(DEPOSIT, {**self.healthy(), report: writer})[report]["status"], "failed")

    def test_rls_declaration_checks_cannot_stand_in_for_live_application_and_restore(self):
        report = "postgres-row-level-security"
        static = "row-level security declarations the role script keeps the application role without BYPASSRLS and gives no role a password"
        live, restored = run.POSTGRES_LIVE_CASES[report]
        for names, expected in (([static], "failed"), ([static, live], "failed"),
                                ([static, restored], "failed"), ([static, live, restored], "passed")):
            with self.subTest(names=names):
                check = self.fixture_checks(RLS, {report: names})[report]
                self.assertEqual((check["status"], check["exit_code"]), (expected, 0))
                self.assertEqual(check["counts"], run.counts(len(names), len(names)))

    def test_rls_route_report_must_name_the_restricted_role(self):
        report = "postgres-row-level-security-routes"
        unrestricted = run.POSTGRES_LIVE_CASES["postgres-route-authorization"][0]
        restricted = run.POSTGRES_LIVE_CASES[report][0]
        for name, expected in ((unrestricted, "failed"), (restricted, "passed")):
            with self.subTest(name=name):
                check = self.fixture_checks(RLS, {report: [name]})[report]
                self.assertEqual((check["status"], check["exit_code"]), (expected, 0))

    def test_named_cases_are_declared_by_the_suite_their_report_runs(self):
        known = {report: check for check in run.POSTGRES_SUITES for report in reports_of(check)}
        for report, cases in run.POSTGRES_LIVE_CASES.items():
            self.assertIn(report, known)
            self.assertTrue(cases, report)
            source = (run.ROOT / "packages/db" / run.POSTGRES_SUITES[known[report]]).read_text(encoding="utf-8")
            declared = {f"{group} {case}" for group in re.findall(r'\bdescribe(?:\.skipIf\([^()\n]*\))?\("([^"]+)"', source)
                        for case in re.findall(r'\bit\("([^"]+)"', source)}
            # A case outside any describe is reported under its own title; one inside starts further from the margin.
            declared |= set(re.findall(r'^(?:if \(.*\) )?it\("([^"]+)"', source, re.M))
            for case in cases:
                # A renamed or deleted case fails here, before the PostgreSQL lane reports it missing.
                self.assertIn(case, declared, report)
                self.assertNotIn(case, INPUT_CHECKS.values())

    def test_a_suite_that_can_drop_its_database_case_names_it(self):
        # A single report cannot tell a dropped case from one that never existed. A check with several reports
        # already fails: the case that needs no database then passes in each of them, which counts as failed.
        conditional = set()
        for check, suite in run.POSTGRES_SUITES.items():
            source = (run.ROOT / "packages/db" / suite).read_text(encoding="utf-8")
            if CONDITIONAL.search(source) and len(reports_of(check)) == 1:
                conditional.add(check)
        self.assertGreaterEqual(conditional, set(run.POSTGRES_FIXTURES[DEPOSIT]))
        self.assertLessEqual(conditional, set(run.POSTGRES_LIVE_CASES))
        for suite in ("tests/irrbb-runs.test.ts", "tests/runway-runs.test.ts"):
            self.assertTrue(CONDITIONAL.search((run.ROOT / "packages/db" / suite).read_text(encoding="utf-8")), suite)
        alone = {"pins the curve": "passed"}
        self.assertEqual(run.postgres_counts([alone, alone]), run.counts(1, 0, 1))


class RustTargets(unittest.TestCase):
    def lane(self, outputs, exits=None):
        def execute(command, *args, **kwargs):
            if command[:2] != ["cargo", "test"]:
                return 0, ""
            manifest = command[command.index("--manifest-path") + 1]
            service = next(service for service, crate in rust_targets.CRATES.items() if crate["manifest"] == manifest)
            return (exits or {}).get(service, 0), outputs[service]
        with patch.object(run, "execute", side_effect=execute), patch.object(run, "write_report", side_effect=lambda lane, checks: checks):
            return {check["name"]: check for check in run.rust()}

    def test_the_output_recorded_on_main_passes_with_every_target_counted(self):
        checks = self.lane(CARGO_ON_MAIN)
        self.assertEqual({name for name in checks if name.endswith("-tests")}, MEASURED["rust"])
        self.assertEqual({name: (checks[name]["status"], checks[name]["counts"]) for name in MEASURED["rust"]}, {
            "secure-aggregation-tests": ("passed", run.counts(4, 4)), "zk-verifier-tests": ("passed", run.counts(16, 16)),
            "service-contracts-tests": ("passed", run.counts(2, 2))})
        self.assertEqual(checks["zk-verifier-tests"]["targets"],
                         {"unittests src/lib.rs": 11, "unittests src/main.rs": 4, OBSERVATION: 1})
        coloured = {service: output.replace("     Running", "\x1b[1m\x1b[92m     Running\x1b[0m") for service, output in CARGO_ON_MAIN.items()}
        self.assertEqual({check["status"] for check in self.lane(coloured).values()}, {"passed"})

    def test_a_crate_whose_observation_target_ran_nothing_fails(self):
        self.assertEqual(CARGO_ON_MAIN["zk-verifier"].count(OBSERVATION_RAN), 1)
        compiled_out = CARGO_ON_MAIN["zk-verifier"].replace(OBSERVATION_RAN, OBSERVATION_IDLE)
        removed = re.sub(r"     Running tests/linux_observation_sequence\.rs.*?finished in 10\.76s\n\n", "", CARGO_ON_MAIN["zk-verifier"], flags=re.S)
        self.assertNotIn(OBSERVATION, removed)
        for output in (compiled_out, removed):
            checks = self.lane({**CARGO_ON_MAIN, "zk-verifier": output})
            check = checks.pop("zk-verifier-tests")
            # Fifteen unit tests still pass and cargo still exits 0.
            self.assertEqual((check["status"], check["counts"], check["exit_code"]), ("failed", run.counts(15, 15), 0))
            self.assertEqual(check["reason"], f"not_run:cargo test target ran no passing case: {OBSERVATION}")
            self.assertTrue(check["reason"].startswith(run.ABSENT_REASONS))
            self.assertEqual(check["targets"][OBSERVATION], 0)
            self.assertEqual({other["status"] for other in checks.values()}, {"passed"})

    def test_every_mandatory_target_is_required_on_its_own(self):
        for service, crate in rust_targets.CRATES.items():
            for target in crate["targets"]:
                with self.subTest(target=f"{service}:{target}"):
                    block = re.compile(r"(     Running " + re.escape(target) + r" \(.*?test result: ok\. )\d+ passed", re.S)
                    idle, changed = block.subn(r"\g<1>0 passed", CARGO_ON_MAIN[service])
                    self.assertEqual(changed, 1)
                    check = self.lane({**CARGO_ON_MAIN, service: idle})[f"{service}-tests"]
                    self.assertEqual(check["status"], "failed")
                    if check["counts"]["passed"]:
                        self.assertEqual(check["reason"], f"not_run:cargo test target ran no passing case: {target}")

    def test_a_failing_run_keeps_its_own_first_failure(self):
        failing = CARGO_ON_MAIN["zk-verifier"].split("     Running unittests src/main.rs")[0].replace(
            "test result: ok. 11 passed; 0 failed", "---- genuine::tests::admits stdout ----\ntest result: FAILED. 10 passed; 1 failed")
        # cargo stops at the first failing target, so the later targets are absent; the failed test is the reason.
        check = self.lane({**CARGO_ON_MAIN, "zk-verifier": failing}, {"zk-verifier": 101})["zk-verifier-tests"]
        self.assertEqual((check["status"], check["exit_code"], check["targets"][OBSERVATION]), ("failed", 101, 0))
        self.assertTrue(check["reason"].startswith("test_failed:genuine::tests::admits"), check["reason"])

    def test_the_table_names_every_test_target_of_every_lane_crate(self):
        self.assertEqual({f"{service}-tests" for service in rust_targets.CRATES}, MEASURED["rust"])
        for service, crate in rust_targets.CRATES.items():
            manifest = run.ROOT / crate["manifest"]
            root, features = manifest.parent, crate.get("feature_targets", {})
            declared = tomllib.loads(manifest.read_text(encoding="utf-8")).get("features", {})
            on_disk = {f"tests/{path.name}" for path in (root / "tests").glob("*.rs")}
            integration = {target for target in crate["targets"] if target.startswith("tests/")}
            # A new tests/*.rs file is a new target: it joins one of the two lists in the same change.
            self.assertEqual(on_disk, integration | set(features), service)
            self.assertFalse(integration & set(features), service)
            for target in on_disk:
                gate = re.search(r'^#!\[cfg\(feature = "([^"]+)"\)\]', (root / target).read_text(encoding="utf-8"), re.M)
                self.assertEqual(gate.group(1) if gate else None, features.get(target), target)
                if gate:
                    self.assertIn(gate.group(1), declared, target)
                else:
                    self.assertRegex((root / target).read_text(encoding="utf-8"), r"#\[(?:tokio::)?test\b", target)
            units = {target for target in crate["targets"] if target.startswith("unittests ")}
            self.assertEqual(units | integration, set(crate["targets"]), service)
            for target in units:
                self.assertTrue((root / target.split(" ", 1)[1]).is_file(), target)
            if not units:
                for path in (root / "src").rglob("*.rs"):
                    self.assertNotRegex(path.read_text(encoding="utf-8"), r"#\[(?:tokio::)?test\b", path)

    def test_the_feature_target_is_counted_by_the_check_that_enables_its_feature(self):
        owner = (run.ROOT / "services/zk-verifier/resource-conformance/run.py").read_text(encoding="utf-8")
        for target, feature in rust_targets.CRATES["zk-verifier"]["feature_targets"].items():
            self.assertRegex(owner, rf"'--features', '{feature}', '--test', '{Path(target).stem}'")


if __name__ == "__main__":
    unittest.main()
