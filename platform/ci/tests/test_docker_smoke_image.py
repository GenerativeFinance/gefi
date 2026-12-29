"""The container smoke test fetches its pinned database image from another registry when one refuses the runner, and explains a failure."""
import http.server
import importlib.util
import json
import subprocess
import threading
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


class FailureTests(unittest.TestCase):
    def test_every_question_is_answered_even_when_one_cannot_be(self):
        asked, said = [], []

        def run(arguments):
            asked.append(arguments)
            if "exec" in arguments:
                raise subprocess.TimeoutExpired(arguments, 20)
            return "x" * 7000 + "the end\n"

        self.assertIsNone(smoke.explain_failure(["compose"], run, lambda text, flush: said.append(text)))
        self.assertEqual(len(asked), 6)
        self.assertTrue(all(arguments[0] == "compose" for arguments in asked))
        self.assertIn("--- seen from the API container\nnot available: TimeoutExpired", said)
        self.assertTrue(all(len(text) < 6100 for text in said))
        self.assertEqual(sum(text.endswith("the end") for text in said), 5)

    def test_it_only_reads_from_the_stack(self):
        asked = []
        smoke.explain_failure(["compose"], lambda arguments: asked.append(arguments[1]) or "", lambda *_, **__: None)
        self.assertEqual(set(asked), {"ps", "exec", "logs"})

    def test_a_failed_run_stays_failed_and_is_explained_before_the_stack_is_removed(self):
        text = (PLATFORM / "scripts/docker-smoke.py").read_text()
        order = [text.index(part) for part in ('record["status"] = "failed"', "explain_failure(compose, lambda", "return 1\n", 'command("cleanup"')]
        self.assertEqual(order, sorted(order))

    def test_the_probe_reports_an_answer_and_a_refusal(self):
        class Ready(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200 if self.path == "/ready" else 404)
                self.end_headers()
                self.wfile.write(b"ready")

            def log_message(self, *_):
                pass

        with http.server.HTTPServer(("127.0.0.1", 0), Ready) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            probe = smoke.PROBE.replace("'quant', 8090", f"'127.0.0.1', {server.server_port}").replace("'verifier', 8092", "'127.0.0.1', 1")
            result = subprocess.run(["node", "-e", probe], capture_output=True, text=True, timeout=20)
            server.shutdown()
        self.assertEqual(result.returncode, 0, result.stderr)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual([row["body"] for row in rows if row.get("status") == 200], ["ready"])
        self.assertEqual(len([row for row in rows if "error" in row]), 1)


if __name__ == "__main__":
    unittest.main()
