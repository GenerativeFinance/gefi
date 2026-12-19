"""#964/#965: one fork preview through publish, verify-sweep and cleanup, offline.

No fork has run this pipeline on GitHub yet (every `pull_request` build was skipped for a same-repository head), so
these fixtures drive the default-branch scripts themselves: `select-target.py` against an in-memory GitHub,
`stage-fork.py` and the publisher's own push step (read from `pages-publish.yml`) against a local bare repository
standing in for github.com, and `reconcile_forks.py` against that same repository afterwards. The smoke probes of the
landing page and dashboard are exercised by `test_pages_smoke.py` (#1137); the check-run state machine by
`test_pages_verify.py`.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import textwrap
import unittest
from datetime import datetime, timedelta, timezone

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github" / "workflows"
PAGES = ROOT / "platform" / "infra" / "pages"
sys.path.insert(0, str(PAGES))
import reconcile_forks as rf  # noqa: E402
import verify_preview as vp  # noqa: E402

REPO, REPO_ID, FORK_ID = "owner/gefi", 1037969916, 555
NOW = datetime(2026, 12, 10, 12, tzinfo=timezone.utc)
SOURCE, MOVED = "a" * 40, "b" * 40
BUILD_WORKFLOW_ID = 4242


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), PAGES / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


select_target = load("select-target")
stage_fork = load("stage-fork")


def step_script(workflow, name):
    """The `run: |` body of the step called `name`, dedented as the runner sees it."""
    lines = (WORKFLOWS / workflow).read_text().splitlines()
    start = next(i for i, line in enumerate(lines) if line.strip() == f"- name: {name}")
    run = next(i for i in range(start, len(lines)) if lines[i].strip() == "run: |")
    indent = len(lines[run]) - len(lines[run].lstrip())
    body = []
    for line in lines[run + 1:]:
        if line.strip() and len(line) - len(line.lstrip()) <= indent:
            break
        body.append(line)
    return textwrap.dedent("\n".join(body)) + "\n"


# ---- select-target.py: which PRs the publisher may serve, before and after its queue ----

def build_event(head_sha=SOURCE, head_repo=FORK_ID, conclusion="success", event="pull_request",
                workflow_id=BUILD_WORKFLOW_ID, run_repo=REPO_ID):
    return {
        "repository": {"id": REPO_ID, "full_name": REPO},
        "workflow_run": {
            "event": event, "conclusion": conclusion, "workflow_id": workflow_id, "head_sha": head_sha,
            "head_branch": "feature", "repository": {"id": run_repo},
            "head_repository": None if head_repo is None else {"id": head_repo, "full_name": "contributor/gefi"},
        },
    }


def pull(number=7, state="open", sha=SOURCE, head_repo=FORK_ID, base=REPO_ID, ref="feature", closed_at=None,
         base_ref="main"):
    return {"number": number, "state": state, "closed_at": closed_at, "merged_at": None,
            "base": {"repo": {"id": base}, "ref": base_ref},
            "head": {"sha": sha, "ref": ref, "repo": None if head_repo is None else {"id": head_repo}}}


class FakeSelectGitHub:
    def __init__(self, pulls, workflow_id=BUILD_WORKFLOW_ID, error=None):
        self.pulls, self.workflow_id, self.error, self.calls = pulls, workflow_id, error, []

    def __call__(self, path):
        self.calls.append(path)
        if self.error:
            raise self.error
        if path.endswith("/actions/workflows/pages-build.yml"):
            return {"id": self.workflow_id}
        if "/pulls?" in path:
            # GitHub applies state=open and head=owner:branch server-side.
            assert "state=open" in path and "head=contributor%3Afeature" in path, path
            return [p for p in self.pulls if p["state"] == "open"]
        raise AssertionError(path)


class SelectTargetTests(unittest.TestCase):
    def targets(self, event, api):
        original = select_target.github
        select_target.github = api
        try:
            return select_target.targets(event)
        finally:
            select_target.github = original

    def test_open_fork_pr_at_the_built_head_is_selected(self):
        self.assertEqual(self.targets(build_event(), FakeSelectGitHub([pull()])), [7])

    def test_closed_pr_is_not_published_and_a_reopened_one_is_again(self):
        self.assertEqual(self.targets(build_event(), FakeSelectGitHub([pull(state="closed")])), [])
        # Reopening fires a new `pull_request` build; its publisher sees the PR open at that head.
        self.assertEqual(self.targets(build_event(), FakeSelectGitHub([pull(state="open")])), [7])

    def test_stale_head_is_not_published(self):
        # The fork pushed again after this build: the queued publisher's recheck finds a different head.
        self.assertEqual(self.targets(build_event(SOURCE), FakeSelectGitHub([pull(sha=MOVED)])), [])

    def test_untrusted_or_foreign_builds_select_nothing_before_listing_pulls(self):
        cases = [build_event(conclusion="failure"), build_event(event="push"), build_event(run_repo=999),
                 build_event(head_repo=REPO_ID), build_event(head_repo=None), build_event(head_sha="A" * 40)]
        for event in cases:
            api = FakeSelectGitHub([pull()])
            self.assertEqual(self.targets(event, api), [])
            self.assertFalse(any("/pulls" in call for call in api.calls), event)

    def test_a_workflow_reusing_the_build_name_is_not_trusted(self):
        api = FakeSelectGitHub([pull()])
        self.assertEqual(self.targets(build_event(workflow_id=BUILD_WORKFLOW_ID + 1), api), [])
        self.assertFalse(any("/pulls" in call for call in api.calls))

    def test_pr_of_another_base_head_repo_or_branch_is_ignored(self):
        for other in (pull(base=999), pull(head_repo=FORK_ID + 1), pull(ref="other"), pull(head_repo=None)):
            self.assertEqual(self.targets(build_event(), FakeSelectGitHub([other])), [], other)

    # Shared fork head (#965 remaining items). One build run of a fork branch, two open PRs from that branch.

    def test_shared_head_one_pr_still_selects_only_that_pr(self):
        self.assertEqual(self.targets(build_event(), FakeSelectGitHub([pull(7), pull(8, ref="other")])), [7])

    def test_shared_head_same_base_publishes_to_both(self):
        """Both PRs merge the same head into the same base, so either PR's build is a faithful preview of both."""
        api = FakeSelectGitHub([pull(7, base_ref="main"), pull(8, base_ref="main")])
        self.assertEqual(self.targets(build_event(), api), [7, 8])

    def test_shared_head_different_bases_current_behaviour_pending_owner_policy(self):
        """Pins today's answer, not a decision. The owner chooses among: fail closed (publish to none), keep publishing
        to all (documented), or bind the run to its PR from trusted data (needs fork probe (c)). Whichever is chosen
        replaces this assertion; until then a preview of PR 8 may be built against PR 7's base."""
        api = FakeSelectGitHub([pull(7, base_ref="main"), pull(8, base_ref="release")])
        self.assertEqual(self.targets(build_event(), api), [7, 8])
        bases = {p["number"]: p["base"]["ref"] for p in api.pulls}
        self.assertEqual(len(set(bases.values())), 2)  # the condition the owner's policy will key on

    def test_lookup_error_fails_the_job_instead_of_publishing(self):
        error = subprocess.CalledProcessError(1, ["gh", "api"], "HTTP 502")
        with self.assertRaises(subprocess.CalledProcessError):
            self.targets(build_event(), FakeSelectGitHub([pull()], error=error))


