"""Offline container inventory (#92): digest binding, flattening and notice findings, on synthetic images only."""
import collections
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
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


class RealLayerShapes(unittest.TestCase):
    """What the four built images hold and the first synthetic layouts did not (#1286). Each stopped or falsified a real inventory."""

    def flatten(self, *layers):
        return inventory.flatten([{"tar": build_layout.layer(entries)} for entries in layers])[0]

    def test_the_root_entry_of_a_layer_is_not_an_unsafe_path(self):
        self.assertEqual(self.flatten([("./", "dir", None), ("./etc/", "dir", None), ("./etc/a", "file", b"1")]), {"etc/a": b"1"})

    def test_a_directory_listed_again_by_a_later_layer_keeps_what_is_in_it(self):
        base = [("usr", "dir", None), ("usr/a", "file", b"1")]
        self.assertEqual(self.flatten(base, [("usr", "dir", None), ("usr/b", "file", b"2")]), {"usr/a": b"1", "usr/b": b"2"})

    def test_a_file_or_link_replaces_a_whole_directory_and_a_directory_replaces_a_file(self):
        base = [("x/a", "file", b"1"), ("x/b/c", "file", b"2")]  # the directories themselves are not listed
        self.assertEqual(self.flatten(base, [("x", "file", b"3")]), {"x": b"3"})
        self.assertEqual(self.flatten(base, [("x", "symlink", "y")]), {})
        self.assertEqual(self.flatten([("x", "file", b"3")], [("x", "dir", None), ("x/a", "file", b"1")]), {"x/a": b"1"})

    def test_a_whiteout_hides_only_lower_layers_wherever_it_stands(self):
        base = [("d/old", "file", b"1"), ("e", "file", b"1")]
        for order in (1, -1):
            with self.subTest(order=order):
                top = [("d/new", "file", b"2"), ("d/.wh..wh..opq", "file", b""), ("e", "file", b"2"), (".wh.e", "file", b"")][::order]
                self.assertEqual(self.flatten(base, top), {"d/new": b"2", "e": b"2"})

    def test_a_long_package_path_is_kept_in_the_candidate_and_short_ones_keep_their_bytes(self):
        name = "app/node_modules/.pnpm/" + "n" * 120 + "/" + "m" * 120
        with tarfile.open(fileobj=io.BytesIO(inventory.flat_tar({name: b"1"}))) as candidate:
            self.assertEqual(candidate.getnames(), [name])
        short = io.BytesIO()
        with tarfile.open(fileobj=short, mode="w", format=tarfile.USTAR_FORMAT) as bundle:
            entry = tarfile.TarInfo("a")
            entry.size = 1
            bundle.addfile(entry, io.BytesIO(b"1"))
        self.assertEqual(inventory.flat_tar({"a": b"1"}), short.getvalue())

    def test_a_package_that_lists_the_old_path_of_a_linked_directory_owns_its_files(self):
        files = {"var/lib/dpkg/status": b"Package: libold1\nStatus: install ok installed\nArchitecture: amd64\nVersion: 1\n",
                 "var/lib/dpkg/info/libold1:amd64.list": b"/.\n/lib\n/lib/libold.so.1\n/etc/other\n", "usr/lib/libold.so.1": b"1"}
        self.assertEqual(inventory.dpkg_packages(files, ["lib"])[0]["files"], ["usr/lib/libold.so.1"])
        self.assertEqual(inventory.dpkg_packages(files)[0]["files"], [])

    def test_a_distroless_image_names_its_packages_in_one_record_each(self):
        status = b"Package: libone1\nSource: one\nVersion: 1.2-3\nArchitecture: amd64\nDescription: a library\n more text\n"
        files = {"var/lib/dpkg/status.d/libone1": status,
                 "var/lib/dpkg/status.d/libone1.md5sums": b"0" * 32 + b"  usr/lib/libone.so.1\n" + b"0" * 32 + b"  lib/two words\n"
                                                          + b"0" * 32 + b"  usr/share/man/absent.gz\n",
                 "var/lib/dpkg/status.d/libgone1": b"Package: libgone1\nStatus: deinstall ok config-files\nVersion: 1\nArchitecture: amd64\n",
                 "usr/lib/libone.so.1": b"1", "usr/lib/two words": b"2", "usr/lib/unlisted.so": b"3"}
        self.assertEqual(inventory.dpkg_packages(files, ["lib"]),
                         [{"name": "libone1", "architecture": "amd64", "version": "1.2-3", "files": ["usr/lib/libone.so.1", "usr/lib/two words"],
                           "record": "var/lib/dpkg/status.d/libone1"}])
        # A package whose list of files is missing is still named: its component is then reported as having no files.
        self.assertEqual(inventory.dpkg_packages({"var/lib/dpkg/status.d/libone1": status})[0]["files"], [])

    def test_a_lockfile_that_came_with_an_installed_package_is_not_this_images_lockfile(self):
        files = {"opt/node_modules/a/package.json": build_layout.package_json("a", "1.0.0"),
                 "opt/node_modules/a/package-lock.json": b'{"lockfileVersion": 1}'}
        packages, absent = inventory.node_packages(files)
        self.assertEqual(([(p["name"], p["lockfile"]) for p in packages], absent), ([("a", None)], []))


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

    def test_an_uncompressed_layer_of_the_web_image_is_within_the_size_limit(self):
        # 912,488,960 bytes on the hosted runner of 24 December 2026. A missing blob means the size was accepted.
        layer = {"mediaType": "application/vnd.oci.image.layer.v1.tar", "digest": "sha256:" + "0" * 64}
        for size, reason in ((912_488_960, "oci_blob_missing"), (inventory.MAX_BLOB_BYTES + 1, "oci_descriptor_invalid")):
            with self.subTest(size), self.assertRaises(inventory.InventoryRefused) as caught:
                inventory.read_blob(FIXTURE/"layout", {**layer, "size": size}, tuple(inventory.LAYER_TYPES))
            self.assertEqual(caught.exception.reason, reason)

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

    def test_a_missing_notice_blocks_with_exit_3_and_keeps_the_outputs(self):
        # Owner decision (#92): images ship the notices they install.
        declared = json.loads((FIXTURE/"expected"/"license-evidence.json").read_text())
        missing = sorted({f["component"] for f in declared["findings"] if f["reason"] == "required_notice_unavailable"})
        self.assertTrue(missing)
        common = ["--source-revision", REVISION, "--image", "fixture", "--dockerfile", ARGS["dockerfile"]]
        checked = self.run_cli(str(FIXTURE/"layout"), *common, "--out", str(FIXTURE/"expected"), "--check")
        self.assertEqual(checked.returncode, 3, checked.stdout + checked.stderr)
        self.assertEqual({k: json.loads(checked.stdout)[k] for k in ("status", "reason", "components")},
                         {"status": "blocked", "reason": "required_notice_unavailable", "components": missing})
        with tempfile.TemporaryDirectory() as tmp:
            written = self.run_cli(str(FIXTURE/"layout"), *common, "--out", str(Path(tmp)/"out"))
            self.assertEqual(written.returncode, 3, written.stdout + written.stderr)
            self.assertEqual(sorted(p.name for p in (Path(tmp)/"out").iterdir()), sorted(inventory.OUTPUTS))

    def test_the_missing_notice_allowance_is_refused_for_a_real_image(self):
        for image in ("verifier", "api", "fixture-api", "web-fixtures"):
            with self.subTest(image=image), tempfile.TemporaryDirectory() as tmp:
                refused = self.run_cli(str(FIXTURE/"layout"), "--source-revision", REVISION, "--image", image,
                                       "--dockerfile", ARGS["dockerfile"], "--out", str(Path(tmp)/"out"), "--allow-missing-notices")
                self.assertEqual(refused.returncode, 2, refused.stdout + refused.stderr)
                self.assertEqual(json.loads(refused.stdout)["reason"], "missing_notice_allowance_not_for_real_images")
                self.assertFalse((Path(tmp)/"out").exists())

    def test_check_passes_on_the_committed_fixture_and_refusal_exits_2(self):
        common = ["--source-revision", REVISION, "--image", "fixture", "--dockerfile", ARGS["dockerfile"]]
        ok = self.run_cli(str(FIXTURE/"layout"), *common, "--out", str(FIXTURE/"expected"), "--check", "--allow-missing-notices")
        self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)
        self.assertEqual(json.loads(ok.stdout)["status"], "checked")
        with tempfile.TemporaryDirectory() as tmp:
            layout = build_layout.write_layout(Path(tmp)/"layout")
            (layout/"oci-layout").write_text('{"imageLayoutVersion":"2"}')
            refused = self.run_cli(str(layout), *common, "--out", str(Path(tmp)/"out"))
        self.assertEqual(refused.returncode, 2)
        self.assertEqual(json.loads(refused.stdout)["reason"], "oci_layout_invalid")


