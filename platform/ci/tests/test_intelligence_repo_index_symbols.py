"""INT-06.01 (#1630): commit-pinned file and symbol index.

Expected symbols and line numbers below are written by hand from the fixture text, not produced by the indexer.
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from unittest import mock

from intelligence.repo_index import index as I
from intelligence.repo_index.fixture_repo import git, make_repo
from intelligence.repo_index.source import GitTree, SourceError, git_blob_id

TS = """import { z } from "zod";
// export function commentedOut() {}
export interface Account {
  id: string; // a } inside a comment
}

export const pattern = /[}{]/g;
const label = `${"}"} {`;

export async function loadAccount(id: string): Promise<Account> {
  if (!id) { throw new Error("}"); }
  return { id };
}

export type AccountId = Account["id"];
export default class {
}
"""

PY = '''"""module docstring"""
__all__ = ["Ledger"]


@register
class Ledger:
    def post(self, amount):
        return amount

    def _audit(self):
        pass


def helper():
    return 1
'''

RS = """pub struct Ledger {
    entries: Vec<u64>,
}

impl Ledger {
    pub fn post(&mut self, amount: u64) -> char {
        let brace = '}';
        brace
    }
}

fn private<'a>(text: &'a str) -> &'a str {
    text
}
"""

SQL = """-- CREATE TABLE commented_out (id int);
CREATE TABLE "Accounts" (
  id uuid PRIMARY KEY,
  note text DEFAULT ';'
);
CREATE INDEX accounts_note ON public."Accounts" (note);
ALTER TABLE "Accounts" ADD CONSTRAINT accounts_note_len CHECK (length(note) < 10);
CREATE FUNCTION touch() RETURNS trigger AS $$
BEGIN
  RETURN NEW;
