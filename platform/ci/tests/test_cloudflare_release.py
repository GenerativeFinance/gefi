"""#93 (9 December scope extension): exact-artifact manifest, candidate and readback checks for Workers."""
import contextlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import textwrap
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
        self.databases = {f"gefi-{name}/DB": str(migrations) for name in release.COMPONENTS[environment] if name in release.D1}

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
        self.assertEqual(sorted(manifest["d1_migrations"]), ["gefi-api/DB", "gefi-compliance/DB"])
        self.assertRegex(manifest["d1_migrations"]["gefi-compliance/DB"], r"^[0-9a-f]{64}$")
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
                             ({"databases": dict(self.fixture.databases, **{"gefi-api/DB": str(Path(self.directory.name) / "auth")})},
                              "migrations_missing")):
            with self.subTest(code=code), self.assertRaises(release.Refused) as refused:
                self.fixture.manifest(**change)
            self.assertEqual(refused.exception.code, code)
        empty = Path(self.directory.name) / "empty"
        empty.mkdir()
        with self.assertRaises(release.Refused) as refused:
            release.tree_digest(empty)
        self.assertEqual(refused.exception.code, "bundle_missing")


class IdentityAndMissingBundleTests(unittest.TestCase):
    """Row 6: the uploaded copy must be this run's bytes for this SHA, and every bundle must be present."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.fixture = Fixture(self.directory.name, "prod")
        self.manifest = self.fixture.manifest()

    def test_expected_source_sha_and_run_id_are_bound(self):
        digest = release.verify(self.manifest, self.fixture.components, source_sha=SHA, run_id=48139998224)
        self.assertEqual(digest, self.manifest["manifest_digest"])
        for expected in ({"source_sha": OTHER}, {"run_id": "1"}, {"source_sha": SHA, "run_id": "48139998225"}):
            with self.subTest(expected=expected), self.assertRaises(release.Refused) as refused:
                release.verify(self.manifest, self.fixture.components, **expected)
            self.assertEqual(refused.exception.code, "manifest_identity_mismatch")

    def test_rewritten_identity_breaks_the_digest_before_the_identity_check(self):
        rewritten = {**self.manifest, "source_sha": OTHER}
        with self.assertRaises(release.Refused) as refused:
            release.verify(rewritten, self.fixture.components, source_sha=OTHER)
        self.assertEqual(refused.exception.code, "manifest_digest_mismatch")

    def test_missing_or_emptied_bundle_is_bundle_missing(self):
        for name, damage in (("api-eu", lambda path: [child.unlink() for child in path.iterdir()]),
                             ("api-us", lambda path: [child.unlink() for child in path.iterdir()] and path.rmdir())):
            damage(Path(self.fixture.components[name]["bundle"]))
            with self.subTest(component=name), self.assertRaises(release.Refused) as refused:
                release.verify(self.manifest, self.fixture.components)
            self.assertEqual(refused.exception.code, "bundle_missing")


# Shapes captured from the GitHub API on 2026-12-09: main 85b522ae compared with main is `identical`; #1054's head
# 6e31f092 is `ahead`; run 48407564674 lists its `Typecheck + test` job with the run's head SHA.
MAIN_SHA = "85b522ae64ece6ca50b7da1ff59a9305864c348d"
RUN_ID = "48407564674"
RUN_ATTEMPT = 1


def compare(status="identical", base=MAIN_SHA):
    return {"status": status, "ahead_by": int(status in ("ahead", "diverged")), "behind_by": int(status in ("behind", "diverged")),
            "merge_base_commit": {"sha": base}}


def required_api(*runs):
    runs = runs or ({"name": release.REQUIRED, "head_sha": MAIN_SHA, "status": "completed", "conclusion": "success",
                     "app": {"slug": "github-actions"}, "id": 148660071535},)
    return {"total_count": len(runs), "check_runs": list(runs)}


def jobs_api(*jobs):
    jobs = jobs or ({"name": release.VERIFY, "head_sha": MAIN_SHA, "status": "completed", "conclusion": "success",
                     "run_id": int(RUN_ID), "id": 148673914390},
                    {"name": "Deploy ${{ (github.event.inputs.env || 'staging') }}", "head_sha": MAIN_SHA, "status": "queued",
                     "conclusion": None, "run_id": int(RUN_ID), "id": 148675141552})
    return {"total_count": len(jobs), "jobs": list(jobs)}


def artifact_tree(root, environment="staging", sha=MAIN_SHA, run_id=RUN_ID, **change):
    """The layout release-bundles.sh uploads: <env>/{release-manifest.json,bundles/<c>/,configs/<c>/wrangler.jsonc}.

    The SQL is not uploaded: like the real one, the manifest digests `<root>/workers/<directory>/migrations`, the
    stand-in for the checkout's infrastructure/cloudflare/workers that `sources(root)` hands to the verifier."""
    base = Path(root) / environment
    components = []
    for name in release.COMPONENTS[environment]:
        bundle, config = base / "bundles" / name, base / "configs" / name / "wrangler.jsonc"
        bundle.mkdir(parents=True)
        config.parent.mkdir(parents=True)
        (bundle / "index.js").write_text(f"export default {{ name: {name!r} }};\n")
        (bundle / "README.md").write_text(f'built output assets for the worker "gefi-{name}-{environment}"')
        config.write_text(json.dumps({"name": f"gefi-{name}"}))
        components.append({"component": name, "worker": f"gefi-{name}-{environment}", "bundle": str(bundle), "config": str(config)})
    for directory in sorted(set(release.D1.values())):
        (sources(root) / directory / "migrations").mkdir(parents=True, exist_ok=True)
        (sources(root) / directory / "migrations" / "0001_init.sql").write_text(f"create table {directory} (id text);\n")
    values = dict(source_sha=sha, run_id=run_id, run_attempt=RUN_ATTEMPT, environment=environment, wrangler="4.169.1", components=components,
                  databases={name: str(sources(root) / directory / "migrations") for name, directory in release.database_sources(components).items()})
    values.update(change)
    manifest = release.build_manifest(**values)
    (base / "release-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


def sources(root):
    return Path(root) / "workers"


class CandidateCheckTests(unittest.TestCase):
    """Row 7: main ancestry, exact-head Required/verify evidence and the downloaded bytes, before `candidate`."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name) / "download"
        self.manifest = artifact_tree(self.root)

    def check(self, **change):
        values = dict(ref=release.MAIN, sha=MAIN_SHA, environment="staging", run_id=RUN_ID, run_attempt=RUN_ATTEMPT, compare=compare(),
                      required_api=required_api(), jobs_api=jobs_api(), artifact_root=self.root)
        values.update(change)
        values.setdefault("workers_root", sources(values["artifact_root"]))
        return release.candidate_check(**values)

    def refused(self, code, **change):
        with self.assertRaises(release.Refused) as refused:
            self.check(**change)
        self.assertEqual(code, refused.exception.code, refused.exception.detail)
        return refused.exception

    def test_main_head_with_exact_evidence_and_intact_bytes_is_accepted(self):
        decision = self.check()
        self.assertEqual(("accepted", self.manifest["manifest_digest"]), (decision["status"], decision["manifest_digest"]))

    def test_main_ancestry_comes_from_compare(self):
        self.assertTrue(release.on_main_from_compare(compare("identical"), MAIN_SHA))
        self.assertTrue(release.on_main_from_compare(compare("behind"), MAIN_SHA))
        for value in (compare("ahead"), compare("diverged"), compare("behind", OTHER), {}, None, {"status": "identical"}):
            with self.subTest(compare=value):
                self.assertFalse(release.on_main_from_compare(value, MAIN_SHA))
        self.assertFalse(release.on_main_from_compare(compare(), "85b522ae"))
        for status in ("ahead", "diverged"):
            self.refused("candidate_not_on_main", compare=compare(status))
        self.refused("candidate_not_on_main", compare={})

    def test_required_must_be_one_completed_success_on_the_exact_head(self):
        good = required_api()["check_runs"][0]
        for runs in ((), ({**good, "head_sha": OTHER},), ({**good, "conclusion": "failure"},), ({**good, "status": "in_progress", "conclusion": None},),
                     ({**good, "app": {"slug": "some-other-app"}},), (good, {**good, "id": 2})):
            with self.subTest(runs=runs):
                self.refused("candidate_required_not_success", required_api={"check_runs": list(runs)})

    def test_verify_evidence_is_this_runs_job_on_the_exact_head(self):
        good = jobs_api()["jobs"][0]
        for jobs in ((), ({**good, "head_sha": OTHER},), ({**good, "conclusion": "failure"},), ({**good, "run_id": 1},),
                     ({**good, "name": "Typecheck"},)):
            with self.subTest(jobs=jobs):
                self.refused("candidate_verify_not_success", jobs_api={"jobs": list(jobs)})
        evidence = release.evidence(required_api(), jobs_api(), RUN_ID)
        self.assertEqual([release.REQUIRED, release.VERIFY], [item["name"] for item in evidence])

    def test_ref_and_evidence_are_refused_before_the_bytes_are_trusted(self):
        missing = Path(self.directory.name) / "nothing"
        self.refused("candidate_ref_not_main", ref="refs/pull/1054/merge", artifact_root=missing)
        self.refused("candidate_required_not_success", required_api={"check_runs": []}, artifact_root=missing)

    def test_missing_downloaded_artifact_parts_are_refused(self):
        self.refused("artifact_missing", artifact_root=Path(self.directory.name) / "nothing")
        (self.root / "staging" / "configs" / "api" / "wrangler.jsonc").unlink()
        self.refused("artifact_missing")

    def test_missing_bundle_is_refused(self):
        bundle = self.root / "staging" / "bundles" / "compliance"
        for child in bundle.iterdir():
            child.unlink()
        bundle.rmdir()
        self.refused("bundle_missing")

    def test_mismatched_downloaded_bytes_are_refused(self):
        for damage, code in ((lambda: (self.root / "staging/bundles/auth/index.js").write_text("tampered"), "manifest_digest_mismatch"),
                             (lambda: (self.root / "staging/bundles/api/extra.js").write_text("x"), "manifest_digest_mismatch"),
                             (lambda: (self.root / "staging/configs/auth/wrangler.jsonc").write_text("{}"), "manifest_digest_mismatch")):
            with self.subTest(code=code):
                fresh = Path(tempfile.mkdtemp(dir=self.directory.name)) / "download"
                artifact_tree(fresh)
                self.root = fresh
                damage()
                self.refused(code)

    def test_manifest_from_another_run_or_commit_or_environment_is_refused(self):
        other = Path(self.directory.name) / "other-run"
        artifact_tree(other, run_id="1")
        self.refused("manifest_identity_mismatch", artifact_root=other)
        other_sha = Path(self.directory.name) / "other-sha"
        artifact_tree(other_sha, sha=OTHER)
        self.refused("manifest_identity_mismatch", artifact_root=other_sha)
        swapped = Path(self.directory.name) / "swapped"
        artifact_tree(swapped, "prod")
        (swapped / "staging").mkdir()
        (swapped / "staging" / "release-manifest.json").write_text((swapped / "prod" / "release-manifest.json").read_text())
        self.refused("manifest_invalid", artifact_root=swapped)
        (self.root / "staging" / "release-manifest.json").write_text("{not json")
        self.refused("manifest_invalid")

    def test_prod_needs_a_staged_manifest_after_its_own_bytes_verify(self):
        prod = Path(self.directory.name) / "prod-download"
        manifest = artifact_tree(prod, "prod")
        self.refused("manifest_not_staged", environment="prod", artifact_root=prod)
        staged = [{"environment": "staging", "manifest_digest": manifest["manifest_digest"], "outcome": "success"}]
        self.assertEqual("accepted", self.check(environment="prod", artifact_root=prod, staged=staged)["status"])

    def test_cli_records_accepted_and_refused_decisions(self):
        evidence = Path(self.directory.name) / "evidence"
        evidence.mkdir()
        for name, value in (("compare", compare()), ("required", required_api()), ("jobs", jobs_api())):
            (evidence / f"{name}.json").write_text(json.dumps(value))
        (evidence / "empty.json").write_text("")

        def run(**change):
            argv = {"--ref": release.MAIN, "--sha": MAIN_SHA, "--environment": "staging", "--run-id": RUN_ID,
                    "--run-attempt": str(RUN_ATTEMPT), "--workers": str(sources(self.root)),
                    "--compare": str(evidence / "compare.json"), "--required": str(evidence / "required.json"),
                    "--jobs": str(evidence / "jobs.json"), "--artifact": str(self.root), "--output": str(evidence / "decision.json")}
            argv.update(change)
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code = release.main(["candidate-check", *sum(([key, value] for key, value in argv.items()), [])])
            return code, json.loads((evidence / "decision.json").read_text())

        code, decision = run()
        self.assertEqual((0, "accepted", "verified"), (code, decision["status"], decision["artifact"]["status"]))
        self.assertEqual(self.manifest["manifest_digest"], decision["artifact"]["manifest_digest"])
        # A PR run: refused on the ref, and its downloaded bytes are still checked and recorded.
        code, decision = run(**{"--ref": "refs/pull/1054/merge"})
        self.assertEqual((1, "candidate_ref_not_main", "verified"), (code, decision["code"], decision["artifact"]["status"]))
        code, decision = run(**{"--compare": str(evidence / "empty.json")})
        self.assertEqual((1, "candidate_not_on_main"), (code, decision["code"]))
        code, decision = run(**{"--required": str(evidence / "missing.json")})
        self.assertEqual((1, "candidate_required_not_success"), (code, decision["code"]))
        code, decision = run(**{"--artifact": str(evidence / "no-download")})
        self.assertEqual((1, "artifact_missing", "artifact_missing"), (code, decision["code"], decision["artifact"]["code"]))


class CandidateIdentityAndDatabaseTests(unittest.TestCase):
    """13 December CI research: the gate accepted a manifest of another attempt, a freshly built manifest with no
    database inventory, and SQL changed after the manifest was written. Each is a refusal; the control stays accepted."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name) / "download"
        self.manifest = artifact_tree(self.root)

    def decide(self, root=None, **change):
        root = root or self.root
        values = dict(ref=release.MAIN, sha=MAIN_SHA, environment="staging", run_id=RUN_ID, run_attempt=RUN_ATTEMPT, compare=compare(),
                      required_api=required_api(), jobs_api=jobs_api(), artifact_root=root, workers_root=sources(root))
        values.update(change)
        try:
            return release.candidate_check(**values)["status"], ""
        except release.Refused as refusal:
            return refusal.code, refusal.detail

    def fresh(self, name, environment="staging", **change):
        root = Path(self.directory.name) / name
        return root, artifact_tree(root, environment, **change)

    def rewrite(self, root, edit, environment="staging"):
        """Edit a written manifest and give it a digest of its own, as a rebuilt manifest would have."""
        path = root / environment / "release-manifest.json"
        manifest = json.loads(path.read_text())
        edit(manifest)
        manifest["manifest_digest"] = release.body_digest(manifest)
        path.write_text(json.dumps(manifest))

    def test_control_is_accepted_for_both_environments(self):
        self.assertEqual(self.decide()[0], "accepted")
        root, manifest = self.fresh("prod", "prod")
        staged = [{"environment": "staging", "manifest_digest": manifest["manifest_digest"], "outcome": "success"}]
        self.assertEqual(self.decide(root, environment="prod", staged=staged)[0], "accepted")
        self.assertEqual(sorted(manifest["d1_migrations"]),
                         ["gefi-api-eu-prod/DB", "gefi-api-prod/DB", "gefi-api-us-prod/DB", "gefi-compliance-prod/DB"])

    def test_manifest_of_another_attempt_of_the_same_run_and_commit_is_refused(self):
        # A rerun keeps the run id and the SHA; only the attempt tells its bundles from the first attempt's.
        root, manifest = self.fresh("attempt-2", run_attempt=2)
        self.assertEqual((manifest["run_id"], manifest["source_sha"], manifest["run_attempt"]), (RUN_ID, MAIN_SHA, 2))
        code, detail = self.decide(root)
        self.assertEqual(code, "manifest_identity_mismatch")
        self.assertIn("run_attempt 2, expected '1'", detail)
        self.assertEqual(self.decide(root, run_attempt=2)[0], "accepted")
        self.assertEqual(self.decide(run_attempt=2)[0], "manifest_identity_mismatch")
        for attempt in (1, "1"):  # the workflow passes text, the manifest holds a number
            self.assertEqual(release.verify_downloaded(self.root, "staging", source_sha=MAIN_SHA, run_id=RUN_ID, run_attempt=attempt,
                                                       workers_root=sources(self.root)), self.manifest["manifest_digest"])

    def test_gate_has_no_way_to_skip_the_attempt_or_the_migrations(self):
        for missing in ({"run_attempt": None}, {"workers_root": None}):
            with self.subTest(missing=missing), self.assertRaises(ValueError):
                self.decide(**missing)
        with self.assertRaises(TypeError):
            release.candidate_check(ref=release.MAIN, sha=MAIN_SHA, environment="staging", run_id=RUN_ID, compare=compare(),
                                    required_api=required_api(), jobs_api=jobs_api(), artifact_root=self.root)

    def test_manifest_cannot_be_built_without_every_database_its_components_own(self):
        expected = {"gefi-api-staging/DB", "gefi-compliance-staging/DB"}
        self.assertEqual(set(self.manifest["d1_migrations"]), expected)
        migrations = str(sources(self.root) / "api" / "migrations")
        for databases in ({}, {"gefi-api-staging/DB": migrations}, {"gefi-compliance-staging/DB": migrations},
                          {**dict.fromkeys(expected, migrations), "gefi-auth-staging/DB": migrations},
                          {**dict.fromkeys(expected, migrations), "fake-api/DB": migrations}):
            with self.subTest(databases=sorted(databases)), self.assertRaises(release.Refused) as refused:
                artifact_tree(Path(tempfile.mkdtemp(dir=self.directory.name)), databases=databases)
            self.assertEqual(refused.exception.code, "databases_invalid")

    def test_rebuilt_manifest_with_an_empty_or_altered_inventory_is_refused(self):
        # The digest only shows the manifest was not edited afterwards; a manifest built without a database is intact.
        edits = {"empty": lambda m: m.update(d1_migrations={}),
                 "absent": lambda m: m.pop("d1_migrations"),
                 "one missing": lambda m: m["d1_migrations"].pop("gefi-api-staging/DB"),
                 "one extra": lambda m: m["d1_migrations"].update({"gefi-auth-staging/DB": "0" * 64}),
                 "renamed": lambda m: m["d1_migrations"].update({"other/DB": m["d1_migrations"].pop("gefi-api-staging/DB")}),
                 "no digest": lambda m: m["d1_migrations"].update({"gefi-api-staging/DB": ""}),
                 "not a mapping": lambda m: m.update(d1_migrations=["gefi-api-staging/DB", "gefi-compliance-staging/DB"])}
        for case, edit in edits.items():
            with self.subTest(case):
                root, _ = self.fresh(f"inventory-{case.replace(' ', '-')}")
                self.rewrite(root, edit)
                self.assertEqual(self.decide(root)[0], "databases_invalid")

    def test_sql_changed_added_removed_or_renamed_after_the_manifest_is_refused(self):
        def changed(directory):
            (directory / "0001_init.sql").write_text("create table api (id text, extra text);\n")

        def added(directory):
            (directory / "0002_later.sql").write_text("drop table api;\n")

        def renamed(directory):
            (directory / "0001_init.sql").rename(directory / "0001_start.sql")

        for damage in (changed, added, renamed):
            with self.subTest(damage.__name__):
                root, _ = self.fresh(f"sql-{damage.__name__}")
                self.assertEqual(self.decide(root)[0], "accepted")
                damage(sources(root) / "api" / "migrations")
                code, detail = self.decide(root)
                self.assertEqual(code, "manifest_digest_mismatch")
                self.assertIn("gefi-api-staging/DB migrations in api/migrations differ", detail)
        root, _ = self.fresh("sql-removed")
        (sources(root) / "compliance" / "migrations" / "0001_init.sql").unlink()
        self.assertEqual(self.decide(root)[0], "migrations_missing")
        # The bundles are still checked: SQL that matches does not excuse a changed bundle byte.
        (self.root / "staging" / "bundles" / "api" / "index.js").write_text("changed")
        code, detail = self.decide()
        self.assertEqual((code, "api bundle bytes" in detail), ("manifest_digest_mismatch", True))

    def test_regional_siblings_take_the_api_migrations(self):
        root, manifest = self.fresh("prod-sql", "prod")
        staged = [{"environment": "staging", "manifest_digest": manifest["manifest_digest"], "outcome": "success"}]
        self.assertEqual(self.decide(root, environment="prod", staged=staged)[0], "accepted")
        (sources(root) / "api" / "migrations" / "0001_init.sql").write_text("create table api (id integer);\n")
        code, detail = self.decide(root, environment="prod", staged=staged)
        self.assertEqual((code, "gefi-api-eu-prod/DB migrations" in detail), ("manifest_digest_mismatch", True))

    def test_cli_records_the_attempt_and_refuses_each_case(self):
        evidence = Path(self.directory.name) / "evidence"
        evidence.mkdir()
        for name, value in (("compare", compare()), ("required", required_api()), ("jobs", jobs_api())):
            (evidence / f"{name}.json").write_text(json.dumps(value))

        def run(root=self.root, attempt="1", drop=()):
            argv = {"--ref": release.MAIN, "--sha": MAIN_SHA, "--environment": "staging", "--run-id": RUN_ID, "--run-attempt": attempt,
                    "--workers": str(sources(root)), "--compare": str(evidence / "compare.json"), "--required": str(evidence / "required.json"),
                    "--jobs": str(evidence / "jobs.json"), "--artifact": str(root), "--output": str(evidence / "decision.json")}
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                code = release.main(["candidate-check", *sum(([key, value] for key, value in argv.items() if key not in drop), [])])
            return code, json.loads((evidence / "decision.json").read_text())

        code, decision = run()
        self.assertEqual((code, decision["status"], decision["run_attempt"], decision["artifact"]["status"]), (0, "accepted", 1, "verified"))
        code, decision = run(attempt="2")
        self.assertEqual((code, decision["code"], decision["run_attempt"], decision["artifact"]["code"]),
                         (1, "manifest_identity_mismatch", 2, "manifest_identity_mismatch"))
        (sources(self.root) / "api" / "migrations" / "0001_init.sql").write_text("select 2;\n")
        code, decision = run()
        self.assertEqual((code, decision["code"], decision["artifact"]["code"]), (1, "manifest_digest_mismatch", "manifest_digest_mismatch"))
        root, _ = self.fresh("cli-empty")
        self.rewrite(root, lambda m: m.update(d1_migrations={}))
        code, decision = run(root)
        self.assertEqual((code, decision["code"]), (1, "databases_invalid"))
        # The gate has no default for either input: a call that names no attempt or no sources does not run.
        for flag in ("--run-attempt", "--workers"):
            with self.subTest(flag), self.assertRaises(SystemExit) as stopped:
                run(drop=(flag,))
            self.assertEqual(stopped.exception.code, 2)

    def test_verify_command_takes_the_same_two_checks(self):
        components = [f"{item['component']}={item['worker']},{self.root}/staging/bundles/{item['component']},"
                      f"{self.root}/staging/configs/{item['component']}/wrangler.jsonc" for item in self.manifest["components"]]
        base = ["verify", "--manifest", str(self.root / "staging" / "release-manifest.json"), *sum((["--component", c] for c in components), [])]

        def run(*extra):
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code = release.main([*base, *extra])
            return code, json.loads(output.getvalue()).get("code", "verified")

        self.assertEqual(run("--run-attempt", "1", "--workers", str(sources(self.root))), (0, "verified"))
        self.assertEqual(run("--run-attempt", "2"), (1, "manifest_identity_mismatch"))
        (sources(self.root) / "compliance" / "migrations" / "0001_init.sql").write_text("select 2;\n")
        self.assertEqual(run("--workers", str(sources(self.root))), (1, "manifest_digest_mismatch"))
        self.rewrite(self.root, lambda m: m.update(d1_migrations={}))
        self.assertEqual(run(), (1, "databases_invalid"))


ROOT = Path(__file__).resolve().parents[3]
WORKFLOW = ROOT / ".github" / "workflows" / "deploy-cloudflare.yml"
CLOUDFLARE = ROOT / "infrastructure" / "cloudflare"
SCRIPT = CLOUDFLARE / "scripts" / "release-bundles.sh"


def job_block(text, job):
    lines, inside = [], False
    for line in text.splitlines():
        if line.startswith("  ") and not line.startswith("   ") and line.strip().endswith(":"):
            inside = line.strip() == f"{job}:"
        elif inside:
            lines.append(line)
    return "\n".join(lines)


def run_script(job, step):
    """The `run: |` script of one named step, as the runner would hand it to bash."""
    lines = job.split(f"- name: {step}\n", 1)[1].split("run: |\n", 1)[1].splitlines()
    indent = len(lines[0]) - len(lines[0].lstrip())
    body = []
    for line in lines:
        if line.strip() and len(line) - len(line.lstrip()) < indent:
            break
        body.append(line)
    return textwrap.dedent("\n".join(body)).strip() + "\n"


class WorkflowWiringTests(unittest.TestCase):
    """Row 6 wiring: verify packages, uploads and re-verifies; deploy gains nothing."""

    def setUp(self):
        self.text = WORKFLOW.read_text()
        self.verify, self.deploy = job_block(self.text, "verify"), job_block(self.text, "deploy")

    def test_script_builds_the_components_the_helper_expects(self):
        script = SCRIPT.read_text()
        for environment, expected in release.COMPONENTS.items():
            line = next(line for line in script.splitlines() if line.strip().startswith(f"{environment})"))
            listed = tuple(spec.split(":")[0] for spec in line.split('"')[1].split())
            self.assertEqual(expected, listed, environment)

    def test_verify_packages_uploads_and_reverifies_the_same_artifact(self):
        build = self.verify.index("scripts/release-bundles.sh build")
        upload = self.verify.index("actions/upload-artifact@")
        download = self.verify.index("actions/download-artifact@")
        check = self.verify.index("scripts/release-bundles.sh verify")
        self.assertLess(build, upload)
        self.assertLess(upload, download)
        self.assertLess(download, check)
        self.assertIn("if-no-files-found: error", self.verify[upload:download])
        names = [line.split("name:", 1)[1].strip() for line in self.verify[upload:check].splitlines() if line.strip().startswith("name: cloudflare-bundles")]
        self.assertEqual(3, len(names))  # upload, download, and the one retry
        self.assertEqual(1, len(set(names)))
        retry = self.verify[upload:check]
        self.assertIn("continue-on-error: true", retry)
        self.assertEqual(2, retry.count("if: steps.download.outcome == 'failure'"))
        self.assertNotIn("continue-on-error", retry.split("(retry)", 1)[1])
        self.assertIn('"$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT"', self.verify)
        self.assertIn('"$(git rev-parse HEAD)" "$GITHUB_RUN_ID"', self.verify[download:])

    def test_packaging_needs_no_environment_secrets_or_new_permissions(self):
        for word in ("environment:", "secrets.", "permissions:"):
            self.assertNotIn(word, self.verify)
        for word in ("release-bundles", "cloudflare_release", "download-artifact", "upload-artifact"):
            self.assertNotIn(word, self.deploy)
        # Workflow default stays read-only; only the candidate job adds read scopes.
        self.assertEqual(2, self.text.count("permissions:"))
        self.assertIn("permissions:\n  contents: read\n", self.text)
        self.assertIn("if: github.event_name == 'workflow_dispatch'", self.deploy)
        self.assertIn("name: cloudflare-${{ github.event.inputs.env || 'staging' }}", self.deploy)

    def test_candidate_is_read_only_and_reuses_the_verified_bytes(self):
        candidate = job_block(self.text, "candidate")
        self.assertIn("needs: verify", candidate)
        self.assertIn("permissions:\n      contents: read\n      checks: read\n      actions: read\n", candidate)
        for word in ("environment:", "secrets.", "write", "id-token", "wrangler", "release-bundles.sh build", "CLOUDFLARE_"):
            self.assertNotIn(word, candidate)
        upload = self.verify.split("actions/upload-artifact@", 1)[1]
        artifact = re.search(r"name: (cloudflare-bundles-attempt-\S+)", upload).group(1)
        self.assertIn(f"name: {artifact}", candidate.split("actions/download-artifact@", 1)[1])
        self.assertIn("candidate-check", candidate)
        self.assertIn("if: always()", candidate.split("actions/upload-artifact@", 1)[0].rsplit("- name:", 1)[1])
        self.assertIn('if [ "$GITHUB_EVENT_NAME" = workflow_dispatch ]', candidate)

    def test_d1_components_are_the_workers_with_migrations(self):
        # The helper's expected databases are the script's: a Worker directory with migrations/ gives its components a DB.
        script, seen = SCRIPT.read_text(), {}
        for environment in release.COMPONENTS:
            line = next(line for line in script.splitlines() if line.strip().startswith(f"{environment})"))
            for spec in line.split('"')[1].split():
                component, directory, _ = spec.split(":")
                seen[component] = directory
                self.assertEqual((CLOUDFLARE / "workers" / directory / "migrations").is_dir(), component in release.D1, spec)
        self.assertEqual({name: seen[name] for name in release.D1}, release.D1)
        self.assertIn('args+=(--database "$worker/DB=workers/$directory/migrations")', script)
        for directory in set(release.D1.values()):
            self.assertRegex(release.migration_digest(CLOUDFLARE / "workers" / directory / "migrations"), r"^[0-9a-f]{64}$")

    def test_candidate_step_names_this_attempt_and_this_checkout(self):
        script = run_script(job_block(self.text, "candidate"), "Decide the candidate")
        self.assertIn('--run-id "$GITHUB_RUN_ID" --run-attempt "$GITHUB_RUN_ATTEMPT"', script)
        self.assertIn("--workers workers ", script)
        self.assertIn("defaults:\n  run:\n    working-directory: infrastructure/cloudflare\n", self.text)
        self.assertTrue((CLOUDFLARE / "workers").is_dir())

    def test_candidate_step_runs_as_written_against_the_helper(self):
        # The step's own script under `bash -e`, in the job's working directory, against a synthetic download whose
        # manifest digests this checkout's migrations: its flags are the ones the helper takes, and it records the exit.
        script = run_script(job_block(self.text, "candidate"), "Decide the candidate")
        with tempfile.TemporaryDirectory() as directory:
            temp = Path(directory)
            (temp / "candidate-evidence").mkdir()
            for name, value in (("compare", compare()), ("required", required_api()), ("jobs", jobs_api())):
                (temp / "candidate-evidence" / f"{name}.json").write_text(json.dumps(value))
            workers = [{"component": name, "worker": f"gefi-{name}-staging"} for name in release.COMPONENTS["staging"]]
            artifact_tree(temp / "candidate-bundles", databases={name: str(CLOUDFLARE / "workers" / source / "migrations")
                                                                 for name, source in release.database_sources(workers).items()})

            def decide(attempt):
                env = {"PATH": f"{Path(sys.executable).parent}:/usr/bin:/bin", "RUNNER_TEMP": str(temp), "GITHUB_REF": release.MAIN,
                       "GITHUB_SHA": MAIN_SHA, "GITHUB_RUN_ID": RUN_ID, "GITHUB_RUN_ATTEMPT": attempt, "CANDIDATE_ENV": "staging",
                       "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_OUTPUT": str(temp / "output"), "GITHUB_STEP_SUMMARY": str(temp / "summary")}
                # setup-python's interpreter finds its shared library through this variable; nothing else is inherited.
                env.update({key: os.environ[key] for key in ("LD_LIBRARY_PATH",) if key in os.environ})
                (temp / "output").write_text("")
                done = subprocess.run(["bash", "--noprofile", "--norc", "-e", "-c", script], cwd=CLOUDFLARE, env=env,
                                      capture_output=True, text=True, timeout=60)
                self.assertEqual(done.returncode, 0, done.stderr)
                return (temp / "output").read_text().strip(), json.loads((temp / "candidate-evidence" / "decision.json").read_text())

            exit_line, decision = decide("1")
            self.assertEqual((exit_line, decision["status"], decision["artifact"]["status"]), ("exit=0", "accepted", "verified"))
            exit_line, decision = decide("2")
            self.assertEqual((exit_line, decision["code"]), ("exit=1", "manifest_identity_mismatch"))
            self.assertIn('"manifest_identity_mismatch"', (temp / "summary").read_text())

    def test_deploy_only_gains_the_candidate_need(self):
        self.assertIn("needs: [verify, candidate]", self.deploy)
        self.assertIn("if: github.event_name == 'workflow_dispatch'", self.deploy)
        self.assertNotIn("candidate-check", self.deploy)

    def test_helper_changes_rerun_verify(self):
        self.assertEqual(2, self.text.count('- "platform/ci/cloudflare_release.py"'))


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
                                     *sum((["--database", f"{name}={path}"] for name, path in fixture.databases.items()), []),
                                     "--output", str(manifest))
            self.assertEqual(code, 0, out)
            digest = json.loads(out)["manifest_digest"]
            self.assertEqual(json.loads(manifest.read_text())["manifest_digest"], digest)
            code, out = self.run_cli("verify", "--manifest", str(manifest), *sum((["--component", c] for c in components), []))
            self.assertEqual((code, json.loads(out)["status"]), (0, "verified"))
            code, out = self.run_cli("verify", "--manifest", str(manifest), "--source-sha", SHA, "--run-id", "1",
                                     *sum((["--component", c] for c in components), []))
            self.assertEqual((code, json.loads(out)["status"]), (0, "verified"))
            code, out = self.run_cli("verify", "--manifest", str(manifest), "--source-sha", OTHER,
                                     *sum((["--component", c] for c in components), []))
            self.assertEqual((code, json.loads(out)["code"]), (1, "manifest_identity_mismatch"))
            (Path(fixture.components["api"]["bundle"]) / "index.js").write_text("tampered")
            code, out = self.run_cli("verify", "--manifest", str(manifest), *sum((["--component", c] for c in components), []))
            self.assertEqual((code, json.loads(out)["code"]), (1, "manifest_digest_mismatch"))
            gate = Path(directory) / "candidate.json"
            gate.write_text(json.dumps({"ref": "refs/heads/feature", "sha": SHA, "on_main": True, "check_runs": runs(), "environment": "staging"}))
            code, out = self.run_cli("candidate", "--input", str(gate))
            self.assertEqual((code, json.loads(out)["code"]), (1, "candidate_ref_not_main"))
            gate.write_text("{not json")
            self.assertEqual(self.run_cli("candidate", "--input", str(gate))[0], 2)


