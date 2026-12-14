"""#968 scope 1: an `if:` and a shell line are read for what executes on a pull request, not for their text."""
import time
import unittest

from workflow_execution import executed, on_pull_request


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
        self.assertEqual(self.ran("cat <<< pnpm", "pnpm test"), ["cat <<< pnpm", "pnpm test"])
        # `<<` inside arithmetic or quotes is a shift or text, not a here-document: what follows it still runs.
        self.assertEqual(self.ran("n=$((1 << 4))", "pnpm test", "4"), ["n=$((1 << 4))", "pnpm test", "4"])
        self.assertEqual(self.ran("python3 -c 'print(1 << 3)'", "pnpm test"), ["python3 -c 'print(1 << 3)'", "pnpm test"])
        self.assertEqual(self.ran("n=$((1 << 4)); cat <<\"EOF\"", "pnpm test", "EOF"), ['n=$((1 << 4)); cat <<"EOF"'])
        self.assertEqual(executed(["echo \\", "pnpm test", "pnpm \\", "build"]), [("echo pnpm test", ""), ("pnpm build", "pnpm build")])


if __name__ == "__main__":
    unittest.main()
