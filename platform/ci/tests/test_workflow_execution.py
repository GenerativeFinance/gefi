"""#968 scope 1: an `if:` and a shell line are read for what executes on a pull request, not for their text."""
import time
import unittest

from workflow_execution import STATES, execution, executed, on_pull_request


class PullRequestConditionTests(unittest.TestCase):
    def check(self, expected, conditions):
        for condition in conditions:
            with self.subTest(condition):
                self.assertIs(on_pull_request(condition), expected)

    def test_conditions_that_hold_on_a_pull_request(self):
        self.check(True, [
            None, "", "always()", "success()", "${{ !cancelled() }}", "!failure() && !cancelled()",
            "github.event_name == 'pull_request'", "'pull_request' == github.event_name", "GitHub.Event_Name == 'Pull_Request'",
            "github.event_name != 'push'", "${{ github.event_name != 'schedule' && github.event_name != 'workflow_dispatch' }}",
            "github.event_name == 'pull_request' || github.event_name == 'push'",
            "github.event_name == 'pull_request' || (github.event_name == 'workflow_dispatch' && inputs.tier == 'pr')",
            "!(github.event_name == 'push')", "github.ref != 'refs/heads/main'", "github.ref_type == 'branch'",
            "startsWith(github.ref, 'refs/pull/')", "!startsWith(github.ref, 'refs/tags/')",
            "contains(fromJSON('[\"pull_request\", \"push\"]'), github.event_name)", "contains('pull_request push', github.event_name)",
            "startsWith(github.event_name, 'pull_')", "contains(github.event_name, 'request')",
            "always() || github.event_name == 'push'", "github.event_name",
        ])

    def test_conditions_that_cannot_hold_on_a_pull_request(self):
        self.check(False, [
            "github.event_name != 'pull_request'", "(github.event_name != 'pull_request')", "${{ github.event_name != 'pull_request' }}",
            "github.event_name == 'push'", "github.event_name == 'workflow_dispatch'", "'schedule' == github.event_name",
            "github.event_name == 'push' || github.event_name == 'workflow_dispatch'",
            "github.event_name == 'push' && always()", "always() && github.event_name == 'workflow_dispatch' && inputs.tier == 'release'",
            "github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.tier == 'research')",
            "matrix.name == 'platform' && github.event_name == 'push'", "!(github.event_name == 'pull_request')",
            "github.ref == 'refs/heads/main'", "startsWith(github.ref, 'refs/tags/')", "github.ref_type == 'tag'",
            "github.event_name == 'pull_request' && github.ref == 'refs/heads/main'",
            "contains(fromJSON('[\"push\", \"workflow_dispatch\"]'), github.event_name)", "contains('push,workflow_dispatch', github.event_name)",
            "failure()", "cancelled()", "!always()", "false", "''", "github.event_name == 'it''s'",
        ])

    def test_conditions_the_event_does_not_decide_count_as_running(self):
        self.check(None, [
            "matrix.name == 'platform'", "inputs.tier == 'pr'", "steps.changes.outputs.platform == 'true'",
            "matrix.name == 'x' || github.event_name != 'pull_request'", "github.event_name == 'pull_request' && matrix.name == 'x'",
            "github.event.pull_request.draft == false", "!github.event.pull_request.head.repo.fork", "hashFiles('platform/**') != ''",
            "needs.changes.outputs.count > 0", "vars.ENABLED # owner switch", "not an expression ((",
        ])

    def test_pull_request_properties_are_never_empty_there(self):
        self.check(False, ["github.head_ref == ''", "'' == github.base_ref", "!github.event.pull_request", "!github.head_ref",
                           "github.event.pull_request && github.head_ref == ''"])
        self.check(True, ["github.head_ref != ''", "github.event.pull_request", "github.base_ref && always()"])
        # Anything more about them is open and, as before, counts as running.
        self.check(None, ["!startsWith(github.head_ref, 'dependabot/')", "github.base_ref == 'main'", "contains(github.head_ref, 'x')"])

    def test_an_event_or_ref_reading_this_cannot_decide_is_not_assumed_to_run(self):
        # The safe direction: a unique step then reads as skipped and the author has to write the condition plainly.
        self.check(False, [
            "github.event_name == inputs.event", "endsWith(github.event_name, 'request')", "github.event_name > 'a'",
            "github.ref == 'refs/pull/12/merge'", "github.ref_name == 'main'", "contains(github.ref, 'pull')",
            "github['event_name'] == 'pull_request'", "github.event_name = 'pull_request'", "github.event_name == 'pull_request' ||",
            "matrix.name == 'x' && endsWith(github.event_name, 'request')", "fromJSON('{') == github.event_name",
        ])
        # ... unless the rest of the condition already decides it.
        self.assertIs(on_pull_request("always() || endsWith(github.event_name, 'request')"), True)


