"""INT-06.03 (#1632): migration order, schema replay, orphan edges and test links.

Each expected finding below is written by hand from the synthetic migrations and annotated next to the statement
that causes it. Comparisons are exact, so a missed or an extra finding fails.
"""
from __future__ import annotations

import json
import os
import tempfile
import unittest

from intelligence.repo_index import migrations as M
from intelligence.repo_index.fixture_repo import make_repo

JOURNAL = {"version": "7", "dialect": "postgresql", "entries": [
    {"idx": 0, "version": "7", "when": 100, "tag": "0000_init", "breakpoints": True},
    {"idx": 1, "version": "7", "when": 200, "tag": "0001_users", "breakpoints": True},
    {"idx": 3, "version": "7", "when": 150, "tag": "0003_late", "breakpoints": True},     # idx gap 2; when goes back
    {"idx": 4, "version": "7", "when": 400, "tag": "0005_misnamed", "breakpoints": True},  # tag prefix 0005 != idx 4
    {"idx": 6, "version": "7", "when": 500, "tag": "0006_missing", "breakpoints": True},   # no SQL file
]}

DRIZZLE = {
    "db/drizzle/meta/_journal.json": json.dumps(JOURNAL),
    "db/drizzle/meta/0000_snapshot.json": "{}",
    "db/drizzle/0000_init.sql": "CREATE TABLE orgs (id uuid PRIMARY KEY);\n",
    "db/drizzle/0001_users.sql": 'CREATE TABLE "users" ("id" uuid PRIMARY KEY, "org" uuid REFERENCES "orgs"("id"));\n',
    "db/drizzle/0003_late.sql": "ALTER TABLE users ADD COLUMN note text;\n",
    "db/drizzle/0005_misnamed.sql": "CREATE INDEX users_note ON users (note);\n",
    "db/drizzle/0007_stray.sql": "CREATE TABLE stray (id int);\n",                       # not in the journal
}

INIT = """CREATE TABLE orgs (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT REFERENCES orgs(id), email TEXT);
CREATE TABLE posts (id TEXT, author TEXT REFERENCES authors(id));
CREATE TABLE likes (post TEXT REFERENCES comments(id));
CREATE INDEX users_email ON users (email);
CREATE INDEX users_phone ON users (phone);
CREATE TRIGGER users_guard BEFORE DELETE ON users
BEGIN
  SELECT RAISE(ABORT, 'no; deletes');
END;
"""

MORE = """CREATE TABLE comments (id TEXT PRIMARY KEY);
ALTER TABLE users ADD COLUMN age INTEGER NOT NULL;
ALTER TABLE users ALTER COLUMN email TYPE VARCHAR(320);
ALTER TABLE ghosts ADD COLUMN x INT;
ALTER TABLE users ADD CONSTRAINT users_org FOREIGN KEY (org_id) REFERENCES orgs(uuid);
ALTER TABLE orgs DROP COLUMN name;
ALTER TABLE orgs DROP COLUMN id;
CREATE TABLE comments (id TEXT);
CREATE TABLE IF NOT EXISTS comments (id TEXT);
DROP TABLE IF EXISTS nothing;
DROP TABLE posts;
INSERT INTO orgs VALUES ('a');
CREATE TRIGGER on_ghosts AFTER INSERT ON ghosts BEGIN SELECT 1; END;
"""

D1 = {
    "svc/wrangler.toml": '[[d1_databases]]\nbinding = "DB"\ndatabase_name = "fixture"\n',
    "svc/migrations/0001_init.sql": INIT,
    "svc/migrations/0002_more.sql": MORE,
    "svc/migrations/0002_dupe.sql": "CREATE TABLE dupes (id TEXT);\n",
    "svc/tests/test_users.py": "def test_users():\n    assert 'users' in TABLES\n    # comments are read too\n",
    "svc/src/app.py": "QUERY = 'select * from orgs'\n",
}


def rows(findings):
    return sorted((f["kind"], f["severity"], os.path.basename(f["file"]), f.get("line"), f.get("object"))
                  for f in findings)


