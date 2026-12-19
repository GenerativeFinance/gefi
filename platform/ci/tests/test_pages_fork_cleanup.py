"""#964: the fork preview mirror reconciliation.

GitHub restricts `pull_request_target` on public repositories by default, so the close-time cleanup ended in
`startup_failure` before any job. The workflow now runs trusted default-branch code on a schedule. The first part of
this file pins that security shape, with stdlib text checks as `workflow_bounds.py` does. The rest drives
`platform/infra/pages/reconcile_forks.py` against in-memory GitHub and Git fakes, one case per audited outcome.
"""
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github" / "workflows"
CLEANUP = WORKFLOWS / "pages-fork-cleanup.yml"
PUBLISH = WORKFLOWS / "pages-publish.yml"
PAGES = ROOT / "platform" / "infra" / "pages"
sys.path.insert(0, str(PAGES))
import reconcile_forks as rf  # noqa: E402
import verify_preview as vp  # noqa: E402


def block(text, key, indent):
    """The lines under `key:` at `indent` spaces, up to the next key at that indent or less."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line == " " * indent + key + ":")
    body = []
    for line in lines[start + 1:]:
        if line.strip() and len(line) - len(line.lstrip()) <= indent:
            break
        body.append(line)
    return body


def entries(lines):
    return sorted(line.strip() for line in lines if line.strip() and not line.strip().startswith("#"))


def job(text, name):
    return "\n".join(block("\n".join(block(text, "jobs", 0)), name, 2))


class WorkflowShapeTests(unittest.TestCase):
    def setUp(self):
        self.text = CLEANUP.read_text()

    def test_triggers_are_default_branch_only_events(self):
        self.assertEqual(entries(block(self.text, "on", 0)), ['- cron: "41 * * * *"', "schedule:", "workflow_dispatch:"])
        self.assertNotIn("pull_request_target", self.text.split("\non:")[1])
        self.assertNotRegex(self.text, r"(?m)^\s+pull_request(_target)?:")

    def test_dispatch_reports_only_and_only_from_the_default_branch(self):
        plan, cleanup = job(self.text, "plan"), job(self.text, "cleanup")
        self.assertIn("if: github.event_name == 'schedule' || github.ref == format('refs/heads/{0}', "
                      "github.event.repository.default_branch)", plan)
        self.assertIn("&& github.event_name == 'schedule'", cleanup)

    def test_least_privilege_per_job(self):
        self.assertIn("\npermissions: {}\n", self.text)
        self.assertEqual(entries(block(job(self.text, "plan"), "permissions", 4)), ["contents: read", "pull-requests: read", "statuses: read"])
        self.assertEqual(entries(block(job(self.text, "cleanup"), "permissions", 4)), ["contents: write", "pull-requests: read", "statuses: read"])
        self.assertEqual(self.text.count("permissions:"), 3)

    def test_only_the_pinned_checkout_of_this_workflow_commit(self):
        # #970/#1159: the approved pin for its version and no credentials left behind, not a literal SHA, so a
        # reviewed bump of ci/action-pins.json does not fail this test.
        uses = re.findall(r"(?m)^\s*- uses: (\S+)@", self.text)
        self.assertEqual(uses, ["actions/checkout"] * 2)
        import action_pins
        self.assertEqual(action_pins.trusted_checkout(self.text, action_pins.load_registry()), [])
        self.assertEqual(self.text.count("ref: ${{ github.workflow_sha }}"), 2)
        self.assertEqual(self.text.count("persist-credentials: false"), 2)
        for forbidden in ("head.sha", "head.ref", "github.event.pull_request", "DELETE"):
            self.assertNotIn(forbidden, self.text)

    def test_writes_share_the_publisher_group_and_fan_out_is_bounded(self):
        cleanup = job(self.text, "cleanup")
        self.assertIn("group: gefi-pages-fork-${{ matrix.item.pr }}", cleanup)
        self.assertIn("group: gefi-pages-fork-${{ matrix.pr }}", PUBLISH.read_text())
        self.assertEqual(self.text.count("cancel-in-progress: false"), 2)
        self.assertIn("max-parallel: 4", cleanup)
        self.assertNotIn("queue:", self.text)  # not a concurrency key actionlint accepts
        self.assertEqual(len(re.findall(r"(?m)^    timeout-minutes: \d+$", self.text)), 2)

    def test_helpers_see_a_changed_file(self):
        for old, new in (("contents: write", "contents: write\n      actions: write"),
                         ("  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request_target:\n    types: [closed]\n"),
                         ("ref: ${{ github.workflow_sha }}", "ref: ${{ github.head_ref }}"),
                         ("&& github.event_name == 'schedule'", "&& true")):
            with self.subTest(change=new):
                original, self.text = self.text, self.text.replace(old, new, 1)
                try:
                    with self.assertRaises(AssertionError):
                        self.test_triggers_are_default_branch_only_events()
                        self.test_dispatch_reports_only_and_only_from_the_default_branch()
                        self.test_least_privilege_per_job()
                        self.test_only_the_pinned_checkout_of_this_workflow_commit()
                finally:
                    self.text = original


def events(text):
    """The trigger names a workflow file declares under its top-level `on:` (block, list or single-event form)."""
    lines = [line.split(" #", 1)[0].rstrip() for line in text.splitlines() if not line.lstrip().startswith("#")]
    found = set()
    for index, line in enumerate(lines):
        match = re.fullmatch(r"""["']?on["']?:\s*(.*)""", line)
        if not match:
            continue
        inline = match.group(1).strip()
        if inline:
            found.update(word for word in re.split(r"[\s\[\],]+", inline) if word)
            continue
        for body in lines[index + 1:]:
            if body.strip() and not body.startswith(" "):
                break
            key = re.fullmatch(r"  (?:- )?([A-Za-z_]+):?.*", body)
            if key:
                found.add(key.group(1))
    return found


class PrivilegedTriggerTests(unittest.TestCase):
    """#964: every one of 677 close-time runs of the old cleanup ended in `startup_failure`, because GitHub restricts
    `pull_request_target` on public repositories by default. The cleanup now runs on a schedule; no workflow may
    bring the trigger back, here or in a new file, since it would fail the same way and would hand a PR event a
    write token."""

    def test_no_workflow_declares_pull_request_target(self):
        files = sorted(WORKFLOWS.glob("*.y*ml"))
        self.assertIn(CLEANUP, files)
        for path in files:
            with self.subTest(workflow=path.name):
                self.assertNotIn("pull_request_target", events(path.read_text()))

    def test_every_trigger_form_is_read(self):
        for text in ("on:\n  pull_request_target:\n    types: [closed]\n", "on: [push, pull_request_target]\n",
                     "on: pull_request_target\n", '"on":\n  pull_request_target:\n',
                     "on:\n  schedule:\n    - cron: '1 * * * *'\n  pull_request_target: # closed only\n"):
            with self.subTest(text=text):
                self.assertIn("pull_request_target", events(text))
        self.assertEqual(events(CLEANUP.read_text()), {"schedule", "workflow_dispatch"})
        self.assertEqual(events("on:\n  push:\n# pull_request_target:\njobs:\n  x:\n    if: github.event_name != 'pull_request_target'\n"),
                         {"push"})


# ---- behaviour: an in-memory GitHub ----

REPO, REPO_ID, FORK_ID = "GenerativeFinance/gefi", 1037969916, 42
NOW = datetime(2026, 12, 10, 12, tzinfo=timezone.utc)
SOURCE = "a" * 40


def mirror_sha(pr):
    return f"{pr:040x}"


def commit(pr, trailers_pr=None, parents=(), author=rf.BOT):
    message = f"Build GeFi fork preview for {SOURCE}\n\n" + vp.trailer_block(trailers_pr or pr, SOURCE, "47320516574", "1")
    person = {"name": author[0], "email": author[1]}
    return {"message": message, "parents": list(parents), "author": person, "committer": person}


def pull(pr, state="closed", head=FORK_ID, base=REPO_ID, closed=NOW - timedelta(hours=3), merged=False):
    return {"number": pr, "state": state, "closed_at": closed.isoformat().replace("+00:00", "Z") if closed else None,
            "merged_at": "2026-12-10T08:00:00Z" if merged else None,
            "head": {"repo": None if head is None else {"id": head}}, "base": {"repo": {"id": base}}}


class FakeGitHub:
    """Serves commits, pulls and statuses; a value that is an ApiError is raised, as `gh` would fail."""

    def __init__(self, pulls=(), commits=None, statuses=None, failures=None):
        self.pulls = {p["number"]: p for p in pulls}
        self.commits = commits or {}
        self.statuses = statuses or {}
        self.failures = failures or {}
        self.calls = []

    def __call__(self, path):
        self.calls.append(path)
        for fragment, error in self.failures.items():
            if fragment in path:
                raise error
        if "/git/commits/" in path:
            sha = path.rsplit("/", 1)[1]
            if sha not in self.commits:
                raise rf.ApiError(path, 404)
            return self.commits[sha]
        if "/pulls/" in path:
            number = int(path.rsplit("/", 1)[1])
            if number not in self.pulls:
                raise rf.ApiError(path, 404)
            return self.pulls[number]
        if "/statuses" in path:
            return self.statuses.get(path.split("/commits/")[1].split("/")[0], [])
        raise AssertionError(path)


def world(*prs, **pull_options):
    refs = [(f"{rf.PREFIX}{pr}", mirror_sha(pr)) for pr in prs]
    api = FakeGitHub([pull(pr, **pull_options) for pr in prs], {mirror_sha(pr): commit(pr) for pr in prs})
    return refs, api


def outcomes(report):
    return [(item["ref"].removeprefix("refs/heads/") if item["ref"] else None, item["outcome"]) for item in report]


class PlanTests(unittest.TestCase):
    def plan(self, refs, api, **kwargs):
        return rf.plan(REPO, REPO_ID, NOW, api, refs, **kwargs)

    def test_closed_and_merged_fork_with_exact_ref_are_candidates(self):
        refs, api = world(12, 13)
        api.pulls[13] = pull(13, merged=True)
        report = self.plan(refs, api)
        self.assertEqual(outcomes(report), [("pages-fork-pr-12", "delete"), ("pages-fork-pr-13", "delete")])
        self.assertIn("merged fork PR", report[1]["detail"])

    def test_closed_fork_whose_head_repository_was_deleted_needs_mirror_provenance(self):
        refs, api = world(12, head=None)
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "delete")])
        api.commits[mirror_sha(12)] = commit(12, trailers_pr=99)
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "unverified_provenance")])

    def test_open_and_same_repository_prs_are_kept(self):
        refs, api = world(12, 13)
        api.pulls[12] = pull(12, state="open", closed=None)
        api.pulls[13] = pull(13, head=REPO_ID)
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "open"), ("pages-fork-pr-13", "same_repo")])

    def test_invalid_names_and_prefix_collisions_are_reported_without_any_lookup(self):
        names = ["pages-fork-pr-012", "pages-fork-pr-0", "pages-fork-pr-12x", "pages-fork-pr-1234567890", "pages-fork-pr-"]
        api = FakeGitHub()
        report = self.plan([(f"refs/heads/{n}", mirror_sha(1)) for n in names] + [("refs/heads/pages-fork-pr-7", "zz")], api)
        self.assertEqual({o for _n, o in outcomes(report)}, {"invalid_name"})
        self.assertEqual(api.calls, [])

    def test_unknown_provenance_is_never_a_candidate(self):
        for name, value in (("no trailers", {"message": "manual", "parents": [], "author": {}, "committer": {}}),
                            ("other PR", commit(12, trailers_pr=13)), ("has a parent", commit(12, parents=[{"sha": "b" * 40}])),
                            ("another author", commit(12, author=("someone", "someone@example.com"))), ("missing commit", None)):
            with self.subTest(name):
                refs, api = world(12)
                if value is None:
                    del api.commits[mirror_sha(12)]
                    self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "lookup_error")])
                else:
                    api.commits[mirror_sha(12)] = value
                    self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "unverified_provenance")])

    def test_missing_or_inaccessible_pr_metadata_is_never_closed(self):
        for error, expected in ((rf.ApiError("p", 404), "pr_not_found"), (rf.ApiError("p", 403, "Resource not accessible"), "lookup_error"),
                                (rf.ApiError("p", 403, "API rate limit exceeded"), "lookup_error"), (rf.ApiError("p", 429), "lookup_error"),
                                (rf.ApiError("p", 503), "lookup_error"), (rf.ApiError("p", None), "lookup_error")):
            with self.subTest(status=error.status, kind=error.kind):
                refs, api = world(12)
                api.failures["/pulls/"] = error
                report = self.plan(refs, api)
                self.assertEqual(outcomes(report), [("pages-fork-pr-12", expected)])
                if expected == "lookup_error":
                    self.assertTrue(report[0]["detail"].startswith(error.kind))

    def test_pr_of_another_repository_or_number_is_unrelated(self):
        refs, api = world(12)
        api.pulls[12] = pull(12, base=7)
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "unrelated")])
        api.pulls[12] = {**pull(12), "number": 13}
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "unrelated")])

    def test_grace_and_pending_status_leave_the_mirror_for_the_verification_sweep(self):
        refs, api = world(12, closed=NOW - timedelta(minutes=30))
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "grace")])
        api.pulls[12] = pull(12)
        api.statuses[SOURCE] = [{"context": vp.CONTEXT, "state": "pending"}, {"context": vp.CONTEXT, "state": "success"}]
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "status_pending")])
        api.pulls[12] = pull(12, closed=NOW - timedelta(days=3))
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "delete")])
        api.pulls[12] = pull(12)
        api.statuses[SOURCE] = [{"context": vp.CONTEXT, "state": "error"}]
        self.assertEqual(outcomes(self.plan(refs, api)), [("pages-fork-pr-12", "delete")])

    def test_pending_status_behind_100_newer_statuses_still_keeps_the_mirror(self):
        """The 13 Dec CI research found the same one-page read in the verification sweep; an unread list is an error."""
        refs, api = world(12)
        history = [{"context": f"other/{i}", "state": "success"} for i in range(100)] + [{"context": vp.CONTEXT, "state": "pending"}]

        def paged(path):
            found = api(path)
            if "/statuses" not in path:
                return found
            page = int((re.search(r"&page=(\d+)", path) or [0, 1])[1])
            return found[(page - 1) * 100:page * 100]

        api.statuses[SOURCE] = history
        self.assertEqual(outcomes(self.plan(refs, paged)), [("pages-fork-pr-12", "status_pending")])
        api.statuses[SOURCE] = history[:100] * vp.STATUS_PAGES
        report = self.plan(refs, paged)
        self.assertEqual(outcomes(report), [("pages-fork-pr-12", "lookup_error")])
        self.assertTrue(report[0]["detail"].startswith("unread: "), report[0]["detail"])

    def test_duplicates_collapse_and_conflicting_listings_are_ambiguous(self):
        refs, api = world(12, 13)
        report = self.plan(refs + [refs[0], (refs[1][0], "c" * 40)], api)
        self.assertEqual(outcomes(report), [("pages-fork-pr-12", "delete"), ("pages-fork-pr-13", "ambiguous")])

    def test_no_reserved_refs(self):
        self.assertEqual(self.plan([], FakeGitHub()), [])

    def test_deletions_per_run_are_capped_and_the_rest_deferred(self):
        refs, api = world(*range(1, 6))
        self.assertEqual([o for _n, o in outcomes(self.plan(refs, api, cap=2))], ["delete", "delete", "deferred", "deferred", "deferred"])


