"""The informational test inventory: a removed, renamed or deselected test is visible; an addition is not flagged."""
import contextlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import suite_inventory
from aggregate import MEASURED
from run import FINANCIAL_HELPER_SUITES, POSTGRES_SUITES

# A lane runner of the same shape as ci/run.py: the tables and loops the inventory reads, and nothing else.
RUNNER = '''
ROOT = None
POSTGRES_FIXTURES = {"test-persistence.sh": {"postgres-persistence": "src/repository.test.ts"}}
POSTGRES_SUITES = {name: suite for fixture in POSTGRES_FIXTURES.values() for name, suite in fixture.items()}
FINANCIAL_HELPER_SUITES = ("model-declarations",)

def typescript():
    for package in ("api", "db"):
        command = ["pnpm", "--filter", f"@gefi/{package}", "exec", "vitest", "run"]
        if package == "api": command += ["--exclude", "src/live.integration.test.ts"]
        if package == "db":
            for suite in POSTGRES_SUITES.values():
                command += ["--exclude", suite]
        if package in ("api", "schemas"):
            pass
    review_suite = "review.test.mts"
    execute(["tsx", "--test", "../../services/review/tests/" + review_suite])

def contracts():
    execute(["vitest", "run", "src/live.integration.test.ts"])

def python_tests():
    groups = (
        ("python-ci-tests", ROOT / "ci/tests", "test_*.py"),
        ("python-model-tests", ROOT / "services/engine/tests", "test_m6[1-8]_*.py", (ROOT / "services/engine",)),
        ("python-engine-tests", ROOT / "services/engine/tests", "test_*.py", (ROOT / "services/engine",), ("test_m6[1-8]_*.py",)),
    )
    pinned = (("python-pinned-tests", ROOT / "services/pinned/tests", "CI_PINNED_PYTHON", (ROOT / "services/pinned",)),)

def rust():
    for service, manifest in [("verifier", "services/verifier/Cargo.toml")]:
        pass
'''
PYTHON = '''
import unittest

class Shared:
    def test_shared(self): pass

class RunnerTests(Shared, unittest.TestCase):
    def test_counts(self): pass
    async def test_async(self): pass
    def helper(self): pass

class Derived(RunnerTests):
    def test_extra(self): pass

class NotATest(dict):
    def test_ignored(self): pass

def test_function(): pass
'''
NODE = '''
import { test, it } from "node:test";
test("adds amounts", () => { assert.ok(/a/.test("a")); });
it.each([[1, 2], [3, (4)]])("row %s", () => {});
test.skipIf(!process.env.DATABASE_URL)('needs a database', () => {});
for (const fixture of fixtures) test(`case ${fixture.id}`, () => {});
for (const c of cases) it(c.id, () => {});
// test("commented out", () => {});
test("adds amounts", () => {});
function test(name) {}
'''
FILES = {
    "ci/run.py": RUNNER,
    "ci/tests/test_runner.py": PYTHON,
    "ci/tests/package/__init__.py": "",
    "ci/tests/package/test_nested.py": "import unittest\nclass Nested(unittest.TestCase):\n    def test_nested(self): pass\n",
    "ci/tests/plain/test_unreached.py": "import unittest\nclass Unreached(unittest.TestCase):\n    def test_x(self): pass\n",
    "ci/tests/model-declarations.test.mts": 'test("every declaration holds", () => {});',
    "services/engine/tests/test_m61_pairs.py": "import unittest\nclass M61(unittest.TestCase):\n    def test_a(self): pass\n",
    "services/engine/tests/test_cash.py": "import unittest\nclass Cash(unittest.TestCase):\n    def test_a(self): pass\n    def test_b(self): pass\n",
    "services/pinned/tests/test_budget.py": "import unittest\nclass Budget(unittest.TestCase):\n    def test_a(self): pass\n",
    "services/review/tests/review.test.mts": 'test("reviews", () => {});',
    "services/verifier/Cargo.toml": "[package]",
    "services/verifier/src/lib.rs": "#[test]\nfn accepts() {}\n#[tokio::test]\n#[ignore]\nasync fn rejects() {}\nfn helper() {}\n",
    "apps/api/package.json": "{}",
    "apps/api/src/route.test.ts": NODE,
    "apps/api/src/live.integration.test.ts": 'it("talks to the verifier", () => {});',
    "apps/api/node_modules/dep/dep.test.ts": 'it("is not ours", () => {});',
    "packages/db/package.json": "{}",
    "packages/db/src/repository.test.ts": 'it("persists", () => {});',
    "packages/db/src/sql.test.ts": 'it("builds sql", () => {});',
    "apps/web/package.json": json.dumps({"scripts": {"test": "node --import ./hook.mjs --test src/lib/*.test.mjs"}}),
    "apps/web/src/lib/format.test.mjs": 'test("formats", () => {});',
    "apps/web/src/lib/deep/skipped.test.mjs": 'test("outside the glob", () => {});',
}


