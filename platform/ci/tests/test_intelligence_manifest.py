"""#1609: closed artifact manifest and run attribution (platform/ci/intelligence/manifest.py)."""
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from intelligence import canonical, manifest

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence" / "fixtures" / "manifest"
SHA = "1" * 40
REPO = "GenerativeFinance/gefi"
ATTRIBUTION = {"repository": "GenerativeFinance/gefi", "sha": SHA, "run_id": "49000000001", "run_attempt": 1,
               "job": "python", "job_id": "152000000001"}
ENV = {"GITHUB_REPOSITORY": "GenerativeFinance/gefi", "GITHUB_SHA": SHA, "GITHUB_RUN_ID": "49000000001",
       "GITHUB_RUN_ATTEMPT": "1", "GITHUB_JOB": "python", "CI_CHECK_RUN_ID": "152000000001",
       "GITHUB_WORKFLOW_REF": "GenerativeFinance/gefi/.github/workflows/platform-ci.yml@refs/pull/1609/merge"}
WORKFLOW = ".github/workflows/platform-ci.yml"


def finding_keys(result):
    keys = []
    for item in result["findings"]:
        where = item.get("path") or item.get("field")
        keys.append(f"{item['code']}:{where}" if where else item["code"])
    return sorted(keys)


def lane_report(revision=SHA, attempt="1", producer=True):
    report = {"lane": "python", "revision": revision, "dirty": False, "status": "passed", "checks": []}
    if producer:
        report["producer"] = {"run_id": "49000000001", "run_attempt": attempt, "job": "python"}
    return report


class Workspace(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="gefi-manifest-"))
        self.addCleanup(shutil.rmtree, self.dir)
        (self.dir / "python.json").write_text(json.dumps(lane_report()))
        (self.dir / "evidence").mkdir()
        (self.dir / "evidence" / "a.txt").write_bytes(b"a\n")

    def write_manifest(self, value):
        (self.dir / manifest.MANIFEST_NAME).write_text(json.dumps(value))

    def built(self):
        value = manifest.build(self.dir, "python", ATTRIBUTION)
        self.write_manifest(value)
        return value


class FixtureCases(unittest.TestCase):
    """Integration: every committed case against its hand-written expectation."""

    def test_each_case_matches_its_expected_verdict_and_findings(self):
        expected = json.loads((FIXTURES / "expected.json").read_text())
        self.assertGreaterEqual(len(expected["cases"]), 15)
        for case in expected["cases"]:
            with self.subTest(case["name"]):
                result = manifest.verify(FIXTURES / "cases" / case["case"], case.get("expect", expected["default_expect"]))
                self.assertEqual(result["verdict"], case["verdict"])
                self.assertEqual(finding_keys(result), sorted(case["findings"]))

    def test_python_builder_agrees_with_the_jq_built_fixture(self):
        """Regression: two implementations (jq + sha256sum, and manifest.build) give the same manifest."""
        committed = json.loads((FIXTURES / "cases" / "valid" / manifest.MANIFEST_NAME).read_text())
        with tempfile.TemporaryDirectory() as directory:
            shutil.copytree(FIXTURES / "cases" / "valid", directory, dirs_exist_ok=True)
            os.remove(Path(directory) / manifest.MANIFEST_NAME)
            self.assertEqual(manifest.build(directory, "python", ATTRIBUTION), committed)

    @unittest.skipUnless(shutil.which("jq") and shutil.which("sha256sum"), "jq and sha256sum regenerate the fixtures")
    def test_fixtures_regenerate_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "cases"
            subprocess.run(["bash", str(FIXTURES / "make-fixtures.sh"), str(target)], check=True, capture_output=True)
            for path in sorted((FIXTURES / "cases").rglob("*")):
                if path.is_file():
                    twin = target / path.relative_to(FIXTURES / "cases")
                    self.assertEqual(path.read_bytes(), twin.read_bytes(), str(path))
            # Files only: git keeps no empty directory (artifact-missing/evidence after its file is removed).
            self.assertEqual(sorted(p.relative_to(target) for p in target.rglob("*") if p.is_file()),
                             sorted(p.relative_to(FIXTURES / "cases") for p in (FIXTURES / "cases").rglob("*") if p.is_file()))


