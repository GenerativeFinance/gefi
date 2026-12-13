"""Every PostgreSQL-gated database test is run by the canonical fixture registry or listed as not yet registered.

The db package's default run passes a file whose database cases are skipped because its URL variable is unset, so a
green `typescript-db` says nothing about those cases. `run.POSTGRES_FIXTURES` is the only place that starts a database
and counts them. This suite holds, from source alone:

- a db test file that reads a database URL is either registered or listed in ci/postgres-unregistered.json with its
  variable, its fixture script if it has one, and the reason it is not registered. A new gated file in neither fails;
- the list is a ratchet: an entry whose file was registered, lost its gate, changed its variable or went away fails;
- every report the registry reads is written by a `run_suite` call of the registered script, and a registered script
  writes no report the registry would ignore.

It proves routing, not that a database case passed: the counted reports of the TypeScript lane do that. The opt-in
`*.integration.ts` profiles have their own configs and scripts, are never collected by the default run, and are out
of scope here.
"""
from collections import Counter
import json
from pathlib import Path
import re
import tempfile
import unittest

import run

PLATFORM = Path(__file__).resolve().parents[2]
DB = PLATFORM / "packages/db"
SCRIPTS = PLATFORM / "scripts"
UNREGISTERED = PLATFORM / "ci/postgres-unregistered.json"
# What vitest collects by default; the db package has no default config that narrows it.
TEST_FILE = re.compile(r"\.(?:test|spec)\.[cm]?[jt]sx?$")
URL = re.compile(r"process\.env\.(\w+_URL)\b")
DRIVER = re.compile(r"""from\s+["'](?:postgres|pg|drizzle-orm/(?:postgres-js|node-postgres)[\w/-]*)["']""")
RUN_SUITE = re.compile(r"\brun_suite\s+(postgres-[\w-]+)\s+((?:src|tests)/[\w./-]+)")


def db_test_files(db=DB):
    """{path under packages/db: sorted database URL variables, or None when the file never touches PostgreSQL}."""
    found = {}
    for path in sorted(db.rglob("*")):
        if "node_modules" in path.parts or not path.is_file() or not TEST_FILE.search(path.name):
            continue
        body = path.read_text()
        variables = sorted(set(URL.findall(body)))
        found[path.relative_to(db).as_posix()] = variables if variables or DRIVER.search(body) else None
    return found


def script_reports(scripts=SCRIPTS):
    """(script, report, test file) for every `run_suite` call outside a comment."""
    return [(path.name, *call.groups()) for path in sorted(scripts.rglob("*.sh")) for line in path.read_text().splitlines()
            if not line.lstrip().startswith("#") for call in RUN_SUITE.finditer(line)]


def expected_reports(fixtures, restored, phases):
    """(script, report, test file) for every report file `run.postgres_checks` reads."""
    return [(script, name + suffix, suite) for script, suites in fixtures.items() for name, suite in suites.items()
            for suffix in ("", *(f"-{phase}" for phase in phases.get(name, ())), *(("-restore",) if name in restored else ()))]


def routing_drift(files, registered, unregistered, calls):
    """Reasons the registry and the not-yet-registered list no longer account for every gated file."""
    problems = []
    for path, variables in files.items():
        if variables is None or path in registered:
            continue
        if not variables:
            problems.append(f"{path}: imports a PostgreSQL driver but reads no *_URL variable; classify it by hand")
        elif path not in unregistered:
            problems.append(f"{path}: gated on {', '.join(variables)} but neither registered in run.POSTGRES_FIXTURES "
                            "nor listed in ci/postgres-unregistered.json")
    for path in sorted(registered - files.keys()):
        problems.append(f"{path}: registered in run.POSTGRES_FIXTURES but not a db test file")
    for path, entry in unregistered.items():
        if not isinstance(entry, dict) or not isinstance(entry.get("reason"), str) or len(entry["reason"].strip()) < 20:
            problems.append(f"{path}: the list entry needs a reason a reviewer can act on")
            continue
        if path not in files:
            # Only a file an open pull request is about to add may be listed ahead of its arrival.
            if not entry.get("pending"):
                problems.append(f"{path}: listed as unregistered but the file is gone; remove the entry")
            continue
        variables = files[path]
        if path in registered:
            problems.append(f"{path}: registered now; remove it from ci/postgres-unregistered.json")
        elif not variables:
            problems.append(f"{path}: no longer gated on a database URL; remove the entry")
        elif variables != [entry.get("variable")]:
            problems.append(f"{path}: gated on {', '.join(variables)}, listed as {entry.get('variable')}")
        wrappers = sorted({script for script, _, suite in calls if suite == path})
        if wrappers != ([entry["script"]] if entry.get("script") else []):
            problems.append(f"{path}: run by {wrappers or 'no script'}, listed as {entry.get('script')}")
    return problems


