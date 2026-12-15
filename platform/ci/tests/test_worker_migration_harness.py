"""The workerd harnesses apply every Workers API D1 migration through one shared loader (#1217).

`infrastructure/cloudflare/scripts/d1-migrations.mjs` reads `workers/api/migrations`, checks that it is one unbroken
numbered journal from 0001 (the order `wrangler d1 migrations apply` uses) and applies each file statement by
statement. `test-auth-runtime.mjs` and `test-artifact-runtime.mjs` both build their D1 schema through it, so a new
migration is applied by both with no harness edit. This replaced a ratchet that recorded 0005 as not applied.

This suite runs the loader's own journal (`node scripts/d1-migrations.mjs --list`, no database and no dependencies)
and checks that:

- the journal is exactly the directory's `.sql` files, in name order, numbered 0001 … N with no gap or duplicate, and
  every migration yields at least one statement;
- both harnesses import the loader and name no migration file themselves;
- no other script under `infrastructure/cloudflare/scripts` keeps its own migration list.

The harnesses themselves run in the Cloudflare verify job (`pnpm test:auth-runtime`, `pnpm test:artifact-runtime`).
"""
from pathlib import Path
import json
import re
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[3]
CLOUDFLARE = ROOT / "infrastructure/cloudflare"
MIGRATIONS = CLOUDFLARE / "workers/api/migrations"
LOADER = "scripts/d1-migrations.mjs"
# The loader's unit test names migrations as fixture inputs (a slice point and synthetic journals), not as a list to apply.
LOADER_TEST = "scripts/d1-migrations.test.mjs"
HARNESSES = ("scripts/test-artifact-runtime.mjs", "scripts/test-auth-runtime.mjs")
MIGRATION = re.compile(r"\b\d{4}_\w+\.sql\b")
IMPORTS_LOADER = re.compile(r"""import\s*\{[^}]*\bapplyMigrations\b[^}]*\}\s*from\s*["']\./d1-migrations\.mjs["']""")


def directory_journal(directory=MIGRATIONS):
    return sorted(path.name for path in directory.glob("*.sql"))


def journal_problems(directory, loader_journal):
    """Reasons the loader's journal is not the whole, numbered directory in order."""
    names = directory_journal(directory)
    problems = []
    if [name[:5] for name in names] != [f"{number:04d}_" for number in range(1, len(names) + 1)]:
        problems.append(f"the directory is not one numbered journal from 0001: {names}")
    listed = [entry.get("name") for entry in loader_journal]
    if listed != names:
        problems.append(f"the loader applies {listed}, not the directory {names}")
    for entry in loader_journal:
        if not isinstance(entry.get("statements"), int) or entry["statements"] < 1:
            problems.append(f"{entry.get('name')}: the loader found no statements")
        if not re.fullmatch(r"[0-9a-f]{64}", str(entry.get("sha256", ""))):
            problems.append(f"{entry.get('name')}: no SHA-256 of the file bytes")
    return problems


def harness_problems(sources):
    """Reasons a harness does not build its schema through the shared loader."""
    problems = []
    for harness, source in sources.items():
        if not IMPORTS_LOADER.search(source):
            problems.append(f"{harness}: does not import applyMigrations from ./d1-migrations.mjs")
        if "applyMigrations(" not in source:
            problems.append(f"{harness}: never calls applyMigrations")
        named = MIGRATION.findall(source)
        if named:
            problems.append(f"{harness}: names migrations itself: {named}")
    return problems


def loader_journal():
    node = shutil.which("node")
    if not node:
        raise RuntimeError("node is required: the Python lane must not skip tests")
    done = subprocess.run([node, LOADER, "--list"], cwd=CLOUDFLARE, capture_output=True, text=True, timeout=60, check=False)
    if done.returncode != 0:
        raise AssertionError(f"the loader refused the journal:\n{done.stderr}")
    return json.loads(done.stdout)


class RepositoryTests(unittest.TestCase):
    def test_loader_journal_is_the_whole_numbered_directory(self):
        self.assertEqual(journal_problems(MIGRATIONS, loader_journal()), [])

    def test_both_harnesses_use_the_loader_and_name_no_migration(self):
        self.assertEqual(harness_problems({name: (CLOUDFLARE / name).read_text() for name in HARNESSES}), [])

    def test_no_script_keeps_its_own_migration_list(self):
        named = {path.relative_to(CLOUDFLARE).as_posix() for path in sorted((CLOUDFLARE / "scripts").iterdir())
                 if path.is_file() and path.name != Path(LOADER_TEST).name and path.suffix in {".mjs", ".js", ".ts", ".sh"} and MIGRATION.findall(path.read_text())}
        self.assertEqual(named, set())


class JournalTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)

    def files(self, *names):
        for name in names:
            (self.dir / name).write_text("CREATE TABLE t(a);")

    @staticmethod
    def entries(*names, statements=1):
        return [{"name": name, "sha256": "0" * 64, "statements": statements} for name in names]

    def test_complete_journal_passes(self):
        self.files("0001_a.sql", "0002_b.sql")
        self.assertEqual(journal_problems(self.dir, self.entries("0001_a.sql", "0002_b.sql")), [])

    def test_a_migration_the_loader_leaves_out_fails(self):
        self.files("0001_a.sql", "0002_b.sql", "0003_c.sql")
        self.assertIn("not the directory", " ".join(journal_problems(self.dir, self.entries("0001_a.sql", "0002_b.sql"))))

    def test_order_gaps_and_empty_migrations_fail(self):
        self.files("0001_a.sql", "0002_b.sql")
        self.assertIn("not the directory", " ".join(journal_problems(self.dir, self.entries("0002_b.sql", "0001_a.sql"))))
        self.assertIn("no statements", " ".join(journal_problems(self.dir, self.entries("0001_a.sql", "0002_b.sql", statements=0))))
        gap = Path(self.tmp.name) / "gap"
        gap.mkdir()
        for name in ("0001_a.sql", "0003_c.sql"):
            (gap / name).write_text("")
        self.assertIn("not one numbered journal", " ".join(journal_problems(gap, self.entries("0001_a.sql", "0003_c.sql"))))

    def test_harness_must_import_the_loader_and_name_nothing(self):
        good = 'import { applyMigrations } from "./d1-migrations.mjs";\nawait applyMigrations(db);'
        self.assertEqual(harness_problems({"auth": good}), [])
        listed = good + "\nfor (const f of ['0001_a.sql']) read(f);"
        self.assertIn("names migrations itself", " ".join(harness_problems({"auth": listed})))
        self.assertIn("does not import", " ".join(harness_problems({"auth": "await applyMigrations(db);"})))
        self.assertIn("never calls", " ".join(harness_problems({"auth": 'import { applyMigrations } from "./d1-migrations.mjs";'})))


if __name__ == "__main__":
    unittest.main()