QUANT = FIXTURE/"quant"
QUANT_ARGS = dict(source_revision=REVISION, image_name="quant-fixture", dockerfile="platform/infra/docker/Dockerfile.quant", context=QUANT/"context")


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
        self.assertEqual((len(declared["files"]), binding["regularFiles"], len(declared["components"])), (18, 18, 5))
        self.assertEqual(binding["excluded"], [{"path": "usr/local/bin/python3", "kind": "symlink"}])
        kinds = [(c["kind"], c["name"], c["version"], c["embeddedIn"]) for c in declared["components"]]
        self.assertEqual(kinds, [("native_package", "quant-fixture", binding["manifestDigest"], None),
                                 ("dependency", "libfixture1", "1.2-3", "image-quant-fixture"),
                                 ("dependency", "fixture-unlicensed", "2.0", "image-quant-fixture"),
                                 ("dependency", "fixture-web", "1.4.0", "image-quant-fixture"),
                                 ("code", "quant-fixture-first-party", REVISION, "image-quant-fixture")])
        for component in declared["components"]:
            self.assertEqual(component["softwareLicenseExpression"], inventory.FIRST_PARTY_LICENSE if component["kind"] == "code" else None)
            self.assertIsNone(component["rightsDecisionId"])

    def test_record_rows_bind_paths_to_their_distribution(self):
        declared = json.loads((QUANT/"expected"/"inventory.json").read_text())
        ids = {c["name"]: c["id"] for c in declared["components"]}
        owner = {f["path"]: f["componentIds"] for f in declared["files"]}
        site = build_layout.SITE
        self.assertEqual(owner["usr/local/bin/fixture-web"], [ids["fixture-web"]])  # ../../../bin in RECORD
        self.assertEqual(owner[f"{site}/fixture_web/__pycache__/__init__.cpython-312.pyc"], [ids["fixture-web"]])
        self.assertEqual(owner[f"{site}/fixture_unlicensed.py"], [ids["fixture-unlicensed"]])
        self.assertEqual(owner["usr/local/bin/python3.12"], [ids["quant-fixture"]])  # the CPython runtime stays with the image
        self.assertEqual(owner["app/main.py"], [ids["quant-fixture-first-party"]])  # a verbatim COPY of the context is first-party
        # The same bytes as the context's file, but the Dockerfile's runtime stage does not copy it: nothing claims it as source.
        self.assertEqual(owner["app/requirements.txt"], [ids["quant-fixture"]])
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
        self.assertEqual({c for c, r in reasons if r == "software_license_not_declared"}, set(ids.values()) - {ids["quant-fixture-first-party"]})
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
                                 "--image", "quant-fixture", "--dockerfile", QUANT_ARGS["dockerfile"], "--context", str(QUANT/"context"), "--out", str(QUANT/"expected"), "--check",
                                 "--allow-missing-notices"],
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["components"], 5)


WEB = FIXTURE/"web"
WEB_ARGS = dict(source_revision=REVISION, image_name="web-fixture", dockerfile="platform/infra/docker/Dockerfile.web", context=WEB/"context")
STORE = build_layout.STORE