class ExecutedCommandTests(unittest.TestCase):
    def ran(self, *lines):
        return [text for _, text in executed(list(lines))]

    def test_commands_the_shell_runs_are_kept_whole(self):
        for line in ("pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test",
                     'node --version > "$RUNNER_TEMP/toolchain.txt"', 'pnpm audit --json > "$RUNNER_TEMP/dependency-audit.json" 2>&1',
                     "ZK_VERIFIER_BIND=127.0.0.1:18092 services/zk-verifier/target/debug/gefi-zk-verifier &",
                     "for attempt in $(seq 1 30); do", "if curl -fsS http://127.0.0.1:18092/health; then break; fi",
                     "git commit -m 'echo pnpm test; # not a comment'", "trap 'kill \"$verifier_pid\"' EXIT"):
            with self.subTest(line):
                self.assertEqual(executed([line]), [(line, line)])

    def test_printed_and_commented_commands_are_not_run(self):
        for line, ran in (("echo pnpm test", ""), ("echo 'pnpm test && pnpm build'", ""), ('printf "%s\\n" "pnpm test"', ""),
                          (": pnpm test", ""), ("# pnpm test", ""), ("true pnpm test", ""),
                          ("CI=1 FORCE_COLOR=\"0 1\" echo pnpm test", ""), ("if curl -fsS x; then echo pnpm test; fi", "if curl -fsS x; fi"),
                          ("pnpm build # then pnpm test", "pnpm build"), ("pnpm build && echo pnpm test", "pnpm build"),
                          ("echo pnpm test; pnpm build", "pnpm build"), ("echo \"$(pnpm test)\"", ""),
                          ("TEST_URL=http://127.0.0.1 pnpm test", "TEST_URL=http://127.0.0.1 pnpm test")):
            with self.subTest(line):
                self.assertEqual(self.ran(line), [ran])

    def test_printed_variants_here_strings_and_assignments_are_not_run(self):
        for line in ("/bin/echo pnpm test", "/usr/bin/printf '%s' 'pnpm test'", "builtin echo pnpm test", "command /bin/echo pnpm test",
                     "CMD='pnpm test'", 'CMD="pnpm test" OTHER=1', "export CMD='pnpm test'", "local CMD=\"pnpm test\""):
            with self.subTest(line):
                self.assertEqual(self.ran(line), [""])
        self.assertEqual(self.ran("cat <<< 'pnpm test' > out"), ["cat  > out"])
        self.assertEqual(self.ran('bash <<<"pnpm test"; pnpm build'), ["bash ; pnpm build"])
        # A substitution in an assignment runs; a declaration's own status hides its failure.
        self.assertEqual(execution(["X=\"$(pnpm test)\""])[0][1][0], 'X="$(pnpm test)"')
        self.assertEqual(execution(["export X=\"$(pnpm test)\""])[0][1], ("", 'export X="$(pnpm test)"', 'export X="$(pnpm test)"'))

    def test_failure_ignored_and_undecided_shell_are_their_own_readings(self):
        ignored, undecided = STATES.index("failure ignored"), STATES.index("undecided shell")
        self.assertEqual(STATES, ("runs", "failure ignored", "undecided shell"))

        def state(lines, shell=None, command="pnpm test"):
            found = [index for _, texts in execution(list(lines), shell) for index, ran in enumerate(texts) if command in ran]
            return STATES[min(found)] if found else None

        for lines, expected in [
            (["pnpm test"], "runs"),
            (["pnpm test || true"], "failure ignored"), (["pnpm test || :"], "failure ignored"),
            (["pnpm test || echo failed"], "failure ignored"), (["pnpm test || exit 0"], "failure ignored"),
            (["pnpm test && pnpm build || true"], "failure ignored"), (["pnpm test ||", "true"], "failure ignored"),
            (["pnpm test || exit 1"], "runs"), (["pnpm test || exit"], "runs"), (["pnpm test || false"], "runs"),
            (["pnpm test || { echo failed; exit 1; }"], "undecided shell"), (["pnpm test || pnpm retry"], "undecided shell"),
            (["pnpm lint || pnpm test"], "undecided shell"),
            (["if false; then pnpm test; fi"], "undecided shell"), (["if false; then", "  pnpm test", "fi"], "undecided shell"),
            (["if x; then :; else pnpm test; fi"], "undecided shell"), (["case $A in", "a) pnpm test ;;", "esac"], "undecided shell"),
            (["for f in $(ls); do pnpm test; done"], "undecided shell"), (["while read -r f; do", "pnpm test", "done < list"], "undecided shell"),
            (["false && pnpm test"], "undecided shell"), (["[ -n \"$CI\" ] && pnpm test"], "undecided shell"),
            (["false && pnpm a && pnpm test"], "undecided shell"), (["! x && pnpm test"], "undecided shell"),
            (["f() { pnpm test; }"], "undecided shell"), (["f() {", "pnpm test", "}"], "undecided shell"),
            (["function f {", "pnpm test", "}"], "undecided shell"), (["f ()", "{", "pnpm test", "}"], "undecided shell"),
            (["exit 0", "pnpm test"], "undecided shell"), (["exit 0; pnpm test"], "undecided shell"),
            (["[ -z \"$X\" ] && exit 0", "pnpm test"], "undecided shell"), (["if x; then exit 0; fi", "pnpm test"], "undecided shell"),
            # Control flow that is closed, or exits only on failure, leaves what follows running.
            (["if x; then exit 1; fi", "pnpm test"], "runs"), (["pnpm build || exit 1", "pnpm test"], "runs"),
            (["for a in 1 2; do", "if curl x; then break; fi", "done", "pnpm test"], "runs"),
            (["f() { echo; }", "pnpm test"], "runs"), (["{ pnpm build; }", "pnpm test"], "runs"),
            (["pnpm build && pnpm test"], "runs"), (["true && pnpm test"], "runs"),
            # A condition's failure only picks a branch, so it never fails the step.
            (["if pnpm test; then x; fi"], "failure ignored"), (["while pnpm test; do x; done"], "failure ignored"),
            (["if pnpm test; then", "  x", "fi", "echo done"], "failure ignored"), (["if x && pnpm test; then y; fi", "z"], "failure ignored"),
        ]:
            with self.subTest(lines):
                self.assertEqual(state(lines), expected)
        # Only bash and sh are read: anything else (python, pwsh, a custom command) may run anything written.
        self.assertEqual(state(["pnpm test"], "sh"), "runs")
        self.assertEqual(state(["pnpm test"], "bash"), "runs")
        for shell in ("python", "pwsh", "bash -l {0}"):
            with self.subTest(shell):
                self.assertEqual(state(["pnpm test"], shell), "undecided shell")
                self.assertEqual(execution(["echo pnpm test"], shell), [("echo pnpm test", ("", "", "echo pnpm test"))])
        self.assertEqual((ignored, undecided), (1, 2))

    def test_errexit_pipefail_background_negation_and_and_lists(self):
        # #968: constructs the 14 Dec checker still read as "runs" although bash -e never fails the step on them.
        def state(lines, shell=None, command="pnpm test"):
            found = [index for _, texts in execution(list(lines), shell) for index, ran in enumerate(texts) if command in ran]
            return STATES[min(found)] if found else None

        for lines, shell, expected in [
            # GitHub runs an unnamed shell as `bash -e {0}` and `sh -e {0}`: a pipeline's status is its last command.
            (["pnpm test | tee log"], None, "failure ignored"), (["pnpm test | tee log"], "sh", "failure ignored"),
            (["pnpm test 2>&1 | tee log", "echo done"], None, "failure ignored"), (["pnpm test 2>&1", "echo done"], None, "runs"),
            (["pnpm test &> log", "echo done"], None, "runs"), (["pnpm test 2>&1 | tee log"], "bash", "runs"),
            # `shell: bash` adds -o pipefail, and so does `set -o pipefail` or `set -euo pipefail` that surely runs.
            (["pnpm test | tee log"], "bash", "runs"), (["set -o pipefail", "pnpm test | tee log"], None, "runs"),
            (["set -euo pipefail", "pnpm test | tee log"], None, "runs"), (["set -eo pipefail; pnpm test | tee log"], "sh", "runs"),
            (["set +o pipefail", "pnpm test | tee log"], "bash", "failure ignored"),
            (["if x; then set -o pipefail; fi", "pnpm test | tee log"], None, "failure ignored"),
            (["cat list | pnpm test"], None, "runs"),
            # `set +e` until `set -e`: only the step's last command still sets its status.
            (["set +e", "pnpm test", "echo done"], None, "failure ignored"), (["set +e", "pnpm test"], None, "runs"),
            (["set +e", "pnpm test", "set -e", "pnpm build"], None, "failure ignored"),
            (["set +e", "pnpm lint", "set -e", "pnpm test", "echo done"], None, "runs"),
            (["set +o errexit", "pnpm test", "echo done"], None, "failure ignored"),
            (["if x; then set +e; fi", "pnpm test", "echo done"], None, "failure ignored"),
            (["if x; then set +e; fi", "set -e", "pnpm test", "echo done"], None, "runs"),
            # A background job's status is never read; `!` inverts it, and errexit ignores a negated pipeline.
            (["pnpm test &", "wait"], None, "failure ignored"), (["pnpm test & pnpm build"], None, "failure ignored"),
            (["! pnpm test"], None, "failure ignored"), (["! pnpm test", "echo done"], None, "failure ignored"),
            # A failing command before `&&` never ends the shell under -e; it only sets the step's status when its
            # list is the step's last.
            (["pnpm test && echo ok", "echo done"], None, "failure ignored"),
            (["pnpm test && pnpm build; echo done"], None, "failure ignored"),
            (["pnpm test && echo ok"], None, "runs"), (["pnpm test && pnpm build", "# trailing comment", ""], None, "runs"),
            (["pnpm build && pnpm test", "echo done"], None, "runs"),
        ]:
            with self.subTest(lines=lines, shell=shell):
                self.assertEqual(state(lines, shell), expected)

    def test_a_line_of_many_quote_pairs_is_read_in_linear_time(self):
        # Alternatives that overlapped on `"` backtracked exponentially: 20 pairs took about 20 seconds.
        started = time.monotonic()
        for line in ('0=' + '""' * 5000 + '!', "A=" + "''" * 5000 + " pnpm test", 'X="unterminated echo pnpm test'):
            with self.subTest(line[:20]):
                self.assertEqual(self.ran(line), [line])
        self.assertLess(time.monotonic() - started, 2)

    def test_here_document_bodies_and_continued_lines(self):
        self.assertEqual(self.ran("cat <<'EOF'", "pnpm test", "EOF", "pnpm build"), ["cat <<'EOF'", "pnpm build"])
        self.assertEqual(self.ran("node --input-type=module <<-JS", "pnpm.test()", "JS"), ["node --input-type=module <<-JS"])
        # A here-string is not a here-document, and its word is input text: neither hides nor runs a command.
        self.assertEqual(self.ran("cat <<< pnpm", "pnpm test"), ["cat", "pnpm test"])
        # `<<` inside arithmetic or quotes is a shift or text, not a here-document: what follows it still runs.
        self.assertEqual(self.ran("n=$((1 << 4))", "pnpm test", "4"), ["n=$((1 << 4))", "pnpm test", "4"])
        self.assertEqual(self.ran("python3 -c 'print(1 << 3)'", "pnpm test"), ["python3 -c 'print(1 << 3)'", "pnpm test"])
        self.assertEqual(self.ran("n=$((1 << 4)); cat <<\"EOF\"", "pnpm test", "EOF"), ['n=$((1 << 4)); cat <<"EOF"'])
        self.assertEqual(executed(["echo \\", "pnpm test", "pnpm \\", "build"]), [("echo pnpm test", ""), ("pnpm build", "pnpm build")])


if __name__ == "__main__":
    unittest.main()
