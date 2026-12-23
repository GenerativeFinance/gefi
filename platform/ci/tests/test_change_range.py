"""The changed-path range of a run: a push's whole before..after, a pull request's tested merge against its base,
and full validation whenever no range can be proved.

Every case builds a throwaway git repository and runs the repository's own selectors over it: the container
context map (`containers`, #963) and the lane applicability rule (`lane_gate`, #966). The event is always given
explicitly, so the runner's own event (a pull request or a push, in CI) decides nothing here.
"""
import io
import json
import os
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import aggregate
import change_range
import containers
import lane_gate
import merge_applicability

ZERO = "0" * 40
ALL_IMAGES = ["api", "quant", "verifier", "web"]
SEED = {"README.md": "a\n", "platform/apps/web/package.json": "{}\n", "platform/apps/web/legacy.ts": "x\n",
        "platform/apps/api/src/serve.ts": "x\n", "platform/docs/x.md": "x\n"}
# What a change to the web manifest reaches (the lanes are proposals until the merge contract gates them).
WEB_MANIFEST_LANES = {"audit-platform", "platform-dependency", "service-contracts"}
CONTRACT = json.loads(merge_applicability.CONTRACT.read_text())


def git(root, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false",
                           *args], cwd=root, check=True, capture_output=True, text=True).stdout.strip()


def commit(root, message, write=None, remove=(), move=()):
    for name, text in (write or {}).items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)
    for name in remove:
        (root / name).unlink()
    for source, target in move:
        (root / target).parent.mkdir(parents=True, exist_ok=True)
        (root / source).rename(root / target)
    git(root, "add", "-A")
    git(root, "commit", "-qm", message)
    return git(root, "rev-parse", "HEAD")


