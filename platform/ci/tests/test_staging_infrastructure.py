"""Rules for platform/infra/staging that need no Terraform (#1283). The rest is in its own check.sh."""
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time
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

    def test_the_api_image_holds_what_its_model_settings_name(self):
        image = (PLATFORM/"infra"/"docker"/"Dockerfile.api").read_text()
        python = re.search(r'GEFI_VALUATION_PYTHON\s*= "(/[^"]+)"', CODE).group(1)
        source = re.search(r'GEFI_SOURCE_ROOT\s*= "(/[^"]+)"', CODE).group(1)
        self.assertIn(f"cp {python} /model-python{python.rsplit('/', 1)[0]}/", image)
        self.assertIn("COPY --from=model-python /model-python/ /\n", image)
        self.assertIn(f"COPY --from=build {source} {source}\n", image)
        for path in ("services/quant-engine/gefi_quant", "services/quant-engine/declarations", "evaluation/gfm_protocols",
                     "docs/financial/model-evidence-register.json"):
            self.assertTrue((PLATFORM/path).exists(), path)
            self.assertIn(f"COPY {path} ./{path}\n", image)

    def test_no_container_is_started_through_a_shell(self):
        commands = re.findall(r"^\s*command\s*=\s*\[(.*)\]", CODE, re.M)
        self.assertEqual(sorted(commands), ['"node"', '"node"', '"uvicorn"'])


RELAY = """import net from "node:net";
if (process.env.DATABASE_URL) throw Error("the relay was given the database address");
if (process.env.FAIL_RELAY) process.exit(3);
net.createServer().listen(process.env.GEFI_IDENTITY_RELAY_SOCKET, () => console.log("relay up"));
"""
API = """import fs from "node:fs";
if (!process.env.DATABASE_URL) throw Error("no database address");
if (!fs.lstatSync(process.env.GEFI_IDENTITY_RELAY_SOCKET).isSocket()) throw Error("no relay");
process.on("SIGTERM", () => { console.log("api closed"); process.exit(0); });
console.log("api up");
if (process.env.FAIL_API) process.exit(4);
setInterval(() => {}, 1000);
"""


class StartTests(unittest.TestCase):
    """start-api.mjs as Terraform runs it, with two small programs in place of the relay and the API."""

    def run_unit(self, stop_after=None, **extra):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name, text in {"node_modules/tsx/dist/cli.mjs": "await import(process.cwd() + '/' + process.argv[2] + '.mjs');",
                               "src/identity-relay-main.ts.mjs": RELAY, "src/serve.ts.mjs": API}.items():
                (root/name).parent.mkdir(parents=True, exist_ok=True)
                (root/name).write_text(text)
            socket = root/"private"/"relay.sock"
            socket.parent.mkdir(mode=0o755)
            process = subprocess.Popen(["node", "--input-type=module", "--eval", (STAGING/"start-api.mjs").read_text()], cwd=root, text=True,
                                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                       env={"PATH": os.environ["PATH"], "DATABASE_URL": "fixture", "GEFI_IDENTITY_RELAY_SOCKET": str(socket), **extra})
            try:
                output = ""
                if stop_after:
                    deadline = time.monotonic() + 30
                    while stop_after not in output and time.monotonic() < deadline:
                        output += process.stdout.readline()
                    self.assertEqual(socket.parent.stat().st_mode & 0o777, 0o700)
                    process.send_signal(signal.SIGTERM)
                output += process.communicate(timeout=40)[0]
                return process.returncode, output
            finally:
                process.kill()

    def test_the_api_starts_after_the_relay_and_both_stop_on_request(self):
        code, output = self.run_unit(stop_after="api up")
        self.assertEqual(code, 0, output)
        self.assertLess(output.index("relay up"), output.index("api up"))
        self.assertIn("api closed", output)

    def test_if_either_stops_the_whole_unit_fails(self):
        for name in ("FAIL_RELAY", "FAIL_API"):
            with self.subTest(name):
                code, output = self.run_unit(**{name: "1"})
                self.assertEqual(code, 1, output)
                self.assertIn("stopping both", output)
                self.assertEqual("api up" in output, name == "FAIL_API")


if __name__ == "__main__":
    unittest.main()