# ---- stage-fork.py and the publisher's push step against a local "github.com" ----

GH_STUB = """#!/bin/sh
# The two gh calls the push step makes: the credential helper and the old mirror commit's tree.
if [ "$1" = auth ]; then exit 0; fi
if [ -n "$RACE_SHA" ]; then git --git-dir="$BARE" update-ref "refs/heads/$MIRROR_BRANCH" "$RACE_SHA"; fi
sha="${2##*/}"
exec git --git-dir="$BARE" rev-parse "$sha^{tree}"
"""


class Remote:
    """A bare repository served in place of https://github.com/owner/gefi.git through `url.insteadOf`."""

    def __init__(self, root):
        self.root = Path(root)
        self.bare = self.root / "github.git"
        self.bin = self.root / "bin"
        self.bin.mkdir()
        (self.bin / "gh").write_text(GH_STUB)
        (self.bin / "gh").chmod(0o755)
        self.config = self.root / "wrangler.jsonc"
        self.config.write_text('{\n  // trusted\n  "compatibility_date": "2026-01-01", "compatibility_flags": ["nodejs_compat"]\n}\n')
        self.env = {**os.environ, "HOME": str(self.root), "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_COUNT": "1",
                    "GIT_CONFIG_KEY_0": f"url.{self.bare}.insteadOf",
                    "GIT_CONFIG_VALUE_0": f"https://github.com/{REPO}.git",
                    "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}", "BARE": str(self.bare)}
        self.git("init", "--quiet", "--bare", str(self.bare))
        self.runs = 0

    def git(self, *args, check=True):
        return subprocess.run(["git", *args], env=self.env, capture_output=True, text=True, check=check).stdout.strip()

    def refs(self):
        out = self.git("--git-dir", str(self.bare), "for-each-ref", "--format=%(refname) %(objectname)")
        return dict(line.split(" ") for line in out.splitlines())

    def stage(self, pr=7, run_id="100", attempt="1", sha=SOURCE, page="landing"):
        """A fresh RUNNER_TEMP holding a staged mirror, as the publish job's stage step leaves it."""
        self.runs += 1
        temp = self.root / f"runner-{self.runs}"
        artifact = temp / "gefi-pages-artifact"
        (artifact / "_worker.js").mkdir(parents=True)
        (artifact / "_worker.js" / "index.js").write_text("export default {}\n")
        (artifact / "_next" / "static").mkdir(parents=True)
        (artifact / "index.html").write_text(f"<title>{page}</title>\n")
        stage_fork.stage(temp / "gefi-preview-branch", artifact, self.config, run_id, attempt, sha, str(pr))
        return temp

    def publish(self, temp, pr=7, attempt="1", race_sha=""):
        """Run the push step verbatim from pages-publish.yml."""
        output, summary = temp / "output", temp / "summary"
        output.write_text("")
        summary.write_text("")
        env = {**self.env, "GITHUB_REPOSITORY": REPO, "RUNNER_TEMP": str(temp), "GITHUB_OUTPUT": str(output),
               "GITHUB_STEP_SUMMARY": str(summary), "GITHUB_RUN_ATTEMPT": attempt,
               "MIRROR_BRANCH": f"pages-fork-pr-{pr}", "GH_TOKEN": "unused", "RACE_SHA": race_sha}
        # The runner starts each step in the workflow_sha checkout, where the step finds platform/infra/pages.
        done = subprocess.run(["bash", "-e", "-c", step_script("pages-publish.yml", "Push the isolated preview branch")],
                              env=env, capture_output=True, text=True, cwd=ROOT)
        return done.returncode, output.read_text(), summary.read_text()

    def head(self, temp):
        return self.git("-C", str(temp / "gefi-preview-branch"), "rev-parse", "HEAD")

    def commit(self, sha):
        """The `repos/{repo}/git/commits/{sha}` fields reconcile_forks.py reads, from the bare repository."""
        fields = self.git("--git-dir", str(self.bare), "log", "-1", "--format=%an%x00%ae%x00%cn%x00%ce%x00%P%x00%B", sha)
        an, ae, cn, ce, parents, message = fields.split("\x00", 5)
        return {"sha": sha, "message": message, "parents": [{"sha": p} for p in parents.split()],
                "author": {"name": an, "email": ae}, "committer": {"name": cn, "email": ce}}


