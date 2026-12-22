"""INT-06.05 (#1634): incremental replay equals full rebuild; interrupted updates are safe; atomic generations,
rollback and claim invalidation.

The fixture history is a changed interface, a renamed symbol, a renamed file, a deleted file, and an added file
that resolves an import in a file that did not change. For each step the expected number of re-parsed files is
written by hand next to the step.
"""
from __future__ import annotations

import copy
import os
import tempfile
import unittest
from unittest import mock

from intelligence.repo_index import graph as G
from intelligence.repo_index import index as I
from intelligence.repo_index import incremental as U
from intelligence.repo_index import store as ST
from intelligence.repo_index.fixture_repo import git, make_repo

STEPS = [
    # c0
    {"a.ts": 'import { helper } from "./util";\nexport function main() {\n  return helper(1);\n}\n',
     "util.ts": "export function helper(a: number) {\n  return a;\n}\n",
     "c.ts": 'import { later } from "./later";\nexport const c = () => later();\n',
     "lib/x.py": "def base():\n    return 1\n",
     "lib/y.py": "from lib.x import base\n\n\ndef use():\n    return base()\n",
     "README.md": "fixture\n"},
    # c1: changed interface (same name, new parameter) -> 1 file parsed (util.ts)
    {"util.ts": "export function helper(a: number, b: number) {\n  return a + b;\n}\n"},
    # c2: renamed symbol helper -> assist, and its caller updated -> 2 files parsed (util.ts, a.ts)
    {"util.ts": "export function assist(a: number, b: number) {\n  return a + b;\n}\n",
     "a.ts": 'import { assist } from "./util";\nexport function main() {\n  return assist(1, 2);\n}\n'},
    # c3: renamed file lib/y.py -> lib/z.py (same content) -> 1 file parsed (lib/z.py)
    {"lib/y.py": None, "lib/z.py": "from lib.x import base\n\n\ndef use():\n    return base()\n"},
    # c4: deleted lib/x.py -> 0 files parsed, but lib/z.py's import becomes unresolved
    {"lib/x.py": None},
    # c5: added later.ts -> 1 file parsed; c.ts is unchanged yet its import becomes resolved
    {"later.ts": "export function later() {\n  return 0;\n}\n"},
]
PARSED = [None, 1, 2, 1, 0, 1]


class Replay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.repo = os.path.join(cls.tmp.name, "repo")
        cls.commits = make_repo(cls.repo, STEPS)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def full(self, commit):
        index = I.build_index(self.repo, commit)
        return index, G.build_graph(self.repo, commit, index=index)

    def test_each_incremental_step_equals_a_full_rebuild(self):
        memo = {}
        generation = U.build_generation(self.repo, self.commits[0], memo=memo)
        self.assertEqual(generation["stats"]["mode"], "full")
        for step, commit in enumerate(self.commits[1:], 1):
            generation = U.build_generation(self.repo, commit, previous=generation, memo=memo)
            index, graph = self.full(commit)
            self.assertEqual(I.canonical_bytes(generation["index"]), I.canonical_bytes(index), f"index at step {step}")
            self.assertEqual(I.canonical_bytes(generation["graph"]), I.canonical_bytes(graph), f"graph at step {step}")
            self.assertEqual(generation["stats"]["mode"], "incremental")
            self.assertEqual(generation["stats"]["filesParsed"], PARSED[step], f"parsed at step {step}")

    def test_changes_are_listed_per_step(self):
        c = self.commits
        self.assertEqual(U.changes(self.repo, c[2], c[3]), {"added": ["lib/z.py"], "modified": [], "deleted": ["lib/y.py"]})
        self.assertEqual(U.changes(self.repo, c[3], c[4]), {"added": [], "modified": [], "deleted": ["lib/x.py"]})

    def test_unchanged_file_edges_follow_the_tree(self):
        g4 = U.build_generation(self.repo, self.commits[4])
        g5 = U.build_generation(self.repo, self.commits[5], previous=g4)
        def status(g):
            return next((e["status"], e.get("to")) for e in g["graph"]["edges"] if e["from"] == "c.ts" and e["kind"] == "import")
        self.assertEqual(status(g4), ("unresolved", None))
        self.assertEqual(status(g5), ("resolved", "later.ts"))
        blob = {r["path"]: r["blob"] for r in g4["index"]["files"]}["c.ts"]
        self.assertEqual({r["path"]: r["blob"] for r in g5["index"]["files"]}["c.ts"], blob)
        z = next(e for e in g4["graph"]["edges"] if e["from"] == "lib/z.py" and e["kind"] == "import")
        self.assertEqual((z["status"], z["reason"]), ("unresolved", "module_not_found_in_repo"))

    def test_renamed_symbol_and_file_change_ids(self):
        g1 = U.build_generation(self.repo, self.commits[1])
        g3 = U.build_generation(self.repo, self.commits[3], previous=U.build_generation(self.repo, self.commits[2]))
        ids1 = {s["id"] for r in g1["index"]["files"] for s in r["symbols"]}
        ids3 = {s["id"] for r in g3["index"]["files"] for s in r["symbols"]}
        self.assertIn("util.ts#helper@function", ids1)
        self.assertNotIn("util.ts#helper@function", ids3)
        self.assertIn("util.ts#assist@function", ids3)
        self.assertIn("lib/z.py#use@function", ids3)
        self.assertNotIn("lib/y.py#use@function", ids3)

    def test_configuration_change_forces_a_full_rebuild(self):
        g0 = U.build_generation(self.repo, self.commits[0])
        g1 = U.build_generation(self.repo, self.commits[1], include=("lib/",), previous=g0)
        self.assertEqual((g1["stats"]["mode"], g1["stats"]["fullRebuildReason"]), ("full", "selection_changed"))

    def test_modified_previous_cache_is_not_reused(self):
        previous = U.build_generation(self.repo, self.commits[0])
        altered = copy.deepcopy(previous)
        altered["index"]["files"][0]["mode"] = "100755"
        updated = U.build_generation(self.repo, self.commits[1], previous=altered)
        index, graph = self.full(self.commits[1])
        self.assertEqual((updated["index"], updated["graph"]), (index, graph))
        self.assertEqual((updated["stats"]["fullRebuildReason"], updated["stats"]["filesReused"]),
                         ("previous_generation_unverified", 0))


