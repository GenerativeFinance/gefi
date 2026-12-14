"""Owner decision on #92: first-party GeFi components are LicenseRef-GeFi-Proprietary.

Apache-2.0 stays limited to the components the owner approved. ``legacy/`` keeps its existing declarations
and is not checked here, nor is vendored third-party source under a ``vendor/`` directory, which keeps its
own licence. Synthetic test inputs under ``platform/ci/fixtures/`` (for example the container inventory's build
contexts) are not components and are not checked either. A new first-party manifest must declare the proprietary identifier, and Apache-2.0
cannot spread to another component without the owner's written approval (a change to ``APACHE``).
"""
from __future__ import annotations

import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PROPRIETARY = "LicenseRef-GeFi-Proprietary"
# Approved Apache-2.0 components. zk-verifier and service-contracts get their declaration from #656.
APACHE = {
    "platform/services/zk-verifier/Cargo.toml",
    "platform/packages/service-contracts/Cargo.toml",
    "platform/services/zk-verifier/fzkml-context-gate/Cargo.toml",
    "infrastructure/cloudflare/packages/node-agent/package.json",
}
CARGO_LICENSE = re.compile(r'^license\s*=\s*"([^"]*)"', re.M)


def listed() -> list[str]:
    return subprocess.run(
        ["git", "ls-files", "*package.json", "*Cargo.toml"], cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout.split()


def vendored(path: str) -> bool:
    return "/vendor/" in path or "/node_modules/" in path


FIXTURES = "platform/ci/fixtures/"


def manifests() -> list[str]:
    return sorted(path for path in listed()
                  if not path.startswith("legacy/") and not path.startswith(FIXTURES) and not vendored(path))


def declared(path: str) -> str | None:
    text = (ROOT / path).read_text(encoding="utf-8")
    if path.endswith(".json"):
        return json.loads(text).get("license")
    match = CARGO_LICENSE.search(text)
    return match.group(1) if match else None


class FirstPartyLicences(unittest.TestCase):
    def test_every_other_first_party_manifest_is_proprietary(self) -> None:
        found = manifests()
        self.assertGreater(len(found), 30)
        wrong = {path: declared(path) for path in found if path not in APACHE and declared(path) != PROPRIETARY}
        self.assertEqual(wrong, {})

    def test_apache_stays_on_the_approved_components_only(self) -> None:
        found = set(manifests())
        self.assertLessEqual(APACHE, found)
        apache_elsewhere = sorted(p for p in found - APACHE if "Apache" in (declared(p) or ""))
        self.assertEqual(apache_elsewhere, [])
        for path in APACHE:
            self.assertIn(declared(path), {None, "Apache-2.0"}, path)

    def test_vendored_third_party_manifests_keep_their_own_licence(self) -> None:
        third_party = [path for path in listed() if vendored(path)]
        relabelled = sorted(path for path in third_party if PROPRIETARY in (declared(path) or ""))
        self.assertEqual(relabelled, [])
        self.assertTrue(all(declared(path) for path in third_party if path.endswith("Cargo.toml")), third_party)

    def test_the_root_notice_names_the_holder_and_the_exceptions(self) -> None:
        text = (ROOT / "LICENSE").read_text(encoding="utf-8")
        self.assertIn(f"SPDX-License-Identifier: {PROPRIETARY}", text)
        self.assertIn("Copyright © 2026 Guillaume Lauzier. All rights reserved.", text)
        for path in APACHE:
            self.assertIn(f"`{str(Path(path).parent)}`", text, path)
        self.assertIn("`legacy/`", text)


if __name__ == "__main__":
    unittest.main()