class Attribution(unittest.TestCase):
    def test_from_env_is_exact(self):
        self.assertEqual(manifest.attribution_from_env(ENV), {**ATTRIBUTION, "workflow": WORKFLOW})
        self.assertIsNone(manifest.attribution_from_env({**ENV, "CI_CHECK_RUN_ID": ""})["job_id"])

    def test_missing_or_malformed_env_fails_closed(self):
        cases = {"GITHUB_SHA": ("", "attribution_field_missing:sha"), "GITHUB_RUN_ATTEMPT": ("0", "attribution_field_invalid:run_attempt")}
        for name in ("GITHUB_REPOSITORY", "GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_JOB"):
            env = {k: v for k, v in ENV.items() if k != name}
            with self.subTest(missing=name), self.assertRaises(manifest.AttributionError):
                manifest.attribution_from_env(env)
        for name, (value, message) in cases.items():
            with self.subTest(name=name), self.assertRaisesRegex(manifest.AttributionError, message):
                manifest.attribution_from_env({**ENV, name: value})
        for name, value in (("GITHUB_SHA", "A" * 40), ("GITHUB_SHA", SHA[:12]), ("GITHUB_RUN_ATTEMPT", "1.0"),
                            ("GITHUB_RUN_ATTEMPT", " 1"), ("GITHUB_RUN_ID", "-5"), ("GITHUB_JOB", "a b"),
                            ("GITHUB_REPOSITORY", "gefi"), ("CI_CHECK_RUN_ID", "abc")):
            with self.subTest(name=name, value=value), self.assertRaises(manifest.AttributionError):
                manifest.attribution_from_env({**ENV, name: value})

    def test_types_are_not_coerced(self):
        self.assertEqual(manifest.attribution_error({**ATTRIBUTION, "run_attempt": "1"}), "attribution_field_invalid:run_attempt")
        self.assertEqual(manifest.attribution_error({**ATTRIBUTION, "run_attempt": True}), "attribution_field_invalid:run_attempt")
        self.assertEqual(manifest.attribution_error({**ATTRIBUTION, "run_id": 49000000001}), "attribution_field_invalid:run_id")
        self.assertEqual(manifest.attribution_error({**ATTRIBUTION, "token": "x"}), "attribution_unknown_field:token")


