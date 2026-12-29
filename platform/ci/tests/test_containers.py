"""#963: the container context map, the containers lane and how Required gates it."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import aggregate
import change_range
import containers
import run
from aggregate import assess, containers_decision, required_lanes

ALL = ["api", "quant", "verifier", "web"]
SMOKE_OK = [sys.executable, "-c", "print('clean-build: passed (exit 0)')"]
SMOKE_FAIL = [sys.executable, "-c", "import sys; print(\"Module not found: Can't resolve '../../../../api/src/x.ts'\"); sys.exit(1)"]


def lane_report(checks):
    return {"lane": "containers", "revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"},
            "status": "passed" if all(c["status"] == "passed" for c in checks) else "failed", "dirty": False, "checks": checks}


def decision(affected, reason):
    return {"name": "container-applicability", "status": "passed", "counts": None, "affected": affected, "images": {},
            "changed_paths": 1, "reason": reason}


SMOKE = {"name": "container-smoke", "status": "passed", "exit_code": 0, "counts": None, "reason": "docker-smoke.py exited 0"}


class ContextMapTests(unittest.TestCase):
    def test_acceptance_paths_map_to_the_issue_images(self):
        mapping = containers.context_map()
        for paths, images in ((["platform/pnpm-lock.yaml"], ALL), (["platform/packages/schemas/x.ts"], ALL),
                              ([".github/workflows/platform-ci.yml"], ALL), ([".github/workflows/platform-docker.yml"], ALL),
                              (["platform/infra/docker/Dockerfile.quant"], ALL), (["platform/scripts/docker-smoke.py"], ALL),
                              (["platform/ci/containers.py"], ALL), (["platform/apps/web/x.ts"], ["web"]),
                              (["platform/apps/api/src/serve.ts"], ["api"]), (["platform/services/quant-engine/main.py"], ["quant"]),
                              (["platform/services/zk-verifier/src/main.rs"], ["verifier"]),
                              (["platform/domain/examples/a.json"], ["web"]),
                              (["platform/docs/x.md"], []), (["README.md"], []), (["platform/apps/webhooks/x.ts"], []),
                              (["platform/services/quant-engine/tests/test_x.py"], []), ([], [])):
            with self.subTest(paths=paths):
                self.assertEqual(sorted(containers.affected(paths, mapping)), images)

    def test_not_affected_states_its_reason_and_affected_names_images(self):
        quiet = containers.assess(["platform/docs/x.md", "README.md"])
        self.assertEqual(quiet, {"affected": False, "images": {}, "changed_paths": 2,
                                 "reason": "not affected: 0 of 2 changed paths in any Docker context"})
        loud = containers.assess(["platform/apps/web/x.ts", "platform/docs/x.md"])
        self.assertTrue(loud["affected"])
        self.assertEqual(loud["images"], {"web": ["platform/apps/web/x.ts"]})
        self.assertEqual(loud["reason"], "affected: 1 of 2 changed paths reach web")

    def test_map_agrees_with_every_dockerfile_and_compose(self):
        platform = containers.PLATFORM
        built = containers.compose_dockerfiles()
        on_disk = {f"infra/docker/{path.name}" for path in (platform / "infra/docker").glob("Dockerfile*")}
        # Compose starts long-running services. A calculation container lives for one attempt, so its own check builds it (#1521).
        single_run = {"infra/docker/Dockerfile.calculation"}
        self.assertIn("infra/docker/Dockerfile.calculation", (platform / "services/calculation-supervisor/check_container.py").read_text())
        self.assertFalse(single_run & set(built.values()))
        self.assertEqual(set(built.values()) | single_run, on_disk, "every other Dockerfile is built by compose and mapped")
        mapping = containers.context_map()
        for image, dockerfile in built.items():
            copied = containers.copy_sources((platform / dockerfile).read_text())
            self.assertEqual(sorted(set(copied) | {dockerfile}), mapping[image])
            for source in copied:
                with self.subTest(image=image, source=source):
                    self.assertTrue((platform / source).exists(), f"{image} copies {source}, which is not in platform/")
        # The issue's context map, checked against what the Dockerfiles copy today.
        self.assertIn("apps/web", mapping["web"])
        self.assertIn("domain/examples", mapping["web"])
        self.assertNotIn("apps/api", mapping["web"])
        self.assertIn("apps/api", mapping["api"])
        self.assertEqual({s for s in mapping["quant"] if s.startswith("services/")},
                         {"services/quant-engine/requirements.lock", "services/quant-engine/main.py"})
        self.assertTrue({"services/zk-verifier", "packages/service-contracts"} <= set(mapping["verifier"]))

    def test_the_quant_image_installs_only_the_locked_wheels(self):
        engine = Path(__file__).resolve().parents[2] / "services/quant-engine"
        lock = (engine / "requirements.lock").read_text()
        pins = dict(re.findall(r"^([a-z0-9.-]+)==([0-9.]+) \\$", lock, re.M))
        asked = [line for line in (engine / "requirements.txt").read_text().splitlines() if line and not line.startswith("#")]
        for line in asked:
            name, operator, version = re.fullmatch(r"([a-z-]+)(>=|<)([0-9.]+)", line).groups()
            pinned, limit = ([int(part) for part in value.split(".")] for value in (pins[name], version))
            self.assertTrue(pinned >= limit if operator == ">=" else pinned < limit, f"renew requirements.lock: {line}, locked {pins[name]}")
        self.assertEqual(len(pins), len(re.findall(r"^[^\s#]", lock, re.M)), "every locked package is an exact version")
        self.assertIn("--require-hashes --only-binary=:all: -r requirements.lock", (engine.parents[1] / "infra/docker/Dockerfile.quant").read_text())

    def test_dockerfile_parsing_reads_continuations_flags_and_stages(self):
        text = ("FROM x AS b\n# COPY ignored /x\nCOPY --chown=1:1 a.json \\\n  dir/ ./out/\nCOPY --from=b /build/bin /bin\n"
                "RUN echo COPY nothing\ncopy ./c d\n")
        self.assertEqual(containers.copy_sources(text), ["a.json", "dir", "c"])

    def test_tab_separated_copy_is_counted(self):
        self.assertEqual(containers.copy_sources("FROM x\nCOPY apps/web /app\nCOPY\tdomain/examples /data\n"),
                         ["apps/web", "domain/examples"])

    def test_build_context_mount_or_invalid_copy_marks_change_affected(self):
        with tempfile.TemporaryDirectory() as directory:
            platform = Path(directory)
            (platform / "infra/docker").mkdir(parents=True)
            (platform / containers.COMPOSE).write_text(
                "services:\n  web:\n    build:\n      context: ../..\n      dockerfile: infra/docker/Dockerfile.web\n"
            )
            for extra in ("RUN --network=none --mount=type=bind,source=fixtures,target=/input test -s /input/data",
                          'COPY "unterminated /out'):
                with self.subTest(extra=extra):
                    (platform / "infra/docker/Dockerfile.web").write_text(f"FROM x\nCOPY apps/web /app\n{extra}\n")
                    result = containers.assess(["platform/fixtures/data"], platform=platform)
                    self.assertTrue(result["affected"])
                    self.assertIn("running the full smoke", result["reason"])

    def test_comment_and_blank_lines_inside_a_continuation_keep_every_source(self):
        # Docker drops comment lines and empty lines inside a continued instruction; `b` is still copied.
        for text in ("FROM x\nCOPY a \\\n# note\n  b /out/\n", "FROM x\nCOPY a \\\n\n  b /out/\n"):
            with self.subTest(text=text):
                self.assertEqual(containers.copy_sources(text), ["a", "b"])

    def test_unknown_instructions_directives_and_heredocs_fail_closed(self):
        # Each of these could hide a context source from the map, so the map refuses them instead of guessing.
        for text in ("FROM x\nCOPY a /out\nCOPI b /out\n",
                     "# escape=`\nFROM x\nCOPY a `\n  b /out/\n",
                     "# syntax=example.invalid/frontend:1\nFROM x\nCOPY a /out\n",
                     "FROM x\nCOPY a /out\nRUN <<EOF\nCOPY nothing /x\nEOF\n",
                     "FROM x\nCOPY <<EOF /out/a\nhello\nEOF\n"):
            with self.subTest(text=text), self.assertRaises(containers.MapError):
                containers.copy_sources(text)
        # The default escape character and a lint-only directive change nothing.
        self.assertEqual(containers.copy_sources("# escape=\\\n# check=error=true\nFROM x\nCOPY a /out\n"), ["a"])

    def test_compose_build_without_a_mapped_dockerfile_fails_closed(self):
        web = "  web:\n    build:\n      context: ../..\n      dockerfile: infra/docker/Dockerfile.web\n"
        for extra in ("  api:\n    build: ../..\n",
                      "  api:\n    build:\n      context: ../..\n",
                      "  api:\n    build:\n      dockerfile: infra/docker/Dockerfile.web\n",
                      "  api:\n    build:\n      context: ../..\n      dockerfile_inline: |\n        FROM x\n",
                      "  api:\n    build:\n      context: ../..\n      dockerfile: infra/docker/Dockerfile.web\n"
                      "      additional_contexts:\n        extra: ../../..\n",
                      "  api:\n    build:\n      context: ../..\n      dockerfile: ../outside/Dockerfile\n"):
            with self.subTest(extra=extra):
                with tempfile.TemporaryDirectory() as directory:
                    platform = Path(directory)
                    (platform / "infra/docker").mkdir(parents=True)
                    (platform / "infra/docker/Dockerfile.web").write_text("FROM x\nCOPY apps/web /app\n")
                    (platform / containers.COMPOSE).write_text("services:\n" + web + extra)
                    with self.assertRaises(containers.MapError):
                        containers.compose_dockerfiles(platform)
                    result = containers.assess(["platform/apps/api/src/serve.ts"], platform=platform)
                    self.assertTrue(result["affected"])
                    self.assertIn("context map could not be computed", result["reason"])

    def test_unmappable_dockerfiles_fail_closed(self):
        for text in ("FROM x\nADD a b\n", 'FROM x\nCOPY ["a", "b"]\n', "FROM x\nCOPY a\n", "FROM x\nCOPY ../a b\n",
                     "FROM x\nCOPY $SRC b\n", "FROM x\nCOPY . .\n", "FROM x\nCOPY /etc/a b\n", "FROM x\nRUN true\n",
                     "FROM x\nCOPY a \\\n"):
            with self.subTest(text=text), self.assertRaises(containers.MapError):
                containers.copy_sources(text)

    def test_unknown_map_or_diff_runs_the_full_smoke(self):
        with tempfile.TemporaryDirectory() as directory:
            platform = Path(directory)
            (platform / "infra/docker").mkdir(parents=True)
            (platform / containers.COMPOSE).write_text("services:\n  web:\n    build:\n      context: ../..\n      dockerfile: infra/docker/Dockerfile.web\n")
            missing = containers.assess(["platform/docs/x.md"], platform=platform)
            self.assertTrue(missing["affected"])
            self.assertIn("context map could not be computed", missing["reason"])
            (platform / "infra/docker/Dockerfile.web").write_text("FROM x\nADD a b\n")
            self.assertTrue(containers.assess(["README.md"], platform=platform)["affected"])
            (platform / "infra/docker/Dockerfile.web").write_text("FROM x\nCOPY apps/web ./apps/web\n")
            self.assertFalse(containers.assess(["README.md"], platform=platform)["affected"])
            (platform / containers.COMPOSE).write_text("services:\n  web:\n    build:\n      context: .\n      dockerfile: infra/docker/Dockerfile.web\n")
            self.assertTrue(containers.assess(["README.md"], platform=platform)["affected"])
        with patch.object(containers, "changed_paths", side_effect=containers.MapError("cannot diff HEAD^1..HEAD")), \
                patch.object(change_range, "resolve", return_value=change_range.Range("HEAD^1", "HEAD", "test")):
            unknown = containers.assess()
        self.assertTrue(unknown["affected"])
        self.assertEqual(sorted(unknown["images"]), ALL)
        self.assertIn("changed paths could not be computed", unknown["reason"])
        forced = containers.assess(["README.md"], force_reason="workflow_dispatch event")
        self.assertTrue(forced["affected"])
        self.assertEqual(forced["reason"], "affected: workflow_dispatch event; running the full smoke")

    def test_changed_paths_diff_two_commits_and_fail_without_a_parent(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            git = lambda *args: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                                               cwd=root, check=True, capture_output=True)
            git("init", "-q")
            (root / "a.md").write_text("a")
            git("add", "."); git("commit", "-qm", "one")
            with self.assertRaises(containers.MapError):
                containers.changed_paths(root=root)
            (root / "platform").mkdir()
            (root / "platform/b.ts").write_text("b")
            (root / "a.md").unlink()
            git("add", "-A"); git("commit", "-qm", "two")
            self.assertEqual(containers.changed_paths(root=root), ["a.md", "platform/b.ts"])


class ContainersLaneTests(unittest.TestCase):
    def lane(self, decided, smoke=SMOKE_OK, event="pull_request"):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(run, "RESULTS", Path(directory)), \
                patch.object(containers, "assess", return_value=decided) as assessed, \
                patch.dict(os.environ, {"CI_CONTAINER_SMOKE_OUTPUT": str(Path(directory) / "smoke")}), \
                patch("sys.stdout"):
            os.environ.pop("GITHUB_STEP_SUMMARY", None)
            code = run.containers(event=event, smoke=smoke)
            report = json.loads((Path(directory) / "containers.json").read_text())
        return code, report, assessed

    def test_not_affected_passes_with_its_reason_and_runs_no_smoke(self):
        decided = {"affected": False, "images": {}, "changed_paths": 1, "reason": "not affected: 0 of 1 changed paths in any Docker context"}
        code, report, _ = self.lane(decided, smoke=SMOKE_FAIL)
        self.assertEqual(code, 0)
        self.assertEqual([c["name"] for c in report["checks"]], ["container-applicability"])
        self.assertEqual(report["checks"][0]["reason"], decided["reason"])

    def test_affected_runs_the_smoke_and_reports_its_exit(self):
        decided = {"affected": True, "images": {"web": ["platform/apps/web/x.ts"]}, "changed_paths": 1,
                   "reason": "affected: 1 of 1 changed paths reach web"}
        code, report, _ = self.lane(decided)
        self.assertEqual((code, report["status"], report["checks"][1]["exit_code"]), (0, "passed", 0))
        code, report, _ = self.lane(decided, smoke=SMOKE_FAIL)
        self.assertEqual((code, report["status"]), (1, "failed"))
        self.assertEqual(report["checks"][1]["name"], "container-smoke")
        self.assertEqual(report["checks"][1]["exit_code"], 1)

    def test_only_pull_requests_and_pushes_use_the_diff(self):
        decided = {"affected": False, "images": {}, "changed_paths": 0, "reason": "not affected: 0 of 0 changed paths in any Docker context"}
        for event, force in (("pull_request", None), ("push", None), ("workflow_dispatch", "workflow_dispatch event")):
            with self.subTest(event=event):
                _, _, assessed = self.lane(decided, event=event)
                assessed.assert_called_once_with(force_reason=force)


class RequiredContainersTests(unittest.TestCase):
    jobs = {lane: {"result": "success"} for lane in required_lanes("pr")}

    def containers_check(self, report, result="success"):
        jobs = dict(self.jobs, containers={"result": result}) if result else {k: v for k, v in self.jobs.items() if k != "containers"}
        from test_runner import passing_reports
        reports = passing_reports(required_lanes("pr"))
        if report is None:
            reports.pop("containers")
        else:
            reports["containers"] = report
        checks = assess(reports, jobs, "candidate", "same-source", "pr")
        self.assertEqual([c["name"] for c in checks if c["status"] == "failed" and c["name"] != "containers"], [])
        return next(c for c in checks if c["name"] == "containers")

    def test_not_affected_with_reason_and_affected_with_passed_smoke_pass(self):
        reason = "not affected: 0 of 3 changed paths in any Docker context"
        check = self.containers_check(lane_report([decision(False, reason)]))
        self.assertEqual((check["status"], check["reason"]), ("passed", reason))
        check = self.containers_check(lane_report([decision(True, "affected: 1 of 1 changed paths reach web"), SMOKE]))
        self.assertEqual((check["status"], check["reason"]), ("passed", "affected: 1 of 1 changed paths reach web"))

    def test_skipped_cancelled_failed_or_missing_fails(self):
        good = lane_report([decision(False, "not affected: 0 of 1 changed paths in any Docker context")])
        for result in ("skipped", "cancelled", "failure", None):
            with self.subTest(job=result):
                check = self.containers_check(good, result)
                self.assertEqual((check["status"], check["reason"], check["job_result"]), ("failed", {"cancelled": "job_cancelled", "skipped": "job_skipped"}.get(result, "job_failed"), result or "missing"))
        check = self.containers_check(None)
        self.assertEqual((check["status"], check["reason"]), ("failed", "report_missing"))
        self.assertIn("decision missing", check["detail"])

    def test_not_affected_without_reason_or_affected_without_smoke_fails(self):
        smoke_failed = dict(SMOKE, status="failed", exit_code=1)
        for checks in ([decision(False, "")], [decision(False, None)], [decision(False, "affected: but no smoke")],
                       [{**decision(False, "x"), "affected": "no"}], [decision(True, "affected: 1 of 1 changed paths reach web")],
                       [decision(True, "affected: 1 of 1 changed paths reach web"), dict(SMOKE, exit_code=None)],
                       [decision(True, "not affected: contradiction"), SMOKE], []):
            with self.subTest(checks=checks):
                self.assertEqual(self.containers_check(lane_report(checks))["status"], "failed")
        report = lane_report([decision(True, "affected: 1 of 1 changed paths reach web"), smoke_failed])
        check = self.containers_check(report)
        self.assertEqual((check["status"], check["reason"]), ("failed", "check_failed:container-smoke"))
        self.assertIn("container-smoke missing or failed", check["detail"])
        check = self.containers_check(lane_report([decision(True, "affected: 1 of 1 changed paths reach web")]))
        self.assertEqual(check["reason"], "evidence_absent:container-smoke")
        check = self.containers_check(lane_report([decision(False, "")]))
        self.assertEqual(check["reason"], "evidence_absent:container-applicability")
        self.assertEqual(containers_decision(None), (False, "container applicability decision missing or malformed"))

    def test_stale_or_dirty_container_report_fails(self):
        for change in ({"revision": "stale"}, {"dirty": True}, {"source_sha256": "other"}):
            with self.subTest(change=change):
                report = lane_report([decision(False, "not affected: 0 of 1 changed paths in any Docker context")])
                report.update(change)
                self.assertEqual(self.containers_check(report)["status"], "failed")


class RequiredEntryPointTests(unittest.TestCase):
    """#963 end to end: the lane's own report, written by run.containers(), decides `aggregate.main()`, the command
    the Platform / Required job runs. Other lanes are synthetic passing reports; the identity
    is fixed, and so is the workflow run, because Required refuses a report from any other run (#1223)."""

    IDENTITY = {"revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"}, "dirty": False}

    def required(self, decided, smoke=SMOKE_OK, job=None, drop_report=False, producing_run="100"):
        with tempfile.TemporaryDirectory() as directory:
            results = Path(directory)
            with patch.object(run, "RESULTS", results), patch.object(run, "identity", return_value=dict(self.IDENTITY)), \
                    patch.object(aggregate, "RESULTS", results), patch.object(aggregate, "identity", return_value=dict(self.IDENTITY)), \
                    patch.object(containers, "assess", return_value=decided), patch("sys.stdout"), \
                    patch.dict(os.environ, {"CI_CONTAINER_SMOKE_OUTPUT": str(results / "smoke"), "GITHUB_SHA": "candidate",
                                            "CI_VALIDATION_TIER": "pr", "GITHUB_RUN_ID": "100", "GITHUB_RUN_ATTEMPT": "1",
                                            "GITHUB_JOB": "synthetic"}):
                os.environ.pop("GITHUB_STEP_SUMMARY", None)
                lane_code = run.containers(event="pull_request", smoke=smoke)
                from test_runner import passing_reports
                for lane, report in passing_reports(required_lanes("pr")).items():
                    if lane != "containers":
                        (results / f"{lane}.json").write_text(json.dumps({**report, "producer": {**run.producer(), "run_id": producing_run}}))
                if drop_report:
                    (results / "containers.json").unlink()
                jobs = {lane: {"result": "success"} for lane in required_lanes("pr")}
                jobs["containers"] = {"result": job or ("success" if lane_code == 0 else "failure")}
                os.environ["CI_JOB_RESULTS"] = json.dumps(jobs)
                code = aggregate.main()
                required = json.loads((results / "required.json").read_text())
        checks = {check["name"]: check for check in required["checks"]}
        return lane_code, code, required, checks["containers"]

    AFFECTED = {"affected": True, "images": {"web": ["platform/apps/web/x.ts"]}, "changed_paths": 1,
                "reason": "affected: 1 of 1 changed paths reach web"}
    UNAFFECTED = {"affected": False, "images": {}, "changed_paths": 2, "reason": "not affected: 0 of 2 changed paths in any Docker context"}

    def test_passing_reports_of_another_run_fail_required(self):
        _, code, required, check = self.required(self.UNAFFECTED, producing_run="99")
        self.assertEqual((code, required["status"], check["status"]), (1, "failed", "passed"))
        self.assertEqual({item["reason"] for item in required["checks"] if item["status"] == "failed"}, {"foreign_run"})

    def test_affected_build_failure_fails_required_with_the_smoke_as_first_failure(self):
        lane_code, code, required, check = self.required(self.AFFECTED, smoke=SMOKE_FAIL)
        self.assertEqual((lane_code, code, required["status"]), (1, 1, "failed"))
        self.assertEqual((check["status"], check["reason"], check["job_result"]), ("failed", "check_failed:container-smoke", "failure"))
        self.assertEqual(check["first_failure"]["check"], "container-smoke")
        self.assertEqual(required["first_failure"]["lane"], "containers")

    def test_a_failed_smoke_fails_required_even_if_the_job_reports_success(self):
        _, code, _, check = self.required(self.AFFECTED, smoke=SMOKE_FAIL, job="success")
        self.assertEqual((code, check["status"], check["reason"]), (1, "failed", "check_failed:container-smoke"))

    def test_affected_build_that_passes_and_unaffected_change_pass_with_their_reason(self):
        for decided in (self.AFFECTED, self.UNAFFECTED):
            with self.subTest(affected=decided["affected"]):
                lane_code, code, required, check = self.required(decided, smoke=SMOKE_OK)
                self.assertEqual((lane_code, code, required["status"]), (0, 0, "passed"))
                self.assertEqual((check["status"], check["reason"]), ("passed", decided["reason"]))
                self.assertNotIn("first_failure", required)

    def test_an_unaffected_change_never_runs_the_smoke(self):
        lane_code, code, _, check = self.required(self.UNAFFECTED, smoke=SMOKE_FAIL)
        self.assertEqual((lane_code, code, check["status"]), (0, 0, "passed"))

    def test_a_missing_or_skipped_lane_is_terminal_and_explained(self):
        for job, drop, reason in (("skipped", True, "job_skipped"), ("cancelled", True, "job_cancelled"), ("success", True, "report_missing"),
                                  ("skipped", False, "check_failed:container-smoke")):
            with self.subTest(job=job, drop=drop):
                _, code, _, check = self.required(self.AFFECTED, smoke=SMOKE_FAIL, job=job, drop_report=drop)
                self.assertEqual((code, check["status"], check["reason"]), (1, "failed", reason))
                self.assertEqual(check["job_result"], job)
                self.assertTrue(check["first_failure"]["message"])


if __name__ == "__main__":
    unittest.main()
