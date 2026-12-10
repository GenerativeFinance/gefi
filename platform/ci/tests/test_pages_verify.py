import copy
import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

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

    def __init__(self, message=MESSAGE, pulls=(pull(),), marker=SOURCE + "\n", smoke=True):
        self.message, self.pulls, self.marker_body, self.smoke_result = message, list(pulls), marker, smoke
        self.posted, self.smoked, self.markers = [], [], []

    def api(self, path):
        if path.endswith(f"/git/commits/{MIRROR}"):
            return {"message": self.message}
        if path.endswith(f"/pulls/{PR}"):
            return self.pulls.pop(0) if len(self.pulls) > 1 else self.pulls[0]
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
        changed = vp.sweep(REPO["full_name"], REPO["id"], NOW, timedelta(hours=12), api=api,
                           publish=lambda repo, sha, state, description, target: posted.append((sha, state)))
        self.assertEqual(sorted(posted), sorted([(old, "error"), (closed_sha, "error")]))
        self.assertEqual({c[0] for c in changed}, {PR, 400})


if __name__ == "__main__":
    unittest.main()