class FakeGit:
    """A remote with one ref table. `push_delete` honours the lease the way `--force-with-lease` does."""

    def __init__(self, refs, reject=None, before_push=None):
        self.refs, self.reject, self.before_push, self.pushes = dict(refs), reject, before_push, []

    def list(self):
        return list(self.refs.items())

    def push_delete(self, ref, sha):
        self.pushes.append((ref, sha))
        if self.before_push:
            self.before_push(self)
        if self.reject:
            return False, self.reject
        if self.refs.get(ref) != sha:
            return False, f"! [rejected] (stale info) {ref}"
        del self.refs[ref]
        return True, ""


class DeleteTests(unittest.TestCase):
    def delete(self, pr, sha, api, git):
        return rf.delete_one(REPO, REPO_ID, pr, sha, NOW, api, git.list, git.push_delete)

    def test_closed_fork_with_exact_ref_is_deleted_at_its_sha_only(self):
        refs, api = world(12, 123)
        git = FakeGit(refs)
        self.assertEqual(self.delete(12, mirror_sha(12), api, git)["outcome"], "deleted")
        self.assertEqual(git.pushes, [(f"{rf.PREFIX}12", mirror_sha(12))])
        self.assertEqual(list(git.refs), [f"{rf.PREFIX}123"])

    def test_missing_ref_is_already_gone_and_makes_no_push(self):
        refs, api = world(12)
        git = FakeGit([])
        self.assertEqual(self.delete(12, mirror_sha(12), api, git)["outcome"], "already_gone")
        self.assertEqual(git.pushes, [])

    def test_publisher_moved_the_ref_after_planning(self):
        refs, api = world(12)
        git = FakeGit([(refs[0][0], "d" * 40)])
        self.assertEqual(self.delete(12, mirror_sha(12), api, git)["outcome"], "ref_changed")
        self.assertEqual(git.pushes, [])

    def test_publisher_moved_the_ref_between_recheck_and_push_the_lease_holds(self):
        refs, api = world(12)
        git = FakeGit(refs, before_push=lambda g: g.refs.update({refs[0][0]: "d" * 40}))
        result = self.delete(12, mirror_sha(12), api, git)
        self.assertEqual(result["outcome"], "ref_changed")
        self.assertEqual(git.refs, {refs[0][0]: "d" * 40})

    def test_reopened_pr_is_rechecked_and_kept(self):
        refs, api = world(12)
        api.pulls[12] = pull(12, state="open", closed=None)
        git = FakeGit(refs)
        self.assertEqual(self.delete(12, mirror_sha(12), api, git)["outcome"], "open")
        self.assertEqual(git.pushes, [])

    def test_ruleset_or_permission_rejection_is_an_error_and_keeps_the_ref(self):
        refs, api = world(12)
        git = FakeGit(refs, reject="remote: error: GH013: Repository rule violations found for refs/heads/pages-fork-pr-12.")
        result = self.delete(12, mirror_sha(12), api, git)
        self.assertEqual(result["outcome"], "delete_rejected")
        self.assertIn("GH013", result["detail"])
        self.assertEqual(git.refs, dict(refs))

    def test_api_failure_on_recheck_never_deletes(self):
        refs, api = world(12)
        api.failures["/pulls/"] = rf.ApiError("p", 502)
        git = FakeGit(refs)
        self.assertEqual(self.delete(12, mirror_sha(12), api, git)["outcome"], "lookup_error")
        self.assertEqual(git.pushes, [])

    def test_invalid_candidates_are_refused_before_any_call(self):
        api, git = FakeGitHub(), FakeGit([])
        for pr, sha in ((0, mirror_sha(1)), (-1, mirror_sha(1)), ("12", mirror_sha(12)), (12, "x")):
            with self.subTest(pr=pr, sha=sha):
                self.assertEqual(self.delete(pr, sha, api, git)["outcome"], "invalid_name")
        self.assertEqual((api.calls, git.pushes), ([], []))