class Fixture(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.repo = os.path.join(cls.tmp.name, "repo")
        [cls.commit] = make_repo(cls.repo, [{**DRIZZLE, **D1}])
        cls.result = M.build_migrations(cls.repo, cls.commit)
        cls.sets = {s["dir"]: s for s in cls.result["sets"]}

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()


class Discovery(Fixture):
    def test_sets_order_sources_and_dialects(self):
        self.assertEqual([(s["dir"], s["order"], s["dialect"]) for s in self.result["sets"]], [
            ("db/drizzle", "drizzle-journal", "postgresql"),
            ("svc/migrations", "filename", "sqlite-d1"),
        ])
        self.assertEqual(self.result["commit"], self.commit)

    def test_migrations_are_attributed_to_blobs(self):
        from intelligence.repo_index.source import GitTree
        tree = GitTree(self.repo, self.commit)
        for s in self.result["sets"]:
            for row in s["migrations"]:
                self.assertEqual(row["blob"], tree.blob_at(row["file"]))


class DrizzleOrdering(Fixture):
    def test_journal_order_follows_the_journal(self):
        self.assertEqual([m["tag"] for m in self.sets["db/drizzle"]["migrations"]],
                         ["0000_init", "0001_users", "0003_late", "0005_misnamed"])

    def test_journal_findings(self):
        journal = "_journal.json"
        self.assertEqual(rows(self.sets["db/drizzle"]["findings"]), sorted([
            ("idx_gap", "info", journal, None, None),                        # idx 2 absent
            ("when_not_increasing", "error", journal, None, None),           # 0003_late when 150 < 200
            ("tag_idx_mismatch", "error", journal, None, None),              # 0005_misnamed at idx 4
            ("idx_gap", "info", journal, None, None),                        # idx 5 absent before 0006
            ("journal_entry_without_file", "error", journal, None, None),    # 0006_missing
            ("snapshot_missing", "info", journal, None, None),               # 0001
            ("snapshot_missing", "info", journal, None, None),               # 0003
            ("snapshot_missing", "info", journal, None, None),               # 0005
            ("snapshot_missing", "info", journal, None, None),               # 0006
            ("file_not_in_journal", "error", "0007_stray.sql", None, None),
        ]))

    def test_quoted_identifiers_and_foreign_keys(self):
        s = self.sets["db/drizzle"]
        self.assertEqual(sorted(s["tables"]), ["orgs", "users"])
        self.assertEqual(list(s["tables"]["users"]["columns"]), ["id", "note", "org"])
        self.assertEqual([(fk["fromTable"], fk["toTable"], fk["status"]) for fk in s["foreignKeys"]],
                         [("users", "orgs", "resolved")])


class Replay(Fixture):
    def test_findings_in_order(self):
        init, more = "0001_init.sql", "0002_more.sql"
        self.assertEqual(rows(self.sets["svc/migrations"]["findings"]), sorted([
            ("duplicate_number", "error", "0002_more.sql", None, None),            # 0002_dupe sorts first
            ("orphan_foreign_key", "error", init, 3, "posts->authors"),             # authors never created
            ("forward_reference_foreign_key", "error", init, 4, "likes->comments"),  # created by 0002
            ("index_on_missing_column", "error", init, 6, "users_phone"),
            ("add_not_null_without_default", "breaking", more, 2, "users.age"),
            ("alter_column_type", "breaking", more, 3, "users.email"),
            ("alter_missing_table", "error", more, 4, "ghosts"),
            ("orphan_foreign_key", "error", more, 5, "users->orgs"),                 # orgs has no column uuid
            ("drop_column", "breaking", more, 6, "orgs.name"),
            ("drop_column", "breaking", more, 7, "orgs.id"),
            ("duplicate_table", "error", more, 8, "comments"),
            ("drop_table", "breaking", more, 11, "posts"),
            ("statement_not_interpreted", "opaque", more, 12, None),
            ("trigger_on_missing_table", "error", more, 13, "on_ghosts"),
        ]))
        dropped_id = next(f for f in self.sets["svc/migrations"]["findings"] if f.get("object") == "orgs.id")
        self.assertIn("users", dropped_id["detail"])

    def test_final_schema(self):
        s = self.sets["svc/migrations"]
        self.assertEqual(sorted(s["tables"]), ["comments", "dupes", "likes", "orgs", "users"])
        self.assertEqual(s["tables"]["orgs"]["columns"], {})
        self.assertEqual(s["tables"]["users"]["columns"]["email"]["type"], "varchar(320)")
        self.assertEqual(s["triggers"], ["ghosts.on_ghosts", "users.users_guard"])
        self.assertEqual(sorted((fk["fromTable"], fk["toTable"], fk["status"]) for fk in s["foreignKeys"]), [
            ("likes", "comments", "forward_reference"),
            ("posts", "authors", "orphan"),
            ("users", "orgs", "orphan"),
            ("users", "orgs", "resolved"),
        ])

    def test_test_links_are_lexical_and_from_test_files_only(self):
        s = self.sets["svc/migrations"]
        self.assertEqual(s["tables"]["users"]["testMentions"],
                         [{"path": "svc/tests/test_users.py", "blob": s["tables"]["users"]["testMentions"][0]["blob"],
                           "lines": [2], "match": "lexical"}])
        self.assertEqual(s["tables"]["comments"]["testMentions"][0]["lines"], [3])
        self.assertEqual(s["summary"]["tablesWithoutTestMention"], ["dupes", "likes", "orgs"])

    def test_deterministic(self):
        again = M.build_migrations(self.repo, self.commit)
        self.assertEqual(again["digest"], self.result["digest"])


class ConsistentSet(unittest.TestCase):
    def test_clean_history_has_no_findings(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, "repo")
            [c] = make_repo(repo, [{"m/migrations/0001_a.sql": "CREATE TABLE a (id int PRIMARY KEY);\n",
                                    "m/migrations/0002_b.sql": ("CREATE TABLE b (id int, a_id int REFERENCES a(id));\n"
                                                                 "ALTER TABLE b ADD COLUMN note text DEFAULT 'x' NOT NULL;\n"
                                                                 "CREATE INDEX b_a ON b (a_id);\n")}])
            [s] = M.build_migrations(repo, c)["sets"]
            self.assertEqual(s["findings"], [])
            self.assertEqual(s["dialect"], "unknown")
            self.assertEqual([fk["status"] for fk in s["foreignKeys"]], ["resolved"])


class ThisRepository(unittest.TestCase):
    """At HEAD, the Drizzle set lists every journal entry, and the foreign keys the replay finds equal an
    independent count of REFERENCES clauses in those files. This reports; it does not gate on findings."""

    def test_drizzle_set_at_head(self):
        import re
        import subprocess
        here = os.path.dirname(os.path.abspath(__file__))
        top = subprocess.run(["git", "-C", here, "rev-parse", "--show-toplevel"], capture_output=True, text=True,
                             check=True).stdout.strip()
        head = subprocess.run(["git", "-C", top, "rev-parse", "HEAD"], capture_output=True, text=True,
                              check=True).stdout.strip()
        folder = "platform/packages/db/drizzle"
        result = M.build_migrations(top, head, include=(folder + "/",))
        [s] = [s for s in result["sets"] if s["dir"] == folder]
        journal = json.loads(subprocess.run(["git", "-C", top, "show", f"{head}:{folder}/meta/_journal.json"],
                                            capture_output=True, text=True, check=True).stdout)
        self.assertEqual([m["tag"] for m in s["migrations"]], [e["tag"] for e in journal["entries"]])
        references = 0
        for m in s["migrations"]:
            text = subprocess.run(["git", "-C", top, "show", f"{head}:{m['file']}"], capture_output=True, text=True,
                                  check=True).stdout
            text = re.sub(r"--[^\n]*", "", text)
            references += len(re.findall(r"\breferences\b", text, re.I))
        self.assertEqual(len(s["foreignKeys"]), references)


if __name__ == "__main__":
    unittest.main()