def write(root, files):
    for path, text in files.items():
        target = Path(root) / "platform" / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)


def inventory(files):
    with tempfile.TemporaryDirectory() as directory:
        write(directory, files)
        return suite_inventory.collect(suite_inventory.Tree.directory(directory))


def changed(**edits):
    """The difference from the fixture tree to one with files replaced (text), removed (None) or added."""
    files = {**FILES, **edits}
    return suite_inventory.compare(inventory(FILES), inventory({path: text for path, text in files.items() if text is not None}))


class GroupTests(unittest.TestCase):
    def test_groups_come_from_the_trees_own_runner_and_web_script(self):
        groups = inventory(FILES)
        self.assertEqual(groups["notes"], [])
        self.assertEqual({name: sorted(files) for name, files in groups["groups"].items()}, {
            "python-ci-tests": ["ci/tests/package/test_nested.py", "ci/tests/test_runner.py"],
            "python-model-tests": ["services/engine/tests/test_m61_pairs.py"],
            "python-engine-tests": ["services/engine/tests/test_cash.py"],
            "python-pinned-tests": ["services/pinned/tests/test_budget.py"],
            "typescript-api": ["apps/api/src/route.test.ts"],
            "typescript-db": ["packages/db/src/sql.test.ts"],
            "postgres-persistence": ["packages/db/src/repository.test.ts"],
            "model-declarations-tests": ["ci/tests/model-declarations.test.mts"],
            "typescript:review.test.mts": ["services/review/tests/review.test.mts"],
            "contracts:src/live.integration.test.ts": ["apps/api/src/live.integration.test.ts"],
            "web-tests": ["apps/web/src/lib/format.test.mjs"],
            "verifier-tests": ["services/verifier/src/lib.rs"],
        })
        # Test-like files no group selects are kept, so a file that leaves its group is told from a deleted one.
        self.assertEqual(groups["unassigned"], ["apps/web/src/lib/deep/skipped.test.mjs", "ci/tests/plain/test_unreached.py"])

    def test_python_identities_equal_unittest_discovery(self):
        with tempfile.TemporaryDirectory() as directory:
            write(directory, FILES)
            folder = Path(directory) / "platform/ci/tests"
            program = ("import sys, unittest\n"
                       "def walk(suite):\n"
                       "    for test in suite:\n"
                       "        yield from walk(test) if isinstance(test, unittest.TestSuite) else [test.id()]\n"
                       "print('\\n'.join(walk(unittest.TestLoader().discover(sys.argv[1], pattern='test_*.py', top_level_dir=sys.argv[1]))))")
            discovered = subprocess.run([sys.executable, "-c", program, str(folder)], check=True, capture_output=True, text=True).stdout.split()
        files = inventory(FILES)["groups"]["python-ci-tests"]
        static = [f"{Path(path).relative_to('ci/tests').with_suffix('').as_posix().replace('/', '.')}.{name}"
                  for path, names in files.items() for name in names]
        self.assertEqual(sorted(static), sorted(discovered))
        self.assertEqual(files["ci/tests/test_runner.py"], [
            "Derived.test_async", "Derived.test_counts", "Derived.test_extra", "Derived.test_shared",
            "RunnerTests.test_async", "RunnerTests.test_counts", "RunnerTests.test_shared"])

    def test_node_titles_are_declarations_and_repeats_stay_distinct(self):
        self.assertEqual(suite_inventory.node_ids(NODE), [
            "adds amounts", "adds amounts #2", "case ${fixture.id}", "needs a database", "row %s", "{c.id}"])

    def test_rust_crates_are_read_from_the_targets_table_run_py_imports(self):
        runner = RUNNER.replace('[("verifier", "services/verifier/Cargo.toml")]',
                                '((service, crate["manifest"]) for service, crate in rust_targets.CRATES.items())')
        table = 'CRATES = {"verifier": {"manifest": "services/verifier/Cargo.toml", "targets": ("unittests src/lib.rs",)}}\n'
        found = inventory({**FILES, "ci/run.py": runner, "ci/rust_targets.py": table})
        self.assertEqual(found["groups"]["verifier-tests"], inventory(FILES)["groups"]["verifier-tests"])
        self.assertFalse([note for note in found["notes"] if note.startswith("run.py:")])
        # Without the table the group is missing, and the inventory says so instead of guessing.
        missing = inventory({**FILES, "ci/run.py": runner})
        self.assertNotIn("verifier-tests", missing["groups"])
        self.assertIn("run.py: rust() manifests not read (KeyError); its groups are missing from this inventory", missing["notes"])

    def test_rust_tests_are_the_functions_after_a_test_attribute(self):
        self.assertEqual(suite_inventory.rust_ids(FILES["services/verifier/src/lib.rs"]), ["accepts", "rejects"])

    def test_an_unreadable_table_is_a_note_and_the_rest_is_still_listed(self):
        files = {**FILES, "ci/run.py": RUNNER.replace('ROOT / "ci/tests", "test_*.py"', 'folder(), "test_*.py"')}
        groups = inventory(files)
        self.assertEqual(groups["notes"], ["run.py: python_tests() groups not read (ValueError); its groups are missing from this inventory"])
        self.assertNotIn("python-ci-tests", groups["groups"])
        self.assertIn("typescript-api", groups["groups"])
        # A loop that is no longer found (next() of nothing) is a note too, not a traceback in the job log.
        groups = inventory({**FILES, "ci/run.py": RUNNER.replace("for package in (", "for name in (")})
        self.assertEqual(groups["notes"], ["run.py: typescript() Vitest packages not read (StopIteration); its groups are missing from this inventory"])
        self.assertIn("python-ci-tests", groups["groups"])


