"""S06-T08 (#970, #971): the native workflows run the toolchain the repository declares and the canonical lane uses.

The four native evidence workflows (admitted artifact, durable job, Linux resources, service distribution) are
excluded from Dependabot and are edited apart from platform-ci.yml, so their runtime values can drift from the
repository's declarations without any other check noticing. test_rust_toolchain.py holds the Rust *install* lines;
action_pins.py holds action SHAs and reports floating versions. Neither compares the exact values. This test does,
reading files only:

- every Node version is platform/.node-version, in the native workflows, platform-ci.yml and the Node Dockerfiles;
- every pnpm version is platform/package.json's `packageManager`;
- every Python version a native workflow installs is one the canonical platform-ci.yml installs;
- every Rust version a run line selects (`cargo +X`, `--toolchain X`) is platform/rust-toolchain.toml's, as is the
  verifier image's Rust tag;
- every native job runs on the canonical lane's runner image, and the native PostgreSQL services use one exact image;
- every cargo build/test/clippy in a native workflow is `--locked` and every pnpm install is `--frozen-lockfile`.

A change to a declared version must update the workflows in the same change; changing a workflow is the CI owner's.
"""
import json
from pathlib import Path
import re
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github" / "workflows"
NATIVE = ("admitted-native-artifact.yml", "durable-native-job.yml", "native-resource-limits.yml",
          "native-service-distribution.yml")
CANONICAL = "platform-ci.yml"
# platform-ci.yml's `genuine` job builds the pinned FZKML upstream with the Rust its lock names; test_rust_toolchain.py
# holds that job to the lock. It selects Rust only through RUSTUP_TOOLCHAIN, which this test does not read.
NODE_IMAGES = (ROOT / "platform/infra/docker/Dockerfile.api", ROOT / "platform/infra/docker/Dockerfile.web")
VERIFIER_IMAGE = ROOT / "platform/infra/docker/Dockerfile.verifier"

_USES = re.compile(r"^\s*(?:-\s+)?uses:\s*([^\s@#]+)")
_STEP = re.compile(r"^\s*-\s")
_VALUE = r"['\"]?([^'\"\s#]+)['\"]?"


def declared():
    """(node, pnpm, rust) the repository declares."""
    node = (ROOT / "platform/.node-version").read_text(encoding="utf-8").strip()
    manager = json.loads((ROOT / "platform/package.json").read_text(encoding="utf-8"))["packageManager"]
    name, _, pnpm = manager.partition("@")
    if name != "pnpm" or not pnpm:
        raise AssertionError(f"platform/package.json packageManager is not pnpm@<version>: {manager!r}")
    with (ROOT / "platform/rust-toolchain.toml").open("rb") as handle:
        rust = tomllib.load(handle)["toolchain"]["channel"]
    return node, pnpm, rust


def requests(text):
    """(line, kind, value) for every toolchain value a workflow names, plus unlocked dependency installs."""
    action = None
    for number, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        if stripped.startswith("#"):
            continue
        uses = _USES.match(line)
        if uses:
            action = uses.group(1)
        elif _STEP.match(line):
            action = None
        for kind, pattern in (("node", rf"^node-version:\s*{_VALUE}"), ("python", rf"^python-version:\s*{_VALUE}"),
                              ("runner", rf"^runs-on:\s*{_VALUE}"), ("image", rf"^image:\s*{_VALUE}")):
            match = re.search(pattern, stripped)
            if match:
                yield number, kind, match.group(1)
        if action == "pnpm/action-setup":
            match = re.search(rf"^version:\s*{_VALUE}", stripped)
            if match:
                yield number, "pnpm", match.group(1)
        for match in re.finditer(r"\bpnpm@([0-9][^\s'\"]*)", stripped):
            yield number, "pnpm", match.group(1)
        for match in re.finditer(r"\bcargo \+([^\s'\"]+)|--toolchain[ =]['\"]?([^\s'\"]+)", stripped):
            yield number, "rust", match.group(1) or match.group(2)
        if re.search(r"\bcargo(?: \+\S+)? (?:build|test|clippy|run)\b", stripped) and "--locked" not in stripped:
            yield number, "cargo-unlocked", stripped
        if re.search(r"\bpnpm(?: --dir \S+)? install\b", stripped) and "--frozen-lockfile" not in stripped:
            yield number, "pnpm-unlocked", stripped


