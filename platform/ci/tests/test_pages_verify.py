import copy
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

PAGES = Path(__file__).resolve().parents[2] / "infra" / "pages"
sys.path.insert(0, str(PAGES))
import verify_preview as vp  # noqa: E402

FIXTURE = json.loads((Path(__file__).with_name("fixtures") / "pages-check-run-145005075048.json").read_text())
REPO = {"id": 1037969916, "full_name": "GenerativeFinance/gefi"}
FORK = {"id": 42}
MIRROR = FIXTURE["check_run"]["head_sha"]
SOURCE = "a" * 40
PR = 391
IMMUTABLE = "https://bb06dcf2.gefi-pr-previews.pages.dev"
MESSAGE = f"Build GeFi fork preview for {SOURCE}\n\n" + vp.trailer_block(PR, SOURCE, "47320516574", "1")
NOW = datetime(2026, 12, 9, 12, tzinfo=timezone.utc)
BRANCH = f"refs/heads/pages-fork-pr-{PR}"
# How `gh api` fails: only the first says the object does not exist.
GONE = subprocess.CalledProcessError(1, ["gh", "api"], stderr="gh: Not Found (HTTP 404)")
DOWN = subprocess.CalledProcessError(1, ["gh", "api"], stderr="gh: Service Unavailable (HTTP 503)")
OFFLINE = subprocess.CalledProcessError(1, ["gh", "api"], stderr="error connecting to api.github.com")


def event(**changes):
    """The recorded check run, wrapped as the completed `check_run` webhook for its reserved mirror branch."""
    run = copy.deepcopy(FIXTURE["check_run"])
    run["check_suite"].update(head_branch=f"pages-fork-pr-{PR}", head_sha=MIRROR)
    for key, value in changes.items():
        if key == "head_branch":
            run["check_suite"]["head_branch"] = value
        elif key == "app":
            run["app"]["slug"] = value
        else:
            run[key] = value
    return {"action": "completed", "check_run": run, "repository": REPO}


def pull(state="open", sha=SOURCE, head_repo=FORK, number=PR):
    return {"number": number, "state": state, "head": {"sha": sha, "repo": head_repo},
            "base": {"repo": {"id": REPO["id"]}}, "updated_at": "2026-12-09T11:00:00Z"}


class Fake:
    """GitHub, deployment and smoke adapters with call recording."""

    def __init__(self, message=MESSAGE, pulls=(pull(),), marker=SOURCE + "\n", smoke=True, mirrors=(MIRROR,)):
        self.message, self.pulls, self.marker_body, self.smoke_result = message, list(pulls), marker, smoke
        self.mirrors = list(mirrors)  # what the reserved branch names on each successive read
        self.posted, self.smoked, self.markers, self.calls = [], [], [], []

    @staticmethod
    def step(values):
        """Successive answers to one lookup; the last one repeats. An exception is raised, as a failed `gh` would."""
        value = values.pop(0) if len(values) > 1 else values[0]
        if isinstance(value, Exception):
            raise value
        return value

    def api(self, path):
        self.calls.append(path)
        if "/git/commits/" in path:
            return {"message": self.message}
        if path.endswith(f"/pulls/{PR}"):
            return self.step(self.pulls)
        if path.endswith(f"/git/ref/{BRANCH.removeprefix('refs/')}"):
            return {"ref": BRANCH, "object": {"sha": self.step(self.mirrors)}}
        raise AssertionError(path)

    def marker(self, url):
        self.markers.append(url)
        return self.marker_body

    def smoke(self, url):
        self.smoked.append(url)
        return self.smoke_result

    def publish(self, repo, sha, state, description, target):
        self.posted.append((sha, state, description, target))

    def verify(self, payload):
        return vp.verify(payload, api=self.api, marker=self.marker, run_smoke=self.smoke, publish=self.publish)