class Claims(unittest.TestCase):
    def test_mode_only_change_rebuilds_index_and_invalidates_the_claim(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, "repo")
            [old] = make_repo(repo, [{"entry.py": "def launch():\n    return 1\n"}])
            git(repo, "update-index", "--chmod=+x", "entry.py")
            git(repo, "commit", "-q", "-m", "mark entry executable")
            new = git(repo, "rev-parse", "HEAD").strip()
            previous = U.build_generation(repo, old)
            current = U.build_generation(repo, new, previous=previous)
            fresh = U.build_generation(repo, new)
            self.assertEqual((current["index"], current["graph"]), (fresh["index"], fresh["graph"]))
            before, after = previous["index"]["files"][0], current["index"]["files"][0]
            self.assertEqual(before["blob"], after["blob"])
            self.assertEqual((before["mode"], after["mode"], current["stats"]["filesReused"]), ("100644", "100755", 0))
            [loc] = I.find(previous["index"], "launch")
            self.assertEqual(U.invalidate_claims(repo, [{"id": "launcher", "evidence": [loc]}], previous, current),
                             [{"id": "launcher", "status": "dependency_changed", "paths": ["entry.py"]}])

    def test_claims_are_invalidated_by_evidence_and_dependencies(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, "repo")
            c = make_repo(repo, STEPS[:2] + [{"lib/x.py": None}])
            g0, g1, g2 = (U.build_generation(repo, commit) for commit in c)

            def claim(generation, name, path):
                [loc] = [l for l in I.find(generation["index"], name) if l["path"] == path]
                return {"id": f"{path}:{name}", "evidence": [loc]}

            claims = [claim(g0, "main", "a.ts"), claim(g0, "helper", "util.ts"), claim(g0, "use", "lib/y.py"),
                      claim(g0, "c", "c.ts")]
            self.assertEqual([(v["id"], v["status"], v["paths"]) for v in U.invalidate_claims(repo, claims, g0, g1)], [
                ("a.ts:main", "dependency_changed", ["util.ts"]),   # a.ts unchanged; it imports util.ts, which changed
                ("util.ts:helper", "stale_blob", ["util.ts"]),
                ("lib/y.py:use", "valid", []),
                ("c.ts:c", "valid", []),                            # its import is unresolved: no dependency known
            ])
            later = [claim(g1, "base", "lib/x.py"), claim(g1, "use", "lib/y.py")]
            self.assertEqual([(v["id"], v["status"], v["paths"]) for v in U.invalidate_claims(repo, later, g1, g2)], [
                ("lib/x.py:base", "missing_path", ["lib/x.py"]),
                ("lib/y.py:use", "dependency_changed", ["lib/x.py", "lib/y.py"]),
            ])

    def test_newly_resolved_edge_invalidates_unchanged_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, "repo")
            old, new = make_repo(repo, [STEPS[0], {"later.ts": "export const later = () => 1;\n"}])
            previous, current = (U.build_generation(repo, commit) for commit in (old, new))
            [loc] = I.find(previous["index"], "c")
            [new_loc] = I.find(current["index"], "c")
            self.assertEqual(loc["blob"], new_loc["blob"])
            verdicts = U.invalidate_claims(repo, [{"id": "resolved", "evidence": [loc]},
                                                   {"id": "no_evidence", "evidence": []},
                                                   {"id": "wrong_origin", "evidence": [new_loc]}], previous, current)
            self.assertEqual(verdicts, [
                {"id": "resolved", "status": "dependency_changed", "paths": ["c.ts", "later.ts"]},
                {"id": "no_evidence", "status": "evidence_missing", "paths": []},
                {"id": "wrong_origin", "status": "invalid_evidence_origin", "paths": []},
            ])


