"""#968 scope 1: the parity matrix covers every duplicated step and fails when coverage would be lost."""
import contextlib
import io
from pathlib import Path
import shutil
import tempfile
import unittest

import workflow_parity

WORKFLOWS = workflow_parity.WORKFLOWS
EVIDENCE = "python platform/ci/image_evidence.py"  # platform-docker.yml, #1286


class WorkflowParityTests(unittest.TestCase):
    def copy(self, edit=None):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for path in WORKFLOWS.glob("*.y*ml"):
            shutil.copy(path, directory / path.name)
        if edit:
            name, old, new = edit
            text = (directory / name).read_text()
            self.assertIn(old, text)
            (directory / name).write_text(text.replace(old, new, 1))
        return directory

    def test_current_workflows_pass_and_every_row_is_printed(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(workflow_parity.main([]), 0)
        rows, problems = workflow_parity.assess()
        self.assertEqual(problems, [])
        self.assertTrue(all(row["present"] for row in rows))
        for row in rows:
            self.assertIn(f"`{row['command']}`", output.getvalue())
        classes = {row["class"] for row in rows}
        self.assertEqual(classes, {"setup", "unique", "duplicate"})

    def test_dropping_test_security_fails_and_names_it(self):
        directory = self.copy(("platform-dependency-security.yml", "      - run: pnpm test:security\n", ""))
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(workflow_parity.main(["--workflows", str(directory)]), 1)
        self.assertIn("unique command removed: pnpm test:security", output.getvalue())

    def test_dropping_a_covered_duplicate_passes_but_not_one_on_another_runtime(self):
        # Audit platform's typecheck runs on Node 24 and is covered by the canonical 24.22.3 typecheck.
        directory = self.copy(("dependency-security.yml", "        run: pnpm typecheck\n", "        run: echo removed\n"))
        rows, problems = workflow_parity.assess(directory, contract=None)
        self.assertEqual([p for p in problems if "pnpm typecheck" in p], [])
        # service-contracts runs the schema and api tests on Node 22: removing them needs the owner's Node 22 decision.
        directory = self.copy(("service-contracts.yml", "      - run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n", ""))
        _, problems = workflow_parity.assess(directory)
        self.assertEqual(len(problems), 1)
        self.assertIn("node 22 here, 24.22.3 in typescript", problems[0])

    def test_removed_duplicate_needs_a_required_counted_check(self):
        directory = self.copy(("platform-docker.yml", "          pnpm --filter @gefi/api test\n", ""))
        contract = workflow_parity.canonical_contract()
        self.assertEqual(workflow_parity.assess(directory, contract=contract)[1], [])
        weaker = dict(contract)
        weaker.pop(("typescript", "typescript-api"))
        problems = workflow_parity.assess(directory, contract=weaker)[1]
        self.assertTrue(any("typescript/typescript-api is not a Required pr-tier check" in p for p in problems), problems)

    def test_pull_request_only_skip_is_held_to_removal_rules(self):
        rows = {(row["workflow"], row["command"]): row for row in workflow_parity.assess()[0]}
        # The Docker job's api duplicates and the service-contracts Python and cargo test duplicates run on main pushes
        # (and dispatches) only; every other row still runs on pull requests.
        skipped = {key for key, row in rows.items() if not row["pullRequests"]}
        self.assertEqual(skipped, {("platform-docker.yml", "pnpm --filter @gefi/api typecheck"),
                                   ("platform-docker.yml", "pnpm --filter @gefi/api test"),
                                   ("service-contracts.yml", "python -m unittest discover -s services/contracts/tests"),
                                   ("service-contracts.yml", "cargo test --locked --manifest-path packages/service-contracts/Cargo.toml"),
                                   ("service-contracts.yml", "cargo test --locked --manifest-path services/zk-verifier/Cargo.toml")})
        self.assertTrue(all(row["present"] and row["removable"] == "yes" for key, row in rows.items() if key in skipped))
        # always(), !cancelled() and matrix filters are not pull-request skips.
        for command in ("pnpm audit --prod --json", "pnpm typecheck"):
            self.assertTrue(rows[("dependency-security.yml", command)]["pullRequests"], command)
        self.assertTrue(rows[("platform-dependency-security.yml", "pnpm audit:all")]["pullRequests"])
        # A unique step skipped on pull requests loses coverage.
        directory = self.copy(("platform-docker.yml", "      - name: TypeScript configuration and readiness regressions\n",
                               "      - name: TypeScript configuration and readiness regressions\n"
                               "        if: ${{ github.event_name != 'pull_request' }}\n"))
        self.assertEqual(workflow_parity.assess(directory)[1],
                         ["platform-docker.yml:demo-stack: unique command skipped on pull requests: pnpm --filter @gefi/web test:runtime "
                          "(no canonical equivalent)"])
        # So does a Node 22 duplicate whose canonical lane runs Node 24.22.3.
        directory = self.copy(("service-contracts.yml", "      - run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n",
                               "      - if: github.event_name != 'pull_request'\n"
                               "        run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n"))
        problems = workflow_parity.assess(directory)[1]
        self.assertEqual(len(problems), 1)
        self.assertIn("skipped on pull requests without an equal or stricter canonical equivalent", problems[0])
        self.assertIn("node 22 here, 24.22.3 in typescript", problems[0])
        # And a skipped duplicate whose canonical check leaves the Required contract.
        contract = dict(workflow_parity.canonical_contract())
        contract.pop(("typescript", "typescript-api"))
        problems = workflow_parity.assess(contract=contract)[1]
        self.assertTrue(any("pnpm --filter @gefi/api test" in p and "typescript/typescript-api is not a Required pr-tier check" in p
                            for p in problems), problems)

    def test_a_command_counts_on_pull_requests_only_when_it_executes_there(self):
        # The eight local variations of the Docker workflow from the 13 Dec 2026 CI research. Before this test the
        # checker accepted the four marked "missed": it only recognised `!= 'pull_request'` on a step and matched
        # command text wherever it was written.
        name = "      - name: TypeScript configuration and readiness regressions\n"
        run = "        run: pnpm --filter @gefi/web test:runtime\n"
        runtime = "pnpm --filter @gefi/web test:runtime"
        whole_job = ["python3 platform/services/calculation-supervisor/check_container.py", "python3 platform/scripts/docker-smoke.py", EVIDENCE]
        lost = "platform-docker.yml:demo-stack: unique command {} (no canonical equivalent)".format
        skipped = "skipped on pull requests"
        cases = [  # label, text to replace, replacement, why the runtime suite no longer runs on pull requests, other lost commands
            ("as checked in", name, name, None, []),
            ("pull requests named", name, name + "        if: github.event_name == 'pull_request' || github.event_name == 'push'\n", None, []),
            ("step removed", name + "        working-directory: platform\n" + run, "", "removed", []),
            ("pull requests excluded", name, name + "        if: github.event_name != 'pull_request'\n", skipped, []),
            ("missed: step on push only", name, name + "        if: github.event_name == 'push'\n", skipped, []),
            ("missed: step on dispatch only", name, name + "        if: github.event_name == 'workflow_dispatch'\n", skipped, []),
            ("missed: whole job on push only", "  demo-stack:\n", "  demo-stack:\n    if: github.event_name == 'push'\n", skipped, whole_job),
            ("missed: command printed", run, run.replace("run: pnpm", "run: echo pnpm"), "printed, not run", []),
        ]
        for label, old, new, state, others in cases:
            with self.subTest(label):
                rows, problems = workflow_parity.assess(self.copy(("platform-docker.yml", old, new)))
                self.assertEqual(problems, [lost(f"{state}: {command}") for command in ([runtime] if state else []) + others])
                row = next(row for row in rows if row["command"] == runtime)
                self.assertEqual((row["pullRequests"], row["state"]), (state is None, state or "runs"))
                self.assertEqual(row["present"], state in (None, skipped))
        shown = {workflow_parity.presence({"state": state}) for state in ("runs", "removed", skipped, "printed, not run")}
        self.assertEqual(shown, {"yes", "no", "not on pull requests", "printed, not run"})

    def test_ignored_failures_pull_request_properties_and_undecided_shell_are_not_coverage(self):
        # The gaps of the 14 Dec 2026 #968 comment: before this test each read as "runs on pull requests".
        name = "      - name: TypeScript configuration and readiness regressions\n"
        run = "        run: pnpm --filter @gefi/web test:runtime\n"
        runtime = "pnpm --filter @gefi/web test:runtime"
        whole_job = ["python3 platform/services/calculation-supervisor/check_container.py", "python3 platform/scripts/docker-smoke.py", EVIDENCE]
        lost = "platform-docker.yml:demo-stack: unique command {} (no canonical equivalent)".format

        def script(*lines):
            return "        run: |\n" + "".join(f"          {line}\n" for line in lines)

        cases = [  # label, text to replace, replacement, state of the runtime suite, other lost commands
            ("|| true", run, run.replace(runtime, runtime + " || true"), "failure ignored", []),
            ("|| :", run, run.replace(runtime, runtime + " || :"), "failure ignored", []),
            ("step continue-on-error", name, name + "        continue-on-error: true\n", "failure ignored", []),
            ("job continue-on-error", "  demo-stack:\n", "  demo-stack:\n    continue-on-error: true\n", "failure ignored", whole_job),
            ("open continue-on-error", name, name + "        continue-on-error: ${{ matrix.experimental }}\n", "failure ignored", []),
            ("continue-on-error false", name, name + "        continue-on-error: false\n", None, []),
            ("head_ref empty", name, name + "        if: github.head_ref == ''\n", "skipped on pull requests", []),
            ("no pull request payload", name, name + "        if: \"!github.event.pull_request\"\n", "skipped on pull requests", []),
            ("not a dependabot branch", name, name + "        if: \"!startsWith(github.head_ref, 'dependabot/')\"\n", None, []),
            ("/bin/echo", run, run.replace("run: pnpm", "run: /bin/echo pnpm"), "printed, not run", []),
            ("/usr/bin/printf", run, run.replace("run: pnpm", "run: /usr/bin/printf '%s' pnpm"), "printed, not run", []),
            ("builtin echo", run, run.replace("run: pnpm", "run: builtin echo pnpm"), "printed, not run", []),
            ("here-string", run, script(f"cat <<< '{runtime}'"), "printed, not run", []),
            ("assignment", run, script(f"CMD='{runtime}'", 'echo "$CMD"'), "printed, not run", []),
            ("if false", run, script("if false; then", f"  {runtime}", "fi"), "undecided shell", []),
            ("false &&", run, script(f"false && {runtime}"), "undecided shell", []),
            ("function", run, script("check() {", f"  {runtime}", "}"), "undecided shell", []),
            ("exit 0 first", run, script("exit 0", runtime), "undecided shell", []),
            ("shell: python", name, name + "        shell: python\n", "undecided shell", []),
            ("job shell: pwsh", "    timeout-minutes: 40\n", "    timeout-minutes: 40\n    defaults:\n      run:\n        shell: pwsh\n",
             "undecided shell", whole_job),
            ("workflow shell: python", "permissions:\n", "defaults:\n  run:\n    shell: python\npermissions:\n", "undecided shell", whole_job),
            ("shell: bash", name, name + "        shell: bash\n", None, []),
        ]
        for label, old, new, state, others in cases:
            with self.subTest(label):
                rows, problems = workflow_parity.assess(self.copy(("platform-docker.yml", old, new)))
                self.assertEqual(problems, [lost(f"{state}: {command}") for command in ([runtime] if state else []) + others])
                row = next(row for row in rows if row["command"] == runtime)
                self.assertEqual((row["pullRequests"], row["state"]), (state is None, state or "runs"))
                self.assertEqual(workflow_parity.presence(row), {None: "yes", "skipped on pull requests": "not on pull requests"}.get(state, state))
        # A duplicate whose failure is ignored is held to the removal rules: allowed when covered, else a problem.
        directory = self.copy(("dependency-security.yml", "        run: pnpm typecheck\n", "        continue-on-error: true\n        run: pnpm typecheck\n"))
        rows, problems = workflow_parity.assess(directory)
        self.assertEqual(problems, [])
        row = next(row for row in rows if (row["workflow"], row["command"]) == ("dependency-security.yml", "pnpm typecheck"))
        self.assertEqual((row["state"], row["removable"]), ("failure ignored", "yes"))
        tests = "      - run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n"
        problems = workflow_parity.assess(self.copy(("service-contracts.yml", tests, tests.replace(" test\n", " test || true\n"))))[1]
        self.assertEqual(len(problems), 1, problems)
        self.assertIn("duplicate command failure ignored without an equal or stricter canonical equivalent", problems[0])
        # A consumer that may still run keeps its prerequisite.
        build = "cargo build --locked --manifest-path services/zk-verifier/Cargo.toml"
        consumer = "TEST_ZK_VERIFIER_URL=http://127.0.0.1:18092 pnpm --filter @gefi/api exec vitest run src/zk-verifier.integration.test.ts"
        rows = {row["command"]: row for row in workflow_parity.assess(self.copy(("service-contracts.yml", consumer, consumer + " || true")))[0]}
        self.assertTrue(rows[build]["removable"].startswith("blocked: required by"))

    def test_errexit_pipelines_background_and_and_lists_are_not_coverage(self):
        # #968: a unique suite piped to tee, run after `set +e`, in the background, negated or before `&&` on a
        # line that is not the step's last cannot fail the job under GitHub's `bash -e`, so it is no coverage.
        run = "        run: pnpm --filter @gefi/web test:runtime\n"
        name = "      - name: TypeScript configuration and readiness regressions\n"
        runtime = "pnpm --filter @gefi/web test:runtime"
        lost = f"platform-docker.yml:demo-stack: unique command failure ignored: {runtime} (no canonical equivalent)"

        def script(*lines):
            return "        run: |\n" + "".join(f"          {line}\n" for line in lines)

        for label, old, new, problem in [
            ("| tee", run, script(f"{runtime} | tee runtime.log"), True),
            ("| tee with shell: bash", run, "        shell: bash\n" + script(f"{runtime} | tee runtime.log"), False),
            ("| tee after set -o pipefail", run, script("set -o pipefail", f"{runtime} | tee runtime.log"), False),
            ("set +e", run, script("set +e", runtime, "echo finished"), True),
            ("set +e, last command", run, script("set +e", runtime), False),
            ("background", run, script(f"{runtime} &", "wait"), True),
            ("negated", run, script(f"! {runtime}"), True),
            ("&& then another line", run, script(f"{runtime} && echo passed", "echo finished"), True),
            ("&& on the last line", run, script(f"{runtime} && echo passed"), False),
        ]:
            with self.subTest(label):
                rows, problems = workflow_parity.assess(self.copy(("platform-docker.yml", old, new)))
                self.assertEqual(problems, [lost] if problem else [])
                row = next(row for row in rows if row["command"] == runtime)
                self.assertEqual(row["state"], "failure ignored" if problem else "runs")

    def test_pull_request_path_branch_and_type_filters_are_not_reported(self):
        # Owner decision 4 on #968: a `pull_request` paths/branches/types filter that keeps the workflow from
        # starting for some pull requests is NOT reported by this checker. This records the current behaviour.
        trigger = '  pull_request:\n    paths: ["platform/**", ".github/workflows/platform-docker.yml"]\n'
        for label, new in [("paths", '  pull_request:\n    paths: ["docs/**"]\n'),
                           ("branches", '  pull_request:\n    branches: [release]\n'),
                           ("types", '  pull_request:\n    types: [closed]\n')]:
            with self.subTest(label):
                rows, problems = workflow_parity.assess(self.copy(("platform-docker.yml", trigger, new)))
                self.assertEqual(problems, [])
                row = next(row for row in rows if row["command"] == "pnpm --filter @gefi/web test:runtime")
                self.assertEqual(row["state"], "runs")

    def test_job_triggers_needs_and_folded_conditions_decide_pull_request_runs(self):
        unique = ["pnpm --filter @gefi/web test:runtime", "python3 platform/services/calculation-supervisor/check_container.py",
                  "python3 platform/scripts/docker-smoke.py", EVIDENCE]
        lost = [f"platform-docker.yml:demo-stack: unique command skipped on pull requests: {command} (no canonical equivalent)"
                for command in unique]
        for label, old, new in [
            ("no pull_request trigger", "  pull_request:\n    paths: [\"platform/**\", \".github/workflows/platform-docker.yml\"]\n", ""),
            ("job waits for a push-only job", "  demo-stack:\n",
             "  gate:\n    if: github.ref == 'refs/heads/main'\n    runs-on: ubuntu-latest\n    timeout-minutes: 1\n    steps:\n"
             "      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683\n  demo-stack:\n    needs: [gate]\n"),
            ("condition folded over lines", "  demo-stack:\n",
             "  demo-stack:\n    if: >-\n      github.event_name == 'push' ||\n      github.event_name == 'workflow_dispatch'\n"),
            ("condition with a comment", "  demo-stack:\n", "  demo-stack:\n    if: ${{ github.event_name == 'schedule' }} # weekly\n"),
        ]:
            with self.subTest(label):
                self.assertEqual(workflow_parity.assess(self.copy(("platform-docker.yml", old, new)))[1], lost)
        # A job that names a status check runs whatever its needs did; one that only waits for them does not.
        text = ("on: [push, pull_request]\njobs:\n  main:\n    if: github.event_name == 'push'\n  after:\n    needs: main\n"
                "  report:\n    needs:\n      - main\n      - after\n    if: always()\n  failed:\n    needs: [report]\n    if: failure()\n"
                "  free:\n    if: matrix.os == 'linux'\n  later:\n    needs:\n      - free # first\n      - report\n"
                "  never:\n    needs: [free, after-all]\n  after-all:\n    needs: [after]\n    if: success()\n")
        self.assertEqual({job: workflow_parity.job_runs(text, job) for job in workflow_parity.job_blocks(text)},
                         {"main": False, "after": False, "report": True, "failed": False, "free": True, "later": True,
                          "never": False, "after-all": False})
        for trigger, expected in (("on: push", False), ("on:\n  workflow_call:\n  push:\n    branches: [main]", False),
                                  ("on:\n  - push\n  - workflow_dispatch", False), ("on: [push, pull_request]", True),
                                  ("on:\n  # reviewed changes\n  - pull_request", True), ("on: pull_request_target", False),
                                  ("'on':\n  pull_request:\n    paths: [x]\n  push:", True), ("on: pull_request # all", True)):
            self.assertEqual(workflow_parity.job_runs(trigger + "\njobs:\n  free:\n    runs-on: x\n", "free"), expected, trigger)
        # The same things in other YAML spellings: a comment after the key, a list at its key's own column and a
        # quoted literal alone on a folded line must not turn a running job into a skipped one or the reverse.
        text = ("on: # reviewed changes\n  pull_request:\njobs:\n  main:\n    if: github.event_name == 'push'\n"
                "  compact:\n    needs:\n    - main\n    runs-on: x\n  noted:\n    needs: # the open one\n      - open\n"
                "  open:\n    if: >-\n      github.event_name ==\n      'pull_request'\n  shut:\n    if: \"github.event_name ==\n      'push'\"\n"
                "  block:\n    if: >-\n      'push' != github.event_name || matrix.os == 'linux'\n")
        self.assertEqual({job: workflow_parity.job_runs(text, job) for job in workflow_parity.job_blocks(text)},
                         {"main": False, "compact": False, "noted": True, "open": True, "shut": False, "block": True})
        # The canonical workflow's own conditions, read the same way: every pr-tier lane runs on pull requests and
        # the scheduled or dispatched tiers do not.
        from aggregate import required_lanes
        canonical = (WORKFLOWS / "platform-ci.yml").read_text()
        self.assertEqual([lane for lane in required_lanes("pr") if not workflow_parity.job_runs(canonical, lane)], [])
        self.assertTrue(workflow_parity.job_runs(canonical, "required"))
        self.assertEqual([job for job in ("research", "genuine", "release") if workflow_parity.job_runs(canonical, job)], [])

    def test_a_duplicate_that_stops_running_on_pull_requests_needs_its_canonical_equivalent(self):
        tests = "      - run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n"
        # service-contracts runs Node 22, the canonical lane 24.22.3: each way of not running there is a problem.
        for label, old, new, state in [
            ("step on push only", tests, tests.replace("- run:", "- if: github.event_name == 'push'\n        run:"), "skipped on pull requests"),
            ("job on main only", "  contracts:\n", "  contracts:\n    if: github.ref == 'refs/heads/main'\n", "skipped on pull requests"),
            ("first half printed", tests, tests.replace("- run: pnpm", "- run: echo pnpm"), "printed, not run"),
            ("commented out", tests, "      - run: |\n          # pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n          true\n",
             "printed, not run"),
        ]:
            with self.subTest(label):
                problems = [p for p in workflow_parity.assess(self.copy(("service-contracts.yml", old, new)))[1] if "schemas test" in p]
                self.assertEqual(len(problems), 1, problems)
                self.assertIn(f"duplicate command {state} without an equal or stricter canonical equivalent", problems[0])
                self.assertIn("node 22 here, 24.22.3 in typescript", problems[0])
        # A covered duplicate may stop running on pull requests in any of these ways, exactly as it may be removed.
        directory = self.copy(("dependency-security.yml", "        if: matrix.name == 'platform'\n        run: pnpm typecheck\n",
                               "        if: matrix.name == 'platform' && github.event_name == 'schedule'\n        run: pnpm typecheck\n"))
        rows, problems = workflow_parity.assess(directory)
        self.assertEqual(problems, [])
        row = next(row for row in rows if (row["workflow"], row["command"]) == ("dependency-security.yml", "pnpm typecheck"))
        self.assertEqual((row["present"], row["pullRequests"], row["removable"]), (True, False, "yes"))
        # An `exact` row is still the whole line: `pnpm test || true` is not the classified `pnpm test`.
        directory = self.copy(("platform-dependency-security.yml", "      - run: pnpm test\n", "      - run: pnpm test || true\n"))
        rows, problems = workflow_parity.assess(directory)
        self.assertEqual(problems, ["platform-dependency-security.yml:dependency-compatibility: unclassified run step 'pnpm test || true'; "
                                    "add it to workflow-parity.json"])
        row = next(row for row in rows if (row["workflow"], row["command"]) == ("platform-dependency-security.yml", "pnpm test"))
        self.assertEqual((row["present"], row["state"]), (False, "removed"))

    def test_a_prerequisite_stays_while_its_consumer_runs(self):
        rows = {row["command"]: row for row in workflow_parity.assess()[0]}
        build = "cargo build --locked --manifest-path services/zk-verifier/Cargo.toml"
        self.assertEqual(rows[build]["removable"],
                         "blocked: required by 'vitest run src/zk-verifier.integration.test.ts', which still runs")
        directory = self.copy(("service-contracts.yml", f"      - run: {build}\n",
                               f"      - if: github.event_name != 'pull_request'\n        run: {build}\n"))
        problems = workflow_parity.assess(directory)[1]
        self.assertEqual(len(problems), 1)
        self.assertIn(f"duplicate command skipped on pull requests without an equal or stricter canonical equivalent: {build}", problems[0])
        self.assertIn("required by", problems[0])
        # A consumer that is only printed no longer holds its prerequisite.
        consumer = "pnpm --filter @gefi/api exec vitest run src/zk-verifier.integration.test.ts"
        directory = self.copy(("service-contracts.yml", f"TEST_ZK_VERIFIER_URL=http://127.0.0.1:18092 {consumer}", f"echo {consumer}"))
        rows = {row["command"]: row for row in workflow_parity.assess(directory)[0]}
        self.assertEqual(rows[build]["removable"], "yes")
        self.assertEqual(rows["vitest run src/zk-verifier.integration.test.ts"]["state"], "printed, not run")

    def test_conditions_stay_with_their_own_step(self):
        text = ("jobs:\n  a:\n    steps:\n      - uses: x\n        if: github.event_name != 'pull_request'\n"
                "      - run: one\n      - if: \"github.event_name != 'pull_request'\"\n        run: two\n"
                "      - name: three\n        if: always()\n        run: |\n          three-a\n          three-b\n"
                "      - name: four\n        if: github.event_name != 'pull_request' && always()\n        run: four\n"
                "      - name: five\n        if: ${{ github.event_name != 'pull_request' }}\n        run: five\n"
                "        env:\n          if: not-a-condition\n"
                "      - if: matrix.name == 'x' || github.event_name != 'pull_request'\n        run: six\n")
        steps = workflow_parity.conditioned_steps(workflow_parity.job_blocks(text)["a"])
        self.assertEqual(steps, [(["one"], False), (["two"], True), (["three-a", "three-b"], False),
                                 (["four"], True), (["five"], True), (["six"], False)])

    def test_proven_duplicates_skip_pull_requests_and_keep_main_push_coverage(self):
        # #968 S02-T14: on PR #1426 (d9d16867) these steps ran the same 15 Python tests (by name) and the same 2 and 18
        # Rust tests (by count) as Platform / Python and Platform / Rust on that head. They skip on pull requests only:
        # canonical main push runs are still cancelled in progress, so the push run stays independent main coverage.
        # Deleting them outright reads as "removed", not "skipped on pull requests", and fails this test.
        rows = {row["command"]: row for row in workflow_parity.assess()[0] if row["workflow"] == "service-contracts.yml"}
        for command in ("python -m unittest discover -s services/contracts/tests",
                        "cargo test --locked --manifest-path packages/service-contracts/Cargo.toml",
                        "cargo test --locked --manifest-path services/zk-verifier/Cargo.toml"):
            with self.subTest(command):
                self.assertEqual((rows[command]["present"], rows[command]["pullRequests"], rows[command]["state"], rows[command]["removable"]),
                                 (True, False, "skipped on pull requests", "yes"))
        # The verifier build stays on pull requests: the live TypeScript-to-Rust step still starts its binary there.
        build = rows["cargo build --locked --manifest-path services/zk-verifier/Cargo.toml"]
        self.assertEqual((build["pullRequests"], build["state"]), (True, "runs"))

    def test_unclassified_step_fails(self):
        directory = self.copy(("service-contracts.yml", "      - run: pnpm install --frozen-lockfile\n",
                               "      - run: pnpm install --frozen-lockfile\n      - run: pnpm lint\n"))
        problems = workflow_parity.assess(directory)[1]
        self.assertEqual(problems, ["service-contracts.yml:contracts: unclassified run step 'pnpm lint'; add it to workflow-parity.json"])

    def test_step_parsing_reads_block_scalars_and_skips_defaults(self):
        text = ("jobs:\n  a:\n    defaults:\n      run:\n        working-directory: x\n    steps:\n      - run: one\n"
                "      - name: two\n        run: |\n          first\n\n          second\n      - run: \"three\"\n  b:\n    steps:\n      - run: four\n")
        blocks = workflow_parity.job_blocks(text)
        self.assertEqual(workflow_parity.run_steps(blocks["a"]), [["one"], ["first", "second"], ["three"]])
        self.assertEqual(workflow_parity.run_steps(blocks["b"]), [["four"]])
        self.assertTrue(workflow_parity.covered("24", ["24.22.3"]))
        self.assertFalse(workflow_parity.covered("22", ["24.22.3"]))
        self.assertFalse(workflow_parity.covered("24.22", ["24.2.1"]))


if __name__ == "__main__":
    unittest.main()
