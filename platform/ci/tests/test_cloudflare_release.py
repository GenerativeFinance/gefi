"""#93 (9 December scope extension): exact-artifact manifest, candidate and readback checks for Workers."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import cloudflare_release as release

SHA = "c" * 40
OTHER = "d" * 40


def runs(sha=SHA, required="success", verify="success", extra=()):
    found = []
    if required is not None:
        found.append({"name": release.REQUIRED, "head_sha": sha, "app_slug": "github-actions", "status": "completed", "conclusion": required})
    if verify is not None:
        found.append({"name": release.VERIFY, "head_sha": sha, "app_slug": "github-actions", "status": "completed", "conclusion": verify})
    return found + list(extra)


class Fixture:
    """Synthetic bundles, configs and migrations for one environment."""

    def __init__(self, root, environment="staging"):
        self.root, self.environment, self.components = Path(root), environment, {}
        for name in release.COMPONENTS[environment]:
            bundle = self.root / name / "dist"
            bundle.mkdir(parents=True)
            (bundle / "index.js").write_text(f"export default {{ name: {name!r} }};\n")
            (bundle / "index.js.map").write_text("{}\n")
            config = self.root / name / "wrangler.resolved.json"
            config.write_text(json.dumps({"name": f"gefi-{name}", "env": environment}))
            self.components[name] = {"component": name, "worker": f"gefi-{name}", "bundle": str(bundle), "config": str(config)}
        migrations = self.root / "migrations"
        migrations.mkdir()
        (migrations / "0001_init.sql").write_text("create table t (id text);\n")
        (migrations / "0002_more.sql").write_text("alter table t add column v text;\n")
        self.databases = {"gefi-compliance": str(migrations)}

    def manifest(self, **change):
        values = dict(source_sha=SHA, run_id="48139998224", run_attempt=1, environment=self.environment, wrangler="4.169.1",
                      components=list(self.components.values()), databases=self.databases)
        values.update(change)
        return release.build_manifest(**values)


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.fixture = Fixture(self.directory.name)

    def test_manifest_records_every_identity_and_verifies(self):
        manifest = self.fixture.manifest()
        self.assertEqual([c["component"] for c in manifest["components"]], ["auth", "compliance", "api"])
        self.assertEqual((manifest["source_sha"], manifest["run_id"], manifest["run_attempt"], manifest["wrangler"]),
                         (SHA, "48139998224", 1, "4.169.1"))
        self.assertRegex(manifest["d1_migrations"]["gefi-compliance"], r"^[0-9a-f]{64}$")
        self.assertEqual(release.verify(manifest, self.fixture.components), manifest["manifest_digest"])
        # Same inputs, same digest: the manifest is a pure function of the bytes and identities.
        self.assertEqual(self.fixture.manifest()["manifest_digest"], manifest["manifest_digest"])

    def test_tampered_byte_is_manifest_digest_mismatch(self):
        manifest = self.fixture.manifest()
        bundle = Path(self.fixture.components["compliance"]["bundle"]) / "index.js"
        bundle.write_bytes(bundle.read_bytes().replace(b"compliance", b"compliancf"))
        with self.assertRaises(release.Refused) as refused:
            release.verify(manifest, self.fixture.components)
        self.assertEqual(refused.exception.code, "manifest_digest_mismatch")
        self.assertIn("compliance bundle", refused.exception.detail)

    def test_edited_manifest_added_file_or_config_change_is_refused(self):
        manifest = self.fixture.manifest()
        edited = json.loads(json.dumps(manifest))
        edited["components"][0]["bundle_sha256"] = "0" * 64
        for changed in (edited, {**manifest, "source_sha": OTHER}):
            with self.subTest(), self.assertRaises(release.Refused) as refused:
                release.verify(changed, self.fixture.components)
            self.assertEqual(refused.exception.code, "manifest_digest_mismatch")
        (Path(self.fixture.components["auth"]["bundle"]) / "extra.js").write_text("x")
        with self.assertRaises(release.Refused) as refused:
            release.verify(manifest, self.fixture.components)
        self.assertEqual(refused.exception.code, "manifest_digest_mismatch")

    def test_config_change_and_missing_component_are_refused(self):
        manifest = self.fixture.manifest()
        Path(self.fixture.components["api"]["config"]).write_text('{"name": "gefi-api", "env": "prod"}')
        with self.assertRaises(release.Refused) as refused:
            release.verify(manifest, self.fixture.components)
        self.assertIn("api configuration", refused.exception.detail)
        partial = {name: paths for name, paths in self.fixture.components.items() if name != "auth"}
        with self.assertRaises(release.Refused):
            release.verify(manifest, partial)

    def test_build_refuses_bad_identity_order_or_empty_inputs(self):
        for change, code in (({"source_sha": "abc"}, "candidate_sha_invalid"), ({"environment": "dev"}, "environment_invalid"),
                             ({"components": list(reversed(list(self.fixture.components.values())))}, "components_invalid"),
                             ({"databases": {"x": str(Path(self.directory.name) / "auth")}}, "migrations_missing")):
            with self.subTest(code=code), self.assertRaises(release.Refused) as refused:
                self.fixture.manifest(**change)
            self.assertEqual(refused.exception.code, code)
        empty = Path(self.directory.name) / "empty"
        empty.mkdir()
        with self.assertRaises(release.Refused) as refused:
            release.tree_digest(empty)
        self.assertEqual(refused.exception.code, "bundle_missing")


class CandidateTests(unittest.TestCase):
    def gate(self, **change):
        values = dict(ref=release.MAIN, sha=SHA, on_main=True, check_runs=runs(), environment="staging")
        values.update(change)
        return release.candidate(**values)

    def assert_refused(self, code, **change):
        with self.assertRaises(release.Refused) as refused:
            self.gate(**change)
        self.assertEqual(refused.exception.code, code)

    def test_main_green_candidate_is_accepted_for_staging(self):
        self.assertEqual(self.gate()["status"], "accepted")

    def test_non_main_ref_is_refused(self):
        for ref in ("refs/heads/ci-protection-probe/base", "refs/heads/feature", "refs/pull/1/merge", "refs/tags/v1", "main"):
            with self.subTest(ref=ref):
                self.assert_refused("candidate_ref_not_main", ref=ref)
        self.assert_refused("candidate_not_on_main", on_main=False)
        self.assert_refused("candidate_not_on_main", sha="c" * 7)

    def test_missing_failed_or_ambiguous_required_is_refused(self):
        self.assert_refused("candidate_required_not_success", check_runs=runs(required=None))
        for conclusion in ("failure", "cancelled", "skipped", "neutral"):
            with self.subTest(conclusion=conclusion):
                self.assert_refused("candidate_required_not_success", check_runs=runs(required=conclusion))
        self.assert_refused("candidate_required_not_success", check_runs=runs(sha=OTHER))
        duplicate = runs(extra=[{"name": release.REQUIRED, "head_sha": SHA, "app_slug": "github-actions", "status": "completed", "conclusion": "success"}])
        self.assert_refused("candidate_required_not_success", check_runs=duplicate)
        other_app = [dict(run, app_slug="some-app") if run["name"] == release.REQUIRED else run for run in runs()]
        self.assert_refused("candidate_required_not_success", check_runs=other_app)
        self.assert_refused("candidate_verify_not_success", check_runs=runs(verify="failure"))

    def test_prod_needs_the_same_manifest_staged(self):
        digest = "e" * 64
        self.assert_refused("manifest_not_staged", environment="prod")
        self.assert_refused("manifest_not_staged", environment="prod", manifest_digest=digest,
                            staged=[{"environment": "staging", "manifest_digest": "f" * 64, "outcome": "success"}])
        self.assert_refused("manifest_not_staged", environment="prod", manifest_digest=digest,
                            staged=[{"environment": "staging", "manifest_digest": digest, "outcome": "failure"}])
        accepted = self.gate(environment="prod", manifest_digest=digest,
                             staged=[{"environment": "staging", "manifest_digest": digest, "outcome": "success"}])
        self.assertEqual(accepted["manifest_digest"], digest)


class ReadbackTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.manifest = Fixture(directory.name).manifest()
        self.health = {name: {"ok": True, "release": {"source_sha": SHA, "manifest_digest": self.manifest["manifest_digest"]}}
                       for name in release.COMPONENTS["staging"]}

    def test_every_component_reads_back_this_version(self):
        self.assertEqual(release.readback(self.manifest, self.health),
                         [f"readback gefi-{name} version={SHA} match" for name in release.COMPONENTS["staging"]])

    def test_stale_version_with_ok_true_is_version_mismatch(self):
        self.health["compliance"] = {"ok": True, "release": {"source_sha": OTHER, "manifest_digest": "0" * 64}}
        with self.assertRaises(release.Refused) as refused:
            release.readback(self.manifest, self.health)
        self.assertEqual(refused.exception.code, "version_mismatch")
        # Today's /health has no version at all; ok:true alone is not a readback.
        self.health["compliance"] = {"ok": True}
        with self.assertRaises(release.Refused) as refused:
            release.readback(self.manifest, self.health)
        self.assertEqual(refused.exception.code, "version_mismatch")

    def test_missing_or_unhealthy_component_is_refused(self):
        for body, code in ((None, "readback_missing"), ({"ok": False}, "readback_not_ok"), ({"ok": "true"}, "readback_not_ok")):
            with self.subTest(code=code):
                health = dict(self.health, auth=body)
                with self.assertRaises(release.Refused) as refused:
                    release.readback(self.manifest, health)
                self.assertEqual(refused.exception.code, code)


class CommandLineTests(unittest.TestCase):
    def run_cli(self, *argv):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = release.main(list(argv))
        return code, output.getvalue()

    def test_manifest_verify_and_refusal_exit_codes(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = Fixture(directory)
            components = [f"{name}={p['worker']},{p['bundle']},{p['config']}" for name, p in fixture.components.items()]
            manifest = Path(directory) / "release-manifest.json"
            code, out = self.run_cli("manifest", "--source-sha", SHA, "--run-id", "1", "--run-attempt", "1", "--environment", "staging",
                                     "--wrangler", "4.169.1", *sum((["--component", c] for c in components), []),
                                     "--database", f"gefi-compliance={fixture.databases['gefi-compliance']}", "--output", str(manifest))
            self.assertEqual(code, 0, out)
            digest = json.loads(out)["manifest_digest"]
            self.assertEqual(json.loads(manifest.read_text())["manifest_digest"], digest)
            code, out = self.run_cli("verify", "--manifest", str(manifest), *sum((["--component", c] for c in components), []))
            self.assertEqual((code, json.loads(out)["status"]), (0, "verified"))
            (Path(fixture.components["api"]["bundle"]) / "index.js").write_text("tampered")
            code, out = self.run_cli("verify", "--manifest", str(manifest), *sum((["--component", c] for c in components), []))
            self.assertEqual((code, json.loads(out)["code"]), (1, "manifest_digest_mismatch"))
            gate = Path(directory) / "candidate.json"
            gate.write_text(json.dumps({"ref": "refs/heads/feature", "sha": SHA, "on_main": True, "check_runs": runs(), "environment": "staging"}))
            code, out = self.run_cli("candidate", "--input", str(gate))
            self.assertEqual((code, json.loads(out)["code"]), (1, "candidate_ref_not_main"))
            gate.write_text("{not json")
            self.assertEqual(self.run_cli("candidate", "--input", str(gate))[0], 2)


if __name__ == "__main__":
    unittest.main()
