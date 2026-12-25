"""Rules for platform/infra/staging that need no Terraform (#1283). The rest is in its own check.sh."""
from pathlib import Path
import re
import unittest

PLATFORM = Path(__file__).resolve().parents[2]
STAGING = PLATFORM/"infra"/"staging"
INVENTORY = PLATFORM/"docs"/"security"/"secrets-inventory.md"
CODE = "\n".join(path.read_text() for path in sorted(STAGING.glob("*.tf")))
RESOURCES = set(re.findall(r'^resource "([a-z0-9_]+)"', CODE, re.M))


def declared_secrets():
    block = re.search(r"^  secrets = \{\n(.*?)^  \}", CODE, re.M | re.S).group(1)
    return re.findall(r"^    ([A-Z_]+)\s*=", block, re.M)


class StagingInfrastructureTests(unittest.TestCase):
    def test_every_secret_is_in_the_inventory_and_once_in_the_readme_table(self):
        secrets = declared_secrets()
        self.assertEqual(len(secrets), 4)
        inventory = INVENTORY.read_text().split("## Non-secret")[0]
        rows = re.findall(r"^\| `([A-Z_]+)` \|", (STAGING/"README.md").read_text(), re.M)
        self.assertEqual(sorted(rows), sorted(secrets))
        for name in secrets:
            self.assertRegex(inventory, rf"(?m)^\| `{name}`")

    def test_no_secret_value_can_reach_the_code_or_the_state(self):
        # A secret version, a generated password, a database password or a service account key would all be stored in state.
        for kind in ("google_secret_manager_secret_version", "random_password", "google_service_account_key", "tls_private_key"):
            self.assertNotIn(kind, CODE)
        self.assertNotRegex(CODE, r"(?m)^\s*(root_)?password\s*=")
        self.assertNotRegex(CODE, r"postgres(ql)?://")

    def test_nothing_accepts_a_public_connection(self):
        public = {kind for kind in RESOURCES if "forwarding_rule" in kind or "service_iam" in kind or kind in (
            "google_cloud_run_v2_service", "google_cloud_run_service", "google_compute_instance", "google_compute_firewall")}
        self.assertEqual(public, set())
        self.assertNotIn("allUsers", CODE)
        self.assertNotIn("allAuthenticatedUsers", CODE)

    def test_no_person_holds_a_standing_role(self):
        self.assertFalse({kind for kind in RESOURCES if kind.startswith("google_project_iam_") and kind not in (
            "google_project_iam_audit_config", "google_project_iam_custom_role")})
        self.assertNotRegex(CODE, r'member\s*=\s*"(user|group):')


if __name__ == "__main__":
    unittest.main()
