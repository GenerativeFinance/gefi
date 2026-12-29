"""#1256: the read-back after `Deploy gefi-auth` passes only for the version this run uploaded.

The decision is tested on answers in the shapes wrangler 4.169.1 prints (`deployments status --json`, `versions view --json` and
the WRANGLER_OUTPUT_FILE_PATH record). The command line is tested with a stand-in `pnpm`, so nothing reaches Cloudflare. The
workflow steps are pinned in test_cloudflare_verify_interfaces.py.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import cloudflare_deployed_version as subject

ROOT = Path(__file__).resolve().parents[3]
CONFIG = ROOT / "infrastructure/cloudflare/workers/auth/wrangler.jsonc"
COMMIT, VERSION, OLDER = "a" * 40, "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
VARIABLES = json.loads(CONFIG.read_text())["env"]["staging"]["vars"]


def record(**changes):
    return json.dumps({"type": "deploy", "version": 1, "worker_name": "gefi-auth-staging", "version_id": VERSION,
                       "wrangler_environment": "staging", **changes})


def status(*live):
    return {"id": "d", "versions": [{"version_id": name, "percentage": share} for name, share in live or [(VERSION, 100)]]}


def version(identity=VERSION, note=f"commit {COMMIT}", variables=VARIABLES, more=()):
    return {"id": identity, "annotations": {"workers/message": note}, "resources": {"bindings": [
        *({"type": "plain_text", "name": name, "text": text} for name, text in variables.items()), *more]}}


class RecordTests(unittest.TestCase):
    def read(self, *lines):
        return subject.deployed(lines, "gefi-auth-staging", "staging")

    def test_one_deploy_of_this_worker_is_read_past_other_entries(self):
        self.assertEqual(self.read(json.dumps({"type": "wrangler-session"}), record(), ""), (VERSION, None))

    def test_anything_but_one_uploaded_version_is_refused(self):
        for name, lines in {"nothing": (), "two deploys": (record(), record()), "a dry run": (record(version_id=None),),
                            "not JSON": ("deployed",), "not an object": ("[]",)}.items():
            with self.subTest(name):
                self.assertEqual(self.read(*lines), (None, "no_single_deploy_record"))

    def test_another_worker_or_environment_is_refused(self):
        for changes in ({"worker_name": "gefi-auth-prod"}, {"wrangler_environment": "prod"}):
            with self.subTest(changes):
                self.assertEqual(self.read(record(**changes)), (None, "wrong_worker"))


class DecisionTests(unittest.TestCase):
    def judge(self, current=None, uploaded=None):
        return subject.judge(VERSION, status() if current is None else current, version() if uploaded is None else uploaded,
                             COMMIT, VARIABLES)[0]

    def test_the_uploaded_version_alone_at_full_traffic_is_verified(self):
        self.assertEqual(self.judge(), "verified")

    def test_an_older_split_or_empty_deployment_is_not_live(self):
        for name, current in {"older": status((OLDER, 100)), "split": status((VERSION, 90), (OLDER, 10)),
                              "partial": status((VERSION, 99)), "empty": {"versions": []}}.items():
            with self.subTest(name):
                self.assertEqual(self.judge(current), "not_live")

    def test_a_version_from_another_commit_is_refused(self):
        for note in (f"commit {'b' * 40}", "", None):
            with self.subTest(note):
                self.assertEqual(self.judge(uploaded=version(note=note)), "wrong_commit")

    def test_the_plain_variables_match_the_committed_configuration_exactly(self):
        production = json.loads(CONFIG.read_text())["env"]["prod"]["vars"]
        for name, variables in {"production values": production, "missing": {}, "extra": {**VARIABLES, "DEBUG": "1"}}.items():
            with self.subTest(name):
                self.assertEqual(self.judge(uploaded=version(variables=variables)), "wrong_variables")

    def test_secrets_are_not_compared(self):
        self.assertEqual(self.judge(uploaded=version(more=[{"type": "secret_text", "name": "KEY"}])), "verified")

    def test_missing_or_malformed_answers_are_unreadable(self):
        for name, answers in {"no status": (None, version()), "no version": (status(), None), "a list": ([], version()),
                              "no bindings": (status(), {"id": VERSION}), "another version": (status(), version(OLDER))}.items():
            with self.subTest(name):
                self.assertEqual(subject.judge(VERSION, *answers, COMMIT, VARIABLES)[0], "unreadable")


class CommandTests(unittest.TestCase):
    def run_check(self, statuses, uploaded, lines=(record(),), attempts=3):
        """Run the script with a `pnpm` that answers from files; each status read takes the next answer, the last one repeating."""
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (folder / "record").write_text("\n".join(lines))
        (folder / "answers").write_text(json.dumps({"status": statuses, "version": uploaded}))
        (folder / "pnpm").write_text(f"""#!{sys.executable}
import json, pathlib, sys
here = pathlib.Path(__file__).parent
with open(here / "calls", "a") as log: log.write(" ".join(sys.argv[1:]) + "\\n")
answers = json.loads((here / "answers").read_text())
if "deployments" in sys.argv:
    answer = answers["status"][0]
    if len(answers["status"]) > 1: (here / "answers").write_text(json.dumps({{**answers, "status": answers["status"][1:]}}))
else: answer = answers["version"]
if answer is None: sys.exit(1)
print(json.dumps(answer))
""")
        (folder / "pnpm").chmod(0o755)
        done = subprocess.run([sys.executable, subject.__file__, "--package", "@gefi/worker-auth", "--config", str(CONFIG),
                               "--environment", "staging", "--commit", COMMIT, "--record", str(folder / "record"),
                               "--attempts", str(attempts), "--delay", "0"], capture_output=True, text=True, timeout=60,
                              env={**os.environ, "PATH": f"{folder}{os.pathsep}{os.environ['PATH']}"})
        calls = (folder / "calls").read_text().splitlines() if (folder / "calls").exists() else []
        return done, json.loads(done.stdout), calls

    def test_it_waits_for_the_new_version_and_only_reads(self):
        done, report, calls = self.run_check([None, status((OLDER, 100)), status()], version())
        self.assertEqual((done.returncode, [row["reason"] for row in report["history"]]), (0, ["unreadable", "not_live", "verified"]))
        self.assertEqual(set(calls), {"--filter @gefi/worker-auth exec wrangler deployments status --env staging --json",
                                      f"--filter @gefi/worker-auth exec wrangler versions view {VERSION} --env staging --json"})

    def test_it_fails_when_the_new_version_never_goes_live(self):
        done, report, _ = self.run_check([status((OLDER, 100))], version())
        self.assertEqual((done.returncode, report["result"], len(report["history"])), (1, "not_live", 3))

    def test_a_wrong_commit_fails_at_once(self):
        done, report, _ = self.run_check([status()], version(note="commit unknown"))
        self.assertEqual((done.returncode, report["result"], len(report["history"])), (1, "wrong_commit", 1))

    def test_without_a_deploy_record_cloudflare_is_not_asked(self):
        done, report, calls = self.run_check([status()], version(), lines=())
        self.assertEqual((done.returncode, report["result"], calls), (1, "no_single_deploy_record", []))

    def test_variable_values_are_not_printed(self):
        done, _, _ = self.run_check([status()], version(variables={"AUTH_ENVIRONMENT": "private-value"}))
        self.assertIn("AUTH_ENVIRONMENT", done.stdout)
        self.assertNotIn("private-value", done.stdout + done.stderr)


if __name__ == "__main__":
    unittest.main()
