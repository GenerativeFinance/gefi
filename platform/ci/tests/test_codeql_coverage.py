import unittest

import codeql_coverage

LIVE = codeql_coverage.WORKFLOW.read_text()
PATHS = [".github/workflows/codeql.yml", "a.ts", "b.py", "Gemfile", "c.rs", "d.swift"]


class CodeqlCoverageTests(unittest.TestCase):
    def check(self, text=LIVE, paths=PATHS):
        return codeql_coverage.problems(text, paths)

    def changed(self, old, new, count=1):
        self.assertEqual(LIVE.count(old), count, old)
        return LIVE.replace(old, new)

    def test_live_workflow_and_repository_pass(self):
        self.assertEqual(codeql_coverage.problems(LIVE, codeql_coverage.tracked_files()), [])

    def test_repository_needs_every_listed_language_except_ruby_sources(self):
        detected = codeql_coverage.detected_languages(codeql_coverage.tracked_files())
        self.assertEqual(detected, sorted(codeql_coverage.LANGUAGES))

    def test_dropped_language_fails(self):
        text = self.changed("          - language: swift\n            runner: macos-15\n            build-mode: manual\n", "")
        found = self.check(text)
        self.assertTrue(any("must be exactly" in problem for problem in found), found)
        self.assertTrue(any("need CodeQL language swift" in problem for problem in found), found)

    def test_new_source_language_must_be_added(self):
        found = self.check(paths=PATHS + ["tools/main.go"])
        self.assertEqual(found, ["codeql.yml: tracked files need CodeQL language go, which the matrix lacks"])

    def test_swift_must_build_manually_on_macos(self):
        self.assertTrue(self.check(self.changed("runner: macos-15", "runner: ubuntu-24.04")))
        self.assertTrue(self.check(self.changed("build-mode: manual", "build-mode: autobuild")))

    def test_category_must_stay_per_language(self):
        self.assertTrue(self.check(self.changed("category: /language:${{ matrix.language }}", "category: codeql")))

    def test_fork_safe_triggers_and_permissions(self):
        self.assertTrue(self.check(self.changed("  pull_request:\n    branches: [main]\n", "  pull_request_target:\n    branches: [main]\n")))
        self.assertTrue(self.check(self.changed("  contents: read\n", "  contents: write\n")))
        self.assertTrue(self.check(self.changed("persist-credentials: false", "persist-credentials: true")))

    def test_schedule_is_required(self):
        self.assertTrue(self.check(self.changed('  schedule:\n    - cron: "23 4 * * 1"\n', "")))

    def test_old_ref_only_cancelling_group_fails(self):
        text = self.changed("codeql-${{ github.event_name }}-${{ github.ref }}", "codeql-${{ github.ref }}")
        text = text.replace("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", "cancel-in-progress: true")
        self.assertEqual(len(self.check(text)), 2)


if __name__ == "__main__":
    unittest.main()
