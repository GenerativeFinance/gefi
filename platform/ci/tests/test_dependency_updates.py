"""#970 scopes 4-5: weekly grouped action updates without the native workflows, and weekly advisory runs."""
from pathlib import Path
import shutil
import tempfile
import unittest

import action_pins
import dependency_updates as du


class DependencyUpdateTests(unittest.TestCase):
    def repository(self, edit=None):
        """A copy of the real config and the two workflows, with `edit(path, text) -> text` applied."""
        directory = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, directory)
        (directory / ".github/workflows").mkdir(parents=True)
        for name in ("dependabot.yml",):
            shutil.copy(du.REPOSITORY / ".github" / name, directory / ".github" / name)
        for name in (*du.WORKFLOWS, *action_pins.EXEMPT):
            shutil.copy(du.REPOSITORY / ".github/workflows" / name, directory / ".github/workflows" / name)
        if edit:
            for path in [directory / ".github/dependabot.yml", *(directory / ".github/workflows").glob("*.yml")]:
                path.write_text(edit(path.name, path.read_text()))
        return directory

    def problems(self, edit=None):
        return du.check(self.repository(edit))["problems"]

    def test_repository_configuration_passes(self):
        result = du.check()
        self.assertEqual(result["problems"], [])
        self.assertEqual(set(result["schedules"]), set(du.WORKFLOWS))

    def test_exclusions_equal_the_native_workflows(self):
        dropped = self.problems(lambda name, text: text.replace("      - .github/workflows/durable-native-job.yml\n", "")
                                if name == "dependabot.yml" else text)
        self.assertEqual(len(dropped), 1)
        self.assertIn("must equal the native workflows", dropped[0])
        extra = self.problems(lambda name, text: text.replace(
            "      - .github/workflows/native-service-distribution.yml\n",
            "      - .github/workflows/native-service-distribution.yml\n      - .github/workflows/platform-ci.yml\n")
            if name == "dependabot.yml" else text)
        self.assertIn("must equal the native workflows", extra[0])

    def test_grouping_interval_and_single_ecosystem(self):
        cases = {
            "ungrouped": ('          - "*"\n', '          - "actions/*"\n'),
            "daily": ("interval: weekly", "interval: daily"),
            "second ecosystem": ("updates:\n", "updates:\n  - package-ecosystem: npm\n    directory: /platform\n"),
        }
        for label, (old, new) in cases.items():
            with self.subTest(label):
                found = self.problems(lambda name, text: text.replace(old, new) if name == "dependabot.yml" else text)
                self.assertTrue(found, label)

    def test_missing_config_fails(self):
        directory = self.repository()
        (directory / ".github/dependabot.yml").unlink()
        self.assertEqual(du.check(directory)["problems"], [".github/dependabot.yml is missing"])

    def test_schedule_must_be_one_weekly_cron(self):
        for label, cron in {"hourly": "0 * * * *", "daily": "23 5 * * *", "monthly": "23 5 1 * *"}.items():
            with self.subTest(label):
                found = self.problems(lambda name, text: text.replace('"23 5 * * 1"', f'"{cron}"'))
                self.assertEqual(found, [f"dependency-security.yml: cron {cron!r} is not one fixed weekly time"])
        removed = self.problems(lambda name, text: text.replace('  schedule:\n    - cron: "41 5 * * 1"\n', ""))
        self.assertEqual(removed, ["platform-dependency-security.yml: needs exactly one schedule cron, found []"])

    def test_existing_triggers_and_permissions_are_kept(self):
        found = self.problems(lambda name, text: text.replace("  pull_request:\n", "  pull_request_target:\n", 1)
                              if name == "dependency-security.yml" else text)
        self.assertEqual(found, ["dependency-security.yml: lost its pull_request trigger"])
        found = self.problems(lambda name, text: text.replace("permissions:\n  contents: read", "permissions:\n  contents: write", 1)
                              if name == "platform-dependency-security.yml" else text)
        self.assertEqual(found, ["platform-dependency-security.yml: top-level permissions must stay contents: read"])

    def test_a_push_cannot_share_the_scheduled_run_group(self):
        found = self.problems(lambda name, text: text.replace(
            "group: dependency-security-${{ github.event_name }}-${{ github.ref }}", "group: dependency-security-${{ github.ref }}"))
        self.assertEqual(found, ["dependency-security.yml: the concurrency group must separate scheduled runs from push runs "
                                 "(github.event_name)"])


if __name__ == "__main__":
    unittest.main()
