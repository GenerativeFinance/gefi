"""#968 scope 2: the baseline arithmetic, and that a saved fetch reproduces the same table offline."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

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
                                           "conclusion": "success", "event": "push"} for i in range(2)] if page <= 2 else []}
            return {"total_count": len(RUNS[0]["jobs"]), "jobs": RUNS[0]["jobs"]}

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


if __name__ == "__main__":
    unittest.main()
