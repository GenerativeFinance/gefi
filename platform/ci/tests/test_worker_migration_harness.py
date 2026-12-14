"""The workerd harnesses apply the Workers API's D1 migrations from hand-written lists of file names.

`infrastructure/cloudflare/scripts/test-auth-runtime.mjs` and `test-artifact-runtime.mjs` build the D1 schema that the
real-runtime checks of the Cloudflare verify job run against. Each names its migrations, so a migration added to the
directory is applied by neither until someone edits both. 0005 (exact-replay attempts and their immutability triggers)
is in that state: no check exercises it in workerd. Until both harnesses read the directory through one shared loader,
this suite holds the gap where it is:

- the directory is one unbroken numbered journal, the order `wrangler d1 migrations apply` uses;
- both harnesses apply the same migrations: the first N of that journal, in order;
- the migrations they leave out are exactly those recorded in NOT_APPLIED with a reason. A sixth migration fails here
  unless the harnesses apply it, and applying 0005 fails here until its entry is removed.

Source only: the harnesses themselves run in the Cloudflare verify job. When they share a loader that reads the
directory, replace this suite in the same change with a check of that loader's journal.
"""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[3]
CLOUDFLARE = ROOT / "infrastructure/cloudflare"
MIGRATIONS = CLOUDFLARE / "workers/api/migrations"
HARNESSES = ("scripts/test-artifact-runtime.mjs", "scripts/test-auth-runtime.mjs")
NOT_APPLIED = {
    "0005_model_run_attempts.sql": "Added after both lists were written; neither harness was extended, so the attempt "
                                   "table's checks and triggers have no real-runtime coverage yet.",
}
MIGRATION = re.compile(r"\b\d{4}_\w+\.sql\b")


def journal(directory=MIGRATIONS):
    return sorted(path.name for path in directory.glob("*.sql"))


def applied(source):
    """Migration file names in the order a harness names them."""
    return MIGRATION.findall(source)


def harness_drift(names, harnesses, not_applied):
    """Reasons the harnesses and the migration directory no longer agree in the recorded way."""
    problems = []
    if [name[:5] for name in names] != [f"{number:04d}_" for number in range(1, len(names) + 1)]:
        problems.append(f"the directory is not one numbered journal from 0001: {names}")
    for harness, own in harnesses.items():
        if not own or own != names[:len(own)]:
            problems.append(f"{harness}: applies {own}, not the first migrations of the journal in order")
    if len({tuple(own) for own in harnesses.values()}) > 1:
        problems.append(f"the harnesses apply different migrations: {harnesses}")
    for name, reason in not_applied.items():
        if not isinstance(reason, str) or len(reason.strip()) < 20:
            problems.append(f"{name}: the entry needs a reason a reviewer can act on")
    for harness, own in harnesses.items():
        left_out = set(names) - set(own)
        problems += [f"{harness}: does not apply {name}, and it is not recorded as left out" for name in sorted(left_out - not_applied.keys())]
        problems += [f"{name}: {harness} applies it now, or it is gone; remove it from NOT_APPLIED" for name in sorted(not_applied.keys() - left_out)]
    return problems


class RepositoryTests(unittest.TestCase):
    def test_harnesses_apply_the_journal_except_the_recorded_gap(self):
        harnesses = {name: applied((CLOUDFLARE / name).read_text()) for name in HARNESSES}
        self.assertEqual(harness_drift(journal(), harnesses, NOT_APPLIED), [])
        self.assertTrue(all(harnesses.values()))

    def test_no_other_script_keeps_its_own_migration_list(self):
        named = {path.relative_to(CLOUDFLARE).as_posix() for path in sorted((CLOUDFLARE / "scripts").iterdir())
                 if path.is_file() and applied(path.read_text())}
        self.assertEqual(named, set(HARNESSES))


class DriftTests(unittest.TestCase):
    names = ["0001_a.sql", "0002_b.sql", "0003_c.sql"]
    gap = {"0003_c.sql": "Added after both lists were written."}

    def one(self, expected, names=None, auth=None, artifact=None, gap=None):
        first = self.names[:2]
        problems = harness_drift(self.names if names is None else names,
                                 {"auth": first if auth is None else auth, "artifact": first if artifact is None else artifact},
                                 self.gap if gap is None else gap)
        self.assertTrue(problems and all(expected in problem for problem in problems), problems)
        return problems

    def test_recorded_gap_is_the_only_accepted_difference(self):
        self.assertEqual(harness_drift(self.names, {"auth": self.names[:2], "artifact": self.names[:2]}, self.gap), [])
        self.assertEqual(harness_drift(self.names, {"auth": self.names, "artifact": self.names}, {}), [])

    def test_a_new_migration_must_be_applied_or_recorded(self):
        self.assertEqual(len(self.one("does not apply 0004_d.sql", names=[*self.names, "0004_d.sql"])), 2)
        self.assertEqual(len(self.one("does not apply 0003_c.sql", gap={})), 2)

    def test_closing_the_gap_removes_its_entry(self):
        self.assertEqual(len(self.one("remove it from NOT_APPLIED", auth=self.names, artifact=self.names)), 2)
        self.one("remove it from NOT_APPLIED", names=self.names[:2])

    def test_harnesses_stay_ordered_complete_and_identical(self):
        swapped, skipped = [self.names[1], self.names[0]], [self.names[0], self.names[2]]
        self.assertIn("auth: applies", self.one("", auth=swapped, artifact=swapped)[0])
        problems = self.one("", auth=skipped, artifact=skipped, gap={"0002_b.sql": "Left out of both lists on purpose."})
        self.assertEqual(len(problems), 2, problems)
        self.assertIn("the harnesses apply different migrations", " ".join(self.one("", auth=self.names[:1])))
        self.assertIn("not the first migrations", self.one("", auth=[], artifact=[], gap=dict.fromkeys(self.names, self.gap["0003_c.sql"]))[0])
        self.assertIn("not the first migrations", " ".join(self.one("", auth=[*self.names[:2], "0009_z.sql"])))

    def test_journal_numbering_and_reasons_are_checked(self):
        self.one("not one numbered journal", names=["0001_a.sql", "0002_b.sql", "0004_c.sql"], gap={"0004_c.sql": self.gap["0003_c.sql"]})
        self.one("not one numbered journal", names=["0001_a.sql", "0002_b.sql", "0002_c.sql"], gap={"0002_c.sql": self.gap["0003_c.sql"]})
        self.one("needs a reason", gap={"0003_c.sql": "later"})

    def test_names_are_read_in_source_order(self):
        self.assertEqual(applied("for (const file of ['0001_a.sql', \"0002_b_c.sql\"]) read(`migrations/${file}`); // not 12_x.sql"),
                         ["0001_a.sql", "0002_b_c.sql"])


if __name__ == "__main__":
    unittest.main()