def folded(text):
    """One logical line per shell command, so a flag on a continuation line still counts.

    A folded scalar (`run: >-` / `run: >`) is one command: its lines join onto the first. In a literal block
    (`run: |`) each line is its own command unless it ends with a backslash. Line numbers are kept.
    """
    out, head, block, continued = [], None, None, False
    for line in text.splitlines():
        indent = len(line) - len(line.lstrip())
        if block is not None and line.strip() and indent <= block[0]:
            block, head, continued = None, None, False
        if block is not None and line.strip():
            if head is not None and (block[1] == ">" or continued):
                out[head] += " " + line.strip().rstrip("\\")
                out.append("")
            else:
                head = len(out)
                out.append(line.rstrip("\\"))
            continued = line.rstrip().endswith("\\")
            continue
        scalar = re.search(r":\s*([>|])[-+]?\s*$", line)
        if scalar:
            block, head, continued = (indent, scalar.group(1)), None, False
        out.append(line)
    return "\n".join(out)


def drift(name, text, node, pnpm, rust, pythons, runners):
    """Every disagreement in one workflow, as `file:line: ...` strings."""
    found = []
    for number, kind, value in requests(folded(text)):
        where = f"{name}:{number}"
        if kind == "node" and value != node:
            found.append(f"{where}: node-version {value} is not platform/.node-version {node}")
        elif kind == "pnpm" and value != pnpm:
            found.append(f"{where}: pnpm {value} is not packageManager pnpm@{pnpm}")
        elif kind == "rust" and value != rust:
            found.append(f"{where}: Rust {value} is not platform/rust-toolchain.toml {rust}")
        elif kind == "python" and pythons is not None and value not in pythons:
            found.append(f"{where}: python-version {value} is not one {CANONICAL} installs ({', '.join(sorted(pythons))})")
        elif kind == "runner" and runners is not None and value not in runners:
            found.append(f"{where}: runs-on {value} is not {CANONICAL}'s runner ({', '.join(sorted(runners))})")
        elif kind == "cargo-unlocked" and runners is not None:
            found.append(f"{where}: cargo without --locked")
        elif kind == "pnpm-unlocked" and runners is not None:
            found.append(f"{where}: pnpm install without --frozen-lockfile")
    return found


def canonical_values(kind):
    return {value for _, found, value in requests((WORKFLOWS / CANONICAL).read_text(encoding="utf-8")) if found == kind}


class NativeToolchainParity(unittest.TestCase):
    def test_native_and_canonical_workflows_use_the_declared_toolchain(self):
        node, pnpm, rust = declared()
        pythons, runners = canonical_values("python"), canonical_values("runner")
        self.assertEqual(runners, {"ubuntu-24.04"}, "the canonical lane's runner image changed; review the native jobs")
        found = drift(CANONICAL, (WORKFLOWS / CANONICAL).read_text(encoding="utf-8"), node, pnpm, rust, None, None)
        for name in NATIVE:
            found += drift(name, (WORKFLOWS / name).read_text(encoding="utf-8"), node, pnpm, rust, pythons, runners)
        self.assertEqual(found, [])

    def test_native_postgres_services_use_one_exact_image(self):
        images = {(name, value) for name in NATIVE
                  for _, kind, value in requests((WORKFLOWS / name).read_text(encoding="utf-8")) if kind == "image"}
        postgres = {value for _, value in images if value.startswith("postgres:")}
        self.assertEqual(len(postgres), 1, f"native PostgreSQL images differ: {sorted(images)}")
        self.assertRegex(next(iter(postgres)), r"^postgres:\d+\.\d+$")

    def test_images_use_the_declared_node_and_rust(self):
        node, _, rust = declared()
        for path in NODE_IMAGES:
            with self.subTest(image=path.name):
                self.assertRegex(path.read_text(encoding="utf-8"), rf"(?m)^FROM node:{re.escape(node)}-")
        self.assertRegex(VERIFIER_IMAGE.read_text(encoding="utf-8"), rf"(?m)^FROM rust:{re.escape(rust)}-")

    def test_every_native_workflow_is_read(self):
        for name in NATIVE:
            with self.subTest(workflow=name):
                kinds = {kind for _, kind, _ in requests((WORKFLOWS / name).read_text(encoding="utf-8"))}
                self.assertIn("runner", kinds)
                self.assertIn("rust", kinds, "each native workflow selects Rust on a run line")