class EventFilterTests(unittest.TestCase):
    def test_recorded_preview_check_run_is_relevant(self):
        self.assertEqual(vp.relevant(event()), (PR, MIRROR))
        self.assertEqual(vp.deployment_url(event()["check_run"], PR), IMMUTABLE)

    def test_ignores_same_repo_integration_other_apps_and_branches(self):
        for name, payload in {
            "same-repo integration": event(name="Cloudflare Pages: gefi"),
            "non-Cloudflare app": event(app="github-actions"),
            "unreserved branch": event(head_branch="main"),
            "prefix only": event(head_branch="pages-fork-pr-"),
            "leading zero": event(head_branch="pages-fork-pr-0391"),
            "nested branch": event(head_branch="pages-fork-pr-391/x"),
            "in progress": event(status="in_progress"),
        }.items():
            with self.subTest(name):
                fake = Fake()
                self.assertIsNone(fake.verify(payload))
                self.assertEqual((fake.posted, fake.smoked, fake.markers), ([], [], []))

    def test_ignores_foreign_or_ambiguous_deployment_urls(self):
        summary = FIXTURE["check_run"]["output"]["summary"]
        cases = {
            "other project": summary.replace("bb06dcf2.gefi-pr-previews", "bb06dcf2.attacker"),
            "other deployment": summary.replace("https://bb06dcf2.", "https://cafecafe."),
            "other PR alias": summary.replace("pages-fork-pr-391", "pages-fork-pr-392"),
            "missing URL": "Deployed",
        }
        for name, text in cases.items():
            with self.subTest(name):
                payload = event(output={"summary": text})
                fake = Fake()
                self.assertIsNone(fake.verify(payload))
                self.assertEqual((fake.posted, fake.smoked, fake.markers), ([], [], []))
        fake = Fake()
        self.assertIsNone(fake.verify(event(external_id="not-a-deployment")))
        self.assertEqual(fake.posted, [])


class TrailerTests(unittest.TestCase):
    def test_round_trip(self):
        self.assertEqual(vp.parse(MESSAGE), {
            "pr": PR, "source_sha": SOURCE, "run_id": "47320516574", "run_attempt": "1",
            "marker": "/_next/static/gefi-preview-47320516574-1.txt"})

    def test_rejects_missing_repeated_or_inconsistent_trailers(self):
        cases = {
            "missing": "\n".join(MESSAGE.splitlines()[:-1]),
            "repeated": MESSAGE + "\nGeFi-Preview-PR: 392",
            "marker for another run": MESSAGE.replace("gefi-preview-47320516574-1", "gefi-preview-47320516575-1"),
            "marker for another attempt": MESSAGE.replace("47320516574-1.txt", "47320516574-2.txt"),
            "short sha": MESSAGE.replace(SOURCE, "a" * 39),
            "pr zero": MESSAGE.replace(f"GeFi-Preview-PR: {PR}", "GeFi-Preview-PR: 0"),
        }
        for name, message in cases.items():
            with self.subTest(name):
                self.assertIsNone(vp.parse(message))

    def test_untrusted_trailers_never_publish(self):
        for name, message in {
            "no trailers": f"Build GeFi fork preview for {SOURCE}",
            "trailers name another PR": MESSAGE.replace(f"GeFi-Preview-PR: {PR}", "GeFi-Preview-PR: 392"),
        }.items():
            with self.subTest(name):
                fake = Fake(message=message)
                self.assertIsNone(fake.verify(event()))
                self.assertEqual((fake.posted, fake.smoked), ([], []))

    def test_stage_fork_writes_parseable_trailers(self):
        sys.path.insert(0, str(PAGES))
        import importlib.util
        spec = importlib.util.spec_from_file_location("stage_fork", PAGES / "stage-fork.py")
        stage_fork = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(stage_fork)
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            artifact = tmp / "artifact"
            (artifact / "_worker.js").mkdir(parents=True)
            (artifact / "_worker.js/index.js").write_text("export default {}\n")
            (artifact / "_next/static").mkdir(parents=True)
            config = tmp / "wrangler.jsonc"
            config.write_text('// comment\n{"compatibility_date": "2026-01-01", "compatibility_flags": []}\n')
            marker = stage_fork.stage(tmp / "mirror", artifact, config, "47320516574", "2", SOURCE, str(PR))
            message = subprocess.run(["git", "-C", str(tmp / "mirror"), "log", "-1", "--format=%B"],
                                     capture_output=True, text=True, check=True).stdout
            self.assertEqual(vp.parse(message)["marker"], marker)
            self.assertEqual((tmp / "mirror/site" / marker.lstrip("/")).read_text(), SOURCE + "\n")
            with self.assertRaises(ValueError):
                stage_fork.stage(tmp / "other", artifact, config, "1", "1", SOURCE, "07")


