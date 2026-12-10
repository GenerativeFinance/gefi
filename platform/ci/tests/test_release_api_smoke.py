"""Mutation and transport checks for the read-only #93 smoke command."""

from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/release-api-smoke.py"
SPEC = importlib.util.spec_from_file_location("release_api_smoke", SCRIPT)
SMOKE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SMOKE)

CONTAINER = "c" * 64
IMAGE_ID = "sha256:" + "b" * 64
DIGEST = "registry.example.test/gefi/api@sha256:" + "a" * 64
REVISION = "d" * 40
COMMAND = {"entrypoint": ["docker-entrypoint.sh"], "command": ["./node_modules/.bin/tsx", "src/serve.ts"],
           "workingDir": "/app/apps/api"}


class DockerFixture:
    def __init__(self):
        self.container = {"id": CONTAINER, "image": IMAGE_ID, "running": True, "startedAt": "2026-12-07T00:00:00Z",
                          "mounts": [], "tmpfs": None, **deepcopy(COMMAND)}
        self.image = {"id": IMAGE_ID, "repoDigests": [DIGEST], "revision": REVISION, **deepcopy(COMMAND)}
        self.ready = {"status": 200, "body": {"service": "gefi-api", "mode": "production", "productionReady": True,
                                               "ok": True, "storage": "postgres", "proofVerification": "unavailable",
                                               "dependencies": {"postgres": "ready"}}}
        self.diff = ""
        self.commands = []
        self.restart = False

    def __call__(self, *args):
        self.commands.append(args)
        if args[:2] == ("container", "inspect"):
            result = deepcopy(self.container)
            if self.restart and self.commands.count(args) > 1:
                result["startedAt"] = "2026-12-07T00:01:00Z"
            return json.dumps(result)
        if args[:2] == ("image", "inspect"):
            return json.dumps(self.image)
        if args[:2] == ("container", "diff"):
            return self.diff
        if args[:2] == ("container", "exec"):
            return json.dumps(self.ready)
        raise AssertionError(args)

    def check(self):
        return SMOKE.smoke(CONTAINER, DIGEST, REVISION, 8787, self)


class ReleaseSmokeTests(unittest.TestCase):
    def test_checks_the_same_container_id_before_and_after_local_get(self):
        fixture = DockerFixture()
        result = fixture.check()
        self.assertEqual(result["status"], "passed")
        self.assertEqual(result["runtimeIdentity"], {"imageId": IMAGE_ID, "image": DIGEST, "sourceRevision": REVISION})
        self.assertEqual(result["deploymentAction"], "not_run")
        self.assertEqual(result["financialUseApproval"], "not_run")
        args = fixture.commands[3]
        self.assertEqual(args[:6], ("container", "exec", "--env", "NODE_OPTIONS=", CONTAINER, "node"))
        self.assertIn("127.0.0.1:", args[-2])
        self.assertIn("redirect: 'error'", args[-2])
        self.assertEqual(fixture.commands[0], fixture.commands[4])

    def test_wrong_digest_revision_or_start_command_prevents_the_probe(self):
        for field, value, reason in (
            ("repoDigests", [], "running_image_digest_mismatch"),
            ("revision", "e" * 40, "running_image_revision_mismatch"),
            ("command", ["alternate"], "runtime_command_identity_mismatch"),
        ):
            with self.subTest(field=field):
                fixture = DockerFixture()
                fixture.image[field] = value
                result = fixture.check()
                self.assertEqual((result["status"], result["reason"]), ("failed", reason))
                self.assertFalse(any(args[:2] == ("container", "exec") for args in fixture.commands))

    def test_mounts_tmpfs_and_changed_app_files_refuse_identity(self):
        for field, value, diff, reason in (
            ("mounts", ["/app/apps"], "", "container_mount_shadows_application"),
            ("tmpfs", {"//app": "rw"}, "", "container_mount_shadows_application"),
            ("mounts", ["/tmp"], "D /app/apps/api/src/serve.ts\n", "container_application_files_changed"),
        ):
            with self.subTest(field=field, value=value, diff=diff):
                fixture = DockerFixture()
                fixture.container[field] = value
                fixture.diff = diff
                self.assertEqual(fixture.check()["reason"], reason)
        fixture = DockerFixture()
        fixture.diff = "C /tmp/cache\n"
        self.assertEqual(fixture.check()["status"], "passed")

    def test_demo_memory_stubs_unready_postgres_and_wrong_services_fail(self):
        for change, reason in (
            ({"service": "other"}, "wrong_service"),
            ({"mode": "demo", "productionReady": False}, "production_readiness_unavailable"),
            ({"storage": "memory"}, "durable_storage_unavailable"),
            ({"proofVerification": "simulation"}, "simulation_fallback"),
            ({"proofVerification": None}, "simulation_fallback"),
            ({"dependencies": {"postgres": "unavailable"}}, "postgres_not_ready"),
            ({"ok": False}, "service_not_ready"),
        ):
            with self.subTest(change=change):
                fixture = DockerFixture()
                fixture.ready["body"].update(change)
                self.assertEqual(fixture.check()["reason"], reason)
        fixture = DockerFixture()
        fixture.ready["status"] = 503
        self.assertEqual(fixture.check()["reason"], "service_not_ready")

    def test_restart_during_observation_fails(self):
        fixture = DockerFixture()
        fixture.restart = True
        self.assertEqual(fixture.check()["reason"], "container_changed_during_probe")

    def test_unavailable_docker_is_blocked_without_raw_diagnostics(self):
        with patch.object(SMOKE.subprocess, "run", side_effect=FileNotFoundError("operator-private-path")):
            result = SMOKE.smoke(CONTAINER, DIGEST, REVISION, 8787)
        self.assertEqual((result["status"], result["reason"]), ("blocked", "docker_cli_unavailable"))
        self.assertNotIn("operator-private-path", json.dumps(result))