class BuildAndVerify(Workspace):
    def test_round_trip_is_verified_and_lists_every_file(self):
        value = self.built()
        self.assertEqual([a["path"] for a in value["artifacts"]], ["evidence/a.txt", "python.json"])
        self.assertEqual([a["role"] for a in value["artifacts"]], ["evidence", "lane-report"])
        result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO, "run_attempt": 1, "job": "python"})
        self.assertEqual((result["verdict"], result["findings"]), ("verified", []))
        self.assertEqual(result["manifest_sha256"], canonical.digest({k: v for k, v in value.items() if k != "manifest_sha256"}))

    def test_first_failure_file_has_its_own_role(self):
        (self.dir / "first-failure.json").write_text("{}")
        (self.dir / "first-failure").mkdir()
        (self.dir / "first-failure" / "python.json").write_text("{}")
        (self.dir / "first-failure" / "rust.json").write_text("{}")
        roles = {a["path"]: a["role"] for a in self.built()["artifacts"]}
        self.assertEqual(roles["first-failure.json"], "first-failure")
        self.assertEqual(roles["first-failure/python.json"], "first-failure")
        self.assertEqual(roles["first-failure/rust.json"], "evidence")

    def test_build_refuses_instead_of_writing_a_partial_manifest(self):
        with self.assertRaisesRegex(manifest.AttributionError, "attribution_field_missing:sha"):
            manifest.build(self.dir, "python", {k: v for k, v in ATTRIBUTION.items() if k != "sha"})
        with self.assertRaisesRegex(ValueError, "lane_invalid"):
            manifest.build(self.dir, "../python", ATTRIBUTION)
        with tempfile.TemporaryDirectory() as empty, self.assertRaisesRegex(ValueError, "directory_empty"):
            manifest.build(empty, "python", ATTRIBUTION)

    def test_build_refuses_a_symlink(self):
        outside = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, outside)
        (outside / "secret").write_text("x")
        os.symlink(outside / "secret", self.dir / "evidence" / "link")
        with self.assertRaisesRegex(ValueError, "unsafe_entry:evidence/link"):
            manifest.build(self.dir, "python", ATTRIBUTION)

    def test_verify_rejects_a_symlink_added_later(self):
        self.built()
        os.symlink(self.dir / "python.json", self.dir / "evidence" / "again.json")
        result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO})
        self.assertEqual(result["verdict"], "rejected")
        self.assertIn("unsafe_entry:evidence/again.json", finding_keys(result))

    def test_verify_rejects_a_symlinked_manifest(self):
        value = manifest.build(self.dir, "python", ATTRIBUTION)
        (self.dir / "evidence" / "m.json").write_text(json.dumps(value))
        os.symlink(self.dir / "evidence" / "m.json", self.dir / manifest.MANIFEST_NAME)
        self.assertEqual(manifest.verify(self.dir, {"sha": SHA, "repository": REPO})["verdict"], "rejected")

    def test_rejected_outranks_missing(self):
        self.built()
        (self.dir / "evidence" / "a.txt").unlink()
        (self.dir / "evidence" / "b.txt").write_text("b")
        result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO})
        self.assertEqual(result["verdict"], "rejected")
        self.assertEqual(finding_keys(result), ["artifact_missing:evidence/a.txt", "unlisted_artifact:evidence/b.txt"])

    def test_size_change_is_reported_with_the_digest(self):
        self.built()
        (self.dir / "evidence" / "a.txt").write_bytes(b"ab\n")
        self.assertEqual(finding_keys(manifest.verify(self.dir, {"sha": SHA, "repository": REPO})),
                         ["digest_mismatch:evidence/a.txt", "size_mismatch:evidence/a.txt"])

    def test_dirty_report_is_rejected(self):
        report = lane_report()
        report["dirty"] = True
        (self.dir / "python.json").write_text(json.dumps(report))
        self.built()
        self.assertEqual(finding_keys(manifest.verify(self.dir, {"sha": SHA, "repository": REPO})), ["lane_report_mismatch:dirty"])

    def test_report_of_another_lane_is_rejected(self):
        report = lane_report()
        report["lane"] = "rust"
        (self.dir / "python.json").write_text(json.dumps(report))
        self.built()
        self.assertEqual(finding_keys(manifest.verify(self.dir, {"sha": SHA, "repository": REPO})), ["lane_report_mismatch:lane"])


class Adversarial(Workspace):
    def mutate(self, change):
        value = self.built()
        change(value)
        self.write_manifest(value)
        return manifest.verify(self.dir, {"sha": SHA, "repository": REPO})

    def assert_malformed(self, change, detail):
        result = self.mutate(change)
        self.assertEqual(result["verdict"], "rejected")
        self.assertEqual(result["findings"], [{"code": "manifest_malformed", "detail": detail}])

    def test_structural_mutations_are_malformed(self):
        cases = {
            "manifest_unknown_field:extra": lambda m: m.update(extra=1),
            "manifest_field_missing:artifacts": lambda m: m.pop("artifacts"),
            "schema_unsupported": lambda m: m.update(schema="gefi-ci-artifact-manifest/v3"),
            "artifacts_invalid": lambda m: m.update(artifacts=[]),
            "artifact_entry_invalid": lambda m: m["artifacts"][0].update(note="x"),
            "artifact_path_invalid": lambda m: m["artifacts"][0].update(path="/etc/passwd"),
            "artifact_role_invalid": lambda m: m["artifacts"][1].update(role="evidence"),
            "artifact_digest_invalid": lambda m: m["artifacts"][0].update(sha256="A" * 64),
            "artifact_bytes_invalid": lambda m: m["artifacts"][0].update(bytes=-1),
            "artifacts_not_sorted_unique": lambda m: m["artifacts"].reverse(),
            "manifest_digest_invalid": lambda m: m.update(manifest_sha256=None),
            "attribution_field_invalid:sha": lambda m: m["attribution"].update(sha="HEAD"),
        }
        for detail, change in cases.items():
            with self.subTest(detail):
                self.assert_malformed(change, detail)

    def test_manifest_cannot_list_itself(self):
        self.assert_malformed(lambda m: m["artifacts"].insert(0, {"path": manifest.MANIFEST_NAME, "role": "evidence",
                                                                   "sha256": "0" * 64, "bytes": 0}), "artifact_path_invalid")

    def test_nan_and_float_and_non_utf8_manifests_are_malformed(self):
        for raw in (b'{"schema": NaN}', b'{"a": 1}{"b": 2}', b"\xff\xfe"):
            with self.subTest(raw=raw):
                (self.dir / manifest.MANIFEST_NAME).write_bytes(raw)
                result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO})
                self.assertEqual((result["verdict"], result["findings"][0]["code"]), ("rejected", "manifest_malformed"))

    def test_recomputed_digest_does_not_hide_an_attribution_change(self):
        def change(value):
            value["attribution"]["run_attempt"] = 2
            value["manifest_sha256"] = canonical.digest({k: v for k, v in value.items() if k != "manifest_sha256"})
        self.assertEqual(finding_keys(self.mutate(change)), ["producer_mismatch:run_attempt"])

    def test_unknown_expectation_field_is_rejected(self):
        self.built()
        result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO, "token": "x"})
        self.assertEqual(result["verdict"], "rejected")

    def test_unsafe_names_on_disk_are_findings(self):
        self.built()
        (self.dir / "evidence" / "new\nline").write_text("x")
        self.assertIn("unsafe_path:evidence/new\nline", finding_keys(manifest.verify(self.dir, {"sha": SHA, "repository": REPO})))


