"""#966 scope 3 (S03): verify-only callable interfaces for the Cloudflare and playground lanes, and the /health check.

- cloudflare-verify.yml and playground-ci.yml can be called (`workflow_call`) and stay secret-free: no environment,
  no secrets, no Cloudflare variables, `contents: read`, no workflow-level concurrency that a standalone run could
  use to cancel a called one.
- The Cloudflare interface keeps the unit, workerd runtime, dashboard and dry-run build evidence of
  deploy-cloudflare.yml's own verify job, and adds no step that job lacks.
- Unaffected paths start neither interface and apply neither lane.
- cloudflare_health.py retries 503 until success, gives up after the attempts, and rejects malformed JSON and a
  false or absent `ok`, all against a local server. It is replayed with the budget the retired gefi-api smoke step
  used, next to the shell loop that step replaced, kept here to show why (without `pipefail`, `curl | tee` ended the
  retries on the first failed curl).
- The deploy job deploys gefi-auth and nothing else (#1256).
"""
import ast
import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import io
import threading
import unittest

import cloudflare_health as health
import main_protection
import merge_applicability as applicability

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github" / "workflows"
CALLABLE = {"cloudflare-verify.yml": "verify", "playground-ci.yml": "ci"}


def job_lines(name, job):
    lines = (WORKFLOWS / name).read_text().splitlines()
    jobs = main_protection._block(lines, next(i for i, line in enumerate(lines) if line == "jobs:"))
    start = next(i for i, line in enumerate(jobs) if line.strip() == f"{job}:" and len(line) - len(line.lstrip()) == 2)
    return main_protection._block(jobs, start)


def run_steps(lines):
    """Every `run:` command of a job, multi-line blocks joined, in order."""
    steps, index = [], 0
    while index < len(lines):
        stripped = lines[index].strip()
        match = re.match(r"(?:- )?run: ?(.*)$", stripped)
        if match:
            if match.group(1) in ("|", ">", ""):
                block = main_protection._block(lines, index)
                steps.append("\n".join(line.strip() for line in block if line.strip()))
                index += len(block)
            else:
                steps.append(match.group(1).strip())
        index += 1
    return steps


class CallableInterfaceTests(unittest.TestCase):
    def test_each_interface_is_callable_secret_free_and_read_only(self):
        for name, job in CALLABLE.items():
            with self.subTest(name):
                text = (WORKFLOWS / name).read_text()
                shape = main_protection.workflow_shape(text)
                self.assertIn("workflow_call", shape[0])
                self.assertIn(job, shape[2])
                self.assertNotIn("workflow_dispatch", shape[0], "a verify interface is not dispatched")
                code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
                self.assertNotRegex(code, r"secrets\.|\benvironment:|CLOUDFLARE_|id-token|wrangler deploy(?! --dry-run)")
                self.assertNotRegex(code, r"(?m)^concurrency:", "a workflow-level group lets a standalone run cancel a called one")
                lines = text.splitlines()
                permissions = main_protection._block(lines, lines.index("permissions:"))
                self.assertEqual([line.strip() for line in permissions if line.strip()], ["contents: read"])
                self.assertNotIn("permissions:", "\n".join(job_lines(name, job)), "no job widens the token")

    def test_cloudflare_interface_keeps_the_runtime_dashboard_and_build_evidence(self):
        interface = run_steps(job_lines("cloudflare-verify.yml", "verify"))
        standalone = run_steps(job_lines("deploy-cloudflare.yml", "verify"))
        for evidence in ("pnpm install --frozen-lockfile", "pnpm typecheck", "pnpm test", "pnpm test:auth-runtime",
                         "pnpm test:artifact-runtime", "pnpm --filter @gefi/ui --filter @gefi/dashboard test",
                         "pnpm --filter @gefi/dashboard build"):
            self.assertIn(evidence, interface)
        for worker in ("auth", "web", "api", "compliance"):
            self.assertIn(f"pnpm --filter @gefi/worker-{worker} run build", "\n".join(interface))
        # One copy of the steps: the interface runs no command deploy-cloudflare.yml's verify lacks (#1054 adds more there).
        commands = lambda steps: [line for step in steps for line in step.splitlines() if not line.startswith("#")]  # noqa: E731
        self.assertEqual([line for line in commands(interface) if line not in commands(standalone)], [])

    def test_playground_interface_keeps_lint_typecheck_test_and_builds(self):
        steps = run_steps(job_lines("playground-ci.yml", "ci"))
        for evidence in ("pnpm install --frozen-lockfile", "pnpm run build:tokens", "pnpm run lint", "pnpm run typecheck",
                         "pnpm run test", "pnpm -r --parallel --filter '!@gefi-playground/web' run build",
                         "pnpm --filter @gefi-playground/web run build"):
            self.assertIn(evidence, steps)

    def test_deploy_stays_manual_behind_its_environment(self):
        deploy = "\n".join(job_lines("deploy-cloudflare.yml", "deploy"))
        self.assertIn("if: github.event_name == 'workflow_dispatch'", deploy)
        self.assertIn("name: cloudflare-${{ github.event.inputs.env || 'staging' }}", deploy)
        self.assertNotIn("cloudflare-verify.yml", (WORKFLOWS / "deploy-cloudflare.yml").read_text(),
                         "the deploy workflow is not rewired here (#1054/#1070 own it)")

    def test_deploy_ships_gefi_auth_only(self):
        # #1256 hosting: the API runs in one managed region, so no workflow deploys gefi-api or gefi-compliance again.
        steps = run_steps(job_lines("deploy-cloudflare.yml", "deploy"))
        self.assertEqual([step for step in steps if "wrangler deploy" in step],
                         ['pnpm --filter @gefi/worker-auth exec wrangler deploy --env "$DEPLOY_ENV" --message "commit $GITHUB_SHA"'])
        # Nothing follows the deploy but the check of what it left live, on the record that deploy wrote.
        lines = [line.strip() for line in job_lines("deploy-cloudflare.yml", "deploy")]
        self.assertEqual([line for line in lines if line.startswith("- name: ")][-2:],
                         ["- name: Deploy gefi-auth", "- name: Verify the live gefi-auth version"])
        self.assertIn("WRANGLER_OUTPUT_FILE_PATH: ${{ runner.temp }}/gefi-auth-deploy.ndjson", lines)
        self.assertIn("cloudflare_deployed_version.py", steps[-1])
        self.assertIn('--commit "$GITHUB_SHA"', steps[-1])
        self.assertIn('--record "$RUNNER_TEMP/gefi-auth-deploy.ndjson"', steps[-1])
        self.assertNotIn("continue-on-error: true", lines)
        for path in sorted(WORKFLOWS.glob("*.y*ml")):
            with self.subTest(workflow=path.name):
                self.assertNotRegex(path.read_text(), r"@gefi/worker-(api|compliance) exec wrangler deploy(?! --dry-run)")


