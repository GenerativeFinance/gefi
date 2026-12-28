"""#965 task 13: the preview smoke (`infra/pages/smoke.mjs`) passes only when one deployment origin serves both the
landing page and the dashboard, plus its JS and the live /ready handler. Runs the real script with `node` against a
local synthetic server; its 5 s retry sleeps are replaced through a module hook, so no test waits.

The 13 Dec CI research served three broken sites that the earlier script accepted: a dashboard whose own script was
missing, both dashboard routes redirected to one unavailable page, and a landing script of zero bytes. Each is a
failing case below, next to the routes, markers and budgets that now reject them."""
import http.server
import json
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

SMOKE = Path(__file__).resolve().parents[2] / "infra" / "pages" / "smoke.mjs"
APP = Path(__file__).resolve().parents[2] / "apps" / "web" / "src" / "app"
SHELL = Path(__file__).resolve().parents[2] / "apps" / "web" / "src" / "components" / "m8" / "shell.tsx"
NO_SLEEP = """
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === "node:timers/promises") return { url: "data:text/javascript,export const setTimeout = async () => {};", shortCircuit: true };
  return next(specifier, context);
}`));
"""


MAIN = "/_next/static/chunks/main.js?v=1&x=2"
# A route's own chunk, as Next.js names it; the landing page never references it.
HOME = "/_next/static/chunks/app/(workspace)/home/page-1b31da968fa9c8a0.js"


def page(title, more=""):
    return ("text/html; charset=utf-8",
            f'<html><head><title>{title}</title><script src="/_next/static/chunks/main.js?v=1&amp;x=2"></script>{more}</head></html>')


MARKED = '<main class="main" id="workspace-main" tabindex="-1"></main>'


def workspace(main=MARKED, scripts=(HOME,)):
    return page("Dashboard | GeFi", "".join(f'<script src="{src}" async=""></script>' for src in scripts) + main)


EVIDENCE = ("/evidence", "/evidence/execution", "/evidence/experiment", "/evidence/operation", "/evidence/proof-profile")
EVIDENCE_FILE = "/evidence/renewable/operation-on-time.json"