END $$ LANGUAGE plpgsql;
"""


def summary(index: dict, path: str) -> list[tuple]:
    record = next(r for r in index["files"] if r["path"] == path)
    return [(s["qualname"], s["kind"], s["startLine"], s["endLine"], s["exported"]) for s in record["symbols"]]


class Fixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = os.path.join(self.tmp.name, "repo")

    def build(self, commit, **kw):
        return I.build_index(self.repo, commit, **kw)


class SymbolExtraction(Fixture):
    def setUp(self):
        super().setUp()
        [self.c] = make_repo(self.repo, [{"src/account.ts": TS, "py/ledger.py": PY, "rs/lib.rs": RS,
                                          "db/0001_init.sql": SQL, "README.md": "# not indexed\n"}])
        self.index = self.build(self.c)

    def test_typescript_symbols_and_lines(self):
        self.assertEqual(summary(self.index, "src/account.ts"), [
            ("Account", "interface", 3, 5, True),
            ("pattern", "constant", 7, 7, True),
            ("label", "constant", 8, 8, False),
            ("loadAccount", "function", 10, 13, True),
            ("AccountId", "type", 15, 15, True),
            ("default", "class", 16, 17, True),
        ])

    def test_tsx_closing_tags_are_not_regular_expressions(self):
        # Regression: `</b>` after `}` or `<` was read as a regex up to the next '/', hiding braces, so the
        # component ended early and later exports were lost (seen in apps/web dataset-version-overview.tsx).
        tsx = ("export function View() {\n"
               "  return (\n"
               "    <p><b>{label}</b>{known && <> recorded by {known.id}</>}.</p>\n"
               "  );\n"
               "}\n"
               "export const KEYS = new Set([1]);\n"
               "const pick = (f) => /^a\\/b\\//.test(f.path);\n"
               "export const LAST = 1;\n")
        [c] = make_repo(os.path.join(self.tmp.name, "tsx"), [{"view.tsx": tsx}])
        index = I.build_index(os.path.join(self.tmp.name, "tsx"), c)
        self.assertEqual(summary(index, "view.tsx"), [("View", "function", 1, 5, True), ("KEYS", "constant", 6, 6, True),
                                                     ("pick", "constant", 7, 7, False), ("LAST", "constant", 8, 8, True)])

    def test_python_symbols_respect_all_and_decorators(self):
        self.assertEqual(summary(self.index, "py/ledger.py"), [
            ("Ledger", "class", 5, 11, True),
            ("Ledger.post", "method", 7, 8, True),
            ("Ledger._audit", "method", 10, 11, False),
            ("helper", "function", 14, 15, False),
        ])

    def test_rust_symbols_ignore_char_braces_and_lifetimes(self):
        self.assertEqual(summary(self.index, "rs/lib.rs"), [
            ("Ledger", "struct", 1, 3, True),
            ("impl Ledger", "impl", 5, 10, None),
            ("Ledger::post", "method", 6, 9, True),
            ("private", "function", 12, 14, False),
        ])

    def test_sql_symbols_normalise_identifiers(self):
        self.assertEqual(summary(self.index, "db/0001_init.sql"), [
            ("Accounts", "table", 2, 5, True),
            ("accounts_note", "index", 6, 6, True),
            ("Accounts.accounts_note_len", "constraint", 7, 7, True),
            ("touch", "function", 8, 11, True),
        ])
        record = next(r for r in self.index["files"] if r["path"] == "db/0001_init.sql")
        self.assertEqual(record["symbols"][1]["container"], "Accounts")

    def test_sqlite_trigger_body_is_one_statement(self):
        sqlite = ("CREATE TABLE runs (id TEXT PRIMARY KEY, state TEXT);\n"
                  "CREATE TRIGGER runs_immutable BEFORE UPDATE ON runs\n"
                  "BEGIN\n"
                  "  SELECT CASE WHEN OLD.state = 'done' THEN RAISE(ABORT, 'immutable') END;\n"
                  "  SELECT 1;\n"
                  "END;\n"
                  "CREATE INDEX runs_state ON runs (state);\n")
        [c] = make_repo(os.path.join(self.tmp.name, "sqlite"), [{"m.sql": sqlite}])
        index = I.build_index(os.path.join(self.tmp.name, "sqlite"), c)
        self.assertEqual(summary(index, "m.sql"), [("runs", "table", 1, 1, True), ("runs.runs_immutable", "trigger", 2, 6, True),
                                                   ("runs_state", "index", 7, 7, True)])

    def test_records_are_attributed_to_exact_blobs(self):
        for record in self.index["files"]:
            data = subprocess.run(["git", "-C", self.repo, "show", f"{self.c}:{record['path']}"],
                                  capture_output=True, check=True).stdout
            self.assertEqual(record["blob"], git_blob_id(data))
        self.assertEqual(self.index["commit"], self.c)
        self.assertEqual(self.index["tree"], git(self.repo, "rev-parse", f"{self.c}^{{tree}}").strip())
        readme = next(r for r in self.index["files"] if r["path"] == "README.md")
        self.assertEqual((readme["status"], readme["symbols"]), ("not_indexed:language", []))

    def test_every_lexical_record_declares_its_limits(self):
        for record in self.index["files"]:
            if record["status"] == "ok":
                self.assertTrue(record["parser"])
                self.assertTrue(record["limitations"])

    def test_symbol_ids_are_unique(self):
        ids = [s["id"] for r in self.index["files"] for s in r["symbols"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertIn("src/account.ts#loadAccount@function", ids)


class Determinism(Fixture):
    def test_same_commit_gives_identical_bytes_and_commit_ids(self):
        steps = [{"a.ts": "export const a = 1;\n", "b.py": "def b():\n    pass\n"}]
        [c] = make_repo(self.repo, steps)
        [c2] = make_repo(os.path.join(self.tmp.name, "elsewhere"), steps)
        self.assertEqual(c, c2, "fixture commits are deterministic")
        first = I.canonical_bytes(self.build(c))
        self.assertEqual(first, I.canonical_bytes(self.build(c)))
        self.assertEqual(first, I.canonical_bytes(I.build_index(os.path.join(self.tmp.name, "elsewhere"), c)))
        self.assertNotIn(self.tmp.name.encode(), first, "no absolute paths in the index")

    def test_working_tree_and_index_edits_do_not_leak(self):
        [c] = make_repo(self.repo, [{"a.ts": "export const a = 1;\n"}])
        before = self.build(c)["digest"]
        with open(os.path.join(self.repo, "a.ts"), "w") as handle:
            handle.write("export const changed = 2;\n")
        with open(os.path.join(self.repo, "untracked.ts"), "w") as handle:
            handle.write("export const extra = 3;\n")
        git(self.repo, "add", "a.ts")
        self.assertEqual(self.build(c)["digest"], before)

    def test_a_git_hook_environment_cannot_redirect_the_index(self):
        [c] = make_repo(self.repo, [{"a.py": "x = 1\n"}])
        other = os.path.join(self.tmp.name, "other")
        [elsewhere] = make_repo(other, [{"z.py": "y = 1\n"}])
        with mock.patch.dict(os.environ, {"GIT_DIR": os.path.join(other, ".git")}):
            self.assertEqual([r["path"] for r in self.build(c)["files"]], ["a.py"])
            with self.assertRaisesRegex(SourceError, "commit_unknown"):
                self.build(elsewhere)

    def test_digest_covers_content_and_configuration(self):
        [c] = make_repo(self.repo, [{"a.ts": "export const a = 1;\n", "sub/b.ts": "export const b = 1;\n"}])
        self.assertEqual(self.build(c, include=("sub",))["files"], self.build(c, include=("sub/",))["files"])
        self.assertEqual(self.build(c, include=("su",))["files"], [])
        whole, part = self.build(c), self.build(c, include=("sub/",))
        self.assertNotEqual(whole["digest"], part["digest"])
        self.assertEqual([r["path"] for r in part["files"]], ["sub/b.ts"])
        self.assertEqual(I.verify_index(self.repo, whole)["status"], "ok")
        tampered = json.loads(json.dumps(whole))
        tampered["files"][0]["symbols"][0]["startLine"] = 9
        result = I.verify_index(self.repo, tampered)
        self.assertEqual(result["status"], "failed")
        self.assertIn("digest_does_not_match_content", result["problems"])
        self.assertIn("rebuild_differs", I.verify_index(self.repo, I.seal(tampered))["problems"])


class RevisionsAndStaleReferences(Fixture):
    def test_git_replace_refs_do_not_change_a_pinned_commit(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, "repo")
            before, after = make_repo(repo, [{"case.py": "def original():\n    return 1\n"},
                                             {"case.py": "def replacement():\n    return 2\n"}])
            baseline = I.build_index(repo, before)
            git(repo, "replace", before, after)
            pinned = I.build_index(repo, before)
            self.assertEqual(pinned, baseline)
            self.assertEqual(pinned["files"][0]["symbols"][0]["name"], "original")

    def setUp(self):
        super().setUp()
        self.c1, self.c2 = make_repo(self.repo, [
            {"api.ts": "export function oldName(a: number) {\n  return a;\n}\n",
             "keep.ts": "export const kept = 1;\n",
             "gone.py": "def going():\n    pass\n"},
            {"api.ts": "export function newName(a: number, b: number) {\n  return a + b;\n}\n",
             "gone.py": None},
        ])
        self.i1, self.i2 = self.build(self.c1), self.build(self.c2)

    def test_renamed_symbol_is_not_found_under_the_old_name(self):
        self.assertEqual([l["symbol"] for l in I.find(self.i1, "oldName")], ["api.ts#oldName@function"])
        self.assertEqual(I.find(self.i2, "oldName"), [])
        self.assertEqual([l["symbol"] for l in I.find(self.i2, "newName")], ["api.ts#newName@function"])

    def test_locator_into_changed_file_is_stale_not_repointed(self):
        [loc] = I.find(self.i1, "oldName")
        self.assertEqual(I.verify_locator(self.repo, loc)["status"], "ok")
        result = I.verify_locator(self.repo, loc, at_commit=self.c2)
        self.assertEqual(result["status"], "stale_blob")
        self.assertNotEqual(result["actualBlob"], loc["blob"])

    def test_deleted_file_and_unchanged_file(self):
        [gone] = I.find(self.i1, "going")
        self.assertEqual(I.verify_locator(self.repo, gone, at_commit=self.c2)["status"], "missing_path")
        [kept] = I.find(self.i1, "kept")
        self.assertEqual(I.verify_locator(self.repo, kept, at_commit=self.c2)["status"], "ok")
        self.assertNotIn("gone.py", [r["path"] for r in self.i2["files"]])

    def test_wrong_locators_are_rejected(self):
        [loc] = I.find(self.i1, "oldName")
        self.assertEqual(I.verify_locator(self.repo, {**loc, "endLine": 40})["status"], "out_of_range")
        self.assertEqual(I.verify_locator(self.repo, {**loc, "startLine": 2})["status"], "span_mismatch")


class Refusals(Fixture):
    def test_commit_must_be_full_and_known(self):
        [c] = make_repo(self.repo, [{"a.ts": "export const a = 1;\n"}])
        for bad, code in ((c[:12], "commit_not_full_sha"), ("HEAD", "commit_not_full_sha"),
                          ("0" * 40, "commit_unknown"),
                          (git(self.repo, "rev-parse", f"{c}^{{tree}}").strip(), "commit_unknown")):
            with self.assertRaises(SourceError) as caught:
                self.build(bad)
            self.assertEqual(caught.exception.code, code, bad)

    def test_unreadable_files_are_reported_not_dropped(self):
        [c] = make_repo(self.repo, [{"bad.py": "def broken(:\n", "latin.ts": b"export const s = '\xe9';\n",
                                     "big.ts": "export const big = 1;\n" + "// pad\n" * 50,
                                     "link.ts": ("symlink", "big.ts")}])
        index = self.build(c, max_bytes=200)
        status = {r["path"]: r["status"] for r in index["files"]}
        self.assertEqual(status, {"bad.py": "parse_error", "latin.ts": "skipped:not_utf8",
                                  "big.ts": "skipped:too_large", "link.ts": "skipped:symlink"})
        bad = next(r for r in index["files"] if r["path"] == "bad.py")
        self.assertEqual(bad["symbols"], [])
        self.assertTrue(bad["error"].startswith("line 1:"))
        self.assertEqual(index["summary"]["byStatus"]["parse_error"], 1)

    def test_path_outside_tree_is_refused(self):
        [c] = make_repo(self.repo, [{"a.ts": "export const a = 1;\n"}])
        tree = GitTree(self.repo, c)
        with self.assertRaises(SourceError) as caught:
            tree.read_many(["missing.ts"])
        self.assertEqual(caught.exception.code, "path_not_in_tree")


class CommandLine(Fixture):
    def test_build_then_verify(self):
        [c] = make_repo(self.repo, [{"a.ts": "export const a = 1;\n"}])
        out = os.path.join(self.tmp.name, "index.json")
        with redirect_stdout(io.StringIO()):
            self.assertEqual(I.main(["build", "--repo", self.repo, "--commit", c, "--out", out]), 0)
            self.assertEqual(I.main(["verify", "--repo", self.repo, "--index", out]), 0)
        with redirect_stderr(io.StringIO()) as err:
            self.assertEqual(I.main(["build", "--repo", self.repo, "--commit", "abc", "--out", out]), 2)
        self.assertIn("commit_not_full_sha", err.getvalue())
        self.assertEqual([n for n in os.listdir(self.tmp.name) if ".tmp-" in n], [])


class ThisRepository(unittest.TestCase):
    """Smoke check on the checkout running the tests: the indexer finds its own `build_index` at the line an
    independent text search of the committed blob finds."""

    def test_indexes_own_source_at_head(self):
        # No skips: the CI gate counts a skipped test as unpassed, and a missing checkout is missing evidence.
        here = os.path.dirname(os.path.abspath(__file__))
        top = subprocess.run(["git", "-C", here, "rev-parse", "--show-toplevel"], capture_output=True,
                             text=True, check=True).stdout.strip()
        head = subprocess.run(["git", "-C", top, "rev-parse", "HEAD"], capture_output=True, text=True,
                              check=True).stdout.strip()
        prefix = "platform/ci/intelligence/repo_index/"
        index = I.build_index(top, head, include=(prefix,))
        self.assertIn(f"{prefix}index.py", [r["path"] for r in index["files"]], "repo_index must be committed at HEAD")
        text = subprocess.run(["git", "-C", top, "show", f"{head}:{prefix}index.py"], capture_output=True,
                              text=True, check=True).stdout.split("\n")
        expected = next(n for n, line in enumerate(text, 1) if line.startswith("def build_index("))
        [loc] = [l for l in I.find(index, "build_index") if l["path"].endswith("index.py")]
        self.assertEqual(loc["startLine"], expected)
        self.assertEqual(I.verify_locator(top, loc)["status"], "ok")


if __name__ == "__main__":
    unittest.main()
