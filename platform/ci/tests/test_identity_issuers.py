"""#1272: the API's accepted issuers and the gefi-auth verifier's issuer configuration are one value.

The verifier reads infrastructure/cloudflare/workers/auth/src/issuers.json, the API reads
platform/apps/api/src/identity-issuers.json and the web sign-in reads platform/apps/web/src/lib/identity-issuers.json
(#1273). This test fails if the copies differ, or if an issuer or key-set URL reappears as a literal in a source file.
"""
import json
import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
WORKER = REPO / "infrastructure/cloudflare/workers/auth/src"
API = REPO / "platform/apps/api/src"
WEB = REPO / "platform/apps/web/src/lib"


class IdentityIssuerConfigTests(unittest.TestCase):
    def test_worker_and_api_copies_are_identical(self):
        self.assertEqual((WORKER / "issuers.json").read_bytes(), (API / "identity-issuers.json").read_bytes())

    def test_worker_and_web_copies_are_identical(self):
        self.assertEqual((WORKER / "issuers.json").read_bytes(), (WEB / "identity-issuers.json").read_bytes())

    def test_environments_and_kinds(self):
        config = json.loads((WORKER / "issuers.json").read_text())
        self.assertEqual(sorted(config["environments"]), ["dev", "prod", "staging"])
        for name, environment in config["environments"].items():
            kinds = [entry["kind"] for entry in environment["issuers"]]
            self.assertTrue(set(kinds) <= {"oidc", "github-oauth"}, name)
            self.assertLessEqual(kinds.count("github-oauth"), 1, name)
            for entry in environment["issuers"]:
                self.assertTrue(entry["issuer"].startswith("https://"), entry)
                re.compile(entry["subjectPattern"])
                if entry["kind"] == "oidc":
                    self.assertTrue(entry["jwksUrl"].startswith("https://"), entry)
                    self.assertIn(entry["issuer"], entry["issuerValues"])

    def test_github_oauth_is_accepted_in_dev_only(self):
        """Owner decision on #1256, 23 December 2026. Adding it elsewhere needs a new decision."""
        environments = json.loads((WORKER / "issuers.json").read_text())["environments"]
        self.assertEqual(["dev"], [name for name, environment in environments.items()
                                   if any(entry["kind"] == "github-oauth" for entry in environment["issuers"])])

    def test_no_issuer_or_key_set_literal_in_verifier_or_api_source(self):
        config = json.loads((WORKER / "issuers.json").read_text())
        literals = {entry["issuer"] for env in config["environments"].values() for entry in env["issuers"]}
        literals |= {entry["jwksUrl"] for env in config["environments"].values() for entry in env["issuers"] if "jwksUrl" in entry}
        sources = [p for p in WORKER.glob("*.ts") if not p.name.endswith(".test.ts")] + [API / "authorization.ts", WEB / "google-session.ts"]
        for source in sources:
            text = source.read_text()
            for literal in literals:
                self.assertNotIn(f'"{literal}"', text, f"{literal} in {source.name}")


if __name__ == "__main__":
    unittest.main()
