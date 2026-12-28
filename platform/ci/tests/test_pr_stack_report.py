"""The stack report (#2304): exact commits, unknown instead of no, and the same answer for the same records."""
import copy
import importlib.util
import json
from pathlib import Path
import random
import re
import subprocess
import tempfile
import unittest
from unittest import mock

PLATFORM = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("pr_stack_report", PLATFORM / "scripts/pr_stack_report.py")
stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)
FIXTURE = json.loads((PLATFORM / "ci/fixtures/pr-stack/stack.json").read_text())


def report(change=None):
    snapshot = copy.deepcopy(FIXTURE)
    if change:
        change(snapshot, {p["number"]: p for p in snapshot["prs"]})
    found = stack.analyse(snapshot)
    return found, {r["pr"]: r for r in found["prs"]}


def held(row, kind="includes"):
    return [c["pr"] for c in row[kind]]


class AncestryTests(unittest.TestCase):
    def test_a_green_join_that_lacks_the_newest_child_commit_says_so(self):
        _, rows = report()
        join = rows[20]
        self.assertEqual(join["checks"]["required"]["state"], "success")
        self.assertEqual(held(join), [11])
        self.assertEqual(join["behind_child"], [{"pr": 10, "head": "a2", "included_commit": "a1", "missing_commits": 1}])
        self.assertIn("holds an older commit of #10 and lacks 1 commit of it", join["unresolved"])

    def test_every_kind_of_base(self):
        _, rows = report()
        kinds = {n: rows[n]["base"]["kind"] for n in (10, 21, 22, 23, 24, 29)}
        self.assertEqual(kinds, {10: "default_branch", 21: "behind_base", 22: "based_on", 23: "base_branch_missing", 24: "missing_base_pr", 29: "diverged_from_base"})
        self.assertEqual(rows[21]["base"]["missing_commits"], 1)

    def test_a_renamed_base_is_found_by_its_commit_and_not_by_its_name(self):
        _, rows = report()
        self.assertEqual(rows[23]["base"]["base_commit_found_in"], [11, 20, 22, 31])

    def test_a_merged_head_is_on_main_and_in_no_order(self):
        found, rows = report()
        self.assertEqual(rows[1]["on_main"], "yes")
        self.assertNotIn(1, found["order"] + found["unordered"])

    def test_a_pull_request_with_two_merged_children_holds_both(self):
        _, rows = report()
        self.assertEqual(held(rows[31]), [10, 11])

    def test_a_commit_that_came_from_a_shared_branch_does_not_make_a_child_behind(self):
        # 21 and 10 both start at a1. The join holds a1, which is 10's commit; it holds nothing that is 21's own.
        _, rows = report()
        self.assertNotIn(21, held(rows[20], "behind_child"))
        self.assertEqual([c["pr"] for c in rows[20]["shared_history"]], [])
        # Without a declared base, a1 is on the line of two open branches, and the report names both instead of choosing.
        def change(s, p):
            p[21]["base"] = {"ref": "main", "sha": "m1"}
        _, rows = report(change)
        self.assertEqual({c["pr"]: c["also_on"] for c in rows[20]["shared_history"]}, {10: [21], 21: [10]})

    def test_a_fork_is_never_the_base_and_equal_content_is_only_a_hint(self):
        found, rows = report()
        self.assertEqual(rows[21]["base"]["prs"], [10])
        self.assertNotIn(25, held(rows[20]) + held(rows[20], "behind_child"))
        self.assertIn({"kind": "equal_patch", "a": 11, "b": 25}, found["hints"])
        self.assertIn({"kind": "same_title", "a": 11, "b": 25}, found["hints"])
        self.assertIn({"kind": "mentioned_only", "a": 20, "b": 25}, found["hints"])

    def test_a_cycle_is_reported_and_left_out_of_the_order(self):
        found, rows = report()
        self.assertEqual((found["cycles"], found["unordered"]), ([[26, 27]], [26, 27]))
        self.assertIn("its base branches form a cycle", rows[26]["unresolved"])

    def test_the_order_puts_bases_and_held_pull_requests_first(self):
        order = report()[0]["order"]
        for first, then in ((10, 21), (11, 22), (11, 20), (10, 31), (11, 31)):
            self.assertLess(order.index(first), order.index(then))


    def test_a_pull_request_built_on_an_older_commit_without_saying_so_is_not_its_holder(self):
        # 40 and 10 share a1 and both name main as their base. Neither direction can be decided from commits.
        def change(s, p):
            s["commits"]["w1"] = ["a1"]
            s["prs"].append({**copy.deepcopy(p[10]), "number": 40, "title": "Cut from a", "head": {**p[10]["head"], "ref": "w", "sha": "w1"}})
        _, rows = report(change)
        self.assertEqual((held(rows[10], "behind_child"), held(rows[40], "behind_child")), ([], []))
        self.assertIn(10, held(rows[40], "shared_history"))


