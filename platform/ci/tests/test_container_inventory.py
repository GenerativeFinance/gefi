"""Offline container inventory (#92): digest binding, flattening and notice findings, on synthetic images only."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

CI = Path(__file__).resolve().parents[1]
FIXTURE = CI/"fixtures"/"container-inventory"
sys.path[:0] = [str(CI), str(FIXTURE)]
import build_layout  # noqa: E402
import container_inventory as inventory  # noqa: E402
import scan_release  # noqa: E402

REVISION = "f" * 40
ARGS = dict(source_revision=REVISION, image_name="fixture", dockerfile="platform/ci/fixtures/container-inventory/build_layout.py")


def blob_path(layout, digest):
    return layout/"blobs"/"sha256"/digest.removeprefix("sha256:")


def reblob(layout, mutate_manifest=None, mutate_config=None, mutate_index=None):
    """Rewrite config, manifest and index consistently, so only the intended mismatch remains."""
    index = json.loads((layout/"index.json").read_text())
    manifest = json.loads(blob_path(layout, index["manifests"][0]["digest"]).read_bytes())
    if mutate_config:
        config = json.loads(blob_path(layout, manifest["config"]["digest"]).read_bytes())
        mutate_config(config)
        data = json.dumps(config, sort_keys=True).encode()
        manifest["config"].update(digest=build_layout.blob(layout, data), size=len(data))
    if mutate_manifest:
        mutate_manifest(manifest)
    data = json.dumps(manifest, sort_keys=True).encode()
    index["manifests"][0].update(digest=build_layout.blob(layout, data), size=len(data))
    if mutate_index:
        mutate_index(index)
    (layout/"index.json").write_text(json.dumps(index, sort_keys=True))


class CommittedFixture(unittest.TestCase):
    def test_committed_inventory_is_what_the_committed_layout_produces(self):
        outputs = inventory.render(*inventory.build(FIXTURE/"layout", **ARGS))
        inventory.check(FIXTURE/"expected", outputs)
        self.assertEqual(sorted(p.name for p in (FIXTURE/"expected").iterdir()), sorted(inventory.OUTPUTS))

    def test_the_builder_rewrites_the_committed_layout_byte_for_byte(self):
        # Layers are stored-block gzip, so this holds on every Python and zlib version CI may use.
        with tempfile.TemporaryDirectory() as tmp:
            rebuilt = build_layout.write_layout(Path(tmp)/"layout")
            self.assertEqual({p.relative_to(rebuilt): p.read_bytes() for p in rebuilt.rglob("*") if p.is_file()},
                             {p.relative_to(FIXTURE/"layout"): p.read_bytes() for p in (FIXTURE/"layout").rglob("*") if p.is_file()})

    def test_scanner_reads_exactly_the_inventoried_rootfs(self):
        archive = (FIXTURE/"expected"/"rootfs.tar").read_bytes()
        declared = json.loads((FIXTURE/"expected"/"inventory.json").read_text())
        scan = scan_release.scan_bytes(archive)
        self.assertEqual((scan["artifactDigest"], scan["artifactBytes"]), (declared["candidate"]["sha256"], declared["candidate"]["bytes"]))
        self.assertEqual(scan["files"], [{k: f[k] for k in ("path", "sha256", "bytes")} for f in declared["files"]])
        binding = json.loads((FIXTURE/"expected"/"image-binding.json").read_text())
        self.assertEqual(binding["rootfsSha256"], scan["artifactDigest"])
        self.assertEqual(binding["manifestDigest"], json.loads((FIXTURE/"layout"/"index.json").read_text())["manifests"][0]["digest"])

    def test_component_contract_shape(self):
        declared = json.loads((FIXTURE/"expected"/"inventory.json").read_text())
        image, tool, lib = declared["components"]
        self.assertEqual((image["kind"], image["embeddedIn"], image["source"]["revision"]), ("native_package", None, REVISION))
        self.assertEqual(image["version"], json.loads((FIXTURE/"expected"/"image-binding.json").read_text())["manifestDigest"])
        self.assertEqual([(c["name"], c["version"], c["embeddedIn"]) for c in (tool, lib)],
                         [("fixture-tool", "0.9", "image-fixture"), ("libfixture1", "1.2-3", "image-fixture")])
        # Licence choice and rights stay with the owner: nothing is declared or approved.
        for component in declared["components"]:
            self.assertIsNone(component["softwareLicenseExpression"])
            self.assertIsNone(component["rightsDecisionId"])
            self.assertEqual(component["scope"], inventory.SCOPE)
        self.assertEqual(lib["requiredTexts"], [{"path": "usr/share/doc/libfixture1/copyright", "role": "license",
                                                 "sha256": hashlib.sha256(build_layout.COPYRIGHT).hexdigest()}])
        self.assertEqual(tool["requiredTexts"], [])


class Flattening(unittest.TestCase):
    def setUp(self):
        self.files, self.excluded = inventory.flatten(inventory.bind_layout(FIXTURE/"layout")["layers"])

    def test_whiteouts_and_opaque_directories_apply_in_layer_order(self):
        self.assertNotIn("etc/stale.conf", self.files)
        self.assertNotIn("opt/app/old.txt", self.files)
        self.assertEqual(self.files["opt/app/new.txt"], b"kept\n")
        self.assertFalse([p for p in self.files if ".wh." in p])

    def test_hardlinks_carry_their_target_bytes_and_symlinks_are_excluded(self):
        self.assertEqual(self.files["usr/bin/fixture-tool-alias"], self.files["usr/bin/fixture-tool"])
        self.assertEqual(self.excluded, {"usr/lib/libfixture.so": "symlink"})
        self.assertNotIn("usr/lib/libfixture.so", self.files)

    def test_only_installed_packages_are_components(self):
        names = [p["name"] for p in inventory.dpkg_packages(self.files)]
        self.assertEqual(names, ["fixture-tool", "libfixture1"])


class DigestBinding(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.layout = build_layout.write_layout(Path(self.tmp.name)/"layout")
        self.index = json.loads((self.layout/"index.json").read_text())
        self.manifest = json.loads(blob_path(self.layout, self.index["manifests"][0]["digest"]).read_bytes())

    def tearDown(self):
        self.tmp.cleanup()

    def refused(self, reason):
        with self.assertRaises(inventory.InventoryRefused) as caught:
            inventory.build(self.layout, **ARGS)
        self.assertEqual(caught.exception.reason, reason, str(caught.exception))

    def test_a_fresh_layout_binds(self):
        _, declared, binding, _ = inventory.build(self.layout, **ARGS)
        self.assertEqual(binding["manifestDigest"], self.index["manifests"][0]["digest"])
        self.assertEqual(len(declared["components"]), 3)

    def test_changed_layer_bytes_are_refused(self):
        path = blob_path(self.layout, self.manifest["layers"][1]["digest"])
        data = bytearray(path.read_bytes()); data[600] ^= 1
        path.write_bytes(bytes(data))
        self.refused("oci_blob_digest_mismatch")

    def test_changed_manifest_or_config_bytes_are_refused(self):
        for digest in (self.index["manifests"][0]["digest"], self.manifest["config"]["digest"]):
            with self.subTest(digest=digest):
                path = blob_path(self.layout, digest)
                original = path.read_bytes()
                path.write_bytes(original.replace(b'"', b"'", 1))
                self.refused("oci_blob_digest_mismatch")
                path.write_bytes(original)

    def test_a_descriptor_size_that_differs_from_the_blob_is_refused(self):
        reblob(self.layout, mutate_manifest=lambda m: m["layers"][0].update(size=m["layers"][0]["size"] + 1))
        self.refused("oci_blob_size_mismatch")

    def test_a_layer_that_does_not_decompress_to_its_diff_id_is_refused(self):
        reblob(self.layout, mutate_config=lambda c: c["rootfs"]["diff_ids"].reverse())
        self.refused("oci_diff_id_mismatch")
        self.tearDown(); self.setUp()
        reblob(self.layout, mutate_config=lambda c: c["rootfs"]["diff_ids"].pop())
        self.refused("oci_diff_id_mismatch")

    def test_a_missing_blob_is_refused(self):
        blob_path(self.layout, self.manifest["layers"][0]["digest"]).unlink()
        self.refused("oci_blob_missing")

    def test_an_index_naming_two_images_or_none_is_refused(self):
        reblob(self.layout, mutate_index=lambda i: i["manifests"].append(dict(i["manifests"][0])))
        self.refused("oci_index_ambiguous")
        reblob(self.layout, mutate_index=lambda i: i.update(manifests=[]))
        self.refused("oci_index_ambiguous")

    def test_an_unsupported_layer_media_type_is_refused(self):
        reblob(self.layout, mutate_manifest=lambda m: m["layers"][1].update(mediaType="application/vnd.oci.image.layer.v1.tar+zstd"))
        self.refused("oci_media_type_unsupported")

    def test_a_layer_path_escaping_the_root_is_refused(self):
        bad = build_layout.layer([("../escape", "file", b"x")])
        def swap(manifest):
            manifest["layers"][1].update(digest=build_layout.blob(self.layout, bad), size=len(bad))
        reblob(self.layout, mutate_manifest=swap,
               mutate_config=lambda c: c["rootfs"]["diff_ids"].__setitem__(1, "sha256:" + hashlib.sha256(bad).hexdigest()))
        self.refused("oci_layer_path_unsafe")

    def test_a_retained_inventory_from_another_image_is_refused_as_stale(self):
        out = Path(self.tmp.name)/"retained"
        shutil.copytree(FIXTURE/"expected", out)
        changed = build_layout.APP[:-1] + [("usr/local/bin/gefi-fixture-service", "file", b"a rebuilt service\n")]
        relayout = build_layout.write_layout(Path(self.tmp.name)/"rebuilt", app=changed)
        with self.assertRaises(inventory.InventoryRefused) as caught:
            inventory.check(out, inventory.render(*inventory.build(relayout, **ARGS)))
        self.assertEqual(caught.exception.reason, "container_inventory_stale")
        self.assertIn("rootfs.tar", str(caught.exception))
        inventory.check(out, inventory.render(*inventory.build(FIXTURE/"layout", **ARGS)))

    def test_invalid_identity_inputs_are_refused(self):
        with self.assertRaises(inventory.InventoryRefused):
            inventory.build(self.layout, **{**ARGS, "source_revision": "main"})
        with self.assertRaises(inventory.InventoryRefused):
            inventory.build(self.layout, **{**ARGS, "image_name": "../verifier"})


class NoticeFindings(unittest.TestCase):
    def build(self, base):
        with tempfile.TemporaryDirectory() as tmp:
            return inventory.build(build_layout.write_layout(Path(tmp)/"layout", base=base), **ARGS)

    def test_a_package_without_its_copyright_file_is_a_producer_finding(self):
        _, declared, _, evidence = inventory.build(FIXTURE/"layout", **ARGS)
        tool = next(c for c in declared["components"] if c["name"] == "fixture-tool")
        self.assertIn({"component": tool["id"], "reason": "required_notice_unavailable"}, evidence["findings"])
        lib = next(e for e in evidence["components"] if e["name"] == "libfixture1")
        self.assertEqual((lib["copyrightLicenseNames"], lib["unresolvedInterpretation"]), (["MIT"], ["software_license_not_declared"]))

    def test_an_empty_copyright_file_is_not_a_notice(self):
        base = [(n, k, b"" if n == "usr/share/doc/libfixture1/copyright" else v) for n, k, v in build_layout.BASE]
        _, declared, _, evidence = self.build(base)
        lib = next(c for c in declared["components"] if c["name"] == "libfixture1")
        self.assertEqual(lib["requiredTexts"], [])
        self.assertIn({"component": lib["id"], "reason": "required_notice_unavailable"}, evidence["findings"])

    def test_removing_the_copyright_file_in_a_later_layer_loses_the_notice(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = build_layout.APP + [("usr/share/doc/libfixture1/.wh.copyright", "file", b"")]
            _, declared, _, evidence = inventory.build(build_layout.write_layout(Path(tmp)/"layout", app=app), **ARGS)
        lib = next(c for c in declared["components"] if c["name"] == "libfixture1")
        self.assertEqual(lib["requiredTexts"], [])
        self.assertIn({"component": lib["id"], "reason": "required_notice_unavailable"}, evidence["findings"])


class CommandLine(unittest.TestCase):
    def run_cli(self, *extra):
        return subprocess.run([sys.executable, str(CI/"container_inventory.py"), *extra], capture_output=True, text=True, timeout=60)

    def test_check_passes_on_the_committed_fixture_and_refusal_exits_2(self):
        common = ["--source-revision", REVISION, "--image", "fixture", "--dockerfile", ARGS["dockerfile"]]
        ok = self.run_cli(str(FIXTURE/"layout"), *common, "--out", str(FIXTURE/"expected"), "--check")
        self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)
        self.assertEqual(json.loads(ok.stdout)["status"], "checked")
        with tempfile.TemporaryDirectory() as tmp:
            layout = build_layout.write_layout(Path(tmp)/"layout")
            (layout/"oci-layout").write_text('{"imageLayoutVersion":"2"}')
            refused = self.run_cli(str(layout), *common, "--out", str(Path(tmp)/"out"))
        self.assertEqual(refused.returncode, 2)
        self.assertEqual(json.loads(refused.stdout)["reason"], "oci_layout_invalid")


QUANT = FIXTURE/"quant"
QUANT_ARGS = dict(source_revision=REVISION, image_name="quant-fixture", dockerfile="platform/infra/docker/Dockerfile.quant")


class QuantImage(unittest.TestCase):
    """A second platform image, shaped like Dockerfile.quant: Debian base, pip distributions, application files."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def layout(self, **layers):
        return build_layout.write_quant_layout(Path(self.tmp.name)/f"layout-{len(list(Path(self.tmp.name).iterdir()))}", **layers)

    def refused(self, reason, **layers):
        with self.assertRaises(inventory.InventoryRefused) as caught:
            inventory.build(self.layout(**layers), **QUANT_ARGS)
        self.assertEqual(caught.exception.reason, reason, str(caught.exception))

    def pip(self, path, data):
        return [(name, kind, data if name == path else value) for name, kind, value in build_layout.QUANT_PIP]

    def test_committed_layout_and_inventory_are_deterministic(self):
        rebuilt = self.layout()
        self.assertEqual({p.relative_to(rebuilt): p.read_bytes() for p in rebuilt.rglob("*") if p.is_file()},
                         {p.relative_to(QUANT/"layout"): p.read_bytes() for p in (QUANT/"layout").rglob("*") if p.is_file()})
        first, second = (inventory.render(*inventory.build(QUANT/"layout", **QUANT_ARGS)) for _ in range(2))
        self.assertEqual(first, second)
        inventory.check(QUANT/"expected", first)

    def test_counts_digests_and_scanner_binding(self):
        archive = (QUANT/"expected"/"rootfs.tar").read_bytes()
        declared = json.loads((QUANT/"expected"/"inventory.json").read_text())
        binding = json.loads((QUANT/"expected"/"image-binding.json").read_text())
        index = json.loads((QUANT/"layout"/"index.json").read_text())
        scan = scan_release.scan_bytes(archive)
        self.assertEqual((scan["artifactDigest"], scan["artifactBytes"]), (declared["candidate"]["sha256"], declared["candidate"]["bytes"]))
        self.assertEqual(scan["files"], [{k: f[k] for k in ("path", "sha256", "bytes")} for f in declared["files"]])
        self.assertEqual((binding["manifestDigest"], binding["rootfsSha256"], len(binding["layers"])),
                         (index["manifests"][0]["digest"], scan["artifactDigest"], 3))
        self.assertEqual((len(declared["files"]), binding["regularFiles"], len(declared["components"])), (18, 18, 4))
        self.assertEqual(binding["excluded"], [{"path": "usr/local/bin/python3", "kind": "symlink"}])
        kinds = [(c["kind"], c["name"], c["version"], c["embeddedIn"]) for c in declared["components"]]
        self.assertEqual(kinds, [("native_package", "quant-fixture", binding["manifestDigest"], None),
                                 ("dependency", "libfixture1", "1.2-3", "image-quant-fixture"),
                                 ("dependency", "fixture-unlicensed", "2.0", "image-quant-fixture"),
                                 ("dependency", "fixture-web", "1.4.0", "image-quant-fixture")])
        for component in declared["components"]:
            self.assertIsNone(component["softwareLicenseExpression"])
            self.assertIsNone(component["rightsDecisionId"])

    def test_record_rows_bind_paths_to_their_distribution(self):
        declared = json.loads((QUANT/"expected"/"inventory.json").read_text())
        ids = {c["name"]: c["id"] for c in declared["components"]}
        owner = {f["path"]: f["componentIds"] for f in declared["files"]}
        site = build_layout.SITE
        self.assertEqual(owner["usr/local/bin/fixture-web"], [ids["fixture-web"]])  # ../../../bin in RECORD
        self.assertEqual(owner[f"{site}/fixture_web/__pycache__/__init__.cpython-312.pyc"], [ids["fixture-web"]])
        self.assertEqual(owner[f"{site}/fixture_unlicensed.py"], [ids["fixture-unlicensed"]])
        for path in ("usr/local/bin/python3.12", "app/main.py", "app/requirements.txt"):
            self.assertEqual(owner[path], [ids["quant-fixture"]])
        web = next(c for c in declared["components"] if c["name"] == "fixture-web")
        self.assertEqual(web["requiredTexts"], [{"path": f"{build_layout.WEB_INFO}/licenses/LICENSE", "role": "license",
                                                 "sha256": hashlib.sha256(build_layout.WEB_LICENSE).hexdigest()}])
        self.assertNotIn(f"{build_layout.WEB_INFO}/licenses/LICENSE", web["payloadPaths"])

    def test_missing_notice_and_absent_record_file_are_findings_and_metadata_is_evidence_only(self):
        evidence = json.loads((QUANT/"expected"/"license-evidence.json").read_text())
        declared = json.loads((QUANT/"expected"/"inventory.json").read_text())
        ids = {c["name"]: c["id"] for c in declared["components"]}
        reasons = {(f["component"], f["reason"]) for f in evidence["findings"]}
        self.assertIn((ids["fixture-unlicensed"], "required_notice_unavailable"), reasons)
        self.assertIn((ids["fixture-unlicensed"], "python_record_file_absent"), reasons)
        self.assertNotIn((ids["fixture-web"], "required_notice_unavailable"), reasons)
        self.assertEqual({c for c, r in reasons if r == "software_license_not_declared"}, set(ids.values()))
        web = next(e for e in evidence["components"] if e["name"] == "fixture-web")
        self.assertEqual(web["declaredLicenseMetadata"], {"licenseExpression": "MIT", "license": None,
                                                         "classifiers": ["License :: OSI Approved :: MIT License"]})

    def test_a_record_digest_that_differs_from_the_packaged_bytes_is_refused(self):
        self.refused("python_record_digest_mismatch", pip=self.pip(f"{build_layout.SITE}/fixture_web/__init__.py", b"VERSION = '9.9.9'\n"))

    def test_a_later_layer_that_changes_a_recorded_file_is_refused(self):
        app = build_layout.QUANT_APP + [("usr/local/bin/fixture-web", "file", b"#!/bin/sh\nreplaced\n")]
        self.refused("python_record_digest_mismatch", app=app)

    def test_a_record_size_that_differs_is_refused(self):
        record = build_layout.WEB_RECORD.replace(b",18\n", b",19\n", 1)
        self.assertNotEqual(record, build_layout.WEB_RECORD)
        self.refused("python_record_size_mismatch", pip=self.pip(f"{build_layout.WEB_INFO}/RECORD", record))

    def test_a_record_path_escaping_the_root_or_using_another_hash_is_refused(self):
        escape = build_layout.WEB_RECORD + b"../../../../../../../etc/passwd,,\n"
        self.refused("python_record_path_unsafe", pip=self.pip(f"{build_layout.WEB_INFO}/RECORD", escape))
        md5 = build_layout.WEB_RECORD.replace(b"sha256=", b"md5=", 1)
        self.refused("python_record_hash_unsupported", pip=self.pip(f"{build_layout.WEB_INFO}/RECORD", md5))
        self.refused("python_record_invalid", pip=self.pip(f"{build_layout.WEB_INFO}/RECORD", b"only,two\n"))

    def test_metadata_without_name_or_version_is_refused(self):
        self.refused("python_metadata_invalid", pip=self.pip(f"{build_layout.UNLICENSED_INFO}/METADATA", b"Metadata-Version: 2.1\nName: x\n"))

    def test_the_quant_check_command_passes_on_the_committed_fixture(self):
        result = subprocess.run([sys.executable, str(CI/"container_inventory.py"), str(QUANT/"layout"), "--source-revision", REVISION,
                                 "--image", "quant-fixture", "--dockerfile", QUANT_ARGS["dockerfile"], "--out", str(QUANT/"expected"), "--check"],
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["components"], 4)


if __name__ == "__main__":
    unittest.main()
