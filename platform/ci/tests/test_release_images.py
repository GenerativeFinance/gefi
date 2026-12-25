"""The build record and readback of one image set (#1284), with a scripted Docker. Synthetic digests only."""
import contextlib
import copy
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import release_images as release  # noqa: E402

REPOSITORY = "registry.example.test/staging/gefi"
DOCKER = """#!/bin/sh
# Records each call and what the build context held, and answers `image inspect` like Docker.
echo "$@" >> "$FAKE/calls"
if [ "$1" = build ]; then eval "context=\\${$#}"; ls -A "$context" "$context/scripts" >> "$FAKE/context"; exit 0; fi
for tag; do :; done
name=${tag##*/}; name=${name%%:*}
printf '[{"Id":"sha256:%s","Config":{"Labels":{"org.opencontainers.image.revision":"%s"}},"RepoDigests":%s}]' "$name$IMAGE_SUFFIX" "$LABEL" "${DIGESTS:-null}"
"""


def pinned(name, digit):
    return f"{REPOSITORY}/{name}@sha256:{digit * 64}"


class ReleaseImages(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.root = self.folder / "repository"
        for name in release.IMAGES:
            path = self.root / f"platform/infra/docker/Dockerfile.{name}"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("FROM scratch\n")
        (self.root / "platform/scripts").mkdir()
        (self.root / "platform/scripts/kept").write_text("")
        (self.root / ".gitignore").write_text("*.secret\n")
        for argv in (["init", "-q"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-qm", "fixture"]):
            subprocess.run(["git", *argv], cwd=self.root, check=True)
        self.commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=self.root, text=True).strip()
        docker = self.folder / "bin/docker"
        docker.parent.mkdir()
        docker.write_text(DOCKER)
        docker.chmod(0o755)
        self.environment = {"PATH": f"{docker.parent}:{os.environ['PATH']}", "FAKE": str(self.folder), "LABEL": self.commit, "IMAGE_SUFFIX": ""}
        self.record = self.folder / "record.json"

    def call(self, *argv, **environment):
        output, errors = io.StringIO(), io.StringIO()
        with patch.object(release, "ROOT", self.root), \
             patch.dict(os.environ, {**self.environment, **environment}), contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            code = release.main([str(item) for item in argv])
        return code, output.getvalue(), errors.getvalue()

    def built(self):
        return self.call("build", "--repository", REPOSITORY, "--out", self.record)

    def test_builds_only_the_committed_tree_and_names_the_commit(self):
        (self.root / "platform/scripts/local.secret").write_text("synthetic")
        code, output, _ = self.built()
        self.assertEqual((code, output.splitlines()), (0, [f"docker push {REPOSITORY}/{name}:{self.commit}" for name in release.IMAGES]))
        record = json.loads(self.record.read_text())
        self.assertEqual((record["commit"], list(record["images"])), (self.commit, list(release.IMAGES)))
        self.assertIn("kept", (self.folder / "context").read_text())
        self.assertNotIn("secret", (self.folder / "context").read_text())
        self.assertNotIn("push", (self.folder / "calls").read_text())  # A person pushes.

    def test_refuses_a_changed_checkout_and_an_image_without_the_commit(self):
        code, _, errors = self.call("build", "--repository", REPOSITORY, "--out", self.folder / "other.json", LABEL="other")
        self.assertEqual((code, errors), (1, "refused: image_label_missing:api\n"))
        (self.root / "platform/scripts/kept").write_text("changed")
        code, _, errors = self.call("build", "--repository", REPOSITORY, "--out", self.folder / "other.json")
        self.assertEqual((code, errors), (1, "refused: checkout_not_clean\n"))
        self.assertFalse((self.folder / "other.json").exists())

    def test_takes_the_digest_of_the_same_image_from_this_repository_only(self):
        self.built()
        ours = [pinned(name, digit) for name, digit in zip(release.IMAGES, "123")]
        for digests, suffix, reason in ((None, "", "image_not_pushed:api"), (json.dumps(["other.example.test/api@sha256:" + "9" * 64]), "", "image_not_pushed:api"),
                                        (json.dumps(ours), "-rebuilt", "image_changed_since_build:api")):
            code, _, errors = self.call("pushed", "--record", self.record, IMAGE_SUFFIX=suffix, **({"DIGESTS": digests} if digests else {}))
            self.assertEqual((code, errors), (1, f"refused: {reason}\n"))
        code, output, _ = self.call("pushed", "--record", self.record, DIGESTS=json.dumps(ours))
        self.assertEqual((code, output.splitlines()), (0, [f'{name} = "{reference}"' for name, reference in zip(release.IMAGES, ours)]))

    def test_the_readback_accepts_only_the_recorded_digests(self):
        self.built()
        ours = {name: pinned(name, digit) for name, digit in zip(release.IMAGES, "123")}
        self.call("pushed", "--record", self.record, DIGESTS=json.dumps(list(ours.values())))
        tunnel = f"{REPOSITORY}/cloudflared@sha256:{'4' * 64}"
        good = {"spec": {"template": {"spec": {"containers": [*({"image": value} for value in ours.values()), {"image": tunnel}]}}}, "status": {"generation": 1}}

        def readback(change=lambda value: None):
            value = copy.deepcopy(good)
            change(value)
            path = self.folder / "observed.json"
            path.write_text(json.dumps(value))
            code, _, _ = self.call("check", "--record", self.record, "--observed", path, "--out", self.folder / "readback.json")
            return code, json.loads((self.folder / "readback.json").read_text())

        containers = lambda value: value["spec"]["template"]["spec"]["containers"]  # noqa: E731
        code, first = readback()
        self.assertEqual((code, first["status"], first["commit"], first["problems"]), (0, "passed", self.commit, []))
        self.assertEqual(first["observed"], {**{name: value.split("@")[1] for name, value in ours.items()}, f"{REPOSITORY}/cloudflared": "sha256:" + "4" * 64})
        self.assertEqual(readback(lambda value: value["status"].update(generation=2))[1]["configurationSha256"], first["configurationSha256"])
        self.assertNotEqual(readback(lambda value: containers(value)[0].update(env="changed"))[1]["configurationSha256"], first["configurationSha256"])
        for change, problem in ((lambda value: containers(value)[1].update(image=pinned("quant", "9")), "other_digest:quant"),
                                (lambda value: containers(value)[0].update(image=f"{REPOSITORY}/api:latest"), "not_named_by_digest"),
                                (lambda value: containers(value).pop(2), "not_running:verifier"), (lambda value: value.pop("spec"), "configuration_missing")):
            code, result = readback(change)
            self.assertEqual((code, result["status"]), (1, "failed"))
            self.assertTrue(any(item.startswith(problem) for item in result["problems"]), result["problems"])

    def test_a_record_without_every_digest_proves_nothing(self):
        self.built()
        (self.folder / "observed.json").write_text("{}")
        code, _, errors = self.call("check", "--record", self.record, "--observed", self.folder / "observed.json", "--out", self.folder / "readback.json")
        self.assertEqual((code, errors), (1, "refused: image_not_pushed:api\n"))


if __name__ == "__main__":
    unittest.main()