class DifferenceTests(unittest.TestCase):
    def totals(self, result, **expected):
        flagged = {key: value for key, value in result["totals"].items()
                   if value and key not in ("groups", "groups_changed", "head_files", "head_tests")}
        self.assertEqual(flagged, expected)

    def test_identical_trees_and_additions_are_not_flagged(self):
        result = changed(**{"ci/tests/test_new.py": "import unittest\nclass New(unittest.TestCase):\n    def test_n(self): pass\n",
                            "apps/api/src/route.test.ts": NODE + 'test("one more", () => {});'})
        self.totals(result)
        text = suite_inventory.markdown(result)
        self.assertIn("**No test file or declared test was removed, renamed or deselected** in 12 measured groups", text)
        self.assertNotIn("###", text)

    def test_a_deleted_file_and_a_deleted_test_are_listed_under_their_group(self):
        result = changed(**{"services/engine/tests/test_cash.py": None,
                            "ci/tests/test_runner.py": PYTHON.replace("    def test_counts(self): pass\n", "")})
        self.totals(result, removed_files=1, removed_tests=2)
        self.assertEqual(result["groups"]["python-engine-tests"]["removed_files"], [{"path": "services/engine/tests/test_cash.py", "tests": 2}])
        self.assertEqual(result["groups"]["python-ci-tests"]["removed_tests"],
                         {"ci/tests/test_runner.py": {"removed": ["Derived.test_counts", "RunnerTests.test_counts"], "added": 0}})
        text = suite_inventory.markdown(result)
        self.assertIn("| python-engine-tests | 1 → 0 | 2 → 0 |", text)
        self.assertIn("- Removed: `services/engine/tests/test_cash.py` (2 declared tests)", text)
        self.assertIn("- `ci/tests/test_runner.py`: 2 removed, 0 added: `Derived.test_counts`, `RunnerTests.test_counts`", text)

    def test_a_renamed_test_is_one_removed_and_one_added(self):
        result = changed(**{"apps/web/src/lib/format.test.mjs": 'test("formats money", () => {});'})
        self.assertEqual(result["groups"]["web-tests"]["removed_tests"],
                         {"apps/web/src/lib/format.test.mjs": {"removed": ["formats"], "added": 1}})

    def test_a_renamed_file_is_not_reported_as_deleted(self):
        moved = FILES["services/engine/tests/test_cash.py"] + "    def test_c(self): pass\n"
        result = changed(**{"services/engine/tests/test_cash.py": None, "services/engine/tests/test_cash_flow.py": moved})
        self.totals(result, renamed_files=1)
        self.assertEqual(result["groups"]["python-engine-tests"]["renamed_files"], [
            {"from": "services/engine/tests/test_cash.py", "to": "services/engine/tests/test_cash_flow.py",
             "kept": 2, "of": 2, "groups": ["python-engine-tests"], "removed": []}])

    def test_a_file_moved_out_of_every_group_is_flagged_as_uncollected(self):
        # Same content, but the web script's glob does not reach the new folder.
        result = changed(**{"apps/web/src/lib/format.test.mjs": None, "apps/web/src/lib/deep/format.test.mjs": FILES["apps/web/src/lib/format.test.mjs"]})
        self.totals(result, renamed_files=1, uncollected_files=1)
        self.assertIn("**no measured group collects the new path**", suite_inventory.markdown(result))

    def test_a_narrowed_pattern_or_new_exclude_shows_the_file_as_no_longer_collected(self):
        for old, new, group, path in (
            ('"test_*.py", (ROOT / "services/engine",), ("test_m6[1-8]_*.py",)', '"test_*.py", (ROOT / "services/engine",), ("test_m6[1-8]_*.py", "test_cash.py")',
             "python-engine-tests", "services/engine/tests/test_cash.py"),
            ('"--exclude", "src/live.integration.test.ts"]', '"--exclude", "src/live.integration.test.ts", "--exclude", "src/route.test.ts"]',
             "typescript-api", "apps/api/src/route.test.ts"),
            ('FINANCIAL_HELPER_SUITES = ("model-declarations",)', "FINANCIAL_HELPER_SUITES = ()",
             "model-declarations-tests", "ci/tests/model-declarations.test.mts"),
        ):
            with self.subTest(group=group):
                self.assertIn(old, RUNNER)
                result = changed(**{"ci/run.py": RUNNER.replace(old, new)})
                self.totals(result, uncollected_files=1, **({"removed_groups": 1} if "HELPER" in old else {}))
                self.assertEqual([item["path"] for item in result["groups"][group]["uncollected_files"]], [path])
                self.assertIn(f"- Still in the tree but no measured group collects it: `{path}`", suite_inventory.markdown(result))

    def test_a_file_that_changes_group_is_said_to_be_still_collected(self):
        result = changed(**{"ci/run.py": RUNNER.replace('"test_m6[1-8]_*.py", (ROOT', '"test_m6[2-8]_*.py", (ROOT', 1)
                            .replace('("test_m6[1-8]_*.py",)', '("test_m6[2-8]_*.py",)')})
        self.totals(result, moved_files=1)
        self.assertEqual(result["groups"]["python-model-tests"]["moved_files"],
                         [{"path": "services/engine/tests/test_m61_pairs.py", "groups": ["python-engine-tests"]}])