class WorkflowBinding(Workspace):
    def written(self, attribution):
        value = manifest.build(self.dir, "python", attribution)
        self.write_manifest(value)
        return value

    def verify(self, **expected):
        result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO, **expected})
        return result["verdict"], finding_keys(result)

    def test_a_v2_manifest_names_its_workflow(self):
        value = self.written({**ATTRIBUTION, "workflow": WORKFLOW})
        self.assertEqual((value["schema"], value["attribution"]["workflow"]), ("gefi-ci-artifact-manifest/v2", WORKFLOW))
        self.assertEqual(self.verify(), ("verified", []))
        self.assertEqual(self.verify(workflow=WORKFLOW), ("verified", []))
        self.assertEqual(self.verify(workflow=".github/workflows/other.yml"), ("rejected", ["attribution_mismatch:workflow"]))

    def test_a_retained_v1_manifest_verifies_but_cannot_show_a_workflow(self):
        self.assertEqual(self.written(ATTRIBUTION)["schema"], "gefi-ci-artifact-manifest/v1")
        self.assertEqual(self.verify(), ("verified", []))
        self.assertEqual(self.verify(workflow=WORKFLOW), ("evidence_missing", ["workflow_unrecorded"]))

    def test_the_version_and_the_field_must_agree(self):
        for attribution, schema, detail in ((ATTRIBUTION, manifest.SCHEMA, "attribution_field_missing:workflow"),
                                            ({**ATTRIBUTION, "workflow": WORKFLOW}, manifest.SCHEMA_V1,
                                             "attribution_unknown_field:workflow")):
            with self.subTest(schema=schema):
                body = {k: v for k, v in manifest.build(self.dir, "python", attribution).items() if k != "manifest_sha256"}
                body["schema"] = schema
                self.write_manifest({**body, "manifest_sha256": canonical.digest(body)})
                result = manifest.verify(self.dir, {"sha": SHA, "repository": REPO})
                self.assertEqual((result["verdict"], result["findings"]),
                                 ("rejected", [{"code": "manifest_malformed", "detail": detail}]))
                (self.dir / manifest.MANIFEST_NAME).unlink()

    def test_the_environment_must_name_a_workflow_of_this_repository(self):
        for value in ("", None):
            with self.subTest(value=value), self.assertRaisesRegex(manifest.AttributionError, "^attribution_field_missing:workflow$"):
                manifest.attribution_from_env({**ENV, "GITHUB_WORKFLOW_REF": value})
        for value in (f"evil/fork/{WORKFLOW}@refs/heads/main", f"{REPO}/{WORKFLOW}", f"{REPO}/{WORKFLOW}@",
                      f"{REPO}/scripts/ci.yml@refs/heads/main", f"{REPO}/.github/workflows/../ci.yml@refs/heads/main",
                      f"{REPO}/.github/workflows/a/ci.yml@refs/heads/main", f"{REPO}/.github/workflows/ci.yml\n@refs/heads/main",
                      f"{REPO}/.github/workflows/ci.sh@refs/heads/main"):
            with self.subTest(value=value), self.assertRaisesRegex(manifest.AttributionError, "^attribution_field_invalid:workflow$"):
                manifest.attribution_from_env({**ENV, "GITHUB_WORKFLOW_REF": value})