class UnknownTests(unittest.TestCase):
    def test_missing_history_is_unknown_and_not_no(self):
        _, rows = report()
        self.assertEqual({c["pr"] for c in rows[30]["relation_unknown"]}, set(rows) - {1, 30})
        self.assertEqual(rows[30]["contains_current_main"], "unknown")
        # The other branches are complete, so they are known not to hold it.
        self.assertEqual(rows[20]["relation_unknown"], [])

    def test_incomplete_main_makes_every_negative_answer_unknown(self):
        def change(s, p):
            del s["commits"]["m1"]
        _, rows = report(change)
        self.assertEqual((rows[1]["on_main"], rows[11]["on_main"]), ("yes", "unknown"))
        self.assertEqual(held(rows[20]), [11])  # a commit that was found stays found
        self.assertIn(24, held(rows[20], "relation_unknown"))

    def test_a_moved_head_or_a_moved_main_is_unknown(self):
        def change(s, p):
            p[11]["moved"] = True
        _, rows = report(change)
        self.assertNotIn(11, held(rows[20]))
        self.assertIn(11, held(rows[20], "relation_unknown"))
        self.assertEqual(rows[22]["base"]["kind"], "unknown")

        def main_moved(s, p):
            s["commits"]["m3"], s["main"]["end"] = ["m2", "b1"], "m3"
        found, rows = report(main_moved)
        self.assertEqual((rows[1]["on_main"], rows[11]["on_main"], rows[25]["on_main"]), ("yes", "unknown", "no"))
        self.assertIn({"scope": "main", "reason": "main moved while the report was made"}, found["gaps"])

        def main_unread(s, p):
            s["main"]["end"] = None
        self.assertEqual(report(main_unread)[1][25]["on_main"], "unknown")