MIRROR = "refs/heads/pages-fork-pr-7"


class PublisherTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.remote = Remote(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_missing_ref_is_created_as_a_trusted_parentless_mirror(self):
        temp = self.remote.stage()
        code, output, _ = self.remote.publish(temp)
        self.assertEqual((code, output), (0, "current=true\n"))
        mirror = self.remote.refs()[MIRROR]
        self.assertEqual(mirror, self.remote.head(temp))
        commit = self.remote.commit(mirror)
        proven, trailers = rf.provenance(commit, 7)
        self.assertTrue(proven)
        self.assertEqual(trailers, vp.parse(commit["message"]))
        self.assertEqual((trailers["source_sha"], trailers["run_id"], trailers["run_attempt"]), (SOURCE, "100", "1"))
        self.assertEqual(self.remote.git("--git-dir", str(self.remote.bare), "ls-tree", "--name-only", mirror).split(),
                         ["site", "wrangler.jsonc"])

    def test_repeated_attempt_with_an_unchanged_tree_rechecks_without_pushing(self):
        first = self.remote.stage()
        self.remote.publish(first)
        before = self.remote.refs()[MIRROR]
        again = self.remote.stage()  # same run, attempt, source and artifact: the same tree
        tree = lambda rev, *where: self.remote.git(*where, "rev-parse", f"{rev}^{{tree}}")
        self.assertEqual(tree("HEAD", "-C", str(again / "gefi-preview-branch")), tree(before, "--git-dir", str(self.remote.bare)))
        for attempt in ("1", "2"):
            code, output, _ = self.remote.publish(again, attempt=attempt)
            self.assertEqual((code, output), (0, "current=true\nunchanged=true\n"))
            self.assertEqual(self.remote.refs()[MIRROR], before)

    def test_publisher_retry_never_replaces_a_different_tree(self):
        newer = self.remote.stage(run_id="200", sha=MOVED)
        self.remote.publish(newer)
        current = self.remote.refs()[MIRROR]
        older = self.remote.stage(run_id="100", sha=SOURCE)
        code, output, summary = self.remote.publish(older, attempt="2")
        self.assertEqual((code, output), (0, ""))  # no status is posted
        self.assertIn("leave the branch and commit status untouched", summary)
        self.assertEqual(self.remote.refs()[MIRROR], current)

    def test_new_head_first_attempt_replaces_the_mirror_under_a_lease(self):
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        newer = self.remote.stage(run_id="200", sha=MOVED)
        code, output, _ = self.remote.publish(newer)
        self.assertEqual((code, output), (0, "current=true\n"))
        self.assertEqual(self.remote.refs()[MIRROR], self.remote.head(newer))

    def test_head_replaced_on_the_mirror_is_settled_before_the_push_that_forgets_it(self):
        """A is pending when B's publisher arrives. Its settle step, then its push, then the hourly sweep."""
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        statuses = {SOURCE: [{"context": vp.CONTEXT, "state": "pending", "created_at": "2026-12-10T11:55:00Z"}]}
        posted = []

        def api(path):
            if "pulls?state=" in path:
                return [pull(sha=MOVED)] if "state=open" in path else []
            if path.endswith("/pulls/7"):
                return pull(sha=MOVED)
            if "matching-refs" in path or "/git/ref/" in path:
                refs = [{"ref": MIRROR, "object": {"sha": self.remote.refs()[MIRROR]}}]
                return refs if "matching-refs" in path else refs[0]
            if "/git/commits/" in path:
                return self.remote.commit(path.rsplit("/", 1)[1])
            if "/statuses" in path:
                return statuses.get(path.split("/commits/")[1].split("/")[0], [])
            raise AssertionError(path)

        def publish(repo, sha, state, description, target):
            posted.append((sha, state, description))
            statuses[sha] = [{"context": vp.CONTEXT, "state": state, "created_at": "2026-12-10T12:00:00Z"}] + statuses[sha]

        hours = timedelta(hours=vp.DEADLINE_HOURS)
        settled = vp.settle_replaced(REPO, REPO_ID, 7, MOVED, NOW, hours, api=api, publish=publish)
        self.assertEqual(settled, (7, SOURCE, "error", vp.SUPERSEDED))
        newer = self.remote.stage(run_id="200", sha=MOVED)
        self.assertEqual(self.remote.publish(newer)[:2], (0, "current=true\n"))
        statuses[MOVED] = [{"context": vp.CONTEXT, "state": "pending", "created_at": "2026-12-10T12:00:00Z"}]
        self.assertEqual(vp.sweep(REPO, REPO_ID, NOW, hours, api=api, publish=publish), ([], []))
        self.assertEqual(posted, [(SOURCE, "error", vp.SUPERSEDED)])
        # A second run for the same head, or a retry, finds the mirror already names its head and settles nothing.
        self.assertIsNone(vp.settle_replaced(REPO, REPO_ID, 7, MOVED, NOW, hours, api=api, publish=publish))

    def test_settle_step_runs_trusted_code_before_the_push_and_cannot_stop_it(self):
        text = (WORKFLOWS / "pages-publish.yml").read_text()
        names = re.findall(r"(?m)^      - name: (.+)$", text)
        at = names.index("Settle the earlier head the reserved branch still names")
        self.assertEqual(names[at - 1:at + 2], ["Recheck the open PR and its head after entering the queue",
                                                names[at], "Push the isolated preview branch"])
        step = text.split(f"- name: {names[at]}\n")[1].split("      - name: ")[0]
        self.assertIn("if: contains(fromJSON(steps.fresh.outputs.pulls), matrix.pr)\n", step)
        self.assertIn("continue-on-error: true\n", step)
        # gh has no request timeout of its own: a hung call must end with this step, not with the job's 15 minutes.
        self.assertRegex(step, r"\n        timeout-minutes: [1-5]\n")
        self.assertIn("PR: ${{ matrix.pr }}\n", step)
        self.assertIn("run: python3 platform/infra/pages/verify_preview.py settle\n", step)
        self.assertIn("      HEAD_SHA: ${{ github.event.workflow_run.head_sha }}\n", text)
        # Only this step may fail without failing the job: the failure reporter must still see every other step.
        self.assertEqual(text.count("continue-on-error"), 1)

    def test_settle_command_end_to_end_through_the_gh_cli(self):
        """`verify_preview.py settle` as the step runs it, with a `gh` that serves recorded API answers from files."""
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        mirror = self.remote.refs()[MIRROR]
        api, log = Path(self.tmp.name) / "api", Path(self.tmp.name) / "gh.log"
        api.mkdir()
        answers = {
            f"repos/{REPO}": {"id": REPO_ID},
            f"repos/{REPO}/git/ref/heads/pages-fork-pr-7": {"ref": MIRROR, "object": {"sha": mirror}},
            f"repos/{REPO}/git/commits/{mirror}": self.remote.commit(mirror),
            f"repos/{REPO}/commits/{SOURCE}/statuses?per_page=100": [
                {"context": vp.CONTEXT, "state": "pending", "created_at": "2026-12-10T11:55:00Z"}],
            f"repos/{REPO}/pulls/7": pull(sha=MOVED),
        }
        for path, answer in answers.items():
            (api / re.sub(r"[^A-Za-z0-9.-]", "_", path)).write_text(json.dumps(answer))
        (self.remote.bin / "gh").write_text(textwrap.dedent("""\
            #!/bin/sh
            # gh api --method <M> <path> [-f key=value ...]
            printf '%s\\n' "$*" >> "$GH_LOG"
            [ "$3" = GET ] || exit 0
            file="$GH_API/$(printf %s "$4" | sed 's/[^A-Za-z0-9.-]/_/g')"
            [ -f "$file" ] && exec cat "$file"
            echo 'gh: Not Found (HTTP 404)' >&2
            exit 1
            """))
        env = {**self.remote.env, "GH_API": str(api), "GH_LOG": str(log), "GITHUB_REPOSITORY": REPO, "PR": "7", "HEAD_SHA": MOVED}
        done = subprocess.run([sys.executable, str(PAGES / "verify_preview.py"), "settle"], env=env, capture_output=True, text=True)
        self.assertEqual((done.returncode, json.loads(done.stdout)), (0, {"settled": [7, SOURCE, "error", vp.SUPERSEDED]}), done.stderr)
        writes = [line for line in log.read_text().splitlines() if "--method POST" in line]
        self.assertEqual(writes, [f"api --method POST repos/{REPO}/statuses/{SOURCE} -f state=error -f context={vp.CONTEXT} "
                                  f"-f description={vp.SUPERSEDED}"])
        # No mirror yet (the 404 above is a definite answer, not retried): nothing to settle, and the step passes.
        log.write_text("")
        done = subprocess.run([sys.executable, str(PAGES / "verify_preview.py"), "settle"], env={**env, "PR": "8"},
                              capture_output=True, text=True)
        self.assertEqual((done.returncode, json.loads(done.stdout)), (0, {"settled": None}), done.stderr)
        self.assertEqual(log.read_text().splitlines(), [f"api --method GET repos/{REPO}",
                                                        f"api --method GET repos/{REPO}/git/ref/heads/pages-fork-pr-8"])

    def test_ref_moved_after_it_was_read_is_not_overwritten(self):
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        concurrent = self.remote.stage(run_id="300", sha="c" * 40)
        self.remote.git("-C", str(concurrent / "gefi-preview-branch"), "push", "--quiet",
                        f"https://github.com/{REPO}.git", "HEAD:refs/heads/elsewhere")
        racer = self.remote.refs()["refs/heads/elsewhere"]
        # Between ls-remote and push, another writer moves the reserved ref (the stub does it during the tree lookup).
        code, output, _ = self.remote.publish(self.remote.stage(run_id="200", sha=MOVED), race_sha=racer)
        self.assertNotEqual(code, 0)
        self.assertEqual(output, "")
        self.assertEqual(self.remote.refs()[MIRROR], racer)

    def test_stage_refuses_unsafe_identities_and_artifacts(self):
        def artifact(name):
            path = Path(self.tmp.name) / name / "gefi-pages-artifact"
            (path / "_worker.js").mkdir(parents=True)
            (path / "_worker.js" / "index.js").write_text("")
            (path / "_next" / "static").mkdir(parents=True)
            return path

        cases = (("07", "1", "1", SOURCE), ("0", "1", "1", SOURCE), ("7", "x", "1", SOURCE), ("7", "1", "", SOURCE),
                 ("7", "1", "1", "A" * 40), ("7", "1", "1", SOURCE[:39]))
        for i, (pr, run_id, attempt, sha) in enumerate(cases):
            path = artifact(f"id{i}")
            with self.assertRaisesRegex(ValueError, "invalid build identity"):
                stage_fork.stage(path.parent / "gefi-preview-branch", path, self.remote.config, run_id, attempt, sha, pr)
        path = artifact("hidden")
        (path / ".github").mkdir()
        (path / ".github" / "workflow.yml").write_text("")
        with self.assertRaisesRegex(ValueError, "hidden or special path"):
            stage_fork.stage(path.parent / "gefi-preview-branch", path, self.remote.config, "1", "1", SOURCE, "7")
        self.assertEqual(self.remote.refs(), {})


# ---- After the PR closes: the reconciliation against the mirror the publisher actually wrote ----

# ---- #965 follow-ups: an unchanged-tree retry after success, and a replaced head whose settle failed ----

GH_FILES_STUB = """#!/bin/sh
# gh api [--method <M>] <path> [-f key=value ...]: GETs served from recorded answers, every call logged.
printf '%s\\n' "$*" >> "$GH_LOG"
if [ "$1" = auth ]; then exit 0; fi
if [ "$2" = --method ]; then method="$3"; path="$4"; else method=GET; path="$2"; fi
[ "$method" = GET ] || exit 0
file="$GH_API/$(printf %s "$path" | sed 's/[^A-Za-z0-9.-]/_/g')"
[ -f "$file" ] && exec cat "$file"
echo 'gh: Not Found (HTTP 404)' >&2
exit 1
"""

PREVIEW = "https://pages-fork-pr-7.gefi-pr-previews.pages.dev"


class FollowUpTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.remote = Remote(self.tmp.name)
        self.api_dir, self.log = Path(self.tmp.name) / "api", Path(self.tmp.name) / "gh.log"
        self.api_dir.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def answer(self, path, value):
        (self.api_dir / re.sub(r"[^A-Za-z0-9.-]", "_", path)).write_text(json.dumps(value))

    def link(self, sha, unchanged):
        """Run the publisher's link step verbatim with a gh that serves recorded answers; return its gh writes."""
        self.log.write_text("")
        summary = Path(self.tmp.name) / "summary"
        summary.write_text("")
        bin_dir = Path(self.tmp.name) / "files-bin"
        bin_dir.mkdir(exist_ok=True)
        (bin_dir / "gh").write_text(GH_FILES_STUB)
        (bin_dir / "gh").chmod(0o755)
        env = {**self.remote.env, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "GH_API": str(self.api_dir),
               "GH_LOG": str(self.log), "GITHUB_REPOSITORY": REPO, "HEAD_SHA": sha, "PREVIEW_URL": PREVIEW,
               "GITHUB_STEP_SUMMARY": str(summary), "UNCHANGED_TREE": "true" if unchanged else "false",
               "GH_TOKEN": "unused", "PAGES_SWEEP_MAX_AGE_HOURS": ""}
        done = subprocess.run(["bash", "-e", "-c", step_script("pages-publish.yml", "Link the queued Pages preview to the pull request")],
                              env=env, capture_output=True, text=True, cwd=ROOT)
        self.assertEqual(done.returncode, 0, done.stderr)
        return [line for line in self.log.read_text().splitlines() if "--method POST" in line], summary.read_text()

    def statuses(self, sha, *states):
        self.answer(f"repos/{REPO}/commits/{sha}/statuses?per_page=100",
                    [{"context": vp.CONTEXT, "state": s, "created_at": "2026-12-10T11:00:00Z"} for s in states])

    def test_unchanged_tree_retry_after_success_leaves_the_status_list_unchanged(self):
        """#965 acceptance: success exists, the push step reports an unchanged tree, and nothing is posted."""
        temp = self.remote.stage()
        self.remote.publish(temp)
        code, output, _ = self.remote.publish(self.remote.stage(), attempt="2")
        self.assertEqual((code, output), (0, "current=true\nunchanged=true\n"))
        for state in ("success", "failure", "error", "pending"):
            with self.subTest(existing=state):
                self.statuses(SOURCE, state)
                writes, summary = self.link(SOURCE, unchanged=True)
                self.assertEqual(writes, [])
                self.assertIn(f"already has a '{state}' status", summary)

    def test_unchanged_tree_with_no_status_yet_posts_pending_once(self):
        self.statuses(SOURCE)
        writes, _ = self.link(SOURCE, unchanged=True)
        self.assertEqual(writes, [f"api --method POST repos/{REPO}/statuses/{SOURCE} -f state=pending -f context={vp.CONTEXT} "
                                  f"-f description={vp.PENDING} -f target_url={PREVIEW}"])

    def test_unchanged_tree_with_an_unreadable_status_list_posts_nothing(self):
        writes, summary = self.link(SOURCE, unchanged=True)  # no recorded answer: gh fails with 404 every time
        self.assertEqual(writes, [])
        self.assertIn("could not be read", summary)

    def test_a_new_mirror_commit_always_posts_pending_even_over_success(self):
        """A changed tree is a new attempt with its own check run coming, so pending is the true state."""
        self.statuses(SOURCE, "success")
        writes, _ = self.link(SOURCE, unchanged=False)
        self.assertEqual(len(writes), 1)
        self.assertIn("-f state=pending", writes[0])

    def test_link_unit_decisions(self):
        posted = []
        publish = lambda *args: posted.append(args)
        def api_for(batch):
            return lambda path: batch
        self.assertEqual(vp.link(REPO, SOURCE, PREVIEW, True, api_for([{"context": vp.CONTEXT, "state": "success"}]), publish)[0], False)
        self.assertEqual(vp.link(REPO, SOURCE, PREVIEW, True, api_for([{"context": "other", "state": "success"}]), publish)[0], True)
        self.assertEqual(posted, [(REPO, SOURCE, "pending", vp.PENDING, PREVIEW)])

    def test_the_replaced_head_is_recorded_in_the_new_mirror_commit(self):
        third = "c" * 40
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        self.assertEqual(self.remote.publish(self.remote.stage(run_id="200", sha=MOVED))[:2], (0, "current=true\n"))
        second = self.remote.commit(self.remote.refs()[MIRROR])
        self.assertEqual(vp.replaced(second["message"]), [SOURCE])
        self.remote.publish(self.remote.stage(run_id="300", sha=third))
        latest = self.remote.commit(self.remote.refs()[MIRROR])
        self.assertEqual(vp.replaced(latest["message"]), [MOVED, SOURCE])
        # Still a trusted, parentless bot commit for cleanup, with the same tree layout and trailers.
        proven, trailers = rf.provenance(latest, 7)
        self.assertTrue(proven)
        self.assertEqual((trailers["source_sha"], trailers["run_id"]), (third, "300"))
        self.assertEqual(self.remote.git("--git-dir", str(self.remote.bare), "ls-tree", "--name-only", latest["sha"]).split(),
                         ["site", "wrangler.jsonc"])

    def test_a_retry_or_the_same_head_records_nothing_new(self):
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        # A new attempt of the same head replaces the tree but not the head: nothing to record.
        self.remote.publish(self.remote.stage(run_id="100", attempt="2", sha=SOURCE), attempt="1")
        self.assertEqual(vp.replaced(self.remote.commit(self.remote.refs()[MIRROR])["message"]), [])

    def test_the_sweep_ends_a_replaced_head_whose_settle_never_reached_github(self):
        """Settle failed (continue-on-error), the push forgot A; the sweep reads A from the new mirror's trailer."""
        self.remote.publish(self.remote.stage(run_id="100", sha=SOURCE))
        self.remote.publish(self.remote.stage(run_id="200", sha=MOVED))
        statuses = {SOURCE: [{"context": vp.CONTEXT, "state": "pending", "created_at": "2026-12-10T11:55:00Z"}],
                    MOVED: [{"context": vp.CONTEXT, "state": "pending", "created_at": "2026-12-10T11:58:00Z"}]}
        posted = []

        def api(path):
            if "pulls?state=" in path:
                return [pull(sha=MOVED)] if "state=open" in path else []
            if path.endswith("/pulls/7"):
                return pull(sha=MOVED)
            if "matching-refs" in path:
                return [{"ref": MIRROR, "object": {"sha": self.remote.refs()[MIRROR]}}]
            if "/git/commits/" in path:
                return self.remote.commit(path.rsplit("/", 1)[1])
            if "/statuses" in path:
                return statuses.get(path.split("/commits/")[1].split("/")[0], [])
            raise AssertionError(path)

        def publish(repo, sha, state, description, target):
            posted.append((sha, state, description))
            statuses[sha] = [{"context": vp.CONTEXT, "state": state, "created_at": "2026-12-10T12:00:00Z"}] + statuses[sha]

        hours = timedelta(hours=vp.DEADLINE_HOURS)
        self.assertEqual(vp.sweep(REPO, REPO_ID, NOW, hours, api=api, publish=publish), ([(7, SOURCE, "error", vp.SUPERSEDED)], []))
        self.assertEqual(posted, [(SOURCE, "error", vp.SUPERSEDED)])  # the current head's fresh pending is kept
        # A second sweep finds A terminal and changes nothing.
        self.assertEqual(vp.sweep(REPO, REPO_ID, NOW, hours, api=api, publish=publish), ([], []))

    def test_carry_message_rules(self):
        message = lambda sha, pr=7, extra=(): "Build\n\n" + vp.trailer_block(pr, sha, "1", "1") + "".join(
            f"\n{vp.REPLACES}: {s}" for s in extra)
        many = [f"{i:040x}" for i in range(1, 15)]
        self.assertIsNone(vp.carry_message(message(MOVED), message(SOURCE, pr=8)))  # another PR's mirror
        self.assertIsNone(vp.carry_message(message(MOVED), "not a mirror commit"))
        self.assertIsNone(vp.carry_message(message(SOURCE), message(SOURCE)))  # same head
        carried = vp.carry_message(message(MOVED), message(SOURCE, extra=many))
        self.assertEqual(vp.replaced(carried), [SOURCE, *many[:vp.CARRY_LIMIT - 1]])
        self.assertEqual(vp.parse(carried)["source_sha"], MOVED)
        # The current head is never recorded as replaced, even if an older commit listed it.
        self.assertNotIn(MOVED, vp.replaced(vp.carry_message(message(MOVED), message(SOURCE, extra=[MOVED]))))
        # Malformed or duplicate records are dropped.
        self.assertEqual(vp.replaced(f"{vp.REPLACES}: xyz\n{vp.REPLACES}: {SOURCE}\n{vp.REPLACES}: {SOURCE}"), [SOURCE])

    def test_link_and_carry_keep_the_step_shapes(self):
        text = (WORKFLOWS / "pages-publish.yml").read_text()
        push = step_script("pages-publish.yml", "Push the isolated preview branch")
        self.assertIn("echo 'unchanged=true' >> \"$GITHUB_OUTPUT\"", push)
        self.assertIn('python3 platform/infra/pages/verify_preview.py carry "$mirror" FETCH_HEAD', push)
        # The record is written before the push and only when the fetched commit is the one the lease names.
        self.assertLess(push.index("verify_preview.py carry"), push.index("push --force-with-lease"))
        self.assertIn('== "$old_sha" ]]', push)
        link = step_script("pages-publish.yml", "Link the queued Pages preview to the pull request")
        self.assertNotIn("gh api", link)  # every status write goes through verify_preview.py link
        self.assertNotIn("| tee", link)   # bash -e without pipefail would hide a failed link behind tee
        self.assertIn("UNCHANGED_TREE: ${{ steps.push.outputs.unchanged == 'true' }}", text)
        self.assertIn("python3 platform/infra/pages/sweep_age.py --report-only", link)
        self.assertEqual(text.count("continue-on-error"), 1)


class ReconcileAfterPublishTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.remote = Remote(self.tmp.name)
        self.temp = self.remote.stage()
        self.remote.publish(self.temp)
        self.mirror = self.remote.refs()[MIRROR]
        self.pulls = {7: pull(state="closed", closed_at="2026-12-10T08:00:00Z")}
        self.statuses = {}
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def api(self, path):
        self.calls.append(path)
        if "/git/commits/" in path:
            sha = path.rsplit("/", 1)[1]
            if sha not in self.remote.refs().values():
                raise rf.ApiError(path, 404)
            return self.remote.commit(sha)
        if "/pulls/" in path:
            value = self.pulls.get(int(path.rsplit("/", 1)[1]))
            if isinstance(value, rf.ApiError) or value is None:
                raise value or rf.ApiError(path, 404)
            return value
        if "/statuses" in path:
            return self.statuses.get(path.split("/commits/")[1].split("/")[0], [])
        raise AssertionError(path)

    def refs(self):
        return [(ref, sha) for ref, sha in self.remote.refs().items() if ref.startswith(rf.PREFIX)]

    def plan(self):
        return [(i["ref"], i["outcome"]) for i in rf.plan(REPO, REPO_ID, NOW, self.api, self.refs())]

    def delete(self, sha=None):
        push = lambda ref, expected: rf.push_delete(REPO, ref, expected, url=str(self.remote.bare),
                                                    cwd=str(self.temp / "gefi-preview-branch"))
        return rf.delete_one(REPO, REPO_ID, 7, sha or self.mirror, NOW, self.api, self.refs, push)["outcome"]

    def test_closed_fork_mirror_is_planned_then_deleted_at_its_sha(self):
        self.assertEqual(self.plan(), [(MIRROR, "delete")])
        self.assertEqual(self.delete(), "deleted")
        self.assertNotIn(MIRROR, self.remote.refs())
        self.assertEqual(self.delete(), "already_gone")

    def test_open_or_reopened_pr_keeps_its_mirror(self):
        self.pulls[7] = pull(state="open")
        self.assertEqual(self.plan(), [(MIRROR, "open")])
        # Closed when planned, reopened before its cleanup job ran.
        self.pulls[7] = pull(state="closed", closed_at="2026-12-10T08:00:00Z")
        self.assertEqual(self.plan(), [(MIRROR, "delete")])
        self.pulls[7] = pull(state="open")
        self.assertEqual(self.delete(), "open")
        self.assertEqual(self.remote.refs()[MIRROR], self.mirror)

    def test_reopened_pr_republished_after_planning_is_not_deleted(self):
        self.assertEqual(self.plan(), [(MIRROR, "delete")])
        self.remote.publish(self.remote.stage(run_id="200", sha=MOVED))
        self.assertEqual(self.delete(), "ref_changed")
        self.assertNotEqual(self.remote.refs()[MIRROR], self.mirror)

    def test_missing_or_failing_pr_lookup_never_deletes(self):
        for error, outcome in ((rf.ApiError("pulls/7", 404), "pr_not_found"),
                               (rf.ApiError("pulls/7", 403), "lookup_error"),
                               (rf.ApiError("pulls/7", 502), "lookup_error")):
            self.pulls[7] = error
            self.assertEqual(self.plan(), [(MIRROR, outcome)])
            self.assertEqual(self.delete(), outcome)
            self.assertEqual(self.remote.refs()[MIRROR], self.mirror)

    def test_ambiguous_listing_is_reported_not_deleted(self):
        report = rf.plan(REPO, REPO_ID, NOW, self.api, self.refs() + [(MIRROR, MOVED)])
        self.assertEqual([(i["ref"], i["outcome"]) for i in report], [(MIRROR, "ambiguous")])
        self.assertFalse(any("/pulls/" in call for call in self.calls))

    def test_pending_status_is_read_from_the_source_head_named_in_the_trusted_trailers(self):
        pending = [{"context": vp.CONTEXT, "state": "pending", "created_at": "2026-12-10T07:00:00Z"}]
        self.statuses[self.mirror] = pending  # a status on the mirror commit is not the preview's status
        self.assertEqual(self.plan(), [(MIRROR, "delete")])
        self.assertIn(f"repos/{REPO}/commits/{SOURCE}/statuses?per_page=100", self.calls)
        self.statuses[SOURCE] = pending
        self.assertEqual(self.plan(), [(MIRROR, "status_pending")])
        self.statuses[SOURCE] = [{"context": "other", "state": "pending"}, {"context": vp.CONTEXT, "state": "error"}]
        self.assertEqual(self.plan(), [(MIRROR, "delete")])

    def test_a_reserved_ref_not_written_by_the_publisher_is_never_deleted(self):
        # Same trailers and the bot's name, but stacked on the mirror: the mirror is never a parentless orphan then.
        work = Path(self.tmp.name) / "manual"
        self.remote.git("clone", "--quiet", str(self.remote.bare), str(work))
        self.remote.git("-C", str(work), "checkout", "--quiet", "-B", "x", "origin/pages-fork-pr-7")
        message = self.remote.commit(self.mirror)["message"]
        self.remote.git("-C", str(work), "-c", f"user.name={rf.BOT[0]}", "-c", f"user.email={rf.BOT[1]}",
                        "commit", "--quiet", "--allow-empty", "-m", message)
        self.remote.git("-C", str(work), "push", "--quiet", "--force", "origin", "x:pages-fork-pr-7")
        self.assertEqual(self.plan(), [(MIRROR, "unverified_provenance")])
        # Parentless with the same trailers, but not committed by the Actions bot.
        self.remote.git("-C", str(work), "checkout", "--quiet", "--orphan", "y")
        self.remote.git("-C", str(work), "-c", "user.name=someone", "-c", "user.email=someone@example.invalid",
                        "commit", "--quiet", "-m", message)
        self.remote.git("-C", str(work), "push", "--quiet", "--force", "origin", "y:pages-fork-pr-7")
        self.assertEqual(self.plan(), [(MIRROR, "unverified_provenance")])
        self.assertEqual(self.delete(self.remote.refs()[MIRROR]), "unverified_provenance")
        self.assertIn(MIRROR, self.remote.refs())


# ---- Trust boundaries shared by the four workflows ----

class TrustTests(unittest.TestCase):
    FILES = ("pages-build.yml", "pages-publish.yml", "pages-verify.yml", "pages-fork-cleanup.yml")

    def test_no_pages_workflow_triggers_on_pull_request_target(self):
        for name in self.FILES:
            lines = (WORKFLOWS / name).read_text().splitlines()
            start = lines.index("on:")
            end = next(i for i in range(start + 1, len(lines)) if lines[i] and not lines[i].startswith((" ", "#")))
            triggers = {line.strip().rstrip(":") for line in lines[start + 1:end] if re.match(r"  [a-z_]+:", line)}
            self.assertNotIn("pull_request_target", triggers, name)
            self.assertTrue(triggers, name)

    def test_privileged_workflows_check_out_only_their_own_trusted_commit(self):
        for name in self.FILES[1:]:
            text = (WORKFLOWS / name).read_text()
            checkouts = re.findall(r"uses: actions/checkout@[0-9a-f]{40}.*\n\s+with:\n((?:\s+\w[\w-]*: .*\n)+)", text)
            self.assertGreaterEqual(len(checkouts), 1, name)
            self.assertEqual(text.count("actions/checkout@"), len(checkouts), name)
            for options in checkouts:
                self.assertIn("ref: ${{ github.workflow_sha }}", options, name)
                self.assertIn("persist-credentials: false", options, name)

    def test_the_untrusted_build_can_only_read(self):
        text = (WORKFLOWS / "pages-build.yml").read_text()
        self.assertIn("permissions:\n  contents: read\n", text)
        self.assertNotRegex(text, r"\bwrite\b|secrets\.")
        self.assertIn("persist-credentials: false", text)

    def test_reserved_ref_names_agree_everywhere(self):
        self.assertEqual(rf.PREFIX, "refs/heads/pages-fork-pr-")
        self.assertIn("MIRROR_BRANCH: pages-fork-pr-${{ matrix.pr }}", (WORKFLOWS / "pages-publish.yml").read_text())
        self.assertIn("startsWith(github.event.check_run.check_suite.head_branch, 'pages-fork-pr-')",
                      (WORKFLOWS / "pages-verify.yml").read_text())
        for name in ("pages-fork-pr-1", "pages-fork-pr-123456789"):
            self.assertTrue(vp.BRANCH.fullmatch(name), name)
        for name in ("pages-fork-pr-0", "pages-fork-pr-07", "pages-fork-pr-1x", "pages-fork-pr-1/x",
                     "pages-fork-pr-1234567890", "pages-fork-pr-", "xpages-fork-pr-1"):
            self.assertIsNone(vp.BRANCH.fullmatch(name), name)


if __name__ == "__main__":
    unittest.main()