GOOD = {
    **{path: (200, *page("Evidence | GeFi")) for path in EVIDENCE},
    EVIDENCE_FILE: (200, "application/json", "{}"),
    "/": (200, *page("GeFi")),
    "/home": (200, *workspace()),
    "/dashboard": (200, *workspace()),
    MAIN: (200, "application/javascript", "1"),
    HOME: (200, "application/javascript; charset=utf-8", "2"),
    "/ready": (200, "application/json", json.dumps({"service": "gefi-web", "ok": True})),
}
UNAVAILABLE = {"/unavailable": (200, *page("Service unavailable"))}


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
        self.assertIn("alias, 5 evidence pages, 2 scripts and readiness", done.stdout)
        # The dashboard's own chunk is fetched, and a script both screens share is fetched once.
        self.assertEqual((server.hits.count(MAIN), server.hits.count(HOME)), (1, 1))

    def test_every_script_of_a_screen_is_requested_however_many(self):
        chunks = [f"/_next/static/chunks/{i}.js" for i in range(30)]
        served = {"/home": (200, *workspace(scripts=chunks)), **{c: (200, "text/javascript", "3") for c in chunks}}
        done, server = self.smoke(served)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("alias, 5 evidence pages, 32 scripts and readiness", done.stdout)
        self.assertEqual([server.hits.count(c) for c in chunks], [1] * 30)
        # The last one a page names counts as much as the first.
        done, _ = self.smoke({**served, chunks[-1]: (404, "text/plain", "missing")})
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(f"Next.js asset status for {chunks[-1]}", done.stderr)

    def test_control_api_down_is_reported_not_failed(self):
        done, _ = self.smoke({"/ready": (503, "application/json", json.dumps({"service": "gefi-web", "ok": False}))})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("readiness HTTP 503", done.stdout)

    def test_same_origin_redirect_is_followed(self):
        # The canonical app answers /dashboard with a 307 to /home (apps/web/next.config.ts).
        for status in (307, 308):
            done, _ = self.smoke({"/dashboard": (status, "text/plain", "/home")})
            self.assertEqual(done.returncode, 0, done.stderr)

    def test_workspace_marker_is_the_one_the_shell_renders(self):
        """The smoke looks for the shell's skip-link target; renaming it there must fail here, not on a preview."""
        marker = 'id="workspace-main"'
        self.assertIn(f"<main className=\"main\" {marker}", SHELL.read_text())
        self.assertIn(f"const WORKSPACE = /\\s{marker}/;", SMOKE.read_text())

    def test_every_evidence_page_of_the_app_is_opened(self):
        """A new page below /evidence must join the list, or a broken one would pass unseen. `[...missing]` has no one address."""
        pages = {"/" + "/".join(part for part in found.parent.relative_to(APP).parts if not part.startswith("("))
                 for found in APP.rglob("page.tsx")}
        self.assertEqual(sorted(path for path in pages if f"{path}/".startswith("/evidence/") and "[" not in path), sorted(EVIDENCE))
        done, server = self.smoke()
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual([server.hits.count(path) for path in (*EVIDENCE, EVIDENCE_FILE)], [1] * 6)

    def test_failures_retry_six_times_then_fail(self):
        cases = {
            "dashboard resolved to the landing page": {"/home": (200, *page("GeFi")), "/dashboard": (200, *page("GeFi"))},
            "Pages routed a request to another origin": {"/home": (302, "text/plain", "https://other.gefi-pr-previews.pages.dev/home")},
            "HTTP status for /": {"/": (404, "text/plain", "missing")},
            "/home must be served by the canonical Next.js app": {"/home": (200, "text/html", "<title>Dashboard</title>")},
            "Next.js asset status": {MAIN: (404, "text/plain", "missing")},
            # A dashboard-only script that is missing, empty, or answered by an HTML fallback page.
            f"Next.js asset status for {HOME}": {HOME: (404, "text/plain", "missing")},
            f"Next.js asset is empty: {HOME}": {HOME: (200, "application/javascript", "")},
            f"Next.js asset has an unexpected content type: {HOME}": {HOME: (200, *page("Not found"))},
            f"Next.js asset is empty: {MAIN}": {MAIN: (200, "application/javascript", "")},
            "dashboard did not include a Next.js asset": {"/home": (200, "text/html", '<title>Dashboard | GeFi</title>'
                                                                    f'<link href="/_next/static/css/a.css">{MARKED}')},
            # Both dashboard routes, or either one, or the landing page, ending on some other page.
            "/home ended at /unavailable": {**UNAVAILABLE, "/home": (302, "text/plain", "/unavailable"),
                                            "/dashboard": (302, "text/plain", "/unavailable")},
            "/dashboard ended at /sign-in": {"/dashboard": (307, "text/plain", "/sign-in?next=%2Fhome"),
                                             "/sign-in?next=%2Fhome": (200, *workspace())},
            "/ ended at /unavailable": {**UNAVAILABLE, "/": (302, "text/plain", "/unavailable")},
            # The route and title of a dashboard without the workspace itself.
            "/home did not render the workspace": {"/home": (200, *workspace(main="<main>Something went wrong</main>"))},
            "/dashboard did not render the workspace": {"/dashboard": (200, *workspace(main=""))},
            # What Pages answered while one static rule covered /evidence/*, and the reverse: a file the app answers.
            **{f"HTTP status for {path}": {path: (404, "text/plain", "")} for path in EVIDENCE},
            f"HTTP status for {EVIDENCE_FILE}": {EVIDENCE_FILE: (404, *page("Not found"))},
            f"{EVIDENCE_FILE} was not served as a file": {EVIDENCE_FILE: (200, *page("Evidence | GeFi"))},
            # Budgets for content a pull request controls.
            "is larger than 8388608 bytes": {HOME: (200, "application/javascript", "/" * (8 * 1024 ** 2 + 1))},
            "more than 100 scripts to check": {"/home": (200, *workspace(scripts=[
                f"/_next/static/chunks/{i}.js" for i in range(100)]))},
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