class CheckTests(unittest.TestCase):
    def test_each_state_is_kept_apart(self):
        _, rows = report()
        self.assertEqual({n: rows[n]["checks"]["required"]["state"] for n in (10, 11, 20, 22, 24, 25, 29, 30)},
                         {10: "failed", 11: "pending", 20: "success", 22: "absent", 24: "unknown", 25: "absent", 29: "stale", 30: "cancelled"})
        self.assertEqual(rows[11]["checks"]["required"]["attempt"], 2)  # a rerun replaces the earlier success
        self.assertEqual(rows[25]["checks"]["ignored_sources"], ["look-alike"])

    def scan(self, findings="success", drop=(), **languages):
        """The report on #20 after a code scan that ended as given. Languages that are not named passed (#2333)."""
        def change(s, p):
            ran = {**{n: ("completed", "success", None) for n in stack.LANGUAGES if n not in drop}, **languages}
            p[20]["checks"] += [{"name": f"Analyze ({n})", "app": stack.APP, "workflow": "CodeQL", "event": "pull_request", "status": status, "conclusion": end, "head_sha": p[20]["head"]["sha"],
                                 "run_id": 9, "job_id": 90, "attempt": 1, "started_at": None, "url": "u", **({"why": why} if why else {})} for n, (status, end, why) in ran.items()]
            p[20]["checks"].append({"name": "CodeQL", "app": stack.SCANNER, "status": "completed", "conclusion": findings, "head_sha": p[20]["head"]["sha"], "started_at": None, "url": "u"})
        found, rows = report(change)
        return rows[20]["checks"], stack.markdown(found, [20])

    def test_a_language_that_was_not_analysed_leaves_the_scan_incomplete(self):
        self.assertEqual(self.scan()[0]["scan"]["complete"], "yes")
        ends = {"cancelled": ("completed", "cancelled", "no runner took the job"), "pending": ("queued", None, None), "failed": ("completed", "failure", None), "skipped": ("completed", "skipped", None)}
        for state, end in ends.items():
            with self.subTest(state):
                scan = self.scan(swift=end)[0]["scan"]
                self.assertEqual((scan["complete"], scan["languages"]["swift"], scan["languages"]["python"], scan["findings"]), ("no", state, "success", "success"))
        self.assertEqual(self.scan(drop=("swift",))[0]["scan"]["languages"]["swift"], "absent")
        self.assertEqual(self.scan(drop=("swift",))[0]["scan"]["complete"], "no")

    def test_a_finding_is_not_an_incomplete_scan_and_an_incomplete_scan_is_not_a_finding(self):
        self.assertEqual({k: self.scan(findings="failure")[0]["scan"][k] for k in ("complete", "findings")}, {"complete": "yes", "findings": "failed"})
        checks, text = self.scan(swift=("completed", "cancelled", "no runner took the job"))
        self.assertIn({"name": "Analyze (swift)", "state": "cancelled", "why": "no runner took the job", "url": "u"}, checks["not_passed"])
        self.assertIn("[Analyze (swift)](u) cancelled (no runner took the job)", text)
        self.assertIn(f"| #20 | `{report()[1][20]['head']['sha'][:12]}` | no | success | success | success | success | success | cancelled | success |", text)

    def test_the_reason_for_a_cancelled_job_comes_from_github_or_stays_unknown(self):
        slow = "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times."
        self.assertEqual(stack.why_cancelled(["The job was not acquired by Runner of type hosted even after multiple attempts", slow]), "no runner took the job")
        self.assertEqual(stack.why_cancelled(["Canceling since a higher priority waiting request for codeql-pull_request-refs/pull/1/merge exists"]), "replaced by a newer run")
        for messages in (None, [], [slow], ["The operation was canceled."]):
            self.assertEqual(stack.why_cancelled(messages), "unknown")

    def test_the_languages_are_those_of_the_scan_workflow(self):
        workflow = (PLATFORM.parent / ".github/workflows/codeql.yml").read_text()
        self.assertEqual(sorted(re.findall(r"- language: (\S+)", workflow)), sorted(stack.LANGUAGES))

    def test_the_tested_merge_commit_is_unknown_and_the_head_is_exact(self):
        _, rows = report()
        self.assertEqual((rows[20]["checks"]["required"]["head_sha"], rows[20]["synthetic_merge"]["commit_when_tested"]), ("j2", "unknown"))

    def test_the_latest_decision_of_a_reviewer_counts_and_a_comment_is_none(self):
        _, rows = report()
        self.assertEqual(rows[31]["reviews"], [{"user": "rev", "state": "APPROVED", "commit": "n1", "on_current_head": False}])

    def test_holds_and_drafts_travel_with_the_commits(self):
        _, rows = report()
        for n in (11, 20, 31):
            self.assertTrue(any("independent review is open" in u for u in rows[n]["unresolved"]), n)
        self.assertFalse(any("independent review" in u for u in rows[10]["unresolved"]))

    def test_a_migration_number_used_twice_is_named_but_not_for_a_holder_and_its_child(self):
        found, _ = report()
        self.assertEqual([(o["a"], o["b"]) for o in found["path_overlaps"] if o["migration_numbers"]], [(20, 29)])
        def change(s, p):
            p[29]["base"] = {"ref": "main", "sha": "m1"}
        self.assertEqual([(o["a"], o["b"]) for o in report(change)[0]["path_overlaps"] if o["migration_numbers"]], [(11, 29), (20, 29)])


class StabilityTests(unittest.TestCase):
    def test_the_order_of_the_records_changes_nothing(self):
        first = report()[0]
        for seed in range(5):
            def change(s, p, shuffle=random.Random(seed).shuffle):
                shuffle(s["prs"])
                commits = list(s["commits"].items())
                shuffle(commits)
                s["commits"] = dict(commits)
                for one in s["prs"]:
                    for key in ("checks", "reviews", "files", "mentions"):
                        shuffle(one[key] or [])
            again = report(change)[0]
            self.assertEqual(json.dumps(first, sort_keys=True), json.dumps(again, sort_keys=True))
            self.assertEqual(stack.markdown(first), stack.markdown(again))

    def test_a_new_child_commit_invalidates_only_what_holds_or_builds_on_it(self):
        def change(s, p):
            s["commits"]["b2"], p[11]["head"]["sha"] = ["b1"], "b2"
        found = stack.invalidated(report()[0], report(change)[0])
        self.assertEqual({i["pr"]: i["reason"] for i in found}, {
            11: "its own head changed", 20: "a pull request it builds on or holds changed", 22: "a pull request it builds on or holds changed",
            23: "a pull request it builds on or holds changed",
            29: "a pull request it builds on or holds changed", 31: "a pull request it builds on or holds changed"})
        self.assertEqual(stack.invalidated(report()[0], report()[0]), [])

    def test_a_change_low_in_a_stack_reaches_the_top(self):
        def third(s, p):
            s["commits"]["t1"] = ["e1"]
            s["prs"].append({**copy.deepcopy(p[22]), "number": 40, "title": "On top", "base": {"ref": "e", "sha": "e1"}, "head": {**p[22]["head"], "ref": "t", "sha": "t1"}})
        def moved(s, p):
            third(s, p)
            s["commits"]["b2"], p[11]["head"]["sha"] = ["b1"], "b2"
        self.assertIn(40, [i["pr"] for i in stack.invalidated(report(third)[0], report(moved)[0])])

    def test_the_text_makes_no_decision(self):
        text = stack.markdown(report()[0])
        self.assertIn(stack.STATEMENT, text)
        self.assertNotRegex(text.replace(stack.STATEMENT, ""), r"(?i)ready to merge|may merge|can be merged|safe to|approved")