PRIOR_SHA, PRIOR_DIGEST = "a" * 40, "b" * 64


def health_of(manifest, names=None, sha=None, digest=None):
    return {name: {"ok": True, "release": {"source_sha": sha or manifest["source_sha"], "manifest_digest": digest or manifest["manifest_digest"]}}
            for name in (names or release.COMPONENTS[manifest["environment"]])}


class DeploymentRecordTests(unittest.TestCase):
    """Row 8 offline: a deploy's recorded outcome, from exact downloaded bytes and a readback, feeds prod's gate."""

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = directory.name
        self.manifest = artifact_tree(self.root)
        self.verified = release.verify_downloaded(self.root, "staging", source_sha=MAIN_SHA, run_id=RUN_ID, run_attempt=RUN_ATTEMPT,
                                                  workers_root=sources(self.root))

    def test_verified_bytes_and_full_readback_record_success(self):
        record = release.deployment_record(self.manifest, health_of(self.manifest), verified_digest=self.verified, run_id=RUN_ID)
        self.assertEqual(record["outcome"], "success")
        self.assertEqual((record["environment"], record["source_sha"], record["manifest_digest"], record["run_id"]),
                         ("staging", MAIN_SHA, self.manifest["manifest_digest"], RUN_ID))
        self.assertEqual(record["readback"], [f"readback gefi-{n}-staging version={MAIN_SHA} match" for n in release.COMPONENTS["staging"]])
        self.assertNotIn("code", record)

    def test_tampered_downloaded_bytes_cannot_be_recorded_as_success(self):
        (Path(self.root) / "staging" / "bundles" / "api" / "index.js").write_text("export default {};\n")
        with self.assertRaises(release.Refused) as refused:
            release.verify_downloaded(self.root, "staging", source_sha=MAIN_SHA, run_id=RUN_ID, run_attempt=RUN_ATTEMPT,
                                      workers_root=sources(self.root))
        self.assertEqual(refused.exception.code, "manifest_digest_mismatch")
        for verified in (None, "0" * 64):
            record = release.deployment_record(self.manifest, health_of(self.manifest), verified_digest=verified, run_id=RUN_ID)
            self.assertEqual((record["outcome"], record["code"], record["readback"]), ("failure", "record_unverified_bytes", []))

    def test_stale_missing_or_unusable_readback_is_kept_as_a_failure(self):
        cases = ((health_of(self.manifest, sha=OTHER), "version_mismatch"), ({**health_of(self.manifest), "auth": None}, "readback_missing"),
                 ({**health_of(self.manifest), "api": {"ok": True}}, "version_mismatch"), ([], "readback_missing"))
        for health, code in cases:
            with self.subTest(code=code):
                record = release.deployment_record(self.manifest, health, verified_digest=self.verified, run_id=RUN_ID)
                self.assertEqual((record["outcome"], record["code"]), ("failure", code))
                self.assertEqual(record["manifest_digest"], self.manifest["manifest_digest"])

    def test_only_a_successful_staging_record_of_the_same_digest_admits_prod(self):
        success = release.deployment_record(self.manifest, health_of(self.manifest), verified_digest=self.verified, run_id=RUN_ID)
        failure = release.deployment_record(self.manifest, health_of(self.manifest, sha=OTHER), verified_digest=self.verified, run_id=RUN_ID)
        gate = dict(ref=release.MAIN, sha=MAIN_SHA, on_main=True, check_runs=runs(sha=MAIN_SHA), environment="prod")
        self.assertEqual(release.candidate(**gate, manifest_digest=success["manifest_digest"], staged=[success])["status"], "accepted")
        for staged in ([failure], [dict(success, environment="prod")], []):
            with self.assertRaises(release.Refused) as refused:
                release.candidate(**gate, manifest_digest=success["manifest_digest"], staged=staged)
            self.assertEqual(refused.exception.code, "manifest_not_staged")

    def test_prod_manifest_of_the_same_commit_is_not_staged_by_the_staging_record(self):
        # Owner design decision (#93 row 10): staging and prod list different components, so their manifest
        # digests differ and a staging record can never match prod's own manifest as built today.
        success = release.deployment_record(self.manifest, health_of(self.manifest), verified_digest=self.verified, run_id=RUN_ID)
        with tempfile.TemporaryDirectory() as other:
            prod = artifact_tree(other, environment="prod")
        self.assertNotEqual(prod["manifest_digest"], success["manifest_digest"])
        with self.assertRaises(release.Refused) as refused:
            release.candidate(ref=release.MAIN, sha=MAIN_SHA, on_main=True, check_runs=runs(sha=MAIN_SHA), environment="prod",
                              manifest_digest=prod["manifest_digest"], staged=[success])
        self.assertEqual(refused.exception.code, "manifest_not_staged")


