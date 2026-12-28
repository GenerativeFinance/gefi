"""CycloneDX SBOM conversion (#1286) on the synthetic #92 container fixtures. Nothing here is a real image."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

CI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CI))
import image_sbom  # noqa: E402

FIXTURES = CI/"fixtures"/"container-inventory"
IMAGES = ("api", "quant", "verifier", "web")


def load(image):
    expected = FIXTURES/image/"expected"
    return json.loads((expected/"inventory.json").read_text()), json.loads((expected/"image-binding.json").read_text())


class ImageSbomTests(unittest.TestCase):
    def test_each_fixture_image_converts_to_a_schema_valid_bound_sbom(self):
        for image in IMAGES:
            with self.subTest(image=image):
                inventory, binding = load(image)
                document = image_sbom.convert(inventory, binding)
                self.assertEqual(image_sbom.validate(document), [])
                root = document["metadata"]["component"]
                self.assertEqual(root["version"], binding["manifestDigest"])
                properties = {p["name"]: p["value"] for p in root["properties"]}
                self.assertEqual(properties["gefi:source-revision"], binding["sourceRevision"])
                self.assertEqual(properties["gefi:rootfs-sha256"], binding["rootfsSha256"])
                self.assertEqual(len(document["components"]), len(inventory["components"]) - 1)
                self.assertEqual(image_sbom.render(document), image_sbom.render(image_sbom.convert(*load(image))))

    def test_purls_follow_each_package_ecosystem(self):
        purls = {c["name"]: c.get("purl") for image in IMAGES for c in image_sbom.convert(*load(image))["components"]}
        self.assertEqual(purls["fixture-curl"], "pkg:deb/debian/fixture-curl@7.88.1-10+fixture1?arch=amd64")
        self.assertEqual(purls["fixture-web"], "pkg:pypi/fixture-web@1.4.0")
        self.assertEqual(purls["@fixture/ui"], "pkg:npm/%40fixture/ui@2.0.0")
        self.assertEqual(purls["left-pad"], "pkg:npm/left-pad@1.3.0")

    def test_a_package_url_names_the_distribution_the_image_states(self):
        inventory, binding = load("verifier")
        purls = {c["name"]: c.get("purl") for c in image_sbom.convert(inventory, {**binding, "distribution": "ubuntu"})["components"]}
        self.assertEqual(purls["fixture-curl"], "pkg:deb/ubuntu/fixture-curl@7.88.1-10+fixture1?arch=amd64")
        with self.assertRaisesRegex(image_sbom.SbomError, "distribution_unknown"):
            image_sbom.convert(inventory, {**binding, "distribution": "alpine"})

    def test_the_schema_rejects_a_broken_document(self):
        document = image_sbom.convert(*load("api"))
        for mutate in (lambda d: d.update(bogus=1), lambda d: d["components"][0].update(type="banana"),
                       lambda d: d["metadata"]["component"]["hashes"][0].update(content="nothex"), lambda d: d.pop("bomFormat")):
            broken = copy.deepcopy(document)
            mutate(broken)
            self.assertNotEqual(image_sbom.validate(broken), [])

    def test_unbound_inputs_are_refused(self):
        cases = {
            "source_revision_unbound": lambda inv, b: inv.update(sourceRevision="e" * 40),
            "manifest_digest_invalid": lambda inv, b: b.update(manifestDigest="api-fixture:latest"),
            "image_component_unbound": lambda inv, b: inv["components"][0].update(version="sha256:" + "0" * 64),
        }
        for reason, mutate in cases.items():
            inventory, binding = load("api")
            mutate(inventory, binding)
            with self.subTest(reason=reason), self.assertRaisesRegex(image_sbom.SbomError, reason):
                image_sbom.convert(inventory, binding)
        inventory, binding = load("api")
        inventory["components"][1]["source"]["path"] = "cargo:somewhere"
        with self.assertRaisesRegex(image_sbom.SbomError, "component_kind_unknown"):
            image_sbom.convert(inventory, binding)

    def test_inventory_and_binding_must_name_the_same_rootfs_and_image(self):
        cases = (
            ("rootfs_unbound", lambda inv, binding: binding.update(rootfsSha256="a" * 64)),
            ("rootfs_unbound", lambda inv, binding: binding.update(rootfsBytes=1)),
            ("rootfs_unbound", lambda inv, binding: inv.pop("candidate")),
            ("config_digest_invalid", lambda inv, binding: binding.update(configDigest="sha256:unknown")),
            ("image_component_unbound", lambda inv, binding: binding.update(image="other")),
            ("image_component_unbound", lambda inv, binding: binding.update(dockerfile="Dockerfile.other")),
            ("image_component_unbound", lambda inv, binding: inv["components"][0]["source"].update(artifactDigest="e" * 64)),
            ("image_component_unbound", lambda inv, binding: inv["components"][0]["source"].update(revision="e" * 40)),
        )
        for index, (reason, change) in enumerate(cases):
            with self.subTest(case=index):
                inventory, binding = load("api")
                change(inventory, binding)
                with self.assertRaisesRegex(image_sbom.SbomError, f"^{reason}$"):
                    image_sbom.convert(inventory, binding)

    def test_a_tampered_vendored_schema_refuses_validation(self):
        with tempfile.TemporaryDirectory() as directory:
            copied = Path(directory)/"cyclonedx"
            shutil.copytree(image_sbom.SCHEMAS, copied)
            (copied/"spdx.schema.json").write_text((copied/"spdx.schema.json").read_text().replace("MIT", "MlT", 1))
            with patch.object(image_sbom, "SCHEMAS", copied), self.assertRaisesRegex(image_sbom.SbomError, "schema_pin_mismatch:spdx"):
                image_sbom.validate(image_sbom.convert(*load("api")))
        for name, expected in image_sbom.SCHEMA_SHA256.items():
            self.assertEqual(hashlib.sha256((image_sbom.SCHEMAS/name).read_bytes()).hexdigest(), expected)

    def test_cli_writes_once_and_reports_the_digest(self):
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)/"api.cdx.json"
            self.assertEqual(image_sbom.main([str(FIXTURES/"api"/"expected"), "--out", str(out)]), 0)
            self.assertEqual(json.loads(out.read_text())["bomFormat"], "CycloneDX")
            with self.assertRaises(FileExistsError):
                image_sbom.main([str(FIXTURES/"api"/"expected"), "--out", str(out)])


if __name__ == "__main__":
    unittest.main()