class SchemaDocument(unittest.TestCase):
    """The JSON Schema document states the same contract that manifest.py enforces."""

    def test_schema_matches_code(self):
        schema = json.loads((FIXTURES.parents[1] / "schemas" / "artifact-manifest.v1.schema.json").read_text())
        self.check(schema, manifest.SCHEMA_V1, set())
        schema = json.loads((FIXTURES.parents[1] / "schemas" / "artifact-manifest.v2.schema.json").read_text())
        self.check(schema, manifest.SCHEMA, {"workflow"})
        self.assertEqual(schema["properties"]["attribution"]["properties"]["workflow"]["pattern"],
                         "^" + manifest._WORKFLOW.pattern + "$")

    def check(self, schema, version, extra):
        self.assertEqual(schema["title"], version)
        self.assertEqual(schema["properties"]["schema"]["const"], version)
        self.assertEqual(sorted(schema["required"]), sorted(manifest.MANIFEST_FIELDS))
        attribution = schema["properties"]["attribution"]
        self.assertEqual(sorted(attribution["required"]), sorted({*manifest.ATTRIBUTION_REQUIRED, *extra}))
        self.assertEqual(sorted(attribution["properties"]), sorted({*manifest.ATTRIBUTION_FIELDS} - {"workflow"} | extra))
        self.assertEqual(attribution["properties"]["sha"]["pattern"], "^" + manifest._SHA1.pattern + "$")
        self.assertEqual(attribution["properties"]["run_id"]["pattern"], "^" + manifest._DIGITS.pattern + "$")
        self.assertEqual(attribution["properties"]["repository"]["pattern"], "^" + manifest._REPOSITORY.pattern + "$")
        items = schema["properties"]["artifacts"]["items"]
        self.assertEqual(sorted(items["required"]), sorted(manifest.ARTIFACT_FIELDS))
        self.assertEqual(items["properties"]["role"]["enum"], list(manifest.ROLES))
        self.assertEqual(items["properties"]["bytes"]["maximum"], manifest.MAX_FILE_BYTES)
        self.assertEqual(schema["properties"]["artifacts"]["maxItems"], manifest.MAX_FILES)


class Canonical(unittest.TestCase):
    def test_canonical_bytes(self):
        self.assertEqual(canonical.dumps({"b": [1, None, True], "a": "é"}), '{"a":"é","b":[1,null,true]}'.encode())

    def test_refusals(self):
        for value in ({"x": 1.5}, {1: "x"}, {"x": {1, 2}}):
            with self.subTest(value=value), self.assertRaises(canonical.CanonicalError):
                canonical.dumps(value)
        for raw in (b'{"a":1,"a":2}', b"[Infinity]", b"{", b"\xc3"):
            with self.subTest(raw=raw), self.assertRaises(canonical.CanonicalError):
                canonical.strict_loads(raw)


class CommandLine(Workspace):
    def setUp(self):
        super().setUp()
        quiet = contextlib.redirect_stdout(io.StringIO())
        quiet.__enter__()
        self.addCleanup(quiet.__exit__, None, None, None)

    def test_build_refuses_a_sha_that_is_not_head(self):
        code = manifest.main(["build", "--dir", str(self.dir), "--lane", "python"], env=ENV)
        self.assertEqual(code, 2)
        self.assertFalse((self.dir / manifest.MANIFEST_NAME).exists())

    def test_build_then_verify_exit_codes(self):
        self.assertEqual(manifest.main(["build", "--dir", str(self.dir), "--lane", "python", "--no-head-check"], env=ENV), 0)
        self.assertEqual(manifest.main(["verify", "--dir", str(self.dir), "--sha", SHA, "--repository", REPO, "--run-attempt", "1"]), 0)
        self.assertEqual(manifest.main(["verify", "--dir", str(self.dir), "--sha", "2" * 40, "--repository", REPO]), 1)
        (self.dir / manifest.MANIFEST_NAME).unlink()
        self.assertEqual(manifest.main(["verify", "--dir", str(self.dir), "--sha", SHA, "--repository", REPO]), 3)


if __name__ == "__main__":
    unittest.main()