class DrillTests(unittest.TestCase):
    """Row 9 offline: prior readback, partial deploy, restore and prior readback decide `rolled_back`."""

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.manifest = artifact_tree(directory.name)
        self.prior = release.prior_versions("staging", health_of(self.manifest, sha=PRIOR_SHA, digest=PRIOR_DIGEST))
        self.restored = health_of(self.manifest, sha=PRIOR_SHA, digest=PRIOR_DIGEST)
        self.monitoring = {"approved": True, "reference": "synthetic-approval-1"}

    def decide(self, **change):
        values = dict(prior=self.prior, deployed=["auth", "compliance"], restored=self.restored, monitoring=self.monitoring)
        values.update(change)
        return release.drill_decision(self.manifest, **values)

    def refused(self, code, manifest=None, **change):
        with self.assertRaises(release.Refused) as refused:
            if manifest is None:
                self.decide(**change)
            else:
                release.drill_decision(manifest, **dict(dict(prior=self.prior, deployed=["auth"], restored=self.restored,
                                                             monitoring=self.monitoring), **change))
        self.assertEqual(refused.exception.code, code)

    def test_prior_versions_are_read_back_before_the_deploy(self):
        self.assertEqual(self.prior, {n: {"source_sha": PRIOR_SHA, "manifest_digest": PRIOR_DIGEST} for n in release.COMPONENTS["staging"]})
        good = health_of(self.manifest, sha=PRIOR_SHA, digest=PRIOR_DIGEST)
        for health in ({**good, "auth": None}, {**good, "api": {"ok": True}}, {**good, "compliance": {"ok": False, "release": good["compliance"]["release"]}},
                       {**good, "api": {"ok": True, "release": {"source_sha": "short", "manifest_digest": PRIOR_DIGEST}}}, [], {}):
            with self.subTest(health=health):
                with self.assertRaises(release.Refused) as refused:
                    release.prior_versions("staging", health)
                self.assertEqual(refused.exception.code, "prior_version_unknown")
        with self.assertRaises(release.Refused) as refused:  # prod reads back all five, including eu and us
            release.prior_versions("prod", good)
        self.assertEqual(refused.exception.code, "prior_version_unknown")

    def test_partial_deploy_restored_everywhere_is_rolled_back_and_stays_failed(self):
        decision = self.decide()
        self.assertEqual((decision["status"], decision["outcome"], decision["stopped_before"]), ("failed", "rolled_back", "api"))
        self.assertEqual(decision["deployed"], ["auth", "compliance"])
        self.assertEqual(decision["readback"], [f"readback gefi-{n}-staging version={PRIOR_SHA} prior match" for n in release.COMPONENTS["staging"]])
        self.assertEqual(decision["d1"], {"policy": "forward_only", "migrations": self.manifest["d1_migrations"]})
        self.assertEqual((decision["monitoring"], decision["manifest_digest"]), ("synthetic-approval-1", self.manifest["manifest_digest"]))
        self.assertEqual(self.decide(deployed=["auth"])["stopped_before"], "compliance")

    def test_absent_monitoring_approval_is_a_clean_refusal(self):
        for monitoring in (None, {}, {"approved": False, "reference": "x"}, {"approved": "true", "reference": "x"},
                           {"approved": True}, {"approved": True, "reference": "  "}):
            with self.subTest(monitoring=monitoring):
                self.refused("drill_monitoring_absent", monitoring=monitoring)

    def test_drill_runs_in_staging_only(self):
        with tempfile.TemporaryDirectory() as other:
            prod = artifact_tree(other, environment="prod")
        self.refused("drill_environment_not_staging", manifest=prod)
        self.refused("drill_environment_not_staging", manifest=prod, monitoring=None)  # environment is checked first

    def test_missing_or_candidate_prior_versions_are_refused(self):
        self.refused("prior_version_unknown", prior={})
        self.refused("prior_version_unknown", prior=None)
        self.refused("prior_version_unknown", prior={**self.prior, "api": {"source_sha": PRIOR_SHA}})
        self.refused("drill_prior_is_candidate", prior={**self.prior, "auth": {"source_sha": MAIN_SHA, "manifest_digest": self.manifest["manifest_digest"]}})

    def test_the_deploy_must_stop_before_the_edge_in_deploy_order(self):
        for deployed in ([], ["compliance"], ["auth", "api"], ["auth", "compliance", "api"], ["auth", "auth"]):
            with self.subTest(deployed=deployed):
                self.refused("drill_order_invalid", deployed=deployed)

    def test_any_component_not_on_its_prior_version_is_restore_incomplete(self):
        candidate = health_of(self.manifest)
        for name in release.COMPONENTS["staging"]:  # deployed ones and the untouched edge alike
            for body in (candidate[name], None, {"ok": False, "release": self.restored[name]["release"]}, {"ok": True}):
                with self.subTest(name=name, body=body):
                    self.refused("restore_incomplete", restored={**self.restored, name: body})
        self.refused("restore_incomplete", restored=[])

    def test_cli_records_prior_outcome_and_drill_decisions(self):
        run = CommandLineTests.run_cli
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base / "m.json").write_text(json.dumps(self.manifest))
            (base / "prior-health.json").write_text(json.dumps(self.restored))
            code, out = run(self, "prior", "--environment", "staging", "--health", str(base / "prior-health.json"))
            self.assertEqual((code, json.loads(out)), (0, self.prior))
            (base / "prior.json").write_text(out)
            (base / "restored.json").write_text(json.dumps(self.restored))
            (base / "monitoring.json").write_text(json.dumps(self.monitoring))
            drill = ["drill", "--manifest", str(base / "m.json"), "--prior", str(base / "prior.json"), "--deployed", '["auth", "compliance"]',
                     "--restored", str(base / "restored.json"), "--output", str(base / "drill.json")]
            code, out = run(self, *drill, "--monitoring", str(base / "monitoring.json"))
            self.assertEqual((code, json.loads((base / "drill.json").read_text())["outcome"]), (0, "rolled_back"))
            code, out = run(self, *drill)  # no monitoring approval: the refusal is still written
            self.assertEqual((code, json.loads((base / "drill.json").read_text())["code"]), (1, "drill_monitoring_absent"))
            code, out = run(self, *drill, "--monitoring", str(base / "absent.json"))
            self.assertEqual((code, json.loads((base / "drill.json").read_text())["code"]), (1, "drill_monitoring_absent"))
            bad = list(drill); bad[bad.index("--deployed") + 1] = "auth,compliance"
            self.assertEqual(run(self, *bad, "--monitoring", str(base / "monitoring.json"))[0], 2)
            (base / "health.json").write_text(json.dumps(health_of(self.manifest)))
            record = ["record", "--manifest", str(base / "m.json"), "--health", str(base / "health.json"), "--run-id", RUN_ID,
                      "--output", str(base / "record.json")]
            code, out = run(self, *record, "--verified-digest", self.manifest["manifest_digest"])
            self.assertEqual((code, json.loads((base / "record.json").read_text())["outcome"]), (0, "success"))
            code, out = run(self, *record, "--verified-digest", "0" * 64)
            self.assertEqual((code, json.loads((base / "record.json").read_text())["code"]), (1, "record_unverified_bytes"))


if __name__ == "__main__":
    unittest.main()