def report_drift(expected, calls, scripts):
    """Reasons a registered script and the registry disagree about which reports exist."""
    problems = [f"{name}: report name registered {times} times" for name, times in Counter(e[1] for e in expected).items() if times != 1]
    written = Counter(call for call in calls if call[0] in scripts)
    problems += [f"{script}: never writes {name} for {suite}" for script, name, suite in (Counter(expected) - written).elements()]
    problems += [f"{script}: writes {name} for {suite}, which the registry does not read"
                 for script, name, suite in (written - Counter(expected)).elements()]
    return problems


class RepositoryTests(unittest.TestCase):
    """The checked-in tree."""

    def setUp(self):
        self.files, self.calls = db_test_files(), script_reports()
        self.registered = set(run.POSTGRES_SUITES.values())
        self.unregistered = json.loads(UNREGISTERED.read_text())
        self.expected = expected_reports(run.POSTGRES_FIXTURES, run.POSTGRES_WITH_RESTORE, run.POSTGRES_EXTRA_PHASES)

    def test_every_gated_file_is_registered_or_listed_with_a_reason(self):
        self.assertEqual(routing_drift(self.files, self.registered, self.unregistered, self.calls), [])
        # The scan saw the tree: gated files exist on both sides, and the default run still has ungated files.
        gated = {path for path, variables in self.files.items() if variables}
        self.assertTrue(gated & self.registered and gated - self.registered and self.files.keys() - gated)
        self.assertEqual(list(self.unregistered), sorted(self.unregistered))

    def test_registered_scripts_write_exactly_the_reports_the_registry_reads(self):
        self.assertEqual(report_drift(self.expected, self.calls, run.POSTGRES_FIXTURES.keys()), [])
        self.assertEqual({script for script, _, _ in self.expected},
                         {path.name for path in SCRIPTS.glob("*.sh")} & run.POSTGRES_FIXTURES.keys())

    def test_recapitalization_and_startup_restart_suites_are_registered_with_both_phases(self):
        for script, name, suite in (("test-recap-runs.sh", "postgres-recap", "tests/recap-runs.test.ts"),
                                    ("test-startup-runs.sh", "postgres-startup", "tests/startup-runs.test.ts")):
            self.assertIn((script, name, suite), self.expected)
            self.assertIn((script, name + "-restore", suite), self.expected)
            self.assertNotIn(suite, self.unregistered)
            # Registering a file removes it from the default db run, so the pin it keeps for a missing database has
            # to run inside the database branch too.
            body = (DB / suite).read_text()
            self.assertGreaterEqual(body.split("if (!database)", 1)[1].count("verifyPinnedContract()"), 1)