class DriftDetection(unittest.TestCase):
    """The reader catches each kind of drift, so a passing parity test is not a parser that reads nothing."""

    def drift(self, text):
        return drift("w.yml", text, "24.22.3", "10.33.3", "1.91.1", {"3.11.14", "3.12.14"}, {"ubuntu-24.04"})

    def test_matching_values_pass(self):
        self.assertEqual(self.drift(
            "jobs:\n  a:\n    runs-on: ubuntu-24.04\n    steps:\n"
            "      - uses: actions/setup-node@0000000000000000000000000000000000000000 # v7\n"
            "        with:\n          node-version: \"24.22.3\"\n"
            "      - uses: pnpm/action-setup@0000000000000000000000000000000000000000 # v4\n"
            "        with:\n          version: \"10.33.3\"\n"
            "      - uses: actions/setup-python@0000000000000000000000000000000000000000 # v7\n"
            "        with:\n          python-version: 3.11.14\n"
            "      - run: corepack prepare pnpm@10.33.3 --activate && pnpm --dir platform install --frozen-lockfile\n"
            "      - run: cargo +1.91.1 build --release --locked\n"
            "      - run: >-\n          python3 run.py\n          --toolchain 1.91.1\n"), [])

    def test_each_kind_of_drift_is_named(self):
        for text, expected in (
                ("          node-version: 24.22.2\n", "node-version 24.22.2 is not platform/.node-version 24.22.3"),
                ("          node-version: \"22\"\n", "node-version 22 is not platform/.node-version 24.22.3"),
                ("      - run: corepack prepare pnpm@10.28.0 --activate\n", "pnpm 10.28.0 is not packageManager"),
                ("      - uses: pnpm/action-setup@0000000000000000000000000000000000000000 # v4\n        with:\n"
                 "          version: 10.28.0\n", "pnpm 10.28.0 is not packageManager"),
                ("      - run: cargo +1.92.0 build --locked\n", "Rust 1.92.0 is not platform/rust-toolchain.toml"),
                ("      - run: python3 package.py --toolchain stable\n", "Rust stable is not"),
                ("          python-version: 3.13.1\n", "python-version 3.13.1 is not one platform-ci.yml installs"),
                ("    runs-on: ubuntu-latest\n", "runs-on ubuntu-latest is not platform-ci.yml's runner"),
                ("      - run: cargo +1.91.1 build --release\n", "cargo without --locked"),
                ("      - run: pnpm --dir platform install\n", "pnpm install without --frozen-lockfile"),
                ("      - run: >-\n          cargo +1.91.1 test\n          --release\n", "cargo without --locked")):
            with self.subTest(text=text):
                found = self.drift(text)
                self.assertEqual(len(found), 1, found)
                self.assertIn(expected, found[0])

    def test_a_locked_flag_on_a_continuation_line_counts(self):
        self.assertEqual(self.drift("      - run: >-\n          cargo +1.91.1 test\n          --release\n          --locked\n"), [])

    def test_literal_block_lines_are_separate_commands(self):
        found = self.drift("      - run: |\n          cargo +1.91.1 build --release\n          cargo +1.91.1 test --locked\n")
        self.assertEqual(len(found), 1, found)
        self.assertIn("w.yml:2: cargo without --locked", found[0])
        self.assertEqual(self.drift("      - run: |\n          cargo +1.91.1 build \\\n            --locked\n"), [])

    def test_a_version_key_outside_pnpm_setup_is_not_pnpm(self):
        self.assertEqual(self.drift("      - uses: actions/other@0000000000000000000000000000000000000000 # v1\n"
                                    "        with:\n          version: 9.9.9\n"), [])

    def test_comments_are_not_requests(self):
        self.assertEqual(self.drift("      # Was cargo +1.80.0 with pnpm@9.0.0 and node-version: 20\n"), [])


if __name__ == "__main__":
    unittest.main()
