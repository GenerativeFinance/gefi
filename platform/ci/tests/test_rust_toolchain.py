"""#966 scope 6: every workflow installs the Rust declared in platform/rust-toolchain.toml, never a floating channel."""
import json
from pathlib import Path
import re
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github" / "workflows"
# Each pattern captures the Rust version a workflow line asks for.
PATTERNS = (
    re.compile(r"^\s*toolchain:\s*['\"]?([^'\"\s#]+)"),
    re.compile(r"rustup toolchain install ['\"]?([^'\"\s$]+)"),
    re.compile(r"^\s*RUSTUP_TOOLCHAIN:\s*['\"]?([^'\"\s#]+)"),
    re.compile(r"dtolnay/rust-toolchain@(\d+\.\d+(?:\.\d+)?)\b"),
)
_JOB = re.compile(r"^  ([A-Za-z0-9_-]+):\s*$")
# The genuine native proof builds the pinned FZKML upstream with the Rust its lock names (FZKML is out of scope here).
UPSTREAM = {("platform-ci.yml", "genuine"): ROOT / "platform" / "services" / "zk-prover" / "fzkml" / "upstream.lock.json"}


def declared():
    with (ROOT / "platform" / "rust-toolchain.toml").open("rb") as handle:
        return tomllib.load(handle)["toolchain"]["channel"]


def expected(workflow, job):
    lock = UPSTREAM.get((workflow, job))
    return json.loads(lock.read_text())["profile"]["rust"] if lock else declared()


def requested(text):
    """(line number, job, version) for each Rust version a workflow requests."""
    job = None
    for number, line in enumerate(text.splitlines(), 1):
        heading = _JOB.match(line)
        if heading:
            job = heading.group(1)
        for pattern in PATTERNS:
            match = pattern.search(line)
            if match:
                yield number, job, match.group(1)


class RustToolchainTests(unittest.TestCase):
    def test_patterns_find_floating_and_pinned_requests(self):
        text = (
            "jobs:\n"
            "  build:\n"
            "    steps:\n"
            "      - uses: dtolnay/rust-toolchain@39008827e6b4319a349e9a42dfc90579dd25f1ca # stable\n"
            "        with:\n"
            "          toolchain: stable\n"
            "      - uses: dtolnay/rust-toolchain@1.91.1\n"
            "          RUSTUP_TOOLCHAIN: \"1.91.1\"\n"
            "        run: rustup toolchain install \"$RUSTUP_TOOLCHAIN\" --profile minimal\n"
            "        run: rustup toolchain install 1.91.1 --profile minimal\n"
        )
        self.assertEqual([(6, "build", "stable"), (7, "build", "1.91.1"), (8, "build", "1.91.1"), (10, "build", "1.91.1")],
                         list(requested(text)))

    def test_every_workflow_uses_the_declared_toolchain(self):
        self.assertRegex(declared(), r"^\d+\.\d+\.\d+$")
        seen, drift = [], []
        for path in sorted(WORKFLOWS.glob("*.yml")):
            for number, job, version in requested(path.read_text()):
                seen.append((path.name, job))
                want = expected(path.name, job)
                self.assertRegex(want, r"^\d+\.\d+\.\d+$")
                if version != want:
                    drift.append(f"{path.name}:{number} ({job}): Rust {version}, declared {want}")
        self.assertEqual([], drift)
        self.assertIn(("service-contracts.yml", "contracts"), seen)
        self.assertIn(("platform-ci.yml", "rust"), seen)
        for key in UPSTREAM:
            self.assertIn(key, seen, "unused upstream toolchain exception")


if __name__ == "__main__":
    unittest.main()
