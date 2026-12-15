"""#1219 T11: the readiness-call interface the deploy job will use once #93 settles its credential.

cloudflare_readiness.py is run against a local server that answers like the Worker's `/_ready`: ready, not ready
then ready, hidden (404), wrong role, malformed or contradictory bodies, a redirect, and an unreachable port. The key
travels only in the header, is never printed, and must come from the environment. A workflow guard records that no
workflow calls the checker yet: wiring it into deploy-cloudflare.yml is S05's step after the #93 decision, and this
test is the one to update when that happens.
"""
import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
import socket
import threading
import unittest

import cloudflare_readiness as readiness

ROOT = Path(__file__).resolve().parents[3]
KEY = "fixture-readiness-key"
READY = {"ok": True, "worker": "gefi-api", "role": "staging", "checks": {"d1": "ready", "auth": "ready"}}
NOT_READY = {"ok": False, "worker": "gefi-api", "role": "staging", "checks": {"d1": "ready", "auth": "failed", "compliance": "missing"}}
HIDDEN = {"ok": False, "error": "not_found", "path": "/_ready"}


class Server:
    """Answers each request with the next scripted (status, body, headers); records the readiness header it saw."""

    def __init__(self, script):
        self.script, self.seen = list(script), []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                owner.seen.append(self.headers.get(readiness.HEADER))
                status, body, headers = owner.script.pop(0) if len(owner.script) > 1 else owner.script[0]
                data = body if isinstance(body, bytes) else json.dumps(body).encode()
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}/_ready"

    def __enter__(self):
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()


def run(script, role=None, attempts=3):
    with Server(script) as server:
        result = readiness.check(server.url, KEY, attempts, 0, role, timeout=5, sleep=lambda _: None)
    return result, server.seen


class ReadinessCheckTests(unittest.TestCase):
    def test_ready_on_first_attempt_sends_key_in_header(self):
        result, seen = run([(200, READY, {})], role="staging")
        self.assertEqual((result["ready"], result["reason"], result["attempts"]), (True, "ready", 1))
        self.assertEqual(seen, [KEY])

    def test_not_ready_is_retried_and_names_only_checks(self):
        result, seen = run([(503, NOT_READY, {}), (200, READY, {})])
        self.assertEqual((result["ready"], result["attempts"]), (True, 2))
        self.assertEqual(result["history"][0]["reason"], "not_ready")
        self.assertEqual(json.loads(result["history"][0]["detail"]), {"auth": "failed", "compliance": "missing"})

    def test_not_ready_after_every_attempt_fails(self):
        result, seen = run([(503, NOT_READY, {})], attempts=3)
        self.assertEqual((result["ready"], result["reason"], result["attempts"], len(seen)), (False, "not_ready", 3, 3))

    def test_hidden_route_is_not_retried(self):
        result, seen = run([(404, HIDDEN, {})], attempts=6)
        self.assertEqual((result["ready"], result["reason"], len(seen)), (False, "hidden", 1))

    def test_wrong_role_fails_without_retry(self):
        result, seen = run([(200, {**READY, "role": "regional"}, {})], role="edge", attempts=4)
        self.assertEqual((result["ready"], result["reason"], len(seen)), (False, "wrong_role", 1))

    def test_redirect_is_not_followed(self):
        result, seen = run([(302, b"", {"Location": "https://example.invalid/_ready"})], attempts=1)
        self.assertEqual((result["ready"], result["reason"]), (False, "http_status"))

    def test_unreachable(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        result = readiness.check(f"http://127.0.0.1:{port}/_ready", KEY, 2, 0, timeout=2, sleep=lambda _: None)
        self.assertEqual((result["ready"], result["reason"], result["attempts"]), (False, "unreachable", 2))

    def test_malformed_and_contradictory_bodies_are_not_ready(self):
        cases = {
            "not json": (200, b"<html>ok</html>"),
            "no checks": (200, {"ok": True}),
            "empty checks": (200, {"ok": True, "checks": {}}),
            "unknown state": (200, {"ok": True, "checks": {"d1": "fine"}}),
            "200 with a failed check": (200, {"ok": True, "checks": {"d1": "failed"}}),
            "200 with ok false": (200, {"ok": False, "checks": {"d1": "ready"}}),
            "503 with ok true": (503, {"ok": True, "checks": {"d1": "ready"}}),
            "503 with all ready": (503, {"ok": False, "checks": {"d1": "ready"}}),
            "ok as a string": (200, {"ok": "true", "checks": {"d1": "ready"}}),
            "a list": (200, [READY]),
        }
        for label, (status, body) in cases.items():
            with self.subTest(label):
                ready, reason, _ = readiness.classify(status, body if isinstance(body, bytes) else json.dumps(body).encode())
                self.assertFalse(ready)
                self.assertEqual(reason, "malformed_json")

    def test_other_statuses(self):
        for status in (401, 500, 502):
            with self.subTest(status):
                self.assertEqual(readiness.classify(status, b"{}")[:2], (False, "http_status"))


class CommandLineTests(unittest.TestCase):
    def test_key_comes_from_the_environment_and_is_never_printed(self):
        with Server([(503, NOT_READY, {}), (200, READY, {})]) as server:
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = readiness.main(["--url", server.url, "--role", "staging", "--delay", "0"], {"GEFI_READINESS_KEY": KEY})
        self.assertEqual(code, 0)
        self.assertEqual(server.seen, [KEY, KEY])
        self.assertNotIn(KEY, out.getvalue())
        self.assertTrue(json.loads(out.getvalue())["ready"])

    def test_missing_key_is_a_usage_error_before_any_request(self):
        with Server([(200, READY, {})]) as server:
            for environ in ({}, {"GEFI_READINESS_KEY": ""}):
                with self.subTest(environ=environ), contextlib.redirect_stderr(io.StringIO()):
                    with self.assertRaises(SystemExit) as raised:
                        readiness.main(["--url", server.url], environ)
                    self.assertEqual(raised.exception.code, 2)
        self.assertEqual(server.seen, [])

    def test_no_key_argument_exists(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            readiness.main(["--url", "https://x/_ready", "--key", KEY], {"GEFI_READINESS_KEY": KEY})

    def test_hidden_exits_one(self):
        with Server([(404, HIDDEN, {})]) as server, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(readiness.main(["--url", server.url, "--delay", "0"], {"GEFI_READINESS_KEY": KEY}), 1)


class WorkflowStateTests(unittest.TestCase):
    """Pins the current state: the checker exists, no workflow calls it. Update this when S05 wires the step after #93."""

    def test_no_workflow_calls_readiness_yet(self):
        callers = [p.name for p in (ROOT / ".github" / "workflows").glob("*.y*ml") if "cloudflare_readiness" in p.read_text()]
        self.assertEqual(callers, [], "a workflow now calls readiness: replace this guard with a test that pins the step")

    def test_worker_route_and_header_match(self):
        source = (ROOT / "infrastructure/cloudflare/workers/api/src/handlers/readiness.ts").read_text()
        self.assertIn(f'export const READINESS_HEADER = "{readiness.HEADER}";', source)
        self.assertIn('export const READINESS_PATH = "/_ready";', source)
        for state in readiness.STATES:
            self.assertIn(f'"{state}"', source)


if __name__ == "__main__":
    unittest.main()