class RealGitTests(unittest.TestCase):
    """The real `ls-remote` and lease-guarded `push` against a local bare repository standing in for GitHub."""

    def test_lease_protects_a_moved_ref_and_deletes_only_the_exact_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            git = ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main"]
            subprocess.run([*git, "init", "-q", "--bare", str(tmp / "remote.git")], check=True)
            subprocess.run([*git, "init", "-q", str(tmp / "work")], check=True)
            shas = []
            for n in (1, 2):
                subprocess.run([*git, "-C", str(tmp / "work"), "commit", "-q", "--allow-empty", "-m", str(n)], check=True)
                shas.append(subprocess.run(["git", "-C", str(tmp / "work"), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip())
            url = (tmp / "remote.git").as_uri()
            for ref in ("pages-fork-pr-12", "pages-fork-pr-123", "pages-fork-pr-12x"):
                subprocess.run(["git", "-C", str(tmp / "work"), "push", "-q", url, f"{shas[1]}:refs/heads/{ref}"], check=True)
            listed = rf.ls_remote("unused", url=url)
            self.assertEqual(sorted(listed), sorted((f"refs/heads/{r}", shas[1]) for r in ("pages-fork-pr-12", "pages-fork-pr-123", "pages-fork-pr-12x")))
            ok, message = rf.push_delete("unused", f"{rf.PREFIX}12", shas[0], url=url, cwd=tmp / "work")
            self.assertFalse(ok)
            self.assertIn("stale info", message)
            self.assertIn((f"{rf.PREFIX}12", shas[1]), rf.ls_remote("unused", url=url))
            ok, _message = rf.push_delete("unused", f"{rf.PREFIX}12", shas[1], url=url, cwd=tmp / "work")
            self.assertTrue(ok)
            self.assertEqual(sorted(r for r, _s in rf.ls_remote("unused", url=url)), [f"{rf.PREFIX}123", f"{rf.PREFIX}12x"])


FAKE_GH = r"""
import json, os, sys
calls = os.environ["GH_LOG"]
with open(calls, "a") as log:
    log.write(json.dumps(sys.argv[1:]) + "\n")
n = sum(1 for _ in open(calls))
status, body = json.loads(os.environ["GH_RESPONSES"])[min(n, len(json.loads(os.environ["GH_RESPONSES"]))) - 1]
sys.stdout.write(f"HTTP/2.0 {status} X\r\nContent-Type: application/json\r\n\r\n{body}")
sys.exit(0 if status < 300 else 1)
"""


class GhAdapterTests(unittest.TestCase):
    """The real `gh` wrapper against a stand-in binary: status parsing, classification and bounded retries."""

    def call(self, responses):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "gh").write_text(f"#!{sys.executable}\n" + FAKE_GH)
            (tmp / "gh").chmod(0o755)
            env = {"PATH": f"{tmp}:{os.environ['PATH']}", "GH_LOG": str(tmp / "log"), "GH_RESPONSES": json.dumps(responses)}
            sleeps, old = [], dict(os.environ)
            os.environ.update(env)
            try:
                try:
                    return rf.gh("repos/x/pulls/1", sleep=sleeps.append), sleeps, len((tmp / "log").read_text().splitlines())
                except rf.ApiError as error:
                    return error, sleeps, len((tmp / "log").read_text().splitlines())
            finally:
                os.environ.clear()
                os.environ.update(old)

    def test_success_parses_the_body(self):
        self.assertEqual(self.call([[200, '{"state": "closed"}']]), ({"state": "closed"}, [], 1))

    def test_server_errors_and_rate_limits_retry_with_backoff_then_succeed_or_fail(self):
        self.assertEqual(self.call([[503, "{}"], [200, '{"ok": 1}']]), ({"ok": 1}, [2], 2))
        error, sleeps, calls = self.call([[429, "{}"]] * 3)
        self.assertEqual((error.kind, sleeps, calls), ("rate_limited", [2, 4], 3))
        error, _s, calls = self.call([[403, '{"message": "API rate limit exceeded"}']] * 3)
        self.assertEqual((error.kind, calls), ("rate_limited", 3))

    def test_not_found_and_permission_errors_are_not_retried(self):
        for status, body, kind in ((404, '{"message": "Not Found"}', "not_found"), (403, '{"message": "Resource not accessible by integration"}', "permission")):
            with self.subTest(kind=kind):
                error, sleeps, calls = self.call([[status, body]])
                self.assertEqual((error.kind, sleeps, calls), (kind, [], 1))


class CommandTests(unittest.TestCase):
    def test_plan_writes_candidates_error_count_and_a_summary(self):
        refs, api = world(12, 13)
        api.pulls[13] = pull(13, state="open", closed=None)
        with tempfile.TemporaryDirectory() as tmp:
            out, summary = Path(tmp, "out"), Path(tmp, "summary")
            env = {"GITHUB_REPOSITORY": REPO, "GITHUB_REPOSITORY_ID": str(REPO_ID), "GITHUB_OUTPUT": str(out), "GITHUB_STEP_SUMMARY": str(summary)}
            saved = (rf.gh, rf.ls_remote, rf.datetime, dict(os.environ))
            os.environ.update(env)
            rf.gh = lambda path: {"id": REPO_ID, "full_name": REPO} if path == f"repos/{REPO}" else api(path)
            rf.ls_remote = lambda repo: refs

            class Clock(datetime):
                @classmethod
                def now(cls, tz=None):
                    return NOW
            rf.datetime = Clock
            try:
                with redirect_stdout(io.StringIO()):
                    self.assertEqual(rf.main(["x", "plan"]), 0)
                written = out.read_text()
                self.assertIn('candidates=[{"pr": 12, "sha": "' + mirror_sha(12) + '"}]', written)
                self.assertIn("errors=0", written)
                self.assertIn("2 reserved ref(s): delete 1, open 1", summary.read_text())
                os.environ["GITHUB_REPOSITORY_ID"] = "1"
                with self.assertRaises(SystemExit):
                    rf.main(["x", "plan"])
            finally:
                rf.gh, rf.ls_remote, rf.datetime = saved[:3]
                os.environ.clear()
                os.environ.update(saved[3])

    def test_script_runs_standalone(self):
        done = subprocess.run([sys.executable, str(PAGES / "reconcile_forks.py")], capture_output=True, text=True)
        self.assertEqual(done.returncode, 2)


if __name__ == "__main__":
    unittest.main()
