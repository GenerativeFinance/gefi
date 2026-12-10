"""#966 scope 3 (S03): verify-only callable interfaces for the Cloudflare and playground lanes, and the /health check.

- cloudflare-verify.yml and playground-ci.yml can be called (`workflow_call`) and stay secret-free: no environment,
  no secrets, no Cloudflare variables, `contents: read`, no workflow-level concurrency that a standalone run could
  use to cancel a called one.
- The Cloudflare interface keeps the unit, workerd runtime, dashboard and dry-run build evidence of
  deploy-cloudflare.yml's own verify job, and adds no step that job lacks.
- Unaffected paths start neither interface and apply neither lane.
- cloudflare_health.py retries 503 until success, gives up after the attempts, and rejects malformed JSON and a
  false or absent `ok`, all against a local server. The deploy job's current shell loop is replayed against the same
  server to show why: without `pipefail`, `curl | tee` ends the retries on the first failed curl.
"""
import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import socket
import subprocess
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
    script, hits = [], []

    def do_GET(self):  # noqa: N802 - http.server API
        type(self).hits.append(self.path)
        status, body = self.script[min(len(self.hits) - 1, len(self.script) - 1)]
        payload = body.encode() if isinstance(body, str) else body
        self.send_response(status)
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
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}/health", handler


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

    def test_cli_writes_the_last_body_and_exit_codes(self):
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.enterContext(contextlib.redirect_stderr(io.StringIO()))
        url, _ = self.serve([(503, '{"ok":false}'), (200, '{"ok":true}')])
        body = Path(self.enterContext(tempfile.TemporaryDirectory())) / "health.json"
        self.assertEqual(health.main(["--url", url, "--attempts", "3", "--delay", "0", "--body", str(body)]), 0)
        self.assertEqual(json.loads(body.read_text()), {"ok": True})
        url, _ = self.serve([(200, '{"ok":false}')])
        self.assertEqual(health.main(["--url", url, "--attempts", "2", "--delay", "0", "--body", str(body)]), 1)
        with self.assertRaises(SystemExit) as raised:
            health.main(["--url", url, "--attempts", "0"])
        self.assertEqual(raised.exception.code, 2)


def smoke_step():
    """deploy-cloudflare.yml's `Smoke test /health` run block, as main has it."""
    lines = job_lines("deploy-cloudflare.yml", "deploy")
    start = next(i for i, line in enumerate(lines) if line.strip() == "- name: Smoke test /health")
    run = next(i for i in range(start, len(lines)) if lines[i].strip() == "run: |")
    return "\n".join(line.strip() for line in main_protection._block(lines, run) if line.strip())


@unittest.skipUnless("| tee" in smoke_step(), "the deploy smoke step no longer pipes curl through tee")
class CurrentSmokeLoopTests(LocalServer, unittest.TestCase):
    """Replays the deploy job's loop under GitHub's default `bash -e {0}` against the same local server."""

    def replay(self, script, shell=("bash", "-e", "-c")):
        url, handler = self.serve(script)
        body = smoke_step().replace('"https://$HOST/health"', f'"{url}"').replace("sleep 5", "sleep 0")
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


if __name__ == "__main__":
    unittest.main()
