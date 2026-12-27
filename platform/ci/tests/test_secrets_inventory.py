"""The secrets inventory (#1282) must list every secret the canonical platform and CI read, and hold names only."""
import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
INVENTORY = REPO / "platform" / "docs" / "security" / "secrets-inventory.md"


class SecretsInventoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = INVENTORY.read_text()

    def test_every_workflow_secret_is_listed(self):
        names = set()
        for workflow in (REPO / ".github" / "workflows").glob("*.y*ml"):
            names |= set(re.findall(r"secrets\.([A-Z][A-Z0-9_]+)", workflow.read_text()))
        names.discard("GITHUB_TOKEN")
        self.assertTrue(names)
        self.assertEqual({n for n in names if f"`{n}`" not in self.text}, set())

    def test_web_runtime_bindings_and_auth_worker_secrets_are_listed(self):
        bindings = (REPO / "platform/apps/web/src/lib/runtime-bindings.ts").read_text()
        names = set(re.findall(r'"([A-Z][A-Z0-9_]+)"', bindings.split("as const")[0]))
        worker = (REPO / "infrastructure/cloudflare/workers/auth/src/index.ts").read_text()
        names |= set(re.findall(r"^\s+([A-Z][A-Z0-9_]+)\??: string;", worker, re.M))
        self.assertIn("GOOGLE_OAUTH_CLIENT_SECRET", names)
        missing = {n for n in names if f"`{n}`" not in self.text}
        self.assertEqual(missing, set())

    def test_every_credential_and_address_the_services_read_is_listed(self):
        read = r"""(?:\benv(?:iron)?(?:\.get)?(?:\.|\(|\[)\s*["']?|getenv\(["']|env::var\(["'])([A-Z][A-Z0-9_]+)"""
        names = set()
        for folder in ("apps/api/src", "packages/db/src", "services"):
            for path in (REPO / "platform" / folder).rglob("*"):
                where = path.relative_to(REPO).as_posix()
                if path.suffix in {".ts", ".mjs", ".py", ".rs"} and not re.search(r"node_modules|/target/|\.test\.|\.integration\.|/tests?/|/test_|fixtures", where):
                    names |= set(re.findall(read, path.read_text()))
        names = {n for n in names if re.search(r"(URL|DSN|TOKEN|SECRET|PASSWORD|CREDENTIALS?|KEY)$", n)}
        self.assertLessEqual({"DATABASE_URL", "EXIT_DATABASE_URL"}, names)
        self.assertEqual({n for n in names if f"`{n}`" not in self.text}, set())

    def test_api_database_and_contact_secrets_are_listed(self):
        for name in ("DATABASE_URL", "CONTACT_WEBHOOK_URL", "GEFI_ORGANIZATION_ID"):
            self.assertIn(f"`{name}`", self.text)

    def test_target_store_column_is_blank_until_adr_0002(self):
        rows = [line for line in self.text.split("## Non-secret")[0].splitlines() if line.startswith("| `")]
        self.assertTrue(rows)
        for row in rows:
            self.assertEqual(row.split("|")[4].strip(), "", row)

    def test_no_value_shaped_strings(self):
        patterns = [r"postgres(ql)?://[^\s`<]+:[^\s`<@]+@", r"GOCSPX-", r"gh[opsu]_[A-Za-z0-9]{20,}", r"hooks\.slack\.com/services/", r"-----BEGIN"]
        for pattern in patterns:
            self.assertIsNone(re.search(pattern, self.text), pattern)


if __name__ == "__main__":
    unittest.main()