class RepositoryCase(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.top = Path(directory.name)
        self.root = self.top / "origin"
        self.root.mkdir()
        git(self.root, "init", "-q", "-b", "main")
        self.base = commit(self.root, "base", SEED)

    def images(self, tested, root=None):
        return sorted(containers.affected(containers.changed_paths(tested.base, tested.head, root or self.root),
                                          containers.context_map()))

    def push(self, before, root=None, fetch=True):
        root = root or self.root
        return change_range.resolve("push", {"before": before, "after": git(root, "rev-parse", "HEAD")}, root, fetch)

    def manifest_then_readme(self):
        commit(self.root, "web manifest", {"platform/apps/web/package.json": '{"x": 1}\n'})
        return commit(self.root, "readme", {"README.md": "b\n"})


class PushRangeTests(RepositoryCase):
    def test_a_push_of_several_commits_selects_what_an_earlier_commit_changed(self):
        after = self.manifest_then_readme()
        tested = self.push(self.base)
        self.assertEqual(tested, (self.base, after, "push before..after"))
        paths = containers.changed_paths(tested.base, tested.head, self.root)
        self.assertEqual(paths, ["README.md", "platform/apps/web/package.json"])
        self.assertEqual(self.images(tested), ["web"])
        self.assertEqual({lane for lane, item in merge_applicability.proposed(paths, contract=CONTRACT).items()
                          if item["applies"]}, WEB_MANIFEST_LANES)
        # The last commit alone, which is what HEAD^1..HEAD reads, reaches no image and no lane.
        last = containers.changed_paths("HEAD^1", "HEAD", self.root)
        self.assertEqual((last, containers.affected(last, containers.context_map())), (["README.md"], {}))

    def test_a_rename_or_deletion_in_an_earlier_commit_counts_at_both_ends(self):
        for change, expected in (({"move": [("platform/apps/web/legacy.ts", "platform/docs/legacy.ts")]},
                                  ["README.md", "platform/apps/web/legacy.ts", "platform/docs/legacy.ts"]),
                                 ({"move": [("platform/docs/x.md", "platform/apps/web/x.md")]},
                                  ["README.md", "platform/apps/web/x.md", "platform/docs/x.md"]),
                                 ({"remove": ["platform/apps/web/legacy.ts"]}, ["README.md", "platform/apps/web/legacy.ts"])):
            with self.subTest(change=change):
                self.setUp()  # a fresh repository for each case
                commit(self.root, "earlier", **change)
                commit(self.root, "readme", {"README.md": "b\n"})
                tested = self.push(self.base)
                self.assertEqual(containers.changed_paths(tested.base, tested.head, self.root), expected)
                self.assertEqual(self.images(tested), ["web"])

    def test_a_pushed_merge_is_read_against_the_previous_tip_not_its_first_parent(self):
        git(self.root, "checkout", "-q", "-b", "feature")
        commit(self.root, "feature web", {"platform/apps/web/package.json": '{"x": 1}\n'})
        git(self.root, "checkout", "-q", "main")
        before = commit(self.root, "main api", {"platform/apps/api/src/serve.ts": "y\n"})
        # `main` is merged into the feature branch and the result is pushed to main: the first parent is the feature.
        git(self.root, "checkout", "-q", "feature")
        git(self.root, "merge", "-q", "--no-ff", "-m", "merge main", "main")
        self.assertEqual(self.images(change_range.Range("HEAD^1", "HEAD", "first parent")), ["api"])
        self.assertEqual(self.images(self.push(before)), ["web"])

    def test_a_change_an_earlier_commit_made_and_a_later_one_undid_is_not_a_change(self):
        commit(self.root, "web manifest", {"platform/apps/web/package.json": '{"x": 1}\n'})
        commit(self.root, "undo and readme", {"platform/apps/web/package.json": SEED["platform/apps/web/package.json"], "README.md": "b\n"})
        self.assertEqual(self.images(self.push(self.base)), [])

    def test_a_shallow_checkout_fetches_the_push_base_and_keeps_its_own_history(self):
        before = commit(self.root, "docs", {"platform/docs/x.md": "y\n"})
        self.manifest_then_readme()
        work = self.top / "work"
        git(self.top, "clone", "-q", "--depth", "2", self.root.as_uri(), str(work))  # actions/checkout fetch-depth: 2
        absent = lambda name: subprocess.run(["git", "cat-file", "-e", name], cwd=work, capture_output=True).returncode != 0
        self.assertTrue(absent(before))
        with self.assertRaisesRegex(change_range.Unknown, "is not in the checkout$"):
            self.push(before, root=work, fetch=False)
        first_parent = git(work, "rev-parse", "HEAD^1")
        tested = self.push(before, root=work)
        self.assertEqual(tested.base, before)
        self.assertEqual(self.images(tested, work), ["web"])
        self.assertEqual((git(work, "rev-parse", "HEAD^1"), git(work, "status", "--porcelain")), (first_parent, ""))
        self.assertTrue(absent(self.base), "only the base's tree is fetched, not the history behind it")
        with self.assertRaisesRegex(change_range.Unknown, "could not be fetched"):
            self.push("1" * 40, root=work)

    def test_a_push_without_a_provable_base_has_no_range(self):
        after = self.manifest_then_readme()
        for payload, message in (({"before": ZERO, "after": after, "created": True}, "created the ref"),
                                 ({"before": self.base, "after": after, "forced": True}, "forced push"),
                                 ({"before": self.base, "after": self.base}, "is not the checked-out commit"),
                                 ({"before": self.base, "after": ZERO, "deleted": True}, "is not the checked-out commit"),
                                 ({"after": after}, "no before and after"), ({}, "no before and after"),
                                 ({"before": "--upload-pack=x", "after": after}, "no before and after"),
                                 ({"before": self.base[:12], "after": after}, "no before and after"),
                                 ({"before": None, "after": after}, "no before and after")):
            with self.subTest(payload=payload), self.assertRaisesRegex(change_range.Unknown, message):
                change_range.resolve("push", payload, self.root)

    def test_malformed_metadata_and_ref_lifecycle_flags_have_no_range(self):
        after = self.manifest_then_readme()
        valid = {"before": self.base, "after": after}
        for payload in ([valid], True, {**valid, "created": True}, {**valid, "deleted": True},
                        {**valid, "forced": 0}, {**valid, "created": "false"}):
            with self.subTest(payload=payload), self.assertRaises(change_range.Unknown):
                change_range.resolve("push", payload, self.root)

    def test_the_event_and_its_payload_are_read_from_the_runner_environment(self):
        after = self.manifest_then_readme()
        event = self.top / "event.json"
        event.write_text(json.dumps({"before": self.base, "after": after, "forced": False}))
        with patch.dict(os.environ, {"GITHUB_EVENT_NAME": "push", "GITHUB_EVENT_PATH": str(event)}):
            self.assertEqual(change_range.resolve(root=self.root), (self.base, after, "push before..after"))
            for text in ("", "[]", "{not json"):
                event.write_text(text)
                with self.subTest(text=text), self.assertRaises(change_range.Unknown):
                    change_range.resolve(root=self.root)
            event.unlink()
            with self.assertRaises(change_range.Unknown):
                change_range.resolve(root=self.root)
        with patch.dict(os.environ, {"GITHUB_EVENT_NAME": "push"}):
            os.environ.pop("GITHUB_EVENT_PATH", None)
            with self.assertRaises(change_range.Unknown):
                change_range.resolve(root=self.root)

    def test_a_push_that_did_not_move_the_ref_proves_no_change_and_has_no_range(self):
        # before == after is an empty diff. Read as a range it would select no image and no lane ("not affected")
        # for a push event that, by its own payload, carries no change to compare: absent, not empty (#1214).
        after = self.manifest_then_readme()
        for payload in ({"before": after, "after": after}, {"before": after, "after": after, "forced": False}):
            with self.subTest(payload=payload), self.assertRaisesRegex(change_range.Unknown, "did not move the ref"):
                change_range.resolve("push", payload, self.root)


class PullRequestAndOtherEventTests(RepositoryCase):
    def merged(self):
        """A two-commit pull request, merged for testing onto a base that moved after it branched."""
        git(self.root, "checkout", "-q", "-b", "feature")
        commit(self.root, "web manifest", {"platform/apps/web/package.json": '{"x": 1}\n'})
        head = commit(self.root, "readme", {"README.md": "b\n"})
        git(self.root, "checkout", "-q", "main")
        base = commit(self.root, "main api", {"platform/apps/api/src/serve.ts": "y\n"})
        git(self.root, "checkout", "-q", "--detach", "main")
        git(self.root, "merge", "-q", "--no-ff", "-m", "test merge", "feature")
        return base, head, git(self.root, "rev-parse", "HEAD")

    def test_a_pull_request_is_its_tested_merge_against_the_base_it_was_merged_onto(self):
        base, _, merge = self.merged()
        tested = change_range.resolve("pull_request", root=self.root)
        self.assertEqual(tested, (base, merge, "pull_request merge against its base"))
        # Every commit of the pull request counts, and what only the base changed (the API) does not.
        self.assertEqual(containers.changed_paths(tested.base, tested.head, self.root), ["README.md", "platform/apps/web/package.json"])
        self.assertEqual(self.images(tested), ["web"])

    def test_a_pull_request_checkout_that_is_not_the_test_merge_has_no_range(self):
        _, head, _ = self.merged()
        git(self.root, "checkout", "-q", "--detach", head)
        with self.assertRaisesRegex(change_range.Unknown, r"not the two-parent test merge \(1 parent"):
            change_range.resolve("pull_request", root=self.root)
        git(self.root, "checkout", "-q", "--detach", "main")
        git(self.root, "merge", "-q", "--no-ff", "-m", "test merge", "feature")
        work = self.top / "work"
        git(self.top, "clone", "-q", "--depth", "1", self.root.as_uri(), str(work))
        git(work, "fetch", "-q", "--depth", "1", "origin", git(self.root, "rev-parse", "HEAD"))
        git(work, "checkout", "-q", "--detach", "FETCH_HEAD")
        with self.assertRaisesRegex(change_range.Unknown, r"\(0 parent"):
            change_range.resolve("pull_request", root=work)

    def test_a_pull_request_checkout_with_more_than_two_parents_has_no_range(self):
        # Only the two-parent test merge says which side is the base. An octopus checkout has no such reading; a
        # selector that accepted "at least two parents" would diff it against an arbitrary first parent.
        self.merged()
        git(self.root, "checkout", "-q", "-b", "other", self.base)
        commit(self.root, "other", {"platform/docs/x.md": "z\n"})
        git(self.root, "checkout", "-q", "--detach", "main")
        git(self.root, "merge", "-q", "--no-ff", "-m", "octopus", "feature", "other")
        self.assertEqual(len(git(self.root, "rev-list", "--parents", "-n", "1", "HEAD").split()), 4)
        with self.assertRaisesRegex(change_range.Unknown, r"not the two-parent test merge \(3 parent"):
            change_range.resolve("pull_request", root=self.root)

    def test_events_that_describe_no_change_have_no_range(self):
        self.manifest_then_readme()
        for event in ("workflow_dispatch", "schedule", "merge_group", "pull_request_target", "workflow_call", "Push"):
            with self.subTest(event=event), self.assertRaisesRegex(change_range.Unknown, "has no changed-path range"):
                change_range.resolve(event, {"before": self.base, "after": git(self.root, "rev-parse", "HEAD")}, self.root)

    def test_a_local_run_reads_the_first_parent_and_a_root_commit_has_no_range(self):
        after = self.manifest_then_readme()
        self.assertEqual(change_range.resolve("", root=self.root), (git(self.root, "rev-parse", "HEAD^1"), after, "local first parent"))
        git(self.root, "checkout", "-q", "--detach", self.base)
        with self.assertRaisesRegex(change_range.Unknown, "has no parent"):
            change_range.resolve("", root=self.root)
        with self.assertRaisesRegex(change_range.Unknown, "HEAD cannot be read"):
            change_range.resolve("", root=self.top)  # not a repository


class EventCase(RepositoryCase):
    def event(self, name, payload=None):
        path = self.top / "event.json"
        path.write_text(json.dumps(payload or {}))
        return patch.dict(os.environ, {"GITHUB_EVENT_NAME": name, "GITHUB_EVENT_PATH": str(path)})


class ContainerDecisionTests(EventCase):
    """`containers.assess()` as the lane calls it: no paths given, so the event decides the range."""

    def required(self, decided, smoke=None):
        checks = [{"name": "container-applicability", "status": "passed", "counts": None, **decided}] + ([smoke] if smoke else [])
        return aggregate.containers_decision({"checks": checks})

    def test_a_multi_commit_push_runs_the_smoke_for_the_image_its_first_commit_changed(self):
        after = self.manifest_then_readme()
        with self.event("push", {"before": self.base, "after": after}):
            decided = containers.assess(root=self.root)
        self.assertEqual((decided["affected"], decided["images"]), (True, {"web": ["platform/apps/web/package.json"]}))
        self.assertEqual(decided["range"], {"base": self.base, "head": after, "source": "push before..after"})
        self.assertEqual(decided["reason"], f"affected: 1 of 2 changed paths reach web (push before..after {self.base[:12]}..{after[:12]})")
        self.assertEqual(self.required(decided)[0], False, "Required still demands the smoke")

    def test_an_unaffected_push_keeps_its_explicit_reason_and_names_the_range_it_read(self):
        commit(self.root, "docs", {"platform/docs/x.md": "y\n"})
        after = commit(self.root, "readme", {"README.md": "b\n"})
        with self.event("push", {"before": self.base, "after": after}):
            decided = containers.assess(root=self.root)
        reason = f"not affected: 0 of 2 changed paths in any Docker context (push before..after {self.base[:12]}..{after[:12]})"
        self.assertEqual(decided, {"affected": False, "images": {}, "changed_paths": 2, "reason": reason,
                                   "range": {"base": self.base, "head": after, "source": "push before..after"}})
        self.assertEqual(self.required(decided), (True, reason))

    def test_the_lane_report_of_a_ranged_decision_passes_required_with_that_reason(self):
        import test_containers  # its harness runs run.containers() and then aggregate.main(), as the two jobs do
        after = commit(self.root, "readme", {"README.md": "b\n"})
        with self.event("push", {"before": self.base, "after": after}):
            decided = containers.assess(root=self.root)
        harness = test_containers.RequiredEntryPointTests()
        lane_code, code, required, check = harness.required(decided, smoke=test_containers.SMOKE_FAIL)  # no smoke may run
        self.assertEqual((lane_code, code, required["status"], check["status"]), (0, 0, "passed", "passed"))
        self.assertEqual(check["reason"], f"not affected: 0 of 1 changed paths in any Docker context (push before..after {self.base[:12]}..{after[:12]})")

    def test_a_range_that_cannot_be_proved_runs_the_full_smoke(self):
        after = commit(self.root, "readme", {"README.md": "b\n"})  # a change that reaches no image
        smoke = {"name": "container-smoke", "status": "passed", "exit_code": 0, "counts": None, "reason": "docker-smoke.py exited 0"}
        for name, payload, why in (("push", {"before": ZERO, "after": after, "created": True}, "push created the ref"),
                                   ("push", {"before": self.base, "after": after, "forced": True}, "forced push"),
                                   ("push", {"before": "2" * 40, "after": after}, "could not be fetched"),
                                   ("push", {}, "no before and after commits"),
                                   ("pull_request", {}, "not the two-parent test merge"),
                                   ("merge_group", {}, "merge_group event has no changed-path range")):
            with self.subTest(event=name, payload=payload), self.event(name, payload):
                decided = containers.assess(root=self.root)
                self.assertEqual((decided["affected"], sorted(decided["images"]), decided["changed_paths"]), (True, ALL_IMAGES, None))
                self.assertIn(why, decided["reason"])
                self.assertTrue(decided["reason"].startswith("affected: changed paths could not be computed ("))
                self.assertTrue(decided["reason"].endswith("; running the full smoke"))
                self.assertEqual(self.required(decided)[0], False)
                self.assertEqual(self.required(decided, smoke)[0], True)

    def test_a_change_to_the_range_reader_reaches_every_image(self):
        self.assertEqual(sorted(containers.affected(["platform/ci/change_range.py"], containers.context_map())), ALL_IMAGES)


class LaneChangesTests(EventCase):
    """`lane_gate.py changes` as the `changes` job runs it, over the throwaway repository."""

    def changes(self, *arguments):
        out, outputs = self.top / "changes.json", self.top / "outputs"
        outputs.unlink(missing_ok=True)
        with patch.object(containers, "REPOSITORY", self.root), redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = lane_gate.main(["changes", "--out", str(out), "--revision", "c" * 40, "--github-output", str(outputs), *arguments])
        return code, json.loads(out.read_text()), dict(line.split("=") for line in outputs.read_text().splitlines()) if outputs.exists() else {}

    def problem(self, written):
        return lane_gate._changes_problem(written, "c" * 40, CONTRACT, merge_applicability.LANES)

    def test_a_multi_commit_push_applies_the_lanes_its_first_commit_reaches(self):
        after = self.manifest_then_readme()
        with self.event("push", {"before": self.base, "after": after}):
            code, written, outputs = self.changes()
        self.assertEqual((code, written["paths"]), (0, ["README.md", "platform/apps/web/package.json"]))
        self.assertEqual({lane for lane, item in written["lanes"].items() if item["applies"]}, WEB_MANIFEST_LANES)
        self.assertEqual(written["range"], {"base": self.base, "head": after, "source": "push before..after"})
        self.assertNotIn("full", written)
        self.assertEqual({name for name, value in outputs.items() if value == "true"},
                         {"lane_dependency_audit", "lane_platform_dependency", "lane_service_contracts"})
        self.assertIsNone(self.problem(written))

    def test_no_provable_range_applies_every_lane_and_says_why(self):
        after = self.manifest_then_readme()
        for name, payload, why in (("workflow_dispatch", {}, "workflow_dispatch event has no changed-path range"),
                                   ("push", {"before": ZERO, "after": after, "created": True}, "push created the ref; it has no before commit"),
                                   ("push", {"before": self.base, "after": after, "forced": True}, f"forced push replaced {self.base[:12]}")):
            with self.subTest(event=name, payload=payload), self.event(name, payload):
                code, written, outputs = self.changes()
                self.assertEqual((code, written["paths"], written["full"]), (0, [], why))
                self.assertEqual({item["applies"] for item in written["lanes"].values()}, {True})
                self.assertEqual({item["reason"] for item in written["lanes"].values()}, {f"applies: full validation ({why})"})
                self.assertEqual(set(outputs.values()), {"true"})
                self.assertEqual(set(outputs), set(lane_gate.CALLERS.values()))
                self.assertNotIn("range", written)
                self.assertIsNone(self.problem(written))

    def test_required_cannot_pass_a_gated_lane_as_not_applicable_when_the_range_is_unknown(self):
        full = lane_gate.changes_report([], "c" * 40, CONTRACT, full="workflow_dispatch event has no changed-path range")
        contract = json.loads(json.dumps(CONTRACT))
        contract["workflows"]["playground-ci.yml"]["jobs"]["ci"].update(decision="required_lane", gated_by_required=True)
        for result, status, reason in (("skipped", "failed", "job_skipped"), ("success", "failed", "report_missing")):
            with self.subTest(job=result):
                entry = next(check for check in lane_gate.assess(full, {"lane_playground": {"result": result}}, {}, "c" * 40, "1", contract)
                             if check["name"] == "lane:playground")
                self.assertEqual((entry["gated"], entry["status"], entry["reason"]), (True, status, reason))
        report = {"lane": "playground", "revision": "c" * 40, "run_attempt": "1",
                  "checks": [{"name": "playground-tests", "status": "passed", "exit_code": 0,
                              "counts": {"collected": 3, "passed": 3, "failed": 0, "skipped": 0}}]}
        entry = next(check for check in lane_gate.assess(full, {"lane_playground": {"result": "success"}}, {"playground": report},
                                                         "c" * 40, "1", contract) if check["name"] == "lane:playground")
        self.assertEqual((entry["status"], entry["reason"]),
                         ("passed", "applies: full validation (workflow_dispatch event has no changed-path range)"))

    def test_an_edited_full_report_cannot_drop_a_lane(self):
        full = lane_gate.changes_report([], "c" * 40, CONTRACT, full="workflow_dispatch event has no changed-path range")
        self.assertIsNone(self.problem(full))
        dropped = json.loads(json.dumps(full))
        dropped["lanes"]["playground"]["applies"] = False
        unmarked = {key: value for key, value in full.items() if key != "full"}
        for changes in (dropped, unmarked, {**full, "full": ""}, {**full, "full": "  "}, {**full, "full": True}, {**full, "full": ["x"]}):
            with self.subTest(full=changes.get("full"), dropped=changes is dropped):
                self.assertEqual(self.problem(changes), "changes_invalid")

    def test_an_explicit_range_overrides_the_event_and_needs_both_ends(self):
        after = self.manifest_then_readme()
        with self.event("workflow_dispatch"):
            code, written, _ = self.changes("--base", self.base, "--head", after)
            self.assertEqual((code, written["paths"], written["range"]["source"]),
                             (0, ["README.md", "platform/apps/web/package.json"], "explicit"))
            for arguments in (("--base", self.base), ("--head", after)):
                with self.subTest(arguments=arguments), self.assertRaises(SystemExit) as raised, redirect_stderr(io.StringIO()):
                    lane_gate.main(["changes", "--out", str(self.top / "x.json"), *arguments])
                self.assertEqual(raised.exception.code, 2)

    def test_a_diff_that_fails_on_a_known_range_is_still_an_error_not_an_empty_change(self):
        after = self.manifest_then_readme()
        with self.event("workflow_dispatch"):
            code, written, outputs = self.changes("--base", "3" * 40, "--head", after)
        self.assertEqual((code, outputs), (1, {}))
        self.assertIn("cannot diff", written["error"])
        self.assertEqual(self.problem(written), "changes_failed")


class WorkflowTests(unittest.TestCase):
    """The two jobs that select by changed paths leave the range to `change_range`."""

    TEXT = (Path(__file__).resolve().parents[3] / ".github/workflows/platform-ci.yml").read_text()

    def job(self, name):
        """The job's own text, up to whichever job follows it (other jobs may be added or moved around it)."""
        start = self.TEXT.index(f"\n  {name}:\n") + 1
        following = re.search(r"^  [A-Za-z0-9_-]+:\n", self.TEXT[start + 1:], re.M)
        return self.TEXT[start:start + 1 + following.start() if following else len(self.TEXT)]

    def test_selecting_jobs_see_the_merge_parents_and_leave_the_range_to_the_event(self):
        for name, command in (("changes", "run: python3 ci/lane_gate.py changes --out ci-results/changes.json\n"),
                              ("containers", "run: python ci/run.py containers\n")):
            with self.subTest(job=name):
                job = self.job(name)
                self.assertIn(f"  {name}:\n    name: Platform / ", job)
                self.assertEqual(len(re.findall(r"^  [A-Za-z0-9_-]+:\n", job, re.M)), 1, "one job, not its neighbours")
                self.assertIn("fetch-depth: 2", job)  # the test merge and both parents
                self.assertIn(command, job)  # no --base/--head: the event decides
                self.assertNotIn("github.event.before", job)


if __name__ == "__main__":
    unittest.main()