class CommandTests(unittest.TestCase):
    def git(self, directory, *arguments):
        subprocess.run(["git", "-C", str(directory), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *arguments],
                       check=True, capture_output=True)

    def test_two_git_revisions_are_compared_without_a_checkout_and_the_exit_code_stays_zero(self):
        with tempfile.TemporaryDirectory() as directory:
            write(directory, FILES)
            self.git(directory, "init", "-q")
            self.git(directory, "add", "-A")
            self.git(directory, "commit", "-q", "-m", "base")
            (Path(directory) / "platform/services/engine/tests/test_cash.py").unlink()
            self.git(directory, "commit", "-q", "-am", "head")
            from_git = suite_inventory.collect(suite_inventory.Tree.revision("HEAD", directory))
            from_files = suite_inventory.collect(suite_inventory.Tree.directory(directory))
            self.assertEqual(from_git["groups"]["python-engine-tests"], {})
            self.assertEqual({k: v for k, v in from_git.items() if k != "source"}, {k: v for k, v in from_files.items() if k != "source"})
            summary, structured, saved = (Path(directory) / name for name in ("summary.md", "diff.json", "base.json"))
            with contextlib.redirect_stdout(io.StringIO()) as output:
                codes = [suite_inventory.main(["diff", "HEAD~1", "HEAD", "--repo", directory, "--out", str(summary), "--json", str(structured)]),
                         suite_inventory.main(["collect", "HEAD~1", "--repo", directory, "--out", str(saved)]),
                         suite_inventory.main(["diff", str(saved), directory])]
            self.assertEqual(codes, [0, 0, 0])  # A removal is reported, never an exit code.
            self.assertIn("- Removed: `services/engine/tests/test_cash.py` (2 declared tests)", summary.read_text())
            self.assertEqual(json.loads(structured.read_text())["totals"]["removed_files"], 1)
            self.assertIn("1 test file(s) removed", output.getvalue())  # Saved inventory against a checkout directory.

    def test_the_summary_is_appended_for_the_job_page(self):
        with tempfile.TemporaryDirectory() as directory:
            write(directory, FILES)
            summary = Path(directory) / "step-summary.md"
            summary.write_text("earlier step\n")
            with patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(summary)}), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(suite_inventory.main(["diff", directory, directory, "--summary"]), 0)
            self.assertTrue(summary.read_text().startswith("earlier step\n## Test inventory (informational)\n"))

    def test_a_workflow_step_that_runs_it_cannot_fail_its_job_and_required_does_not_read_it(self):
        workflows = sorted((suite_inventory.ROOT.parent / ".github/workflows").glob("*.yml"))
        self.assertTrue(workflows)
        for workflow in workflows:
            for step in re.split(r"\n(?=      - )", workflow.read_text()):
                if "suite_inventory.py" in step:
                    self.assertIn("\n        continue-on-error: true\n", step, workflow.name)
                    # A hung step would otherwise run into the job's own timeout, which continue-on-error does not cover.
                    self.assertRegex(step, r"\n        timeout-minutes: [12]\b", workflow.name)
                    self.assertNotIn("id:", step, workflow.name)  # No output for a later step or job to depend on.
        for reader in ("aggregate.py", "lane_gate.py", "run.py"):
            self.assertNotIn("suite_inventory", (suite_inventory.ROOT / "ci" / reader).read_text(), reader)

    def test_an_unreadable_source_is_a_usage_error_not_a_clean_result(self):
        with tempfile.TemporaryDirectory() as directory, contextlib.redirect_stderr(io.StringIO()) as errors:
            self.assertEqual(suite_inventory.main(["diff", directory, directory]), 2)
            (Path(directory) / "other.json").write_text("{}")
            self.assertEqual(suite_inventory.main(["diff", str(Path(directory) / "other.json"), directory]), 2)
            self.assertIn("no platform/ci/run.py", errors.getvalue())