class GenerationStore(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.repo = os.path.join(cls.tmp.name, "repo")
        cls.commits = make_repo(cls.repo, STEPS[:2])
        cls.g0 = U.build_generation(cls.repo, cls.commits[0])
        cls.g1 = U.build_generation(cls.repo, cls.commits[1], previous=cls.g0)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def fresh(self):
        root = tempfile.mkdtemp(dir=self.tmp.name)
        store = ST.Store(root)
        store.publish(self.g0)
        return store

    def test_publish_and_read(self):
        store = self.fresh()
        name = store.publish(self.g1)
        current = store.read_current()
        self.assertEqual((current["name"], current["index"]["digest"]), (name, self.g1["index"]["digest"]))
        self.assertEqual(store.history(), [ST.Store.name_of(self.g0), name])

    def test_same_index_with_another_graph_is_a_distinct_generation(self):
        store = self.fresh()
        prior = store.current_name()
        graph = G.build_graph(self.repo, self.commits[0], python_roots=("lib",), index=self.g0["index"])
        updated = {**self.g0, "graph": graph}
        self.assertNotEqual(store.publish(updated), prior)
        self.assertEqual(store.read_current()["graph"]["digest"], graph["digest"])
        self.assertEqual(store.rollback(), prior)
        self.assertEqual(store.read_current()["graph"]["digest"], self.g0["graph"]["digest"])

    def test_publishing_mixed_revisions_leaves_the_current_pointer(self):
        store = self.fresh()
        before = store.current_name()
        with self.assertRaisesRegex(ST.StoreError, "graph provenance differs"):
            store.publish({**self.g0, "graph": self.g1["graph"]})
        self.assertEqual(store.current_name(), before)

    def test_crash_at_every_step_leaves_a_valid_current(self):
        n0, n1 = ST.Store.name_of(self.g0), ST.Store.name_of(self.g1)
        expected = {  # point -> (served after the crash, entries recover() removes, history after recover)
            "after_files": (n0, 1, [n0]),
            "after_manifest": (n0, 1, [n0]),
            "after_rename": (n0, 0, [n0]),
            "after_current_tmp": (n0, 1, [n0]),
            "after_current": (n1, 0, [n0, n1]),
        }
        self.assertEqual(sorted(expected), sorted(ST.CRASH_POINTS))
        for point, (served, removed, history) in expected.items():
            with self.subTest(point=point):
                store = self.fresh()
                with self.assertRaises(ST.SimulatedCrash):
                    store.publish(self.g1, crash_at=point)
                self.assertEqual(store.read_current()["name"], served)
                report = store.recover()
                self.assertEqual((report["status"], len(report["removed"])), ("ok", removed))
                self.assertEqual(store.history(), history)
                self.assertEqual(os.listdir(store.path("tmp")), [])
                store.publish(self.g1)
                self.assertEqual(store.read_current()["name"], n1)

    def test_interrupted_update_publishes_nothing(self):
        store = self.fresh()
        before = store.read_current()["index"]["digest"]
        with mock.patch.object(I, "file_record", side_effect=RuntimeError("interrupted")):
            with self.assertRaises(RuntimeError):
                store.publish(U.build_generation(self.repo, self.commits[1], previous=store.read_current()))
        with mock.patch.object(G, "ts_edges", side_effect=RuntimeError("interrupted")):
            with self.assertRaises(RuntimeError):
                store.publish(U.build_generation(self.repo, self.commits[1], previous=store.read_current()))
        self.assertEqual(store.read_current()["index"]["digest"], before)
        retried = U.build_generation(self.repo, self.commits[1], previous=store.read_current())
        store.publish(retried)
        self.assertEqual(I.canonical_bytes(store.read_current()["graph"]),
                         I.canonical_bytes(G.build_graph(self.repo, self.commits[1])))

    def test_corrupt_generation_is_refused_and_rolled_back(self):
        store = self.fresh()
        n1 = store.publish(self.g1)
        with open(store.path("generations", n1, "graph.json"), "ab") as handle:
            handle.write(b" ")
        with self.assertRaises(ST.StoreError) as caught:
            store.read_current()
        self.assertEqual(caught.exception.code, "generation_corrupt")
        self.assertEqual(store.recover()["status"], "current_generation_corrupt")
        self.assertEqual(store.rollback(), ST.Store.name_of(self.g0))
        self.assertEqual(store.read_current()["commit"], self.commits[0])
        with self.assertRaises(ST.StoreError) as caught:
            store.rollback()
        self.assertEqual(caught.exception.code, "no_earlier_generation")

    def test_rollback_and_prune_keep_current(self):
        store = self.fresh()
        n1 = store.publish(self.g1)
        n0 = store.rollback()
        self.assertEqual(store.current_name(), n0)
        self.assertEqual(store.prune(keep=0), [n1])
        self.assertEqual(os.listdir(store.path("generations")), [n0])


if __name__ == "__main__":
    unittest.main()