def answers(table):
    def get(path):
        found = table[path]
        return found if isinstance(found, tuple) else (200, {}, found)
    return get


class ReaderTests(unittest.TestCase):
    def test_every_page_is_read(self):
        first = (200, {"link": '<x>; rel="next", <y>; rel="last"'}, [1] * 100)
        reader = stack.Reader("o/r", answers({"repos/o/r/pulls?state=open&per_page=100&page=1": first, "repos/o/r/pulls?state=open&per_page=100&page=2": [2]}))
        self.assertEqual((len(reader.pages("pulls?state=open", "list")), reader.gaps), (101, []))

    def test_a_missing_page_or_a_refusal_gives_no_list(self):
        first = (200, {"link": '<x>; rel="next"'}, [1] * 100)
        for status in (403, 502):
            reader = stack.Reader("o/r", answers({"repos/o/r/pulls?per_page=100&page=1": first, "repos/o/r/pulls?per_page=100&page=2": (status, {}, None)}))
            self.assertIsNone(reader.pages("pulls", "list"))
            self.assertEqual(reader.gaps, [{"scope": "list", "reason": f"page 2 was not read: GitHub answered {status}"}])

    def test_fewer_records_than_github_counts_gives_no_list(self):
        reader = stack.Reader("o/r", answers({"repos/o/r/c?per_page=100&page=1": {"total_count": 2, "check_runs": [1]}}))
        self.assertIsNone(reader.pages("c", "checks", "check_runs"))
        self.assertEqual(reader.gaps[0]["reason"], "1 of 2 records were read")

    def test_only_get_requests_are_made(self):
        done = subprocess.CompletedProcess([], 0, "HTTP/2.0 200 OK\r\nLink: <x>; rel=\"next\"\r\n\r\n[1]", "")
        with mock.patch.object(stack.subprocess, "run", return_value=done) as run:
            self.assertEqual(stack.gh_get("repos/o/r/pulls"), (200, {"link": '<x>; rel="next"'}, [1]))
        self.assertEqual(run.call_args.args[0], ["gh", "api", "--method", "GET", "-i", "repos/o/r/pulls"])