class WebImage(unittest.TestCase):
    """A third platform image, shaped like Dockerfile.web: global pnpm, a pnpm store with lockfile, a nested npm tree."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.declared = json.loads((WEB/"expected"/"inventory.json").read_text())
        self.evidence = json.loads((WEB/"expected"/"license-evidence.json").read_text())
        self.ids = {c["name"]: c["id"] for c in self.declared["components"]}

    def tearDown(self):
        self.tmp.cleanup()

    def layout(self, **layers):
        return build_layout.write_web_layout(Path(self.tmp.name)/f"layout-{len(list(Path(self.tmp.name).iterdir()))}", **layers)

    def build(self, **layers):
        return inventory.build(self.layout(**layers), **WEB_ARGS)

    def refused(self, reason, **layers):
        with self.assertRaises(inventory.InventoryRefused) as caught:
            self.build(**layers)
        self.assertEqual(caught.exception.reason, reason, str(caught.exception))

    def install(self, path, data):
        return [(name, kind, data if name == path else value) for name, kind, value in build_layout.WEB_INSTALL]

    def finding(self, name):
        return {f["reason"] for f in self.evidence["findings"] if f["component"] == self.ids[name]}

    def test_committed_layout_and_inventory_are_deterministic(self):
        rebuilt = self.layout()
        self.assertEqual({p.relative_to(rebuilt): p.read_bytes() for p in rebuilt.rglob("*") if p.is_file()},
                         {p.relative_to(WEB/"layout"): p.read_bytes() for p in (WEB/"layout").rglob("*") if p.is_file()})
        first, second = (inventory.render(*inventory.build(WEB/"layout", **WEB_ARGS)) for _ in range(2))
        self.assertEqual(first, second)
        inventory.check(WEB/"expected", first)

    def test_counts_digests_and_scanner_binding(self):
        archive = (WEB/"expected"/"rootfs.tar").read_bytes()
        binding = json.loads((WEB/"expected"/"image-binding.json").read_text())
        scan = scan_release.scan_bytes(archive)
        self.assertEqual((scan["artifactDigest"], scan["artifactBytes"]), (self.declared["candidate"]["sha256"], self.declared["candidate"]["bytes"]))
        self.assertEqual(scan["files"], [{k: f[k] for k in ("path", "sha256", "bytes")} for f in self.declared["files"]])
        self.assertEqual((binding["manifestDigest"], binding["rootfsSha256"], len(binding["layers"])),
                         (json.loads((WEB/"layout"/"index.json").read_text())["manifests"][0]["digest"], scan["artifactDigest"], 3))
        self.assertEqual((len(self.declared["files"]), len(self.declared["components"])), (31, 9))
        self.assertEqual([e["path"] for e in binding["excluded"]], ["app/node_modules/@fixture/ui", "app/node_modules/left-pad", "usr/local/bin/pnpm"])
        self.assertEqual(sorted((c["name"], c["version"]) for c in self.declared["components"] if c["kind"] == "dependency"), [
            ("@fixture/ui", "2.0.0"), ("fixture-cli", "1.0.0"), ("fixture-dep", "0.2.0"), ("left-pad", "1.3.0"),
            ("libfixture1", "1.2-3"), ("orphan", "0.0.1"), ("pnpm", "10.33.3")])
        for component in self.declared["components"]:
            self.assertEqual(component["softwareLicenseExpression"], inventory.FIRST_PARTY_LICENSE if component["kind"] == "code" else None)
            self.assertIsNone(component["rightsDecisionId"])

    def test_lockfile_version_attribution(self):
        locks = {e["name"]: (e.get("lockfile"), (e.get("lockEntry") or {}).get("integrity")) for e in self.evidence["components"]}
        self.assertEqual(locks["left-pad"], ("app/pnpm-lock.yaml", None))
        self.assertEqual(locks["@fixture/ui"], ("app/pnpm-lock.yaml", None))  # store key carries a peer suffix
        self.assertEqual(locks["fixture-cli"], ("opt/tool/package-lock.json", "sha512-Zml4dHVyZS1jbGk="))
        self.assertEqual(locks["fixture-dep"], ("opt/tool/package-lock.json", "sha512-ZGVw"))
        self.assertEqual((locks["orphan"], locks["pnpm"]), ((None, None), (None, None)))  # snapshots-only key; global install
        self.assertIn("node_package_not_in_lockfile", self.finding("orphan"))
        self.assertIn("node_package_not_in_lockfile", self.finding("pnpm"))
        self.assertNotIn("node_package_not_in_lockfile", self.finding("left-pad"))
        absent = [f for f in self.evidence["findings"] if f["reason"] == "node_lockfile_package_absent"]
        self.assertEqual(absent, [{"component": self.ids["web-fixture"], "reason": "node_lockfile_package_absent",
                                   "path": "opt/tool/node_modules/gone", "lockfile": "opt/tool/package-lock.json"}])
        cli = next(e for e in self.evidence["components"] if e["name"] == "fixture-cli")
        self.assertEqual(cli["declaredLicenseMetadata"], {"packageJson": "MIT", "lockfile": "MIT"})

    def test_nested_dependency_directories_are_separate_components(self):
        owner = {f["path"]: f["componentIds"] for f in self.declared["files"]}
        cli, dep = "opt/tool/node_modules/fixture-cli", "opt/tool/node_modules/fixture-cli/node_modules/fixture-dep"
        self.assertEqual(owner[f"{cli}/cli.js"], [self.ids["fixture-cli"]])
        self.assertEqual(owner[f"{dep}/index.js"], [self.ids["fixture-dep"]])
        ui = f"{STORE}/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui"
        self.assertEqual(owner[f"{ui}/dist/esm/package.json"], [self.ids["@fixture/ui"]])  # not a package of its own
        for path in ("app/node_modules/.modules.yaml", "usr/local/bin/node", "app/apps/web/.next/BUILD_ID"):
            self.assertEqual(owner[path], [self.ids["web-fixture"]])  # generated or runtime files stay with the image
        for path in ("app/pnpm-lock.yaml", "app/package.json", "app/apps/web/package.json"):
            self.assertEqual(owner[path], [self.ids["web-fixture-first-party"]])
        component = next(c for c in self.declared["components"] if c["name"] == "fixture-cli")
        self.assertFalse([p for p in component["payloadPaths"] if p.startswith(dep)])

    def test_licence_texts_and_missing_notices(self):
        texts = {c["name"]: [t["path"] for t in c["requiredTexts"]] for c in self.declared["components"]}
        self.assertEqual(texts["fixture-dep"], ["opt/tool/node_modules/fixture-cli/node_modules/fixture-dep/LICENSE.md"])
        self.assertEqual(texts["@fixture/ui"], [f"{STORE}/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui/NOTICE"])
        self.assertEqual(texts["orphan"], [])
        self.assertIn("required_notice_unavailable", self.finding("orphan"))
        self.assertNotIn("required_notice_unavailable", self.finding("left-pad"))
        _, declared, _, evidence = self.build(install=[e for e in build_layout.WEB_INSTALL if not e[0].endswith("left-pad/LICENSE")])
        left_pad = next(c for c in declared["components"] if c["name"] == "left-pad")
        self.assertEqual(left_pad["requiredTexts"], [])
        self.assertIn({"component": left_pad["id"], "reason": "required_notice_unavailable"}, evidence["findings"])

    def test_a_store_directory_for_another_version_is_refused(self):
        path = f"{STORE}/left-pad@1.3.0/node_modules/left-pad/package.json"
        self.refused("node_package_version_mismatch", install=self.install(path, build_layout.package_json("left-pad", "1.3.1", "WTFPL")))

    def test_an_npm_lockfile_stating_another_version_is_refused(self):
        lock = build_layout.NPM_LOCK.replace(b'"version": "0.2.0"', b'"version": "0.2.1"')
        self.assertNotEqual(lock, build_layout.NPM_LOCK)
        self.refused("node_lock_version_mismatch", install=self.install("opt/tool/package-lock.json", lock))

    def test_invalid_package_or_lockfile_metadata_is_refused(self):
        path = "opt/tool/node_modules/fixture-cli/package.json"
        self.refused("node_package_metadata_invalid", install=self.install(path, b'{"name": "fixture-cli"}'))
        self.refused("node_lockfile_invalid", install=self.install("opt/tool/package-lock.json", b'{"lockfileVersion": 1}'))

    def test_an_unsupported_pnpm_lockfile_version_attributes_nothing(self):
        lock = build_layout.PNPM_LOCK.replace(b"lockfileVersion: '9.0'", b"lockfileVersion: '6.0'")
        _, declared, _, evidence = self.build(install=self.install("app/pnpm-lock.yaml", lock))
        left_pad = next(c for c in declared["components"] if c["name"] == "left-pad")
        self.assertIn({"component": left_pad["id"], "reason": "node_package_not_in_lockfile"}, evidence["findings"])

    def test_the_web_check_command_passes_on_the_committed_fixture(self):
        result = subprocess.run([sys.executable, str(CI/"container_inventory.py"), str(WEB/"layout"), "--source-revision", REVISION,
                                 "--image", "web-fixture", "--dockerfile", WEB_ARGS["dockerfile"], "--context", str(WEB/"context"), "--out", str(WEB/"expected"), "--check",
                                 "--allow-missing-notices"],
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["components"], 9)


API = FIXTURE/"api"
API_ARGS = dict(source_revision=REVISION, image_name="api-fixture", dockerfile="platform/infra/docker/Dockerfile.api", context=API/"context")


class ApiImage(unittest.TestCase):
    """A fourth image, shaped like Dockerfile.api: Debian packages and a pnpm workspace store side by side."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.declared = json.loads((API/"expected"/"inventory.json").read_text())
        self.evidence = json.loads((API/"expected"/"license-evidence.json").read_text())

    def tearDown(self):
        self.tmp.cleanup()

    def layout(self, **layers):
        return build_layout.write_api_layout(Path(self.tmp.name)/f"layout-{len(list(Path(self.tmp.name).iterdir()))}", **layers)

    def refused(self, reason, **layers):
        with self.assertRaises(inventory.InventoryRefused) as caught:
            inventory.build(self.layout(**layers), **API_ARGS)
        self.assertEqual(caught.exception.reason, reason, str(caught.exception))
        return str(caught.exception)

    def base(self, path, data):
        return [(name, kind, data if name == path else value) for name, kind, value in build_layout.API_BASE]

    def test_mixed_debian_and_node_attribution(self):
        owner = {f["path"]: f["componentIds"] for f in self.declared["files"]}
        ids = {c["name"]: c["id"] for c in self.declared["components"]}
        kinds = {c["name"]: c["id"].split("-")[0] for c in self.declared["components"]}
        self.assertEqual(sorted(kinds.items()), [
            ("@fixture/server-adapter", "npm"), ("api-fixture", "image"), ("api-fixture-first-party", "first"), ("fixture-http", "npm"), ("fixture-schema", "npm"),
            ("fixture-tzdata", "deb"), ("libempty-notice1", "deb"), ("libfixture1", "deb"), ("pnpm", "npm")])
        self.assertTrue(all(len(c) == 1 for c in owner.values()))  # every file has exactly one owner
        self.assertEqual(owner["usr/share/zoneinfo/Fixture/Zone"], [ids["fixture-tzdata"]])
        self.assertEqual(owner[f"{build_layout.ADAPTER}/dist/index.js"], [ids["@fixture/server-adapter"]])
        for path in ("usr/local/bin/node", "app/node_modules/.modules.yaml"):
            self.assertEqual(owner[path], [ids["api-fixture"]])  # the runtime and pnpm's generated state stay with the image
        for path in ("app/packages/schemas/src/index.ts", "app/apps/api/src/serve.ts", "app/pnpm-lock.yaml"):
            self.assertEqual(owner[path], [ids["api-fixture-first-party"]])  # the verbatim workspace is first-party
        locks = {e["name"]: e.get("lockfile") for e in self.evidence["components"] if e["componentId"].startswith("npm-")}
        self.assertEqual(locks, {"@fixture/server-adapter": "app/pnpm-lock.yaml", "fixture-http": "app/pnpm-lock.yaml",
                                 "fixture-schema": "app/pnpm-lock.yaml", "pnpm": None})

    def test_missing_notices_are_classified_absent_or_empty(self):
        status = {e["name"]: e.get("noticeStatus") for e in self.evidence["components"]}
        self.assertEqual(status, {"api-fixture": None, "api-fixture-first-party": None, "fixture-tzdata": "absent", "libempty-notice1": "empty", "libfixture1": "shipped",
                                  "@fixture/server-adapter": "empty", "fixture-http": "shipped", "fixture-schema": "absent", "pnpm": "shipped"})
        ids = {c["name"]: c["id"] for c in self.declared["components"]}
        missing = {f["component"] for f in self.evidence["findings"] if f["reason"] == "required_notice_unavailable"}
        self.assertEqual(missing, {ids[n] for n, s in status.items() if s in ("absent", "empty")})
        texts = {c["name"]: c["requiredTexts"] for c in self.declared["components"]}
        self.assertEqual((texts["libempty-notice1"], texts["@fixture/server-adapter"]), ([], []))  # an empty file is never a notice

    def test_a_file_claimed_by_debian_and_a_node_package_is_refused(self):
        listing = (b"/.\n/usr/share/zoneinfo/Fixture/Zone\n/app/node_modules/.pnpm/fixture-http@4.1.0/node_modules/fixture-http/index.js\n")
        detail = self.refused("component_attribution_overlap", base=self.base("var/lib/dpkg/info/fixture-tzdata.list", listing))
        self.assertIn("fixture-http/index.js", detail)

    def test_a_file_claimed_by_two_debian_packages_is_refused(self):
        listing = b"/.\n/usr/share/zoneinfo/Fixture/Zone\n/usr/lib/libfixture.so.1\n"
        detail = self.refused("component_attribution_overlap", base=self.base("var/lib/dpkg/info/fixture-tzdata.list", listing))
        self.assertIn("usr/lib/libfixture.so.1", detail)

    def test_reruns_are_byte_stable(self):
        rebuilt = self.layout()
        self.assertEqual({p.relative_to(rebuilt): p.read_bytes() for p in rebuilt.rglob("*") if p.is_file()},
                         {p.relative_to(API/"layout"): p.read_bytes() for p in (API/"layout").rglob("*") if p.is_file()})
        outputs = []
        for seed in ("0", "1", "4242"):  # set and dict ordering must not leak into the output
            out = Path(self.tmp.name)/f"out-{seed}"
            result = subprocess.run([sys.executable, str(CI/"container_inventory.py"), str(API/"layout"), "--source-revision", REVISION,
                                     "--image", "api-fixture", "--dockerfile", API_ARGS["dockerfile"], "--context", str(API/"context"), "--out", str(out),
                                     "--allow-missing-notices"],
                                    capture_output=True, text=True, timeout=60, env={**os.environ, "PYTHONHASHSEED": seed})
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            outputs.append({p.name: p.read_bytes() for p in out.iterdir()})
        self.assertEqual(outputs[0], outputs[1])
        self.assertEqual(outputs[0], outputs[2])
        self.assertEqual(outputs[0], {p.name: p.read_bytes() for p in (API/"expected").iterdir()})

    def test_counts_digests_and_scanner_binding(self):
        archive = (API/"expected"/"rootfs.tar").read_bytes()
        scan = scan_release.scan_bytes(archive)
        self.assertEqual((scan["artifactDigest"], scan["artifactBytes"]), (self.declared["candidate"]["sha256"], self.declared["candidate"]["bytes"]))
        self.assertEqual(scan["files"], [{k: f[k] for k in ("path", "sha256", "bytes")} for f in self.declared["files"]])
        self.assertEqual((len(self.declared["files"]), len(self.declared["components"])), (29, 9))
        for component in self.declared["components"]:
            self.assertEqual((component["softwareLicenseExpression"], component["rightsDecisionId"]),
                             (inventory.FIRST_PARTY_LICENSE if component["kind"] == "code" else None, None))


