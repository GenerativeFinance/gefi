"""#93 row 10 design input: staging and prod Worker sets differ; how a future policy could link them (not enforced)."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import cloudflare_release as release
import cloudflare_release_link as link

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "cloudflare-environment-comparison.json").read_text())
SHA, RUN = "85b522ae64ece6ca50b7da1ff59a9305864c348d", "48407564674"
# wrangler's dry-run layout: identical code per worker directory, plus files that never run and differ per build.
CODE = {"auth": "export default { auth: 1 };\n", "compliance": "export default { compliance: 1 };\n", "api": "export default { api: 1 };\n"}
DIRECTORY = {"auth": "auth", "compliance": "compliance", "api": "api", "api-eu": "api", "api-us": "api"}


def build(root, code=None, config=None, sha=SHA, run=RUN):
    """Both environments of one synthetic `verify` artifact, as release-bundles.sh lays them out."""
    code, config = dict(CODE, **(code or {})), dict(config or {})
    for environment in release.ENVIRONMENTS:
        base, components, databases = Path(root) / environment, [], {}
        for name in release.COMPONENTS[environment]:
            worker = f"gefi-{name}" if name.startswith("api-") else f"gefi-{name}-{environment}"
            bundle, conf = base / "bundles" / name, base / "configs" / name / "wrangler.jsonc"
            bundle.mkdir(parents=True)
            conf.parent.mkdir(parents=True)
            (bundle / "index.js").write_text(code.get(f"{environment}:{name}", code[DIRECTORY[name]]))
            (bundle / "index.js.map").write_text(json.dumps({"file": str(bundle / "index.js")}))
            (bundle / "README.md").write_text(f'built output assets for the worker "{worker}" generated at {environment}-time.')
            conf.write_text(config.get(f"{environment}:{name}", json.dumps({"name": f"gefi-{DIRECTORY[name]}"})))
            components.append({"component": name, "worker": worker, "bundle": str(bundle), "config": str(conf)})
            if name != "auth":
                migrations = Path(root) / "migrations" / DIRECTORY[name]
                migrations.mkdir(parents=True, exist_ok=True)
                (migrations / "0001_init.sql").write_text(f"create table {DIRECTORY[name]} (id text);\n")
                databases[f"{worker}/DB"] = str(migrations)
        manifest = release.build_manifest(source_sha=sha, run_id=run, run_attempt=1, environment=environment, wrangler="4.169.1",
                                          components=components, databases=databases)
        (base / "release-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


def staged_record(root, **change):
    manifest = json.loads((Path(root) / "staging" / "release-manifest.json").read_text())
    record = {"environment": "staging", "source_sha": SHA, "manifest_digest": manifest["manifest_digest"], "run_id": RUN,
              "outcome": "success", "readback": []}
    record.update(change)
    return record


class LocalBuildFixtureTests(unittest.TestCase):
    """Two local dry-run builds of one commit (digests only): what differs, and what stays the same."""

    def rows(self, environment):
        return {row["component"]: row for row in FIXTURE["components"] if row["environment"] == environment}

    def test_staging_and_prod_manifests_list_different_workers_so_digests_differ(self):
        staging, prod = self.rows("staging"), self.rows("prod")
        self.assertEqual(tuple(staging), release.COMPONENTS["staging"])
        self.assertEqual(tuple(prod), release.COMPONENTS["prod"])
        for first, second in zip(*FIXTURE["manifest_digests_builds"].values()):
            self.assertNotEqual(first, second)
        self.assertEqual(set(prod) - set(staging), {"api-eu", "api-us"})

    def test_shared_components_run_the_same_code_and_configuration(self):
        staging, prod = self.rows("staging"), self.rows("prod")
        for name in staging:
            with self.subTest(component=name):
                self.assertEqual(staging[name]["executable_sha256"], prod[name]["executable_sha256"])
                self.assertEqual(staging[name]["config_sha256"], prod[name]["config_sha256"])
                self.assertEqual(staging[name]["d1_migrations_sha256"], prod[name]["d1_migrations_sha256"])
                self.assertNotEqual(staging[name]["worker"], prod[name]["worker"])
                self.assertFalse(set(staging[name]["bundle_sha256_builds"]) & set(prod[name]["bundle_sha256_builds"]))

    def test_regional_siblings_are_the_edge_code_never_deployed_in_staging(self):
        prod = self.rows("prod")
        for name in ("api-eu", "api-us"):
            for key in ("executable_sha256", "config_sha256", "d1_migrations_sha256"):
                self.assertEqual(prod[name][key], prod["api"][key])
            self.assertNotEqual(prod[name]["bundle_sha256_builds"], prod["api"]["bundle_sha256_builds"])

    def test_bundle_digests_change_per_build_while_executable_digests_do_not(self):
        for row in FIXTURE["components"]:
            first, second = row["bundle_sha256_builds"]
            self.assertNotEqual(first, second, row["component"])
        manifests = FIXTURE["manifest_digests_builds"]
        self.assertNotEqual(*manifests["staging"])
        self.assertNotEqual(*manifests["prod"])


class ExecutableDigestTests(unittest.TestCase):
    def test_ignores_only_readme_and_source_maps(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "index.js").write_text("code\n")
            (root / "README.md").write_text("at 1\n")
            (root / "index.js.map").write_text("{}\n")
            first = link.executable_digest(root)
            (root / "README.md").write_text("at 2\n")
            (root / "index.js.map").write_text('{"file": "/elsewhere"}\n')
            self.assertEqual(first, link.executable_digest(root))
            (root / "chunk.js").write_text("more\n")
            self.assertNotEqual(first, link.executable_digest(root))

    def test_refuses_missing_empty_non_executable_or_linked_bundles(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for setup, code in ((lambda: None, "bundle_missing"), (lambda: (root / "README.md").write_text("x"), "bundle_missing"),
                                (lambda: (root / "index.js").symlink_to(root / "README.md"), "bundle_invalid")):
                setup()
                with self.subTest(code=code), self.assertRaises(release.Refused) as refused:
                    link.executable_digest(root)
                self.assertEqual(refused.exception.code, code)
            with self.assertRaises(release.Refused):
                link.executable_digest(root / "absent")


class LinkPreviewTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = directory.name

    def test_provenance_verifies_every_byte_before_comparing(self):
        build(self.root)
        found = link.provenance(self.root, source_sha=SHA, run_id=RUN)
        self.assertFalse(found["manifest_digests_equal"])
        self.assertEqual(8, len(found["components"]))
        # Linking ignores README and maps, verification does not: tampering with either is still refused.
        for path in ("prod/bundles/api-eu/README.md", "staging/bundles/auth/index.js.map", "prod/bundles/api/index.js",
                     "staging/configs/compliance/wrangler.jsonc"):
            with self.subTest(path=path):
                target = Path(self.root) / path
                original = target.read_bytes()
                target.write_bytes(original + b" ")
                with self.assertRaises(release.Refused) as refused:
                    link.provenance(self.root, source_sha=SHA, run_id=RUN)
                self.assertEqual(refused.exception.code, "manifest_digest_mismatch")
                target.write_bytes(original)
        for change, code in (({"source_sha": "f" * 40}, "manifest_identity_mismatch"), ({"run_id": "1"}, "manifest_identity_mismatch")):
            with self.assertRaises(release.Refused) as refused:
                link.provenance(self.root, **dict({"source_sha": SHA, "run_id": RUN}, **change))
            self.assertEqual(refused.exception.code, code)

    def test_same_run_staging_success_links_by_code_but_not_by_component(self):
        build(self.root)
        preview = link.link_preview(self.root, [staged_record(self.root)], source_sha=SHA, run_id=RUN)
        self.assertEqual((preview["enforced"], preview["staged"], preview["current_policy"]), (False, True, "manifest_not_staged"))
        self.assertEqual((preview["same_component"], preview["code_linked"]), ("refused", "would_admit"))
        self.assertEqual((preview["code_only"], preview["unlinked"]), (["api-eu", "api-us"], []))
        self.assertEqual({item["component"]: item["staged_as"] for item in preview["links"]},
                         {"auth": "auth", "compliance": "compliance", "api-eu": "api", "api-us": "api", "api": "api"})

    def test_unrecorded_failed_or_foreign_staging_is_refused_by_both_variants(self):
        build(self.root)
        for records in ([], [staged_record(self.root, outcome="failure")], [staged_record(self.root, run_id="1")],
                        [staged_record(self.root, source_sha="f" * 40)], [staged_record(self.root, environment="prod")],
                        [staged_record(self.root, manifest_digest="0" * 64)], ["not a record"]):
            with self.subTest(records=records):
                preview = link.link_preview(self.root, records, source_sha=SHA, run_id=RUN)
                self.assertEqual((preview["same_component"], preview["code_linked"], preview["code"]), ("refused", "refused", "staging_not_recorded"))

    def test_prod_code_or_configuration_that_never_ran_in_staging_is_unlinked(self):
        for change in ({"code": {"prod:auth": "export default { auth: 2 };\n"}}, {"config": {"prod:api-us": '{"name": "gefi-api", "x": 1}'}}):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as directory:
                build(directory, **change)
                preview = link.link_preview(directory, [staged_record(directory)], source_sha=SHA, run_id=RUN)
                self.assertEqual((preview["same_component"], preview["code_linked"]), ("refused", "refused"))
                self.assertEqual(len(preview["unlinked"]), 1)

    def test_current_policy_is_unchanged(self):
        build(self.root)
        record = staged_record(self.root)
        prod = json.loads((Path(self.root) / "prod" / "release-manifest.json").read_text())
        runs = [{"name": name, "head_sha": SHA, "app_slug": "github-actions", "status": "completed", "conclusion": "success"}
                for name in (release.REQUIRED, release.VERIFY)]
        with self.assertRaises(release.Refused) as refused:
            release.candidate(ref=release.MAIN, sha=SHA, on_main=True, check_runs=runs, environment="prod",
                              manifest_digest=prod["manifest_digest"], staged=[record])
        self.assertEqual(refused.exception.code, "manifest_not_staged")

    def test_cli_prints_provenance_preview_and_refusals(self):
        build(self.root)
        staged = Path(self.root) / "staged.json"
        staged.write_text(json.dumps([staged_record(self.root)]))
        for argv, code, key in (([], 0, "components"), (["--staged", str(staged)], 0, "code_linked"),
                                (["--run-id", "1"], 1, "code")):
            output = io.StringIO()
            arguments = [self.root, "--source-sha", SHA, "--run-id", RUN] + argv
            with contextlib.redirect_stdout(output):
                self.assertEqual(code, link.main(arguments))
            self.assertIn(key, json.loads(output.getvalue()))


if __name__ == "__main__":
    unittest.main()
