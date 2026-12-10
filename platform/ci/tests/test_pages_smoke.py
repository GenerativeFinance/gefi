"""#965 task 13: the preview smoke (`infra/pages/smoke.mjs`) passes only when one deployment origin serves both the
landing page and the dashboard, plus its JS and the live /ready handler. Runs the real script with `node` against a
local synthetic server; its 5 s retry sleeps are replaced through a module hook, so no test waits."""
import http.server
import json
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

SMOKE = Path(__file__).resolve().parents[2] / "infra" / "pages" / "smoke.mjs"
NO_SLEEP = """
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === "node:timers/promises") return { url: "data:text/javascript,export const setTimeout = async () => {};", shortCircuit: true };
  return next(specifier, context);
}`));
"""


def page(title):
    return ("text/html; charset=utf-8",
            f'<html><head><title>{title}</title><script src="/_next/static/chunks/main.js?v=1&amp;x=2"></script></head></html>')


GOOD = {
    "/": (200, *page("GeFi")),
    "/home": (200, *page("Dashboard | GeFi")),
    "/dashboard": (200, *page("Dashboard | GeFi")),
    "/_next/static/chunks/main.js?v=1&x=2": (200, "application/javascript", "1"),
    "/ready": (200, "application/json", json.dumps({"service": "gefi-web", "ok": True})),
}


class Server:
    def __init__(self, routes):
        self.routes, self.hits = routes, []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                outer.hits.append(self.path)
                status, kind, body = outer.routes.get(self.path, (404, "text/plain", "missing"))
                self.send_response(status)
                if 300 <= status < 400:
                    self.send_header("Location", body)
                    body = ""
                self.send_header("Content-Type", kind)
                self.end_headers()
                self.wfile.write(body.encode())

            def log_message(self, *args):
                pass

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_port}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


class PreviewSmokeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.node = shutil.which("node")
        if not cls.node:
            raise RuntimeError("node is required: the Python lane must not skip tests")
        cls.tmp = tempfile.TemporaryDirectory()
        cls.hook = Path(cls.tmp.name) / "no-sleep.mjs"
        cls.hook.write_text(NO_SLEEP)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def smoke(self, changes=None, path="/deploy-path-is-ignored"):
        server = Server({**GOOD, **(changes or {})})
        try:
            done = subprocess.run([self.node, "--import", self.hook.as_uri(), str(SMOKE), server.url + path],
                                  capture_output=True, text=True, timeout=60)
        finally:
            server.close()
        return done, server

    def test_one_deployment_serving_landing_dashboard_js_and_ready_passes(self):
        done, server = self.smoke()
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn(f"passed at {server.url} (control API readiness HTTP 200)", done.stdout)
        self.assertEqual(server.hits.count("/"), 1)

    def test_control_api_down_is_reported_not_failed(self):
        done, _ = self.smoke({"/ready": (503, "application/json", json.dumps({"service": "gefi-web", "ok": False}))})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("readiness HTTP 503", done.stdout)

    def test_same_origin_redirect_is_followed(self):
        done, _ = self.smoke({"/dashboard": (308, "text/plain", "/home")})
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_failures_retry_six_times_then_fail(self):
        cases = {
            "dashboard resolved to the landing page": {"/home": (200, *page("GeFi")), "/dashboard": (200, *page("GeFi"))},
            "Pages routed a request to another origin": {"/home": (302, "text/plain", "https://other.gefi-pr-previews.pages.dev/home")},
            "HTTP status for /": {"/": (404, "text/plain", "missing")},
            "/home must be served by the canonical Next.js app": {"/home": (200, "text/html", "<title>Dashboard</title>")},
            "Next.js asset status": {"/_next/static/chunks/main.js?v=1&x=2": (404, "text/plain", "missing")},
            "expected the live Pages Function at /ready": {"/ready": (200, "application/json", json.dumps({"service": "other", "ok": True}))},
            "readiness status and payload disagree": {"/ready": (200, "application/json", json.dumps({"service": "gefi-web", "ok": False}))},
        }
        for message, change in cases.items():
            with self.subTest(message):
                done, server = self.smoke(change)
                self.assertNotEqual(done.returncode, 0)
                self.assertIn(message, done.stderr)
                self.assertEqual(server.hits.count("/"), 6, "verify() is attempted exactly six times")


if __name__ == "__main__":
    unittest.main()
