"""#968 scope 2: the baseline arithmetic, and that a saved fetch reproduces the same table offline."""
import contextlib
import email.message
import http.client
import io
import json
from pathlib import Path
import tempfile
import unittest
import urllib.error

import actions_baseline as baseline


def run(created, updated, conclusion, jobs):
    return {"id": hash((created, updated)) & 0xFFFF, "created_at": created, "updated_at": updated, "conclusion": conclusion, "jobs": jobs}


def job(name, started, completed, conclusion="success"):
    return {"name": name, "started_at": started, "completed_at": completed, "conclusion": conclusion}


RUNS = [
    run("2026-12-08T10:00:00Z", "2026-12-08T10:12:00Z", "success", [
        job("Platform / TypeScript", "2026-12-08T10:01:00Z", "2026-12-08T10:09:00Z"),
        job("Platform / Python", "2026-12-08T10:00:30Z", "2026-12-08T10:03:30Z"),
        job("Platform / Genuine native proof", None, None, "skipped"),
        job("Platform / Required", "2026-12-08T10:10:00Z", "2026-12-08T10:11:00Z")]),
    run("2026-12-08T11:00:00Z", "2026-12-08T11:02:00Z", "cancelled", [
        job("Platform / TypeScript", "2026-12-08T11:00:00Z", "2026-12-08T11:02:00Z", "cancelled"),
        job("Platform / Required", "2026-12-08T11:02:00Z", "2026-12-08T11:02:00Z", "cancelled")]),
]


class BaselineTests(unittest.TestCase):
    def test_definitions(self):
        row = baseline.summarize(RUNS)
        # Job-min: 8 + 3 + 1 (Required) in the first run, 2 + 0 in the cancelled one; skipped jobs never count.
        self.assertEqual(row["job_min"], 14.0)
        self.assertEqual((row["cancelled_runs"], row["cancelled_job_min"]), (1, 2.0))
        self.assertEqual((row["wall_p50"], row["wall_p95"]), (2.0, 12.0))
        # Queue excludes Required: 1.0, 0.5, 0.0 -> nearest-rank p50 0.5, p95 1.0.
        self.assertEqual((row["queue_p50"], row["queue_p95"]), (0.5, 1.0))
        self.assertEqual((row["required_n"], row["required_p50"], row["required_p95"]), (2, 2.0, 11.0))
        self.assertEqual(row["from"], "2026-12-08T10:00:00Z")
        # Required in the cancelled run is a cancellation, not a failed assertion; only the first run's is a success.
        self.assertEqual((row["required_success_n"], row["required_success_p50"], row["required_failure_n"], row["required_in_cancelled_runs"]),
                         (1, 11.0, 0, 1))

    def test_nearest_rank(self):
        self.assertIsNone(baseline.nearest_rank([], 50))
        self.assertEqual(baseline.nearest_rank([5, 1, 3, 2, 4], 50), 3)
        self.assertEqual(baseline.nearest_rank(list(range(1, 101)), 95), 95)
        self.assertEqual(baseline.nearest_rank([7], 95), 7)

    def test_fetch_pages_and_saved_data_reproduces_the_table(self):
        calls = []

        def get(path, token):
            calls.append(path)
            if "/workflows/" in path:
                page = int(path.rsplit("page=", 1)[1])
                return {"workflow_runs": [{"id": page * 10 + i, "created_at": RUNS[0]["created_at"], "updated_at": RUNS[0]["updated_at"],
                                           "conclusion": "success", "status": "completed", "event": "push"} for i in range(2)] if page <= 2 else []}
            # As the API returns them: jobs that ran carry a runner and steps; skipped jobs carry neither.
            jobs = [job | ({"runner_id": 0, "runner_name": None, "steps": []} if job["conclusion"] == "skipped"
                           else {"runner_id": 7, "runner_name": "GitHub Actions 7", "steps": [{"number": 1}]}) for job in RUNS[0]["jobs"]]
            return {"total_count": len(jobs), "jobs": jobs}

        data = baseline.fetch("o/r", 3, None, get=get)
        for workflow in baseline.WORKFLOWS:
            for event in baseline.EVENTS:
                self.assertEqual(len(data["workflows"][workflow][event]), 3)
        self.assertTrue(all(path.startswith("/repos/o/r/actions/") for path in calls), "GET paths only under the repository")
        self.assertTrue(any("filter=latest" in path for path in calls))
        with tempfile.TemporaryDirectory() as directory:
            saved = Path(directory) / "runs.json"
            saved.write_text(json.dumps(data))
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(baseline.main(["--from", str(saved), "--json"]), 0)
        table = json.loads(output.getvalue())
        self.assertEqual(table, baseline.baseline(data))
        self.assertEqual(table["platform-ci.yml"]["push"]["job_min"], 3 * 12.0)