def load_stage_fork():
    import importlib.util
    spec = importlib.util.spec_from_file_location("stage_fork", PAGES / "stage-fork.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ReceiptTraceTests(unittest.TestCase):
    """#965 06-052/06-053: a receipt staged by stage-fork.py is what verify reads, and the status lands on its source SHA."""

    def staged(self, tmp, run_id="47320516574", attempt="1", pr=PR):
        artifact = tmp / "artifact"
        (artifact / "_worker.js").mkdir(parents=True, exist_ok=True)
        (artifact / "_worker.js/index.js").write_text("export default {}\n")
        (artifact / "_next/static").mkdir(parents=True, exist_ok=True)
        config = tmp / "wrangler.jsonc"
        config.write_text('{"compatibility_date": "2026-01-01", "compatibility_flags": []}\n')
        mirror = tmp / f"mirror-{run_id}-{attempt}"
        marker = load_stage_fork().stage(mirror, artifact, config, run_id, attempt, SOURCE, str(pr))
        message = subprocess.run(["git", "-C", str(mirror), "log", "-1", "--format=%B"],
                                 capture_output=True, text=True, check=True).stdout
        return marker, message, (mirror / "site" / marker.lstrip("/")).read_text()

    def test_staged_receipt_posts_success_on_its_source_sha(self):
        with tempfile.TemporaryDirectory() as tmp:
            marker, message, body = self.staged(Path(tmp))
        fake = Fake(message=message, marker=body)
        self.assertEqual(fake.verify(event()), (SOURCE, "success", vp.SUCCESS, IMMUTABLE))
        self.assertEqual(fake.markers, [IMMUTABLE + marker])
        self.assertEqual([p[0] for p in fake.posted], [SOURCE])

    def test_marker_path_names_the_attempt_and_its_body_the_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, message, _ = self.staged(Path(tmp), attempt="2")
            _, _, other_body = self.staged(Path(tmp), run_id="47320516575", attempt="1")
        # Same source SHA served under the attempt-2 path is accepted; the path, not the body, names the attempt.
        fake = Fake(message=message, marker=other_body)
        self.assertEqual(fake.verify(event())[1], "success")
        self.assertEqual(fake.markers, [IMMUTABLE + "/_next/static/gefi-preview-47320516574-2.txt"])

    def test_receipt_staged_for_another_pr_is_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, message, body = self.staged(Path(tmp), pr=PR + 1)
        fake = Fake(message=message, marker=body)
        self.assertIsNone(fake.verify(event()))
        self.assertEqual((fake.posted, fake.markers, fake.smoked), ([], [], []))


class StateMachineTests(unittest.TestCase):
    def test_success_only_after_exact_marker_and_smoke(self):
        fake = Fake()
        result = fake.verify(event())
        self.assertEqual(result, (SOURCE, "success", vp.SUCCESS, IMMUTABLE))
        self.assertEqual(fake.markers, [IMMUTABLE + "/_next/static/gefi-preview-47320516574-1.txt"])
        self.assertEqual(fake.smoked, [IMMUTABLE])

    def test_wrong_marker_never_succeeds(self):
        for name, body in {"other sha": "b" * 40, "missing": None, "empty": ""}.items():
            with self.subTest(name):
                fake = Fake(marker=body)
                sha, state, description, _ = fake.verify(event())
                self.assertEqual((sha, state, description), (SOURCE, "error", vp.MARKER_MISMATCH))
                self.assertEqual(fake.smoked, [])

    def test_closed_or_moved_pr_never_succeeds(self):
        for name, current in {
            "closed": pull(state="closed"), "moved": pull(sha="c" * 40), "same repo": pull(head_repo=REPO),
            "deleted fork": pull(head_repo=None),
        }.items():
            with self.subTest(name):
                fake = Fake(pulls=[current])
                self.assertEqual(fake.verify(event())[1:3], ("error", vp.SUPERSEDED))
                self.assertEqual(fake.smoked, [])

    def test_head_moving_during_smoke_is_not_success(self):
        fake = Fake(pulls=[pull(), pull(sha="c" * 40)])
        self.assertEqual(fake.verify(event())[1:3], ("error", vp.SUPERSEDED))
        self.assertEqual(fake.smoked, [IMMUTABLE])

    def test_smoke_failure_and_provider_failure(self):
        fake = Fake(smoke=False)
        self.assertEqual(fake.verify(event())[1:3], ("failure", vp.SMOKE_FAILED))
        fake = Fake()
        result = fake.verify(event(conclusion="failure"))
        self.assertEqual(result[1:], ("error", vp.PROVIDER_FAILED, FIXTURE["check_run"]["html_url"]))
        self.assertEqual((fake.markers, fake.smoked), ([], []))


def attempt(mirror, **changes):
    """The completed check run of another mirror commit on the same reserved branch."""
    payload = event(**changes)
    payload["check_run"]["head_sha"] = payload["check_run"]["check_suite"]["head_sha"] = mirror
    return payload


class CurrentAttemptTests(unittest.TestCase):
    """The 13 Dec CI research replayed two attempts for one head: the late result of the replaced attempt, a success in
    one order and a failure in the other, overwrote the newer attempt's status. Only the commit the reserved branch
    names now may decide the status of a head that is still current."""
    NEWER = "e" * 40

    def test_late_result_of_a_replaced_attempt_is_ignored(self):
        for conclusion in ("success", "failure"):
            with self.subTest(conclusion):
                fake = Fake(mirrors=[self.NEWER])
                self.assertIsNone(fake.verify(event(conclusion=conclusion)))
                self.assertEqual((fake.posted, fake.markers, fake.smoked), ([], [], []))

    def test_either_callback_order_keeps_the_current_attempts_result(self):
        for newer, older, kept in (("failure", "success", ("error", vp.PROVIDER_FAILED)),
                                   ("success", "failure", ("success", vp.SUCCESS))):
            for order in ((self.NEWER, newer), (MIRROR, older)), ((MIRROR, older), (self.NEWER, newer)):
                with self.subTest(newer=newer, first=order[0][0] == self.NEWER):
                    fake = Fake(mirrors=[self.NEWER])
                    for mirror, conclusion in order:
                        fake.verify(attempt(mirror, conclusion=conclusion))
                    self.assertEqual([p[:3] for p in fake.posted], [(SOURCE, *kept)])

    def test_mirror_replaced_during_the_smoke_is_not_success(self):
        fake = Fake(mirrors=[MIRROR, self.NEWER])
        self.assertIsNone(fake.verify(event()))
        self.assertEqual((fake.posted, fake.smoked), ([], [IMMUTABLE]))

    def test_deleted_branch_never_succeeds(self):
        fake = Fake(mirrors=[GONE])
        self.assertIsNone(fake.verify(event()))
        self.assertEqual((fake.posted, fake.markers, fake.smoked), ([], [], []))

    def test_replaced_mirror_of_a_head_that_moved_still_ends_that_heads_status(self):
        # The branch now mirrors the new head. The old head's pending must still end, and needs no branch lookup.
        fake = Fake(pulls=[pull(sha="c" * 40)], mirrors=[self.NEWER])
        self.assertEqual(fake.verify(event())[:3], (SOURCE, "error", vp.SUPERSEDED))
        self.assertFalse(any("/git/ref/" in call for call in fake.calls))

    def test_another_branch_answering_the_lookup_is_not_this_mirror(self):
        api = lambda path: {"ref": BRANCH + "0", "object": {"sha": MIRROR}}
        self.assertIsNone(vp.mirror_head(REPO["full_name"], PR, api))
        self.assertIsNone(vp.mirror_head(REPO["full_name"], PR, lambda path: [{"ref": BRANCH, "object": {"sha": MIRROR}}]))
        self.assertEqual(vp.mirror_head(REPO["full_name"], PR, lambda path: {"ref": BRANCH, "object": {"sha": MIRROR}}), MIRROR)


class LookupFailureTests(unittest.TestCase):
    """The 13 Dec CI research failed the PR lookup with HTTP 503 and the status became `Superseded: the PR closed or
    moved`. A read GitHub could not answer says nothing about the PR: no status is written and the run fails."""

    def test_verify_writes_nothing_when_github_cannot_answer(self):
        cases = {
            "pull request": dict(pulls=[DOWN]), "pull request, no HTTP status": dict(pulls=[OFFLINE]),
            "branch": dict(mirrors=[DOWN]),
            "pull request after the smoke": dict(pulls=[pull(), DOWN]), "branch after the smoke": dict(mirrors=[MIRROR, DOWN]),
        }
        for name, options in cases.items():
            with self.subTest(name):
                fake = Fake(**options)
                with self.assertRaises(subprocess.CalledProcessError):
                    fake.verify(event())
                self.assertEqual(fake.posted, [])

    def test_only_not_found_means_the_pull_request_is_gone(self):
        self.assertEqual([vp.http_status(e) for e in (GONE, DOWN, OFFLINE)], [404, 503, None])
        # `gh` also prints the response body; a status there counts when stderr carries none.
        self.assertEqual(vp.http_status(subprocess.CalledProcessError(1, ["gh", "api"], "HTTP 502")), 502)
        fake = Fake(pulls=[GONE])
        self.assertEqual(fake.verify(event())[:3], (SOURCE, "error", vp.SUPERSEDED))


class GhAdapterTests(unittest.TestCase):
    """The real `gh` adapter: a read is repeated a bounded number of times, a definite answer or a write is not."""

    def run_gh(self, outcomes, *args, **kwargs):
        done = lambda out: subprocess.CompletedProcess(["gh"], 0, stdout=out, stderr="")
        waits = []
        with mock.patch.object(vp.subprocess, "run", side_effect=[o if isinstance(o, Exception) else done(o) for o in outcomes]) as run:
            try:
                return vp.gh(*args, sleep=waits.append, **kwargs), run.call_count, waits
            except subprocess.CalledProcessError as error:
                return error, run.call_count, waits

    def test_temporary_read_failures_are_retried_with_backoff(self):
        self.assertEqual(self.run_gh([DOWN, OFFLINE, '{"id": 1}'], "repos/x/y"), ({"id": 1}, 3, [2, 4]))
        self.assertEqual(self.run_gh([DOWN, DOWN, DOWN, '{"id": 1}'], "repos/x/y"), (DOWN, 3, [2, 4]))
        self.assertEqual(vp.GET_ATTEMPTS, 3)

    def test_definite_answers_and_writes_are_not_repeated(self):
        self.assertEqual(self.run_gh([GONE, "{}"], "repos/x/y/pulls/1"), (GONE, 1, []))
        self.assertEqual(self.run_gh([DOWN, ""], "repos/x/y/statuses/a", "state=error", method="POST"), (DOWN, 1, []))
        self.assertEqual(self.run_gh([""], "repos/x/y/statuses/a", "state=error", method="POST"), (None, 1, []))


class Hub:
    """An in-memory GitHub for the sweep and the publisher's settle step: open PRs, reserved branches as
    {PR: (mirror SHA, mirror commit message)}, and each commit's statuses served 100 a page, newest first."""

    def __init__(self, pulls, statuses, mirrors=None, failures=None):
        self.pulls, self.statuses = {p["number"]: p for p in pulls}, statuses
        self.mirrors, self.failures = dict(mirrors or {}), dict(failures or {})
        self.calls, self.posted = [], []

    def api(self, path):
        self.calls.append(path)
        for fragment, error in self.failures.items():
            if fragment in path:
                raise error
        if "pulls?state=" in path:
            return [p for p in self.pulls.values() if p["state"] == "open"] if "state=open" in path else []
        if "matching-refs" in path:
            return [{"ref": f"refs/heads/pages-fork-pr-{pr}", "object": {"sha": sha}} for pr, (sha, _) in self.mirrors.items()]
        if "/git/commits/" in path:
            return {"message": next(m for sha, m in self.mirrors.values() if path.endswith(sha))}
        if "/git/ref/heads/pages-fork-pr-" in path:
            pr = int(path.rsplit("-", 1)[1])
            if pr not in self.mirrors:
                raise GONE
            return {"ref": f"refs/heads/pages-fork-pr-{pr}", "object": {"sha": self.mirrors[pr][0]}}
        if "/statuses" in path:
            page = int((re.search(r"&page=(\d+)", path) or [0, 1])[1])
            return self.statuses.get(path.split("/commits/")[1].split("/")[0], [])[(page - 1) * 100:page * 100]
        if "/pulls/" in path:
            pr = int(path.rsplit("/", 1)[1])
            if pr not in self.pulls:
                raise GONE
            return self.pulls[pr]
        raise AssertionError(path)

    def publish(self, repo, sha, state, description, target):
        if "publish" in self.failures:
            raise self.failures["publish"]
        self.posted.append((sha, state, description))

    def status_reads(self, sha):
        return [call for call in self.calls if f"/commits/{sha}/statuses" in call]

    def sweep(self):
        return vp.sweep(REPO["full_name"], REPO["id"], NOW, timedelta(hours=12), api=self.api, publish=self.publish)

    def settle(self, head):
        return vp.settle_replaced(REPO["full_name"], REPO["id"], PR, head, NOW, timedelta(hours=12),
                                  api=self.api, publish=self.publish)


def preview(state="pending", age=timedelta(minutes=5)):
    return {"context": vp.CONTEXT, "state": state, "created_at": (NOW - age).isoformat().replace("+00:00", "Z")}


def others(count):
    return [{"context": f"other/{i}", "state": "success", "created_at": "2026-12-09T11:59:00Z"} for i in range(count)]


class SweepReadTests(unittest.TestCase):
    """The 13 Dec CI research: the sweep read only the newest 100 statuses of a commit, and it turned a PR lookup that
    failed with HTTP 503 into `Superseded`. Unknown is now kept apart from absent and from superseded."""
    EXPIRED = ("error", vp.EXPIRED.format(hours=12))

    def test_preview_status_behind_100_newer_statuses_is_still_swept(self):
        hub = Hub([pull()], {SOURCE: others(100) + [preview(age=timedelta(hours=14))]})
        self.assertEqual(hub.sweep(), ([(PR, SOURCE, *self.EXPIRED)], []))
        self.assertEqual(hub.posted, [(SOURCE, *self.EXPIRED)])
        self.assertEqual([call.rsplit("?", 1)[1] for call in hub.status_reads(SOURCE)], ["per_page=100", "per_page=100&page=2"])

    def test_newest_status_in_the_context_decides_across_pages(self):
        hub = Hub([pull()], {SOURCE: others(100) + [preview("success"), preview(age=timedelta(hours=14))]})
        self.assertEqual((hub.sweep(), hub.posted), (([], []), []))

    def test_short_page_without_the_context_ends_the_search(self):
        hub = Hub([pull()], {SOURCE: others(99)})
        self.assertEqual((hub.sweep(), len(hub.status_reads(SOURCE))), (([], []), 1))
        hub = Hub([pull()], {SOURCE: others(100)})
        self.assertEqual((hub.sweep(), len(hub.status_reads(SOURCE))), (([], []), 2))

    def test_status_list_longer_than_the_budget_is_unresolved_not_absent(self):
        hub = Hub([pull()], {SOURCE: others(vp.STATUS_PAGES * 100) + [preview(age=timedelta(hours=14))]})
        changed, unresolved = hub.sweep()
        self.assertEqual((changed, hub.posted, len(hub.status_reads(SOURCE))), ([], [], vp.STATUS_PAGES))
        self.assertEqual([u[:2] for u in unresolved], [(PR, SOURCE)])
        self.assertIn("newest 1000 statuses", unresolved[0][2])

    def test_failed_lookup_keeps_pending_and_the_other_candidates_are_still_swept(self):
        old = "b" * 40
        other = pull(number=400, sha="d" * 40)
        statuses = {SOURCE: [preview()], old: [preview()], "d" * 40: [preview("success")]}
        mirrors = {400: ("9" * 40, MESSAGE.replace(SOURCE, old).replace(f"PR: {PR}", "PR: 400"))}
        for error, status in ((DOWN, 503), (OFFLINE, None)):
            with self.subTest(status=status):
                hub = Hub([pull(), other], statuses, mirrors, failures={f"/pulls/{PR}": error})
                changed, unresolved = hub.sweep()
                self.assertEqual(changed, [(400, old, "error", vp.SUPERSEDED)])
                self.assertEqual(unresolved, [(PR, SOURCE, f"GitHub API call failed (HTTP {status})")])
                self.assertEqual(hub.posted, [(old, "error", vp.SUPERSEDED)])

    def test_unreadable_mirror_commit_is_unresolved_and_the_other_candidates_are_still_swept(self):
        # One mirror whose commit cannot be read used to stop the whole sweep, so every other expired pending waited
        # for the next scheduled run (14-18 hours apart here). Its heads are unknown, so it is reported, not guessed.
        mirror = "9" * 40
        mirrors = {400: (mirror, MESSAGE.replace(f"PR: {PR}", "PR: 400"))}
        for error, status in ((DOWN, 503), (OFFLINE, None), (None, None)):
            with self.subTest(status=status, error=error):
                failures = {f"/git/commits/{mirror}": error} if error else {}
                hub = Hub([pull()], {SOURCE: [preview(age=timedelta(hours=14))]}, mirrors, failures=failures)
                if error is None:  # an answer that is not a commit object
                    hub.api = (lambda inner: lambda path: None if path.endswith(f"/git/commits/{mirror}") else inner(path))(hub.api)
                changed, unresolved = hub.sweep()
                self.assertEqual(changed, [(PR, SOURCE, *self.EXPIRED)])
                self.assertEqual(hub.posted, [(SOURCE, *self.EXPIRED)])
                reason = f"mirror commit could not be read (HTTP {status})" if error else "mirror commit could not be read (no commit)"
                self.assertEqual(unresolved, [(400, mirror, reason)])
        # Deleted between the listing and the read: nothing is left to sweep for that mirror.
        hub = Hub([pull()], {SOURCE: [preview(age=timedelta(hours=14))]}, mirrors, failures={f"/git/commits/{mirror}": GONE})
        self.assertEqual(hub.sweep(), ([(PR, SOURCE, *self.EXPIRED)], []))

    def test_failed_status_read_or_write_is_unresolved(self):
        hub = Hub([pull()], {SOURCE: [preview(age=timedelta(hours=14))]}, failures={"/statuses": DOWN})
        self.assertEqual(hub.sweep(), ([], [(PR, SOURCE, "GitHub API call failed (HTTP 503)")]))
        hub = Hub([pull()], {SOURCE: [preview(age=timedelta(hours=14))]}, failures={"publish": DOWN})
        self.assertEqual(hub.sweep(), ([], [(PR, SOURCE, "GitHub API call failed (HTTP 503)")]))

    def test_pull_request_github_says_is_missing_is_superseded(self):
        hub = Hub([pull()], {SOURCE: [preview()]}, failures={f"/pulls/{PR}": GONE})
        self.assertEqual(hub.sweep(), ([(PR, SOURCE, "error", vp.SUPERSEDED)], []))

    def test_failed_listing_stops_the_sweep_before_any_write(self):
        hub = Hub([pull()], {SOURCE: [preview(age=timedelta(hours=14))]}, failures={"pulls?state=open": DOWN})
        with self.assertRaises(subprocess.CalledProcessError):
            hub.sweep()
        self.assertEqual(hub.posted, [])

    def test_scheduled_run_fails_when_a_candidate_stays_unresolved(self):
        for outcome, code in ((([], []), 0), (([], [(PR, SOURCE, "GitHub API call failed (HTTP 503)")]), 1)):
            with mock.patch.object(vp, "gh", return_value={"id": REPO["id"]}), mock.patch.object(vp, "sweep", return_value=outcome), \
                    mock.patch.dict(os.environ, {"GITHUB_REPOSITORY": REPO["full_name"]}), mock.patch("builtins.print") as printed:
                self.assertEqual(vp.main(["verify_preview.py", "sweep"]), code)
                self.assertEqual(json.loads(printed.call_args[0][0]), {"changed": [], "unresolved": [list(u) for u in outcome[1]]})


class ReplacedMirrorTests(unittest.TestCase):
    """The 13 Dec CI research: head A was pending when the publisher replaced its mirror with head B's. The sweep then
    looked up B only, so A stayed `pending` unless Cloudflare completed the replaced commit's check run. The publisher
    now settles A through `settle_replaced` before its push."""
    NEW, NEWER = "c" * 40, "e" * 40

    def hub(self, **options):
        return Hub([pull(sha=self.NEW)], {SOURCE: [preview()]}, {PR: (MIRROR, MESSAGE)}, **options)

    def test_the_sweep_alone_never_sees_a_head_whose_mirror_was_replaced(self):
        hub = self.hub()
        hub.mirrors[PR] = (self.NEWER, MESSAGE.replace(SOURCE, self.NEW))
        hub.statuses[self.NEW] = [preview()]
        self.assertEqual((hub.sweep(), hub.posted, hub.status_reads(SOURCE)), (([], []), [], []))

    def test_publisher_settles_the_earlier_head_then_the_sweep_has_nothing_left(self):
        hub = self.hub()
        self.assertEqual(hub.settle(self.NEW), (PR, SOURCE, "error", vp.SUPERSEDED))
        self.assertEqual(hub.posted, [(SOURCE, "error", vp.SUPERSEDED)])
        # The push, the new head's pending status, and the next hourly sweep.
        hub.mirrors[PR] = (self.NEWER, MESSAGE.replace(SOURCE, self.NEW))
        hub.statuses.update({SOURCE: [preview("error"), preview()], self.NEW: [preview()]})
        self.assertEqual((hub.sweep(), len(hub.posted)), (([], []), 1))

    def test_nothing_is_settled_without_an_earlier_pending_head(self):
        cases = {
            "the mirror is of this same head": self.hub(),
            "no mirror yet": Hub([pull(sha=self.NEW)], {SOURCE: [preview()]}),
            "trailers name another PR": Hub([pull(sha=self.NEW)], {SOURCE: [preview()]},
                                            {PR: (MIRROR, MESSAGE.replace(f"PR: {PR}", "PR: 392"))}),
            "no trusted trailers": Hub([pull(sha=self.NEW)], {SOURCE: [preview()]}, {PR: (MIRROR, "by hand")}),
            "already terminal": Hub([pull(sha=self.NEW)], {SOURCE: [preview("success"), preview()]}, {PR: (MIRROR, MESSAGE)}),
            "no preview status": Hub([pull(sha=self.NEW)], {SOURCE: others(3)}, {PR: (MIRROR, MESSAGE)}),
        }
        for name, hub in cases.items():
            with self.subTest(name):
                self.assertIsNone(hub.settle(SOURCE if name.startswith("the mirror") else self.NEW))
                self.assertEqual(hub.posted, [])
        self.assertEqual(cases["the mirror is of this same head"].status_reads(SOURCE), [])

    def test_earlier_head_that_is_the_pull_requests_head_again_stays_pending(self):
        hub = Hub([pull()], {SOURCE: [preview()]}, {PR: (MIRROR, MESSAGE)})
        self.assertIsNone(hub.settle(self.NEW))
        self.assertEqual(hub.posted, [])

    def test_failed_lookup_settles_nothing(self):
        for fragment in ("/git/ref/", "/git/commits/", "/statuses", f"/pulls/{PR}"):
            with self.subTest(fragment):
                hub = self.hub(failures={fragment: DOWN})
                with self.assertRaises(subprocess.CalledProcessError):
                    hub.settle(self.NEW)
                self.assertEqual(hub.posted, [])
        hub = Hub([pull(sha=self.NEW)], {SOURCE: others(vp.STATUS_PAGES * 100)}, {PR: (MIRROR, MESSAGE)})
        with self.assertRaises(vp.Unread):
            hub.settle(self.NEW)

    def test_settle_command_reads_its_identity_from_the_job_and_refuses_a_malformed_one(self):
        env = {"GITHUB_REPOSITORY": REPO["full_name"], "PR": str(PR), "HEAD_SHA": self.NEW}
        with mock.patch.object(vp, "gh", return_value={"id": REPO["id"]}), mock.patch.object(vp, "settle_replaced") as settle, \
                mock.patch("builtins.print"):
            settle.return_value = None
            with mock.patch.dict(os.environ, env):
                self.assertEqual(vp.main(["verify_preview.py", "settle"]), 0)
            self.assertEqual(settle.call_args[0][:4], (REPO["full_name"], REPO["id"], PR, self.NEW))
            for bad in ({"PR": "07"}, {"PR": "7 8"}, {"HEAD_SHA": "main"}):
                with mock.patch.dict(os.environ, {**env, **bad}), self.assertRaises(SystemExit):
                    vp.main(["verify_preview.py", "settle"])
            self.assertEqual(settle.call_count, 1)


class SweeperTests(unittest.TestCase):
    def status(self, state="pending", age=timedelta(hours=1)):
        created = (NOW - age).isoformat().replace("+00:00", "Z")
        return [{"context": "other", "state": "success", "created_at": created},
                {"context": vp.CONTEXT, "state": state, "created_at": created}]

    def decide(self, statuses, current=pull()):
        return vp.sweep_one(PR, SOURCE, current, statuses, REPO["id"], NOW, timedelta(hours=12))

    def test_expired_pending_errors_and_fresh_pending_stays(self):
        self.assertEqual(self.decide(self.status(age=timedelta(hours=13))),
                         ("error", "Cloudflare did not publish this build within 12 hours"))
        self.assertIsNone(self.decide(self.status(age=timedelta(hours=11))))

    def test_deadline_boundary_is_strict(self):
        """06-054/06-058: exactly 12 h keeps `pending`; one second later it expires. The deadline is unchanged."""
        self.assertEqual(vp.DEADLINE_HOURS, 12)
        self.assertIsNone(self.decide(self.status(age=timedelta(hours=12))))
        self.assertEqual(self.decide(self.status(age=timedelta(hours=12, seconds=1)))[1], vp.EXPIRED.format(hours=12))

    def test_superseded_wins_over_expired_and_the_two_reasons_differ(self):
        """06-054: an old pending on a head that moved reports superseded, not timed out."""
        self.assertNotEqual(vp.SUPERSEDED, vp.EXPIRED.format(hours=12))
        for current in (pull(sha="c" * 40), pull(state="closed"), None):
            with self.subTest(current=current):
                self.assertEqual(self.decide(self.status(age=timedelta(days=2)), current), ("error", vp.SUPERSEDED))

    def test_superseded_or_closed_pending_errors_at_once(self):
        for current in (pull(sha="c" * 40), pull(state="closed"), None):
            with self.subTest(current=current):
                self.assertEqual(self.decide(self.status(), current), ("error", vp.SUPERSEDED))

    def test_terminal_or_missing_status_is_kept(self):
        for state in ("success", "failure", "error"):
            self.assertIsNone(self.decide(self.status(state=state, age=timedelta(days=3)), pull(state="closed")))
        self.assertIsNone(self.decide([]))

    def test_sweep_covers_open_heads_mirrors_and_recent_closures(self):
        old = "b" * 40
        closed_sha = "d" * 40
        statuses = {
            SOURCE: self.status(age=timedelta(hours=1)),
            old: self.status(age=timedelta(hours=1)),
            closed_sha: self.status(age=timedelta(minutes=5)),
            "e" * 40: self.status(age=timedelta(hours=30)),
        }
        closed = pull(state="closed", sha=closed_sha, number=400)
        stale_closed = dict(pull(state="closed", sha="e" * 40, number=401), updated_at="2026-12-01T00:00:00Z")
        same_repo = pull(sha="f" * 40, head_repo=REPO, number=402)

        def api(path):
            if "pulls?state=open" in path:
                return [pull(), same_repo]
            if "pulls?state=closed" in path:
                return [closed, stale_closed]
            if "matching-refs" in path:
                return [{"ref": f"refs/heads/pages-fork-pr-{PR}", "object": {"sha": MIRROR}}]
            if path.endswith(f"/git/commits/{MIRROR}"):
                return {"message": MESSAGE.replace(SOURCE, old)}
            if "/statuses" in path:
                return statuses.get(path.split("/commits/")[1].split("/")[0], [])
            if path.endswith(f"/pulls/{PR}"):
                return pull()
            if path.endswith("/pulls/400"):
                return closed
            raise AssertionError(path)

        posted = []
        changed, unresolved = vp.sweep(REPO["full_name"], REPO["id"], NOW, timedelta(hours=12), api=api,
                                       publish=lambda repo, sha, state, description, target: posted.append((sha, state)))
        self.assertEqual(unresolved, [])
        self.assertEqual(sorted(posted), sorted([(old, "error"), (closed_sha, "error")]))
        self.assertEqual({c[0] for c in changed}, {PR, 400})


if __name__ == "__main__":
    unittest.main()
