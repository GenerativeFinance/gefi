"""Base images are pinned by digest (#1286): a tag-only FROM or compose image fails this test.

A tag such as `node:24.22.3-bookworm-slim` can be re-pushed, so the image built from a reviewed commit could
change without any change to the repository. A digest cannot. The tag stays for readability; the digest is what
the builder resolves. Refreshing a digest is a reviewed change (see platform/docs/operations/image-pins.md).
"""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[3]
DOCKER = ROOT/"platform"/"infra"/"docker"
PINNED = re.compile(r"^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?@sha256:[a-f0-9]{64}$")


def from_references(text):
    """Image references from FROM lines, skipping `--platform=` flags and earlier stage names."""
    stages, refs = set(), []
    for line in text.splitlines():
        parts = line.split()
        if not parts or parts[0].upper() != "FROM":
            continue
        args = [part for part in parts[1:] if not part.startswith("--")]
        if not args:
            refs.append("")
            continue
        if args[0] not in stages and args[0] != "scratch":  # `scratch` is Docker's empty image: there is nothing to pin
            refs.append(args[0])
        if len(args) >= 3 and args[1].upper() == "AS":
            stages.add(args[2])
    return refs


def compose_references(text):
    return [match.group(1).strip().strip("'\"") for match in re.finditer(r"^\s*image:\s*(\S+)\s*$", text, re.M)]


def unpinned(refs):
    return [ref for ref in refs if not PINNED.fullmatch(ref)]


class ImagePinTests(unittest.TestCase):
    def test_every_dockerfile_and_compose_image_is_pinned_by_digest(self):
        files = sorted(DOCKER.glob("Dockerfile*")) + sorted(DOCKER.glob("*compose*.y*ml"))
        self.assertGreaterEqual(len(files), 5)
        found = 0
        for path in files:
            text = path.read_text()
            refs = from_references(text) if path.name.startswith("Dockerfile") else compose_references(text)
            found += len(refs)
            with self.subTest(file=path.name):
                self.assertTrue(refs, f"{path.name} names no image")
                self.assertEqual(unpinned(refs), [], f"{path.name}: pin these by digest")
        self.assertGreaterEqual(found, 6)

    def test_no_dockerfile_outside_the_docker_directory_escapes_the_guard(self):
        stray = [str(path.relative_to(ROOT)) for path in ROOT.rglob("Dockerfile*")
                 if "node_modules" not in path.parts and path.parent != DOCKER and ".git" not in path.parts]
        self.assertEqual(stray, [])

    def test_the_guard_refuses_tag_only_and_malformed_references(self):
        digest = "a" * 64
        self.assertEqual(unpinned(from_references(f"FROM node:24@sha256:{digest}\nFROM debian@sha256:{digest} AS run\nFROM run\n")), [])
        self.assertEqual(from_references(f"FROM --platform=linux/amd64 rust:1@sha256:{digest} AS builder\nFROM builder\n"),
                         [f"rust:1@sha256:{digest}"])
        for text in ("FROM node:24-bookworm-slim\n", "FROM node\n", "FROM node:latest AS a\n", f"FROM node@sha256:{digest[:-1]}\n",
                     f"FROM node@sha512:{digest}{digest}\n", "FROM ${BASE}\n", "FROM\n", "FROM scratch:latest\n", f"FROM node:24@sha256:{digest.upper()}\n"):
            with self.subTest(text=text):
                self.assertNotEqual(unpinned(from_references(text)), [])
        self.assertEqual(unpinned(compose_references(f"services:\n  db:\n    image: postgres:16@sha256:{digest}\n")), [])
        self.assertEqual(unpinned(compose_references("services:\n  db:\n    image: \"postgres:16-alpine\"\n")), ["postgres:16-alpine"])


if __name__ == "__main__":
    unittest.main()