ALLOCATION = json.loads((Path(__file__).with_name("fixtures") / "actions-allocation-runs.json").read_text())["cases"]


class AllocationTests(unittest.TestCase):
    """#968: jobs cancelled before a runner was allocated are wall time, not runner time, and not queue samples."""

    def test_unallocated_cancelled_jobs_add_no_runner_minutes(self):
        row = baseline.summarize(ALLOCATION["cancelled-run"])
        # Runner time: TypeScript 12 s, Live contracts 12 s, Financial 14 s, Python 12 s, Required 29 s = 79 s.
        self.assertEqual((row["job_min"], row["cancelled_job_min"]), (round(79 / 60, 1), round(79 / 60, 1)))
        # Rust waited 12 s and Exact artifact release 0 s without a runner: reported apart, not counted above.
        self.assertEqual((row["unallocated_jobs"], row["unallocated_wall_min"]), (2, 0.2))
        self.assertEqual(row["allocation_unknown_jobs"], 0)
        # Queue: the four allocated non-Required jobs, each 3 s after the run was created; Rust is not a sample.
        self.assertEqual((row["queue_n"], row["queue_p50"], row["queue_p95"]), (4, 0.05, 0.05))
        self.assertEqual((row["required_n"], row["required_p50"]), (1, 0.82))
        # Required concluded failure here only because the run was cancelled.
        self.assertEqual((row["required_success_n"], row["required_failure_n"], row["required_in_cancelled_runs"]), (0, 0, 1))
        self.assertEqual([baseline.allocated(job) for job in ALLOCATION["cancelled-run"][0]["jobs"]],
                         [True, True, True, True, False, False, True, False])

    def test_a_failed_assertion_is_not_a_cancellation(self):
        failing = [dict(ALLOCATION["cancelled-run"][0], id=4, conclusion="failure")]
        row = baseline.summarize(failing)
        self.assertEqual((row["required_success_n"], row["required_failure_n"], row["required_in_cancelled_runs"]), (0, 1, 0))
        self.assertIn("-/- (0; 1; 0)", baseline.render({"platform-ci.yml": {"push": row}}))

    def test_blank_or_reversed_times_give_no_minutes_and_are_counted(self):
        row = baseline.summarize(ALLOCATION["blank-times"])
        # Only Python has a usable start and finish (10 min). Rust has no start, TypeScript no finish, Containers
        # finishes before it starts, and Live contracts never got a runner and has neither.
        self.assertEqual(row["job_min"], 10.0)
        self.assertEqual(row["blank_time_jobs"], 4)
        self.assertEqual((row["unallocated_jobs"], row["unallocated_wall_min"]), (1, 0.0))
        # Queue samples need a start: Python 2, TypeScript 4, Containers 6 minutes after creation.
        self.assertEqual((row["queue_n"], row["queue_p50"], row["queue_p95"]), (3, 4.0, 6.0))

    def test_saves_without_runner_fields_keep_the_old_count_and_say_so(self):
        row = baseline.summarize(ALLOCATION["legacy"])
        self.assertEqual((row["job_min"], row["allocation_unknown_jobs"], row["unallocated_jobs"]), (5.0, 1, 0))
        self.assertIn("unknown (1 jobs)", baseline.render({"platform-ci.yml": {"push": row}}))

    def test_a_rerun_is_counted_at_its_latest_attempt_and_says_so(self):
        # Session 03's review of #1180: jobs are read with filter=latest, so an earlier attempt's allocated minutes are
        # not in job-min. The row counts such runs and the table names them instead of implying full coverage.
        first = dict(ALLOCATION["cancelled-run"][0], run_attempt=1)
        rerun = dict(first, id=first["id"] + 1, run_attempt=2)
        row = baseline.summarize([first, rerun])
        self.assertEqual((row["rerun_runs"], row["attempt_unknown_runs"]), (1, 0))
        self.assertEqual(row["job_min"], round(2 * 79 / 60, 1))  # the latest attempt's jobs only, once per run
        self.assertIn("platform-ci.yml push: 1 re-run runs; their figures cover the latest attempt only.",
                      baseline.render({"platform-ci.yml": {"push": row}}))
        clean = baseline.summarize([first])
        self.assertEqual(clean["rerun_runs"], 0)
        self.assertNotIn("re-run", baseline.render({"platform-ci.yml": {"push": clean}}))
        self.assertEqual(baseline.summarize(ALLOCATION["legacy"])["attempt_unknown_runs"], len(ALLOCATION["legacy"]))

    def test_fetch_keeps_the_runner_fields(self):
        api_jobs = [{"id": 1, "name": "Platform / Rust", "conclusion": "cancelled", "created_at": "2026-12-09T12:18:35Z",
                     "started_at": "2026-12-09T12:18:35Z", "completed_at": "2026-12-09T12:18:47Z", "runner_id": 0, "runner_name": "",
                     "steps": [], "labels": ["ubuntu-24.04"]}]

        def get(path, token):
            if "/workflows/" in path:
                return {"workflow_runs": [{"id": 9, "status": "completed", "conclusion": "cancelled", "event": "push",
                                           "created_at": "2026-12-09T12:18:34Z", "updated_at": "2026-12-09T12:19:24Z"}]
                        if path.endswith("page=1") else []}
            return {"total_count": 1, "jobs": api_jobs}

        kept = baseline.fetch("o/r", 1, None, get=get)["workflows"]["platform-ci.yml"]["push"][0]["jobs"][0]
        self.assertEqual({key: kept[key] for key in ("runner_id", "runner_name", "steps", "created_at")},
                         {"runner_id": 0, "runner_name": "", "steps": 0, "created_at": "2026-12-09T12:18:35Z"})
        self.assertFalse(baseline.allocated(kept))