class DriftTests(unittest.TestCase):
    """Each way the routing can drift is refused; none of these touch the tree."""

    files = {"src/schema.test.ts": None, "tests/a.test.ts": ["TEST_A_URL"], "tests/b.test.ts": ["TEST_B_URL"]}
    registered = {"tests/a.test.ts"}
    listed = {"tests/b.test.ts": {"variable": "TEST_B_URL", "script": None, "reason": "No fixture script starts its database."}}
    calls = [("test-a.sh", "postgres-a", "tests/a.test.ts"), ("test-a.sh", "postgres-a-restore", "tests/a.test.ts")]

    def drift(self, files=None, registered=None, listed=None, calls=None):
        return routing_drift(self.files if files is None else files, self.registered if registered is None else registered,
                             self.listed if listed is None else listed, self.calls if calls is None else calls)

    def one(self, expected, **changed):
        problems = self.drift(**changed)
        self.assertEqual(len(problems), 1, problems)
        self.assertIn(expected, problems[0])

    def test_healthy_routing_has_no_drift(self):
        self.assertEqual(self.drift(), [])

    def test_new_gated_file_must_be_registered_or_listed(self):
        self.one("neither registered", files={**self.files, "tests/new.test.ts": ["TEST_NEW_URL"]})
        self.one("neither registered", listed={})
        self.one("classify it by hand", files={**self.files, "tests/new.test.ts": []})
        self.assertEqual(self.drift(files={**self.files, "tests/new.test.ts": None}), [])

    def test_list_entries_cannot_go_stale(self):
        entry = self.listed["tests/b.test.ts"]
        self.one("registered now", registered={"tests/a.test.ts", "tests/b.test.ts"})
        self.one("no longer gated", files={**self.files, "tests/b.test.ts": None})
        self.one("listed as TEST_B_URL", files={**self.files, "tests/b.test.ts": ["TEST_OTHER_URL"]})
        self.one("listed as TEST_B_URL", files={**self.files, "tests/b.test.ts": ["RESTORE_B_URL", "TEST_B_URL"]})
        self.one("file is gone", files={path: value for path, value in self.files.items() if path != "tests/b.test.ts"})
        self.one("needs a reason", listed={"tests/b.test.ts": {**entry, "reason": "todo"}})
        self.one("listed as None", calls=[*self.calls, ("test-b.sh", "postgres-b", "tests/b.test.ts")])
        self.one("listed as test-b.sh", listed={"tests/b.test.ts": {**entry, "script": "test-b.sh"}})
        self.one("not a db test file", registered={"tests/a.test.ts", "tests/renamed.test.ts"})

    def test_only_a_pending_entry_may_name_a_file_that_is_not_there_yet(self):
        ahead = {"variable": "TEST_C_URL", "script": None, "pending": "#1", "reason": "Added by an open pull request."}
        self.assertEqual(self.drift(listed={**self.listed, "tests/c.test.ts": ahead}), [])
        # Once the file arrives it is held to the entry like any other.
        self.one("listed as TEST_C_URL", files={**self.files, "tests/c.test.ts": ["TEST_D_URL"]},
                 listed={**self.listed, "tests/c.test.ts": ahead})

    def test_report_names_phases_and_scripts_must_match(self):
        fixtures = {"test-a.sh": {"postgres-a": "tests/a.test.ts"}}
        expected = expected_reports(fixtures, {"postgres-a"}, {})
        self.assertEqual(expected, self.calls)
        self.assertEqual(report_drift(expected, self.calls, fixtures.keys()), [])
        # A restore phase the registry expects but the script never reports, and the reverse.
        self.assertEqual(report_drift(expected, self.calls[:1], fixtures.keys()),
                         ["test-a.sh: never writes postgres-a-restore for tests/a.test.ts"])
        self.assertEqual(report_drift(expected_reports(fixtures, set(), {}), self.calls, fixtures.keys()),
                         ["test-a.sh: writes postgres-a-restore for tests/a.test.ts, which the registry does not read"])
        misspelled = [self.calls[0], ("test-a.sh", "postgres-a-restored", "tests/a.test.ts")]
        self.assertEqual(len(report_drift(expected, misspelled, fixtures.keys())), 2)
        self.assertEqual(len(report_drift(expected, [*self.calls, self.calls[1]], fixtures.keys())), 1)
        self.assertEqual(report_drift(expected_reports(fixtures, {"postgres-a"}, {"postgres-a": ("restart",)}), self.calls, fixtures.keys()),
                         ["test-a.sh: never writes postgres-a-restart for tests/a.test.ts"])
        twice = {"test-a.sh": {"postgres-a": "tests/a.test.ts"}, "test-b.sh": {"postgres-a-restore": "tests/b.test.ts"}}
        self.assertIn("postgres-a-restore: report name registered 2 times", report_drift(
            expected_reports(twice, {"postgres-a"}, {}), self.calls, twice.keys()))
        # An unregistered script's reports are the list's concern, not this one's.
        self.assertEqual(report_drift(expected, [*self.calls, ("test-b.sh", "postgres-b", "tests/b.test.ts")], fixtures.keys()), [])

    def test_the_scan_recognises_gates_and_ignores_what_the_default_run_does_not_collect(self):
        with tempfile.TemporaryDirectory() as directory:
            db, scripts = Path(directory) / "db", Path(directory) / "scripts"
            for path, body in {
                "tests/gated.test.ts": 'const database = process.env.TEST_GATED_DATABASE_URL;\nif (database) it("x", f);\n',
                "tests/restore.test.ts": "const a = process.env.TEST_R_URL, b = process.env.RESTORE_R_URL;\n",
                "tests/driver.spec.ts": 'import postgres from "postgres";\n',
                "tests/drizzle.test.mts": "import { drizzle } from 'drizzle-orm/postgres-js';\n",
                "src/plain.test.ts": "const python = process.env.TEST_PLAIN_PYTHON;\n",
                "tests/profile.integration.ts": "const database = process.env.TEST_PROFILE_DATABASE_URL;\n",
                "tests/support.ts": "export const database = process.env.TEST_SUPPORT_URL;\n",
                "node_modules/x/y.test.ts": "const database = process.env.TEST_VENDORED_URL;\n",
            }.items():
                (db / path).parent.mkdir(parents=True, exist_ok=True)
                (db / path).write_text(body)
            scripts.mkdir()
            (scripts / "test-x.sh").write_text(
                "# run_suite postgres-old tests/old.test.ts\n"
                "TEST_X_PHASE=write run_suite postgres-x tests/gated.test.ts\n"
                '  run_suite postgres-x-restore tests/gated.test.ts "$@"\n')
            self.assertEqual(db_test_files(db), {
                "src/plain.test.ts": None, "tests/driver.spec.ts": [], "tests/drizzle.test.mts": [],
                "tests/gated.test.ts": ["TEST_GATED_DATABASE_URL"], "tests/restore.test.ts": ["RESTORE_R_URL", "TEST_R_URL"]})
            self.assertEqual(script_reports(scripts), [("test-x.sh", "postgres-x", "tests/gated.test.ts"),
                                                       ("test-x.sh", "postgres-x-restore", "tests/gated.test.ts")])


if __name__ == "__main__":
    unittest.main()