class UnaffectedPathTests(unittest.TestCase):
    """Fixture: changes outside both roots start neither interface and apply neither lane."""
    UNAFFECTED = {
        "README only": ["README.md"],
        "web workspace page": ["platform/apps/web/src/app/(workspace)/evaluation/page.tsx"],
        "CI helper outside the lanes": ["platform/ci/cloudflare_health.py", "platform/ci/tests/test_cloudflare_verify_interfaces.py"],
        "another workflow": [".github/workflows/platform-docker.yml"],
    }

    def test_unaffected_paths_start_and_apply_nothing_here(self):
        for case, paths in self.UNAFFECTED.items():
            with self.subTest(case):
                started = applicability.current(paths)
                for name in ("cloudflare-verify.yml", "playground-ci.yml", "deploy-cloudflare.yml"):
                    self.assertNotIn(name, started)
                lanes = applicability.proposed(paths)
                for lane in ("cloudflare-verify", "playground"):
                    self.assertFalse(lanes[lane]["applies"], case)
                    self.assertEqual(lanes[lane]["reason"], "not applicable (0 matched paths)")

    def test_interface_runs_alone_on_its_own_change_and_never_duplicates_worker_changes(self):
        self.assertEqual(set(applicability.current([".github/workflows/cloudflare-verify.yml"])), {"cloudflare-verify.yml"})
        worker = applicability.current(["infrastructure/cloudflare/workers/api/src/index.ts"])
        self.assertIn("deploy-cloudflare.yml", worker)
        self.assertNotIn("cloudflare-verify.yml", worker)


class ScriptedHealth(BaseHTTPRequestHandler):
    """Serves the next scripted (status, body) per GET; the last one repeats."""
    script, hits, location = [], [], ""

    def do_GET(self):  # noqa: N802 - http.server API
        type(self).hits.append(self.path)
        status, body = self.script[min(len(self.hits) - 1, len(self.script) - 1)]
        payload = body.encode() if isinstance(body, str) else body
        self.send_response(status)
        if 300 <= status < 400:
            self.send_header("Location", type(self).location)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *args):
        pass


class LocalServer:
    def serve(self, script):
        handler = type("Handler", (ScriptedHealth,), {"script": list(script), "hits": []})
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        # shutdown() waits one poll; the default 0.5 s per server is most of this module's run time.
        threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}/health", handler

    def raw(self, replies):
        """A listener that answers each connection with the next raw bytes and closes it: replies http.server cannot send."""
        listener = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(listener.close)

        def answer():
            with contextlib.suppress(OSError):  # the listener is closed under a test that stopped early
                for reply in replies:
                    connection, _ = listener.accept()
                    with connection:
                        connection.recv(65536)
                        connection.sendall(reply)

        threading.Thread(target=answer, daemon=True).start()
        return f"http://127.0.0.1:{listener.getsockname()[1]}/health"


