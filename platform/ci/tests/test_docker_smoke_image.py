"""The container smoke test fetches its pinned database image from another registry when one refuses the runner."""
import importlib.util
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("docker_smoke", PLATFORM / "scripts/docker-smoke.py")
smoke = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(smoke)
DIGEST = "sha256:" + "a" * 64
PINNED = f"postgres:16-alpine@{DIGEST}"
ALL = [f"{source}@{DIGEST}" for source in smoke.DATABASE_SOURCES]


class DatabaseImageTests(unittest.TestCase):
    def fetch(self, refuse, pinned=PINNED):
        calls, waits = [], []

        def pull(reference):
            calls.append(reference)
            return len(calls) not in refuse

        try:
            return smoke.fetch_database_image(pinned, pull, waits.append), calls, waits
        except RuntimeError as error:
            return error, calls, waits

    def test_uses_docker_hub_when_it_answers(self):
        self.assertEqual(self.fetch([]), (ALL[0], ALL[:1], [0]))

    def test_each_refusal_moves_to_the_next_source_with_the_same_digest(self):
        self.assertEqual(self.fetch([1]), (ALL[1], ALL[:2], [0]))
        self.assertEqual(self.fetch([1, 2]), (ALL[2], ALL, [0]))

    def test_tries_every_source_twice_and_then_fails(self):
        self.assertEqual(self.fetch([1, 2, 3])[0], ALL[0])
        error, calls, waits = self.fetch(range(1, 7))
        self.assertIn("This is not a test failure", str(error))
        self.assertEqual((calls, waits), (ALL * 2, [0, 5]))

    def test_refuses_an_image_that_is_not_pinned_by_digest(self):
        for bad in ("postgres:16-alpine", f"other:1@{DIGEST}", "postgres:16@sha256:abc", PINNED + "0"):
            error, calls, _ = self.fetch([], bad)
            self.assertIn("must pin postgres by digest", str(error), bad)
            self.assertEqual(calls, [])

    def test_the_compose_file_pins_an_image_it_accepts(self):
        line = next(line for line in (PLATFORM / "infra/docker/docker-compose.yml").read_text().splitlines() if "image: postgres" in line)
        self.assertTrue(smoke.fetch_database_image(line.split("image: ")[1].strip(), lambda _: True).startswith(ALL[0].split("@")[0]))

    def test_the_stack_starts_with_the_fetched_image(self):
        text = (PLATFORM / "scripts/docker-smoke.py").read_text()
        self.assertLess(text.index('compose += ["--file", str(override)]'), text.index('command("startup"'))


if __name__ == "__main__":
    unittest.main()
