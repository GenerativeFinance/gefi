import subprocess
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "infra" / "pages"))
from preview_wait import published, wait


class Clock:
    def __init__(self):
        self.seconds = 0

    def now(self):
        return self.seconds

    def sleep(self, seconds):
        self.seconds += seconds


class PreviewWaitTests(unittest.TestCase):
    def test_exceeds_old_budget_then_publishes(self):
        clock = Clock()
        state = wait(lambda: clock.now() >= 3600, lambda: True, now=clock.now, sleep=clock.sleep)
        self.assertEqual((state, clock.now()), ("published", 3600))

    def test_old_or_missing_marker_stays_pending_until_exact_deadline(self):
        clock = Clock()
        sha = "f" * 40
        stale = subprocess.CompletedProcess([], 0, (("1" * 40) + "\n200").encode())
        missing = subprocess.CompletedProcess([], 22, b"\n404")
        with patch("preview_wait.subprocess.run", side_effect=lambda *_args, **_kwargs: (
            stale if int(clock.now() // 45) % 2 else missing
        )):
            state = wait(lambda: published("https://example.invalid/marker", sha), lambda: True,
                         now=clock.now, sleep=clock.sleep)
        self.assertEqual((state, clock.now()), ("waiting", 7200))

    def test_stale_or_closed_pr_releases_the_slot(self):
        clock = Clock()
        result = wait(lambda: False, lambda: clock.now() < 300, now=clock.now, sleep=clock.sleep)
        self.assertEqual(result, "superseded")
        self.assertLess(clock.now(), 360)

    def test_only_exact_sha_from_successful_direct_response_is_accepted(self):
        sha = "f" * 40
        for body, code, exit_code, expected in [
            (sha + "\n", "200", 0, True), (sha, "302", 0, False),
            (sha + "0", "200", 0, False), (sha, "200", 63, False),
        ]:
            with self.subTest(code=code, body=body, exit_code=exit_code):
                response = subprocess.CompletedProcess([], exit_code, f"{body}\n{code}".encode())
                with patch("preview_wait.subprocess.run", return_value=response):
                    self.assertEqual(published("https://example.invalid/marker", sha), expected)


if __name__ == "__main__":
    unittest.main()
