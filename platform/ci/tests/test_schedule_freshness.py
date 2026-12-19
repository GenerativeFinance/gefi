"""#970: a scheduled workflow's last tick is checked for a run, without relying on the schedule itself."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import tempfile
import unittest

import schedule_freshness as sf

NOW = datetime(2026, 12, 14, 18, 0, tzinfo=timezone.utc)  # a Monday
WEEKLY = """name: weekly
on:
  pull_request:
  schedule:
    # Monday morning
    - cron: "23 5 * * 1"
  workflow_dispatch:
jobs: {}
"""


def run(created, event="schedule", conclusion="success", ident=1):
    return {"id": ident, "event": event, "created_at": created, "status": "completed", "conclusion": conclusion}


class ScheduleFreshnessTests(unittest.TestCase):
    def assess(self, files, runs, now=NOW, grace=timedelta(hours=6)):
        with tempfile.TemporaryDirectory() as directory:
            for name, text in files.items():
                (Path(directory) / name).write_text(text)
            return sf.assess(directory, runs, now, grace)

    def test_crons_are_read_only_under_schedule(self):
        self.assertEqual(sf.crons(WEEKLY), ["23 5 * * 1"])
        self.assertEqual(sf.crons(WEEKLY.replace('    - cron: "23 5 * * 1"', "    - cron: '17 3 * * 1'\n    - cron: 0 0 1 * *")),
                         ["17 3 * * 1", "0 0 1 * *"])
        self.assertEqual(sf.crons("on:\n  push:\n"), [])

    def test_last_tick(self):
        self.assertEqual(sf.last_tick("23 5 * * 1", NOW), datetime(2026, 12, 14, 5, 23, tzinfo=timezone.utc))
        self.assertEqual(sf.last_tick("23 5 * * 1", datetime(2026, 12, 14, 5, 22, tzinfo=timezone.utc)),
                         datetime(2026, 12, 7, 5, 23, tzinfo=timezone.utc))
        self.assertEqual(sf.last_tick("41 * * * *", NOW), datetime(2026, 12, 14, 17, 41, tzinfo=timezone.utc))
        self.assertEqual(sf.last_tick("0 0 * * 0,7", NOW), datetime(2026, 12, 13, 0, 0, tzinfo=timezone.utc))
        for unsupported in ("*/5 * * * *", "0 9 * * MON", "0 9-17 * * *", "@daily", "61 * * * *"):
            with self.subTest(cron=unsupported):
                self.assertIsNone(sf.parse(unsupported))

    def test_a_run_after_the_tick_is_fresh_and_keeps_its_conclusion(self):
        rows = self.assess({"w.yml": WEEKLY}, {"w.yml": {"workflow_runs": [run("2026-12-14T06:40:00Z", conclusion="failure")]}})
        self.assertEqual(rows, [{"workflow": "w.yml", "cron": "23 5 * * 1", "tick": "2026-12-14T05:23Z", "status": "fresh",
                                 "run_id": 1, "created_at": "2026-12-14T06:40:00Z", "run_status": "completed",
                                 "conclusion": "failure", "delay_minutes": 77.0}])

    def test_no_run_since_the_tick_is_missed_even_with_older_or_other_runs(self):
        listing = {"w.yml": {"workflow_runs": [run("2026-12-07T13:42:35Z", ident=7), run("2026-12-14T09:00:00Z", event="push")]}}
        [row] = self.assess({"w.yml": WEEKLY}, listing)
        self.assertEqual(row["status"], "missed")
        self.assertEqual(row["last_run"], {"id": 7, "created_at": "2026-12-07T13:42:35Z", "conclusion": "success"})
        [row] = self.assess({"w.yml": WEEKLY}, {})
        self.assertEqual((row["status"], row["note"]), ("missed", "no runs listing was given for this workflow"))

    def test_grace_period_moves_the_tick_back(self):
        early = datetime(2026, 12, 14, 7, 0, tzinfo=timezone.utc)
        [row] = self.assess({"w.yml": WEEKLY}, {"w.yml": {"workflow_runs": [run("2026-12-07T06:00:00Z")]}}, now=early)
        self.assertEqual((row["tick"], row["status"]), ("2026-12-07T05:23Z", "fresh"))

    def test_an_unsupported_cron_is_never_fresh(self):
        text = WEEKLY.replace('"23 5 * * 1"', '"*/30 * * * *"')
        [row] = self.assess({"w.yml": text}, {"w.yml": {"workflow_runs": [run("2026-12-14T17:00:00Z")]}})
        self.assertEqual(row["status"], "unsupported_cron")

    def test_command_line_fails_on_missed_only_when_asked(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "w.yml").write_text(WEEKLY)
            runs = Path(directory) / "runs.json"
            runs.write_text(json.dumps({}))
            base = [str(runs), "--workflows", directory, "--now", "2026-12-14T18:00:00Z"]
            import contextlib, io
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(sf.main(base), 0)
                self.assertEqual(sf.main(base + ["--fail-on-missed"]), 1)
            self.assertIn('"status": "missed"', out.getvalue())

    def test_every_repository_schedule_is_supported(self):
        for path in sf.WORKFLOWS.glob("*.y*ml"):
            for expr in sf.crons(path.read_text()):
                with self.subTest(workflow=path.name, cron=expr):
                    self.assertIsNotNone(sf.parse(expr))


if __name__ == "__main__":
    unittest.main()