class FirstPartySplit(unittest.TestCase):
    """First-party files leave the image component only as verbatim context COPYs, licensed per the owner's decisions."""

    CONTRACTS = "packages/service-contracts"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, app=(), context=None, drop=(), name="split"):
        layout = build_layout.write_api_layout(self.root/f"layout-{name}", app=build_layout.API_APP + list(app))
        files = {k: v for k, v in {**build_layout.API_CONTEXT, **(context or {})}.items() if k not in drop}
        directory = build_layout.write_context(self.root/f"context-{name}", files)
        return inventory.build(layout, **{**API_ARGS, "context": directory})

    def crate(self, licence=b"Apache licence text\n", notice=b"NOTICE\nCopyright 2026 Guillaume Lauzier\n"):
        files = {f"{self.CONTRACTS}/Cargo.toml": b"[package]\nname = 'gefi-service-contracts'\n", f"{self.CONTRACTS}/src/lib.rs": b"pub fn v() {}\n"}
        files |= {f"{self.CONTRACTS}/LICENSE": licence} if licence is not None else {}
        files |= {f"{self.CONTRACTS}/NOTICE": notice} if notice is not None else {}
        return files

    @staticmethod
    def image(files):
        return [(f"app/{path}", "file", data) for path, data in files.items()]

    @staticmethod
    def parts(result):
        _, declared, binding, evidence = result
        owner = {f["path"]: f["componentIds"] for f in declared["files"]}
        return {c["id"]: c for c in declared["components"]}, owner, binding, evidence

    def test_the_approved_apache_crate_is_its_own_component_with_its_licence_and_notice(self):
        crate = self.crate()
        components, owner, _, evidence = self.parts(self.build(app=self.image(crate), context=crate))
        apache = components["first-party-api-fixture-service-contracts"]
        self.assertEqual((apache["kind"], apache["softwareLicenseExpression"], apache["embeddedIn"], apache["source"]["revision"]),
                         ("code", "Apache-2.0", "image-api-fixture", REVISION))
        self.assertEqual([(t["path"], t["role"]) for t in apache["requiredTexts"]],
                         [(f"app/{self.CONTRACTS}/LICENSE", "license"), (f"app/{self.CONTRACTS}/NOTICE", "notice")])
        self.assertEqual(apache["payloadPaths"], [f"app/{self.CONTRACTS}/Cargo.toml", f"app/{self.CONTRACTS}/src/lib.rs"])
        self.assertEqual(components["first-party-api-fixture"]["softwareLicenseExpression"], inventory.FIRST_PARTY_LICENSE)
        self.assertEqual(owner["app/apps/api/src/serve.ts"], ["first-party-api-fixture"])
        self.assertFalse([f for f in evidence["findings"] if f["component"] == apache["id"]])

    def test_an_apache_crate_without_its_licence_or_notice_in_the_image_is_a_blocking_finding(self):
        for drop in ("LICENSE", "NOTICE"):
            with self.subTest(drop=drop):
                crate = self.crate()
                shipped = {k: v for k, v in crate.items() if not k.endswith(drop)}
                _, _, _, evidence = self.parts(self.build(app=self.image(shipped), context=crate, name=drop))
                self.assertIn({"component": "first-party-api-fixture-service-contracts", "reason": inventory.NOTICE_MISSING}, evidence["findings"])
        # A crate with no NOTICE in the context owes none; an empty LICENSE is never a licence.
        crate = self.crate(notice=None)
        components, _, _, evidence = self.parts(self.build(app=self.image(crate), context=crate, name="no-notice"))
        self.assertEqual([t["role"] for t in components["first-party-api-fixture-service-contracts"]["requiredTexts"]], ["license"])
        crate = self.crate(licence=b"")
        _, _, _, evidence = self.parts(self.build(app=self.image(crate), context=crate, name="empty"))
        self.assertIn({"component": "first-party-api-fixture-service-contracts", "reason": inventory.NOTICE_MISSING}, evidence["findings"])

    def test_only_verbatim_unignored_context_files_inside_the_context_are_first_party(self):
        cases = {
            "changed bytes": ([("app/apps/api/src/extra.ts", "file", b"built\n")], {"apps/api/src/extra.ts": b"source\n"}, None),
            "vendored": ([("app/packages/schemas/vendor/lib.js", "file", b"v\n")], {"packages/schemas/vendor/lib.js": b"v\n"}, None),
            "dockerignored": ([("app/apps/api/dist/out.js", "file", b"o\n")], {"apps/api/dist/out.js": b"o\n",
                                                                                 ".dockerignore": build_layout.DOCKERIGNORE + b"apps/*/dist\n"}, None),
            "outside the context": ([("app/apps/api/src/link.ts", "file", b"l\n")], {}, "apps/api/src/link.ts"),
        }
        for case, (app, context, link) in cases.items():
            with self.subTest(case=case):
                name = case.replace(" ", "-")
                if link:
                    outside = self.root/f"outside-{name}"
                    outside.write_bytes(b"l\n")
                    layout = build_layout.write_api_layout(self.root/f"layout-{name}", app=build_layout.API_APP + app)
                    directory = build_layout.write_context(self.root/f"context-{name}", build_layout.API_CONTEXT)
                    (directory/link).symlink_to(outside)
                    result = inventory.build(layout, **{**API_ARGS, "context": directory})
                else:
                    result = self.build(app=app, context=context, name=name)
                _, owner, _, evidence = self.parts(result)
                path = app[0][0]
                self.assertEqual(owner[path], ["image-api-fixture"])
                self.assertIn({"component": "image-api-fixture", "reason": "first_party_copy_not_verbatim", "paths": [path]}, evidence["findings"])
                self.assertEqual(owner["app/apps/api/src/serve.ts"], ["first-party-api-fixture"])

    def test_the_committed_contexts_are_what_the_builder_writes(self):
        for name, files in build_layout.CONTEXTS.items():
            with self.subTest(fixture=name):
                committed = FIXTURE/name/"context"
                self.assertEqual({p.relative_to(committed).as_posix(): p.read_bytes() for p in committed.rglob("*") if p.is_file()}, files)

    def test_a_copy_source_missing_from_the_context_is_refused(self):
        with self.assertRaises(inventory.InventoryRefused) as caught:
            self.build(drop=("contracts/README.md",))
        self.assertEqual(caught.exception.reason, "dockerfile_source_absent_from_context")

    def test_the_binding_records_the_parsed_copies(self):
        _, _, binding, _ = self.parts(self.build())
        self.assertEqual(binding["firstPartyContext"]["copies"][-1], {"sources": ["apps/api"], "destination": "app/apps/api", "intoDirectory": False})
        self.assertNotIn("firstPartyContext", inventory.build(API/"layout", **{**API_ARGS, "context": None})[2])

    def test_the_dockerfile_parser_models_only_what_it_can_and_refuses_the_rest(self):
        parsed = inventory.dockerfile_copies("FROM a AS build\nCOPY src /s\nFROM b\n# note\nWORKDIR /app\nCOPY --from=build /s /x\n"
                                             "COPY --chown=1:1 --link one \\\n  two lib/\nWORKDIR sub\nCOPY three .\nCOPY four /abs/file\n")
        self.assertEqual(parsed, [(["src"], "x", False), (["one", "two"], "app/lib", True), (["three"], "app/sub", True), (["four"], "abs/file", False)])
        for text in ("FROM a\nCOPY x y", "FROM a\nWORKDIR /w\nADD x y", "FROM a\nWORKDIR /w\nCOPY *.json ./",
                     "FROM a\nWORKDIR /w\nCOPY --parents a ./", "FROM a\nWORKDIR /w\nCOPY [\"a\", \"b\"]",
                     "FROM a\nWORKDIR /w\nCOPY $SRC ./", "FROM a\nWORKDIR /w\nCOPY ../a ./", "FROM a\nWORKDIR $HOME\nCOPY a b"):
            with self.subTest(text=text), self.assertRaises(inventory.InventoryRefused) as caught:
                inventory.dockerfile_copies(text)
            self.assertEqual(caught.exception.reason, "dockerfile_unsupported")
        self.assertEqual(inventory.dockerfile_copies("FROM a\nADD x y\nFROM b\nWORKDIR /w\nCOPY a b"), [(["a"], "w/b", False)])
        self.assertEqual(inventory.dockerfile_copies((DOCKER/"Dockerfile.verifier").read_text()), [])

    def test_a_directory_taken_from_a_build_stage_keeps_the_context_sources_it_holds(self):
        build = "FROM a AS build\nWORKDIR /app\nCOPY lock ./\nCOPY api ./apps/api\nCOPY tool /opt/tool\nRUN make\n"
        whole = [(["lock"], "app", True), (["api"], "app/apps/api", False)]
        self.assertEqual(inventory.dockerfile_copies(build + "FROM b\nCOPY --from=build --chown=1:1 /app /app"), whole)
        self.assertEqual(inventory.dockerfile_copies(build + "FROM b\nCOPY --from=0 /app /app"), whole)
        self.assertEqual(inventory.dockerfile_copies(build + "FROM b\nCOPY --from=build / /"), whole + [(["tool"], "opt/tool", False)])
        self.assertEqual(inventory.dockerfile_copies(build + "FROM b\nWORKDIR /srv\nCOPY --from=build /app ./"),
                         [(["lock"], "srv", True), (["api"], "srv/apps/api", False)])
        # A chain of stages is followed to its end.
        self.assertEqual(inventory.dockerfile_copies(build + "FROM b AS mid\nCOPY --from=build /app/apps /m\nFROM c\nCOPY --from=mid /m /z"),
                         [(["api"], "z/api", False)])
        # A build output, a path below a copied one, and another image bring no context copy.
        for source in ("--from=build /out /app", "--from=build /app/apps/api/dist/x /x", "--from=other/image:1 /app /app"):
            self.assertEqual(inventory.dockerfile_copies(build + f"FROM b\nCOPY {source}"), [])
        # What cannot be followed exactly is refused, not left out.
        for text in (build + "FROM b\nCOPY --from=build /app /opt/tool /x/", build + "FROM b\nCOPY --from=build /app $X",
                     build + "FROM b\nCOPY --from=build /app rel", build + "FROM b\nCOPY --from=build /opt/tool /x/",
                     "FROM a AS build\nADD x /app/x\nCOPY y /app/y\nFROM b\nCOPY --from=build /app /app"):
            with self.subTest(text=text), self.assertRaises(inventory.InventoryRefused) as caught:
                inventory.dockerfile_copies(text)
            self.assertEqual(caught.exception.reason, "dockerfile_unsupported")

    def test_the_node_images_state_every_context_source_their_build_stage_copies(self):
        for name, expected in (("api", "apps/api"), ("web", "apps/web")):
            text = (DOCKER/f"Dockerfile.{name}").read_text()
            stage = text[:text.index("\nFROM ", 1)]
            self.assertEqual(inventory.dockerfile_copies(text), inventory.dockerfile_copies(stage))
            self.assertIn(([expected], f"app/{expected}", False), inventory.dockerfile_copies(text))

    def test_a_real_image_needs_a_context_on_the_command_line(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = subprocess.run([sys.executable, str(CI/"container_inventory.py"), str(API/"layout"), "--source-revision", REVISION,
                                     "--image", "api", "--dockerfile", API_ARGS["dockerfile"], "--out", str(Path(tmp)/"out")],
                                    capture_output=True, text=True, timeout=60)
            self.assertEqual((result.returncode, json.loads(result.stdout)["reason"]), (2, "first_party_context_required"))
            self.assertFalse((Path(tmp)/"out").exists())


VERIFIER = FIXTURE/"verifier"
VERIFIER_ARGS = dict(source_revision=REVISION, image_name="verifier-fixture", dockerfile="platform/infra/docker/Dockerfile.verifier")
BINARY = "usr/local/bin/gefi-zk-verifier"


class VerifierImage(unittest.TestCase):
    """A fifth image, shaped like Dockerfile.verifier: Debian runtime packages and a copied release binary."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.declared = json.loads((VERIFIER/"expected"/"inventory.json").read_text())
        self.binding = json.loads((VERIFIER/"expected"/"image-binding.json").read_text())
        self.evidence = json.loads((VERIFIER/"expected"/"license-evidence.json").read_text())

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, **layers):
        layout = build_layout.write_verifier_layout(Path(self.tmp.name)/f"layout-{len(list(Path(self.tmp.name).iterdir()))}", **layers)
        _, declared, binding, evidence = inventory.build(layout, **VERIFIER_ARGS)
        return declared, binding, evidence

    @staticmethod
    def packages(declared):
        return {c["name"]: c for c in declared["components"] if c["id"].startswith("deb-")}

    @staticmethod
    def file_sha(declared, path):
        return next(f["sha256"] for f in declared["files"] if f["path"] == path)

    def test_binary_licence_and_digest_provenance_stay_distinct(self):
        image = self.declared["components"][0]
        owner = {f["path"]: f["componentIds"] for f in self.declared["files"]}
        self.assertEqual(owner[BINARY], [image["id"]])  # the release binary carries no package metadata
        binary = self.file_sha(self.declared, BINARY)
        self.assertEqual(binary, hashlib.sha256(build_layout.VERIFIER_BINARY).hexdigest())
        digests = {self.declared["candidate"]["sha256"], self.binding["manifestDigest"].removeprefix("sha256:"),
                   self.binding["configDigest"].removeprefix("sha256:")} | {c["source"]["artifactDigest"] for c in self.declared["components"]}
        self.assertNotIn(binary, digests)  # the binary is identified by its own bytes, never by the image or a package
        self.assertEqual((image["source"]["path"], image["source"]["revision"], image["requiredTexts"], image["softwareLicenseExpression"]),
                         (VERIFIER_ARGS["dockerfile"], REVISION, [], None))
        self.assertTrue(all(c["source"]["revision"] is None and c["embeddedIn"] == image["id"] for c in self.packages(self.declared).values()))
        names = {e["name"]: e["copyrightLicenseNames"] for e in self.evidence["components"]}
        self.assertEqual(names, {"verifier-fixture": [], "fixture-ca-certificates": ["MPL-2.0"], "fixture-curl": ["curl"],
                                 "libfixture-nodoc0": [], "libfixture1": ["MIT"]})  # recorded for review, declared for none

    def test_changing_only_the_binary_moves_only_image_provenance(self):
        declared, binding, _ = self.build(copy=[(BINARY, "file", build_layout.VERIFIER_BINARY + b"rebuilt\n")])
        self.assertNotEqual(self.file_sha(declared, BINARY), self.file_sha(self.declared, BINARY))
        for key in ("manifestDigest", "rootfsSha256"):
            self.assertNotEqual(binding[key], self.binding[key])
        self.assertEqual([l["digest"] for l in binding["layers"][:2]], [l["digest"] for l in self.binding["layers"][:2]])
        self.assertNotEqual(binding["layers"][2]["digest"], self.binding["layers"][2]["digest"])
        self.assertEqual(self.packages(declared), self.packages(self.declared))

    def test_changing_only_a_notice_moves_only_its_package(self):
        notice = "usr/share/doc/fixture-curl/copyright"
        apt = [(n, k, v + b"Additional synthetic notice line.\n" if n == notice else v) for n, k, v in build_layout.VERIFIER_APT]
        declared, binding, _ = self.build(apt=apt)
        before, after = self.packages(self.declared), self.packages(declared)
        self.assertNotEqual(after["fixture-curl"]["source"]["artifactDigest"], before["fixture-curl"]["source"]["artifactDigest"])
        self.assertNotEqual(after["fixture-curl"]["requiredTexts"], before["fixture-curl"]["requiredTexts"])
        self.assertEqual({k: v for k, v in after.items() if k != "fixture-curl"}, {k: v for k, v in before.items() if k != "fixture-curl"})
        self.assertEqual(self.file_sha(declared, BINARY), self.file_sha(self.declared, BINARY))
        self.assertEqual(binding["layers"][2], self.binding["layers"][2])

    def test_a_missing_notice_is_a_finding_and_the_removed_apt_list_is_not_packaged(self):
        status = {e["name"]: e.get("noticeStatus") for e in self.evidence["components"]}
        self.assertEqual(status, {"verifier-fixture": None, "fixture-ca-certificates": "shipped", "fixture-curl": "shipped",
                                  "libfixture-nodoc0": "absent", "libfixture1": "shipped"})
        ids = {c["name"]: c["id"] for c in self.declared["components"]}
        self.assertEqual([f["component"] for f in self.evidence["findings"] if f["reason"] == "required_notice_unavailable"],
                         [ids["libfixture-nodoc0"]])
        self.assertEqual(self.packages(self.declared)["libfixture-nodoc0"]["requiredTexts"], [])
        paths = {f["path"] for f in self.declared["files"]}
        self.assertFalse({p for p in paths if p.startswith("var/lib/apt/lists/")})
        self.assertIn("etc/ssl/certs/ca-certificates.crt", paths)  # generated at install time: the image's, not a package's

    def test_a_later_layer_replacing_a_package_file_is_a_finding_with_its_layer(self):
        declared, binding, evidence = self.build(copy=build_layout.VERIFIER_COPY + [("usr/bin/curl", "file", b"replaced by COPY\n")])
        curl = self.packages(declared)["fixture-curl"]["id"]
        replaced = [f for f in evidence["findings"] if f["reason"] == "package_file_replaced_by_later_layer"]
        self.assertEqual(replaced, [{"component": curl, "reason": "package_file_replaced_by_later_layer", "path": "usr/bin/curl",
                                     "diffId": binding["layers"][2]["diffId"]}])
        # the package keeps the path, but the inventory records the bytes the final layer left there
        replaced_file = next(f for f in declared["files"] if f["path"] == "usr/bin/curl")
        self.assertEqual((replaced_file["sha256"], replaced_file["bytes"], replaced_file["componentIds"]),
                         (hashlib.sha256(b"replaced by COPY\n").hexdigest(), 17, [curl]))
        self.assertIn("usr/bin/curl", self.packages(declared)["fixture-curl"]["payloadPaths"])
        self.assertFalse([f for f in self.evidence["findings"] if f["reason"] == "package_file_replaced_by_later_layer"])
        # the same file written in the layer that last wrote the dpkg status is the package's own
        _, _, evidence = self.build(apt=build_layout.VERIFIER_APT + [("usr/lib/libfixture.so.1", "file", b"reinstalled\n")])
        self.assertFalse([f for f in evidence["findings"] if f["reason"] == "package_file_replaced_by_later_layer"])

    def test_a_package_claiming_the_binary_or_another_package_file_is_refused(self):
        for listing, path in ((b"/.\n/usr/bin/curl\n/usr/lib/libnodoc.so.0\n", "usr/lib/libnodoc.so.0"),
                              (b"/.\n/usr/bin/curl\n/usr/share/doc/libfixture1/copyright\n", "usr/share/doc/libfixture1/copyright")):
            apt = [(n, k, listing if n == "var/lib/dpkg/info/fixture-curl.list" else v) for n, k, v in build_layout.VERIFIER_APT]
            with self.subTest(path=path), self.assertRaises(inventory.InventoryRefused) as caught:
                self.build(apt=apt)
            self.assertEqual(caught.exception.reason, "component_attribution_overlap")
            self.assertIn(path, str(caught.exception))

    def test_reruns_are_byte_stable(self):
        rebuilt = build_layout.write_verifier_layout(Path(self.tmp.name)/"rebuilt")
        self.assertEqual({p.relative_to(rebuilt): p.read_bytes() for p in rebuilt.rglob("*") if p.is_file()},
                         {p.relative_to(VERIFIER/"layout"): p.read_bytes() for p in (VERIFIER/"layout").rglob("*") if p.is_file()})
        outputs = []
        for seed in ("0", "1", "4242"):
            out = Path(self.tmp.name)/f"out-{seed}"
            result = subprocess.run([sys.executable, str(CI/"container_inventory.py"), str(VERIFIER/"layout"), "--source-revision", REVISION,
                                     "--image", "verifier-fixture", "--dockerfile", VERIFIER_ARGS["dockerfile"], "--out", str(out),
                                     "--allow-missing-notices"],
                                    capture_output=True, text=True, timeout=60, env={**os.environ, "PYTHONHASHSEED": seed})
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            outputs.append({p.name: p.read_bytes() for p in out.iterdir()})
        self.assertEqual(outputs[0], outputs[1])
        self.assertEqual(outputs[0], outputs[2])
        self.assertEqual(outputs[0], {p.name: p.read_bytes() for p in (VERIFIER/"expected").iterdir()})

    def test_counts_digests_rights_and_scanner_binding(self):
        archive = (VERIFIER/"expected"/"rootfs.tar").read_bytes()
        scan = scan_release.scan_bytes(archive)
        self.assertEqual((scan["artifactDigest"], scan["artifactBytes"]), (self.declared["candidate"]["sha256"], self.declared["candidate"]["bytes"]))
        self.assertEqual(scan["files"], [{k: f[k] for k in ("path", "sha256", "bytes")} for f in self.declared["files"]])
        self.assertEqual((len(self.declared["files"]), len(self.declared["components"]), len(self.binding["layers"])), (14, 5, 3))
        for component in self.declared["components"]:
            self.assertEqual((component["softwareLicenseExpression"], component["rightsDecisionId"]), (None, None))


MiB = 1024 * 1024


def filler(size, seed=b"gefi-boundary"):
    """Deterministic synthetic bytes of an exact size."""
    return (seed * (size // len(seed) + 1))[:size]


class ScannerBoundary(unittest.TestCase):
    """Where collector output meets the shared scanner's limits (32 MiB archive, 16 MiB file), on synthetic bytes only.

    The collector's flat tar is padded to whole 10240-byte records, and 32 MiB is not a whole number of records, so
    the largest rootfs the scanner accepts is 3276 records (33,546,240 bytes) and the next size is refused."""
    LARGEST, NEXT = 3276 * 10240, 3277 * 10240

    def classify(self, archive):
        try:
            return "scanned", scan_release.scan_bytes(archive)["artifactDigest"]
        except ValueError as error:
            return str(error), hashlib.sha256(archive).hexdigest()

    def test_the_largest_rootfs_under_the_limit_is_scanned_and_one_more_byte_is_refused(self):
        self.assertTrue(self.LARGEST <= 32 * MiB < self.NEXT)
        # two headers, data and the end-of-archive blocks exactly fill 3276 records
        files = {"usr/local/bin/gefi-zk-verifier": filler(16 * MiB), "usr/local/share/fill": filler(self.LARGEST - 2 * 512 - 1024 - 16 * MiB)}
        fits = inventory.flat_tar(files)
        self.assertEqual(len(fits), self.LARGEST)
        scan = scan_release.scan_bytes(fits)
        self.assertEqual((scan["artifactDigest"], scan["artifactBytes"]), (hashlib.sha256(fits).hexdigest(), self.LARGEST))
        self.assertEqual([f["bytes"] for f in scan["files"]], [len(files[p]) for p in sorted(files)])
        over = inventory.flat_tar({**files, "usr/local/share/fill": files["usr/local/share/fill"] + b"\0"})
        self.assertEqual(len(over), self.NEXT)
        self.assertEqual(self.classify(over)[0], "archive size limit")
        # the same bytes classify the same way every time, and only their size decides, not what they contain
        self.assertEqual(self.classify(inventory.flat_tar(dict(files))), self.classify(fits))
        zeros = {path: bytes(len(data)) for path, data in files.items()}
        self.assertEqual(self.classify(inventory.flat_tar(zeros))[0], "scanned")
        self.assertEqual(self.classify(inventory.flat_tar({**zeros, "usr/local/share/fill": bytes(len(files["usr/local/share/fill"]) + 1)}))[0],
                         "archive size limit")

    def test_a_file_over_16_mib_is_refused_inside_an_archive_under_32_mib(self):
        self.assertEqual(self.classify(inventory.flat_tar({"usr/local/bin/gefi-zk-verifier": filler(16 * MiB)}))[0], "scanned")
        archive = inventory.flat_tar({"usr/local/bin/gefi-zk-verifier": filler(16 * MiB + 1)})
        self.assertLess(len(archive), 32 * MiB)
        self.assertEqual(self.classify(archive)[0], "unsupported entry or file size limit")

    def test_the_scanner_command_refuses_an_oversized_file_by_size_before_reading(self):
        files = {"usr/local/bin/gefi-zk-verifier": filler(16 * MiB), "usr/local/share/fill": filler(self.LARGEST - 2 * 512 - 1024 - 16 * MiB)}
        with tempfile.TemporaryDirectory() as tmp:
            results = {}
            for name, archive in (("fits", inventory.flat_tar(files)),
                                  ("over", inventory.flat_tar({**files, "usr/local/share/fill": files["usr/local/share/fill"] + b"\0"}))):
                (Path(tmp)/f"{name}.tar").write_bytes(archive)
                out = Path(tmp)/f"{name}.json"
                done = subprocess.run([sys.executable, str(CI/"scan_release.py"), str(Path(tmp)/f"{name}.tar"), "--output", str(out)],
                                      capture_output=True, text=True, timeout=120)
                results[name] = (done.returncode, done.stderr.strip().splitlines()[-1:] if done.returncode else [], out.exists())
            self.assertEqual(results, {"fits": (0, [], True), "over": (1, ["archive size limit"], False)})
            self.assertEqual(json.loads((Path(tmp)/"fits.json").read_text()), scan_release.scan_bytes(inventory.flat_tar(files)))

    def test_a_verifier_shaped_image_over_the_limit_is_inventoried_but_not_scannable(self):
        copy = [(BINARY, "file", filler(12 * MiB)), ("usr/local/share/gefi-zk-verifier/params.bin", "file", filler(16 * MiB, b"params")),
                ("usr/local/share/gefi-zk-verifier/keys.bin", "file", filler(5 * MiB, b"keys"))]  # each file under 16 MiB
        digests = []
        with tempfile.TemporaryDirectory() as tmp:
            for run in ("a", "b"):
                archive, declared, binding, evidence = inventory.build(build_layout.write_verifier_layout(Path(tmp)/run, copy=copy), **VERIFIER_ARGS)
                self.assertEqual((len(archive), declared["candidate"]["bytes"]), (binding["rootfsBytes"],) * 2)
                self.assertGreater(len(archive), 32 * MiB)
                self.assertEqual(self.classify(archive), ("archive size limit", declared["candidate"]["sha256"]))
                owner = {f["path"]: f["componentIds"] for f in declared["files"]}
                self.assertEqual(owner[BINARY], ["image-verifier-fixture"])
                digests.append((binding["manifestDigest"], declared["candidate"]["sha256"], json.dumps(evidence, sort_keys=True)))
        self.assertEqual(digests[0], digests[1])


DOCKER = CI.parent/"infra"/"docker"
KIND_PREFIX = {"dpkg": "deb", "python": "py", "node": "npm", "first_party_source": "first"}


def dockerfile_facts(text):
    """What a Dockerfile puts in its runtime image, read from its instructions (comments ignored)."""
    lines = [line.strip() for line in text.splitlines() if line.strip() and not line.strip().startswith("#")]
    body = "\n".join(lines)
    bases = [line.split()[1] for line in lines if line.upper().startswith("FROM ")]
    runtime = bases[-1]
    packaged = runtime == "scratch" and re.search(r"^COPY --from=runtime-files /runtime/ /$", body, re.M)  # runtime_files.py
    contents = {"dpkg"} if packaged or re.search("bookworm|^debian:", runtime) else set()
    contents |= {"python"} if re.search(r"\bpip install\b", body) else set()
    contents |= {"node"} if re.search(r"\b(?:pnpm|npm) install\b", body) else set()
    contents |= {"first_party_source"} if inventory.dockerfile_copies(text) else set()
    contents |= {"rust_binary"} if re.search(r"\bcargo build\b", body) else set()
    contents |= {"python_runtime"} if runtime.startswith("python:") or bases[0].startswith("python:") and re.search(r"^COPY --from=\S+ /usr/local /usr/local$", body, re.M) else set()
    contents |= {"python_runtime"} if re.search(r"^COPY --from=model-python /model-python/ /$", body, re.M) else set()  # the API image's trimmed CPython
    contents |= {"node_runtime"} if runtime.startswith("node:") or re.search(r"^COPY --from=\S+ /usr/local/bin/node ", body, re.M) else set()
    return {"bases": bases, "digestPinnedBases": all("@sha256:" in base for base in bases if base != "scratch"), "contents": sorted(contents),
            "copiesRustToolchain": "rust-toolchain.toml" in body}


def fixture_summary(directory):
    declared = json.loads((directory/"expected"/"inventory.json").read_text())
    binding = json.loads((directory/"expected"/"image-binding.json").read_text())
    evidence = json.loads((directory/"expected"/"license-evidence.json").read_text())
    count = lambda values: dict(sorted(collections.Counter(values).items()))
    return {"manifestDigest": binding["manifestDigest"], "rootfsSha256": binding["rootfsSha256"], "rootfsBytes": binding["rootfsBytes"],
            "regularFiles": binding["regularFiles"], "excluded": len(binding["excluded"]),
            "components": count(c["id"].split("-")[0] for c in declared["components"]),
            "findings": count(f["reason"] for f in evidence["findings"])}


class Distribution(unittest.TestCase):
    def test_the_image_states_its_distribution(self):
        for text, expected in ((b'NAME="Ubuntu"\nID=ubuntu\nID_LIKE=debian\n', "ubuntu"), (b'ID="debian"\n', "debian"), (b"ID_LIKE=debian\n", None)):
            with self.subTest(text=text):
                self.assertEqual(inventory.stated_distribution({"usr/lib/os-release": text}), expected)
        self.assertIsNone(inventory.stated_distribution({}))


class EvidenceMatrix(unittest.TestCase):
    """The #92 container evidence matrix and its handoff claims stay true to the Dockerfiles and committed fixtures."""

    def setUp(self):
        self.matrix = json.loads((FIXTURE/"evidence-matrix.json").read_text())

    def test_every_platform_dockerfile_has_one_row(self):
        self.assertEqual([row["dockerfile"] for row in self.matrix["images"]],
                         [f"platform/infra/docker/{p.name}" for p in sorted(DOCKER.glob("Dockerfile.*"))])

    def test_rows_state_what_each_dockerfile_actually_builds(self):
        for row in self.matrix["images"]:
            with self.subTest(dockerfile=row["dockerfile"]):
                facts = dockerfile_facts((CI.parent.parent/row["dockerfile"]).read_text())
                self.assertEqual((row["bases"], row["digestPinnedBases"], row["contents"]),
                                 (facts["bases"], facts["digestPinnedBases"], facts["contents"]))
                self.assertEqual(sorted(row["covered"] + row["uncovered"]), row["contents"])
                self.assertFalse(set(row["covered"]) & set(row["uncovered"]))
                if "rust_binary" in row["contents"]:
                    self.assertEqual(row["copiesRustToolchain"], facts["copiesRustToolchain"])
                self.assertTrue(row["handoff"])

    def test_covered_contents_are_components_of_the_named_fixture(self):
        for row in self.matrix["images"]:
            fixture = self.matrix["fixtures"][row["fixture"]]
            for kind in row["covered"]:
                with self.subTest(dockerfile=row["dockerfile"], kind=kind):
                    self.assertGreater(fixture["components"].get(KIND_PREFIX[kind], 0), 0)

    def test_fixture_numbers_are_the_committed_outputs(self):
        for name, recorded in self.matrix["fixtures"].items():
            with self.subTest(fixture=name):
                directory = CI.parent.parent/recorded["path"]
                self.assertEqual({k: v for k, v in recorded.items() if k != "path"}, fixture_summary(directory))
                inventory.check(directory/"expected", inventory.render(*inventory.build(
                    directory/"layout", REVISION, json.loads((directory/"expected"/"image-binding.json").read_text())["image"],
                    json.loads((directory/"expected"/"image-binding.json").read_text())["dockerfile"],
                    context=directory/"context" if (directory/"context").is_dir() else None)))

    def test_owner_decisions_stay_unresolved_in_every_fixture(self):
        # Rights stay unresolved everywhere. Only first-party code carries a licence expression, the one the owner
        # decided for its context root (#92, #656); every image and third-party package declares none.
        for name, recorded in self.matrix["fixtures"].items():
            directory = CI.parent.parent/recorded["path"]
            declared = json.loads((directory/"expected"/"inventory.json").read_text())
            evidence = {e["componentId"]: e for e in json.loads((directory/"expected"/"license-evidence.json").read_text())["components"]}
            first_party = [c for c in declared["components"] if c["kind"] == "code"]
            self.assertEqual(recorded["findings"]["software_license_not_declared"], len(declared["components"]) - len(first_party))
            for component in declared["components"]:
                with self.subTest(fixture=name, component=component["id"]):
                    self.assertIsNone(component["rightsDecisionId"])
                    if component["kind"] != "code":
                        self.assertIsNone(component["softwareLicenseExpression"])
                        continue
                    root = evidence[component["id"]]["contextRoot"]
                    self.assertEqual(component["softwareLicenseExpression"],
                                     "Apache-2.0" if root in inventory.APACHE_FIRST_PARTY else inventory.FIRST_PARTY_LICENSE)
                    self.assertEqual(component["embeddedIn"], f"image-{json.loads((directory/'expected'/'image-binding.json').read_text())['image']}")

    def test_every_fixture_identifies_itself_as_synthetic(self):
        # Fixture outputs prove collector behaviour only. Each one carries identities no real platform image can
        # have, so none of them can be mistaken for, or cited as, inventory of a real distribution artifact.
        for name, recorded in self.matrix["fixtures"].items():
            directory = CI.parent.parent/recorded["path"]
            declared = json.loads((directory/"expected"/"inventory.json").read_text())
            binding = json.loads((directory/"expected"/"image-binding.json").read_text())
            index = json.loads((directory/"layout"/"index.json").read_text())
            with self.subTest(fixture=name):
                self.assertEqual((declared["sourceRevision"], binding["sourceRevision"]), (REVISION, REVISION))
                self.assertRegex(binding["image"], r"(?:^|-)fixture$")
                self.assertEqual({binding["reference"], index["manifests"][0]["annotations"]["org.opencontainers.image.ref.name"]},
                                 {binding["image"]})
                self.assertEqual(declared["candidate"]["id"], f"container-{binding['image']}-rootfs")
                self.assertTrue(all(c["limitations"] == [inventory.LIMITATION] for c in declared["components"]))
        self.assertTrue(all(row["fixture"] in self.matrix["fixtures"] for row in self.matrix["images"]))


if __name__ == "__main__":
    unittest.main()