class _Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def http_error(code, headers=None, body=b""):
    message = email.message.Message()
    for key, value in (headers or {}).items():
        message[key] = value
    return urllib.error.HTTPError("https://api.github.com/x", code, "error", message, io.BytesIO(body))


def opener(*outcomes):
    """A fake urlopen that raises or answers each outcome in turn and records every call."""
    calls = []

    def open_(request, timeout):
        calls.append(request.full_url)
        outcome = outcomes[min(len(calls), len(outcomes)) - 1]
        if isinstance(outcome, BaseException):
            raise outcome
        return _Response(json.dumps(outcome).encode())
    return open_, calls


class RetryTests(unittest.TestCase):
    def get(self, *outcomes, now=1_000.0, **kwargs):
        open_, calls = opener(*outcomes)
        sleeps = []
        result = baseline._get("/repos/o/r/x", None, opener=open_, sleep=sleeps.append, clock=lambda: now, **kwargs)
        return result, calls, sleeps

    def test_recovers_from_transient_502_and_network_errors(self):
        result, calls, sleeps = self.get(http_error(502), urllib.error.URLError("reset"), TimeoutError(),
                                         http.client.IncompleteRead(b"{"), {"ok": 1})
        self.assertEqual((result, len(calls), sleeps), ({"ok": 1}, 5, [1, 2, 4, 8]))

    def test_gives_up_after_the_attempt_limit(self):
        open_, calls = opener(http_error(502))
        sleeps = []
        with self.assertRaises(urllib.error.HTTPError) as caught:
            baseline._get("/repos/o/r/x", None, opener=open_, sleep=sleeps.append, clock=lambda: 0.0)
        self.assertEqual(caught.exception.code, 502)
        self.assertEqual((len(calls), sleeps), (baseline.ATTEMPTS, [1, 2, 4, 8]))
        open_, calls = opener(urllib.error.URLError("down"))
        with self.assertRaises(urllib.error.URLError):
            baseline._get("/repos/o/r/x", None, opener=open_, sleep=lambda s: None, attempts=2)
        self.assertEqual(len(calls), 2)

    def test_non_retryable_errors_raise_at_once(self):
        for error in (http_error(404), http_error(401), http_error(422), http_error(403, body=b'{"message":"Resource not accessible"}')):
            open_, calls = opener(error, {"ok": 1})
            sleeps = []
            with self.assertRaises(urllib.error.HTTPError):
                baseline._get("/repos/o/r/x", None, opener=open_, sleep=sleeps.append)
            self.assertEqual((len(calls), sleeps), (1, []), error.code)

    def test_secondary_and_primary_limits_wait_as_github_asks(self):
        # retry-after wins; then x-ratelimit-reset when remaining is 0; then at least a minute for a secondary limit.
        cases = [(http_error(403, {"retry-after": "30"}), 30.0),
                 (http_error(429, {"retry-after": "5"}), 5.0),
                 (http_error(403, {"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1120"}), 120.0),
                 (http_error(403, body=b'{"message":"You have exceeded a secondary rate limit."}'), 60.0)]
        for error, wait in cases:
            result, calls, sleeps = self.get(error, {"ok": 1})
            self.assertEqual((result, len(calls), sleeps), ({"ok": 1}, 2, [wait]))

    def test_a_wait_beyond_the_cap_raises_instead_of_sleeping(self):
        open_, calls = opener(http_error(403, {"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(1_000 + 3_600)}))
        sleeps = []
        with self.assertRaises(urllib.error.HTTPError):
            baseline._get("/repos/o/r/x", None, opener=open_, sleep=sleeps.append, clock=lambda: 1_000.0)
        self.assertEqual((len(calls), sleeps), (1, []))


class CompletedListTests(unittest.TestCase):
    """#968: the `status=completed` list omitted run 48300233016 (completed, cancelled, attempt 1).

    Observed responses for platform-ci.yml, event=push, created=2026-12-09T12:18:00Z..12:19:00Z:
    with `status=completed`, only 48300267266; without it, 48300267266 and 48300233016, both `completed`.
    """

    def test_lists_without_the_status_filter_and_keeps_completed_runs_once(self):
        observed = [{"id": 48300267266, "status": "completed", "conclusion": "cancelled"},
                    {"id": 48300233016, "status": "completed", "conclusion": "cancelled"}]
        in_progress = {"id": 48300299999, "status": "in_progress", "conclusion": None}
        stamps = {"created_at": "2026-12-09T12:18:34Z", "updated_at": "2026-12-09T12:19:24Z", "event": "push"}
        paths = []

        def get(path, token):
            paths.append(path)
            if "/jobs" in path:
                return {"total_count": 0, "jobs": []}
            if "status=completed" in path:  # what the filtered endpoint returned
                return {"workflow_runs": [observed[0] | stamps] if "page=1&" in path or path.endswith("page=1") else []}
            page = int(path.rsplit("page=", 1)[1])
            # Page 2 repeats a run, as page drift does while new runs arrive.
            pages = {1: [in_progress, *observed], 2: [observed[1]]}
            return {"workflow_runs": [run | stamps for run in pages.get(page, [])]}

        data = baseline.fetch("o/r", 5, None, get=get)
        ids = [run["id"] for run in data["workflows"]["platform-ci.yml"]["push"]]
        self.assertEqual(ids, [48300267266, 48300233016])
        self.assertFalse(any("status=" in path for path in paths if "/workflows/" in path))


if __name__ == "__main__":
    unittest.main()