class HealthCheckTests(LocalServer, unittest.TestCase):
    def run_check(self, script, attempts=4):
        url, handler = self.serve(script)
        result = health.check(url, attempts, 0, timeout=5)
        return result, handler.hits

    def test_503_then_success_retries_and_passes(self):
        result, hits = self.run_check([(503, '{"ok":false,"failed":["d1"]}'), (503, '{"ok":false}'), (200, '{"ok":true,"region":"eu"}')])
        self.assertTrue(result["healthy"])
        self.assertEqual((result["attempts"], len(hits)), (3, 3))
        self.assertEqual([h["reason"] for h in result["history"]], ["http_status", "http_status", "healthy"])

    def test_exhausted_retries_fail_with_the_last_reason(self):
        result, hits = self.run_check([(503, '{"ok":false}')], attempts=4)
        self.assertFalse(result["healthy"])
        self.assertEqual((result["reason"], result["attempts"], len(hits)), ("http_status", 4, 4))

    def test_malformed_json_is_not_healthy_even_when_it_contains_ok_true(self):
        result, _ = self.run_check([(200, '{"ok":true')], attempts=2)
        self.assertEqual((result["healthy"], result["reason"]), (False, "malformed_json"))
        result, _ = self.run_check([(200, '<html>"ok":true</html>')], attempts=1)
        self.assertEqual(result["reason"], "malformed_json")

    def test_false_absent_or_non_boolean_ok_is_not_healthy(self):
        for body, detail in (('{"ok":false}', "ok = false"), ('{"ok":"true"}', 'ok = "true"'), ('{"ok":1}', "ok = 1"),
                             ('{"status":"ok"}', "ok is absent"), ('[{"ok":true}]', "body is a JSON list, not an object"),
                             ('{"detail":"\\"ok\\":true"}', "ok is absent")):
            with self.subTest(body):
                result, _ = self.run_check([(200, body)], attempts=2)
                self.assertEqual((result["healthy"], result["reason"], result["history"][-1]["detail"]), (False, "ok_not_true", detail))

    def test_unreachable_host_is_retried_then_fails(self):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        result = health.check(f"http://127.0.0.1:{port}/health", 3, 0, timeout=2)
        self.assertEqual((result["healthy"], result["reason"], result["attempts"]), (False, "unreachable", 3))

    def test_a_reply_cut_short_or_not_http_is_retried_like_any_other_failed_attempt(self):
        # http.client reports these outside OSError. Uncaught, the first one ended the step with a traceback: no retry,
        # no summary, no body file, on exactly the kind of answer an edge that is still propagating can give.
        healthy = b'HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{"ok":true}'
        for case, first, reason in (("200 body cut short", b'HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\n{"ok":', "unreachable"),
                                    ("not HTTP", b"garbage\r\n\r\n", "unreachable"),
                                    ("503 body cut short", b'HTTP/1.1 503 Service Unavailable\r\nContent-Length: 100\r\n\r\n{"ok":', "http_status")):
            with self.subTest(case):
                result = health.check(self.raw([first, healthy]), 3, 0, timeout=5)
                self.assertEqual((result["healthy"], [attempt["reason"] for attempt in result["history"]]), (True, [reason, "healthy"]))
                self.assertEqual(result["last_body"], b'{"ok":true}')

    def test_redirect_to_a_healthy_url_is_not_this_deployments_health(self):
        target, healthy = self.serve([(200, '{"ok":true}')])
        url, handler = self.serve([(302, "")])
        handler.location = target
        result = health.check(url, 2, 0, timeout=5)
        self.assertEqual((result["healthy"], result["reason"], result["history"][-1]["detail"]), (False, "http_status", "HTTP 302"))
        self.assertEqual((len(handler.hits), healthy.hits), (2, []), "the redirect target was never asked")

    def test_checker_needs_only_the_standard_library(self):
        # A deploy job needs no setup-python step for it: the runner's python3 runs the file as it is.
        tree = ast.parse(Path(health.__file__).read_text())
        imported = {name.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for name in node.names}
        imported |= {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        self.assertEqual(imported - set(sys.stdlib_module_names), set())

    def test_cli_writes_the_last_body_and_exit_codes(self):
        printed = self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.enterContext(contextlib.redirect_stderr(io.StringIO()))
        url, _ = self.serve([(503, '{"ok":false}'), (200, '{"ok":true}')])
        body = Path(self.enterContext(tempfile.TemporaryDirectory())) / "health.json"
        self.assertEqual(health.main(["--url", url, "--attempts", "3", "--delay", "0", "--body", str(body)]), 0)
        self.assertEqual(json.loads(body.read_text()), {"ok": True})
        printed.truncate(0), printed.seek(0)
        url, _ = self.serve([(503, '{"ok":false,"failed":["d1"]}')])
        self.assertEqual(health.main(["--url", url, "--attempts", "2", "--delay", "0", "--body", str(body)]), 1)
        summary = json.loads(printed.getvalue())
        self.assertEqual((summary["healthy"], summary["reason"], summary["body"]), (False, "http_status", '{"ok":false,"failed":["d1"]}'))
        self.assertEqual(body.read_text(), '{"ok":false,"failed":["d1"]}')
        with self.assertRaises(SystemExit) as raised:
            health.main(["--url", url, "--attempts", "0"])
        self.assertEqual(raised.exception.code, 2)


# The six bodies the 13 December CI research replayed, and whether a deploy that answers them is healthy.
SMOKE_FIXTURES = {"valid": ([(200, '{"ok":true}')], True, 1),
                  "valid with whitespace": ([(200, '{"ok": true}')], True, 1),
                  "one 503, then valid": ([(503, '{"ok":false,"failed":["d1"]}'), (200, '{"ok":true}')], True, 2),
                  "outage": ([(503, "")], False, 6),
                  "malformed": ([(200, 'X{"ok":true}')], False, 6),
                  "nested true under a false result": ([(200, '{"ok":false,"other":{"ok":true}}')], False, 6)}


class SmokeBudgetTests(LocalServer, unittest.TestCase):
    """The checker's own command line, with the retired smoke step's budget: six attempts, and a failure exits 1."""

    def test_checker_decides_the_six_fixtures_and_retries_through_one_503(self):
        for case, (script, healthy, requests) in SMOKE_FIXTURES.items():
            with self.subTest(case):
                url, handler = self.serve(script)
                body = Path(self.enterContext(tempfile.TemporaryDirectory())) / "health.json"
                done = subprocess.run([sys.executable, health.__file__, "--url", url, "--attempts", "6", "--delay", "0",
                                       "--body", str(body)], capture_output=True, text=True, timeout=120)
                self.assertEqual((done.returncode, len(handler.hits)), (0 if healthy else 1, requests), done.stdout + done.stderr)
                self.assertEqual(json.loads(done.stdout)["healthy"], healthy)
                self.assertEqual(body.read_text(), script[-1][1])


# The loop the smoke step ran until it called the checker, kept so the reason stays reproducible.
REPLACED_SMOKE_LOOP = """\
if [ "$DEPLOY_ENV" = "prod" ]; then
HOST="api.gefi.io"
else
HOST="staging-api.gefi.io"
fi
for i in $(seq 1 6); do
if curl -fsS "https://$HOST/health" | tee /tmp/health.json; then
echo
break
fi
sleep 5
done
grep -q '"ok":true' /tmp/health.json"""


class ReplacedSmokeLoopTests(LocalServer, unittest.TestCase):
    """Replays the replaced loop under GitHub's default `bash -e {0}` against the same local server."""

    def replay(self, script, shell=("bash", "-e", "-c")):
        url, handler = self.serve(script)
        body = REPLACED_SMOKE_LOOP.replace('"https://$HOST/health"', f'"{url}"').replace("sleep 5", "sleep 0")
        body = body.replace("/tmp/health.json", "health.json")
        workdir = self.enterContext(tempfile.TemporaryDirectory())
        done = subprocess.run([*shell, body], cwd=workdir, env={"PATH": "/usr/bin:/bin", "DEPLOY_ENV": "staging"},
                              capture_output=True, text=True, timeout=60)
        return done.returncode, len(handler.hits)

    def test_a_failed_curl_ends_the_retries_on_the_first_attempt(self):
        code, hits = self.replay([(503, '{"ok":false}'), (200, '{"ok":true}')])
        self.assertEqual((code != 0, hits), (True, 1), "the loop stopped after one 503 instead of retrying into the 200")

    def test_pipefail_would_have_retried(self):
        code, hits = self.replay([(503, '{"ok":false}'), (200, '{"ok":true}')], shell=("bash", "-e", "-o", "pipefail", "-c"))
        self.assertEqual((code, hits), (0, 2))

    def test_the_grep_accepts_a_malformed_body(self):
        code, _ = self.replay([(200, '{"ok":true')])
        self.assertEqual(code, 0, "grep -q '\"ok\":true' passes a body that is not JSON")

    def test_the_loop_decided_four_of_the_six_fixtures_wrongly(self):
        wrong = [case for case, (script, healthy, _) in SMOKE_FIXTURES.items() if (self.replay(script)[0] == 0) != healthy]
        self.assertEqual(wrong, ["valid with whitespace", "one 503, then valid", "malformed", "nested true under a false result"])


if __name__ == "__main__":
    unittest.main()