class CollectTests(unittest.TestCase):
    """The whole reader against a real small repository and recorded answers."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.origin, self.clone = Path(self.dir.name, "origin"), Path(self.dir.name, "clone")
        self.git(Path(self.dir.name), "init", "-q", "-b", "main", str(self.origin))
        self.git(self.origin, "config", "uploadpack.allowAnySHA1InWant", "true")
        self.main = self.commit("base", "x")
        subprocess.run(["git", "clone", "-q", str(self.origin), str(self.clone)], check=True)
        self.git(self.origin, "checkout", "-q", "-b", "a")
        self.a1 = self.commit("a.txt", "a")
        self.a2 = self.commit("x.txt", "from a")
        self.git(self.origin, "checkout", "-q", "-b", "join", "main")
        self.git(self.origin, *self.who, "merge", "-q", "--no-ff", "-m", "join", self.a1)
        self.join = self.commit("x.txt", "from join")

    who = ("-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false")

    def git(self, where, *args):
        return subprocess.run(["git", "-C", str(where), *args], check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, name, text):
        (self.origin / name).write_text(text)
        self.git(self.origin, "add", ".")
        self.git(self.origin, *self.who, "commit", "-q", "-m", name)
        return self.git(self.origin, "rev-parse", "HEAD")

    def table(self, second=None):
        def pull(n, ref, sha):
            return {"number": n, "title": f"PR {n}", "state": "open", "merged_at": None, "draft": False, "base": {"ref": "main", "sha": self.main}, "labels": [], "body": "See #1 and x/y#7",
                    "head": {"ref": ref, "sha": sha, "repo": {"full_name": "o/r"}}, "merge_commit_sha": "f" * 40, "mergeable_state": "clean"}
        pulls, seen, root = [pull(1, "a", self.a2), pull(2, "join", self.join)], [], "repos/o/r/"

        def get(path):
            seen.append(path)
            self.assertTrue(path.startswith(root))
            path = path[len(root):]
            if path == "branches/main":
                return 200, {}, {"commit": {"sha": self.main}}
            if path.startswith("pulls?"):
                return 200, {}, second if second and sum("pulls?" in s for s in seen) > 1 else pulls
            if path in ("pulls/1", "pulls/2"):
                return 200, {}, pulls[int(path[-1]) - 1]
            if "/reviews" in path:
                return 200, {}, []
            if path.startswith("actions/runs?"):
                return 200, {}, {"total_count": 1, "workflow_runs": [{"id": 5, "check_suite_id": 6, "run_attempt": 2, "name": "CI", "event": "pull_request"}]}
            if path.startswith("actions/runs/5/jobs"):
                return 200, {}, {"total_count": 2, "jobs": [{"id": 70, "run_attempt": 1}, {"id": 71, "run_attempt": 2}]}
            if path.startswith("check-runs/72/annotations?"):
                return 200, {}, [{"message": "The job was not acquired by Runner of type hosted even after multiple attempts"}]
            if "/check-runs" in path:
                sha = path.split("/")[1]
                names = {72: "Analyze (swift)"}
                runs = [{"id": i, "name": names.get(i, stack.REQUIRED), "app": {"slug": "github-actions"}, "check_suite": {"id": 6}, "status": "completed", "conclusion": c, "head_sha": sha,
                         "started_at": f"2026-01-01T1{i - 70}:00:00Z", "details_url": "u"} for i, c in ((70, "failure"), (71, "success"), (72, "cancelled"))]
                return 200, {}, {"total_count": 3, "check_runs": runs}
            raise AssertionError(path)
        return get, pulls

    def test_the_report_from_a_real_clone_and_no_branch_moves(self):
        before = self.git(self.clone, "for-each-ref")
        get, _ = self.table()
        snapshot = stack.collect("o/r", stack.Clone(self.clone), [2], get=get)
        self.assertEqual(self.git(self.clone, "for-each-ref"), before)
        self.assertFalse(Path(self.clone, ".git/FETCH_HEAD").exists())
        self.assertEqual(snapshot["gaps"], [])
        rows = {r["pr"]: r for r in stack.analyse(snapshot)["prs"]}
        self.assertEqual(rows[2]["behind_child"], [{"pr": 1, "head": self.a2, "included_commit": self.a1, "missing_commits": 1}])
        self.assertEqual((rows[2]["checks"]["required"]["state"], rows[2]["checks"]["required"]["attempt"]), ("success", 2))
        self.assertEqual(rows[2]["checks"]["not_passed"], [{"name": "Analyze (swift)", "state": "cancelled", "why": "no runner took the job", "url": "u"}])
        self.assertEqual({p["number"]: p["files"] for p in snapshot["prs"]}, {1: ["a.txt", "x.txt"], 2: ["a.txt", "x.txt"]})
        both = stack.collect("o/r", stack.Clone(self.clone), [1, 2], get=self.table()[0])
        self.assertEqual(both["conflicts"], [{"a": 1, "b": 2, "paths": ["x.txt"]}])

    def test_a_head_that_moves_between_the_two_readings_is_marked(self):
        _, pulls = self.table()
        later = copy.deepcopy(pulls)
        later[0]["head"]["sha"] = "e" * 40
        snapshot = stack.collect("o/r", stack.Clone(self.clone), [], get=self.table(later)[0])
        self.assertEqual({p["number"]: p["moved"] for p in snapshot["prs"]}, {1: True, 2: False})

    def test_a_shallow_clone_is_an_open_end_and_not_a_first_commit(self):
        shallow = Path(self.dir.name, "shallow")
        subprocess.run(["git", "clone", "-q", "--depth", "1", "--branch", "join", self.origin.as_uri(), str(shallow)], check=True)
        self.assertEqual(stack.Clone(shallow).commits([self.join]), {})


if __name__ == "__main__":
    unittest.main()