class RepositoryTests(unittest.TestCase):
    """The reader keeps up with this repository's own ci/run.py: its tables are read, and a tree equals itself."""

    def test_this_checkout_is_inventoried_without_notes_and_differs_from_itself_in_nothing(self):
        groups = suite_inventory.collect(suite_inventory.Tree.directory(suite_inventory.ROOT))
        # Only the reader's own drift from run.py fails here. Notes about other files (a package that adds a
        # vitest.config, a test file that does not parse) belong in the informational summary, not in a red Python lane.
        self.assertEqual([note for note in groups["notes"] if note.startswith("run.py:")], [])
        expected = (MEASURED["python"] | set(POSTGRES_SUITES) | {f"{name}-tests" for name in FINANCIAL_HELPER_SUITES}
                    | MEASURED["rust"] | {name for name in MEASURED["typescript"] if name.startswith("typescript-")} | {"web-tests"})
        self.assertEqual(sorted(expected - {name for name, files in groups["groups"].items() if any(files.values())}), [])
        self.assertIn("ci/tests/test_suite_inventory.py", groups["groups"]["python-ci-tests"])
        self.assertIn("DifferenceTests.test_a_renamed_file_is_not_reported_as_deleted",
                      groups["groups"]["python-ci-tests"]["ci/tests/test_suite_inventory.py"])
        result = suite_inventory.compare(groups, groups)
        self.assertEqual(result["totals"]["groups_changed"], 0)
        self.assertIn("**No test file or declared test was removed, renamed or deselected**", suite_inventory.markdown(result))


if __name__ == "__main__":
    unittest.main()
