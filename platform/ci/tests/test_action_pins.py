"""#970: external actions are pinned to commits; an exempt workflow is reported, and none is exempt now."""
import contextlib
import io
from pathlib import Path
import tempfile
import unittest

import action_pins
import json

SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1"
PINNED = f"""name: ok
on:
  pull_request:
jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@{SHA} # v7.0.1
      - name: local
        uses: ./.github/workflows/other.yml
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: platform/.node-version
"""
RUST = """      - uses: dtolnay/rust-toolchain@39008827e6b4319a349e9a42dfc90579dd25f1ca # stable
        with:
          toolchain: stable
"""


class ActionPinTests(unittest.TestCase):
    def check(self, files, strict=False, registry=None):
        with tempfile.TemporaryDirectory() as directory:
            for name, text in files.items():
                (Path(directory) / name).write_text(text)
            path = action_pins.REGISTRY
            if registry is not None:
                path = Path(directory) / "registry.json"
                path.write_text(json.dumps({"actions": registry}))
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code = action_pins.main(["--workflows", directory, "--registry", str(path)] + (["--strict-toolchains"] if strict else []))
            return code, action_pins.check(directory, registry=path)

    def test_pinned_with_version_comment_passes(self):
        code, result = self.check({"w.yml": PINNED})
        self.assertEqual((code, result["problems"], result["pinned"]), (0, [], 2))

    def test_tag_branch_or_short_sha_fails(self):
        for ref in ("actions/checkout@v4", "actions/checkout@v4.2.2", "actions/checkout@main", "actions/checkout@11bd719",
                    "'actions/checkout@v4'"):
            with self.subTest(ref=ref):
                code, result = self.check({"w.yml": PINNED.replace(f"actions/checkout@{SHA} # v7.0.1", ref)})
                self.assertEqual(code, 1)
                self.assertIn("is not pinned to a 40-hex commit SHA", result["problems"][0])

    def test_sha_without_version_comment_fails(self):
        for comment in ("", " # latest", " #"):
            with self.subTest(comment=comment):
                code, result = self.check({"w.yml": PINNED.replace(" # v7.0.1", comment)})
                self.assertEqual(code, 1)
                self.assertIn("has no version comment", result["problems"][0])

    def test_one_version_pinned_to_two_shas_fails(self):
        code, result = self.check({"a.yml": PINNED, "b.yml": PINNED.replace(SHA, "a" * 40)})
        self.assertEqual(code, 1)
        self.assertEqual(result["problems"], [f"b.yml:9: actions/checkout@{'a' * 40} is not the approved pin for v7.0.1 (3d3c42e5aac5)",
                                              "actions/checkout v7.0.1 is pinned to 2 different SHAs"])

    def test_native_workflows_are_reported_exempt_not_skipped(self):
        native = PINNED.replace(f"actions/checkout@{SHA} # v7.0.1", "actions/checkout@v4.2.2")
        with tempfile.TemporaryDirectory() as directory:
            for name, text in {"native.yml": native, "w.yml": PINNED}.items():
                (Path(directory) / name).write_text(text)
            result = action_pins.check(directory, exempt=("native.yml",))
            self.assertEqual((result["problems"], result["exempt"]), ([], {"native.yml": 1}))
            self.assertIn("native.yml", action_pins.check(directory, exempt=())["problems"][0])

    def test_no_workflow_is_exempt_any_more(self):
        self.assertEqual(action_pins.EXEMPT, ())

    def test_toolchain_drift_is_reported_and_fails_only_when_strict(self):
        drifted = PINNED.replace("runs-on: ubuntu-24.04", "runs-on: ubuntu-latest").replace(
            "node-version-file: platform/.node-version", 'node-version: "24"')
        code, result = self.check({"w.yml": drifted})
        self.assertEqual(code, 0)
        self.assertEqual(len(result["toolchain"]), 2)
        self.assertEqual(self.check({"w.yml": drifted}, strict=True)[0], 1)
        self.assertEqual(self.check({"w.yml": PINNED.replace("node-version-file: platform/.node-version", 'node-version: "24.22.3"')}, strict=True)[0], 0)

    def test_rust_toolchain_channel_branch_comment(self):
        code, result = self.check({"w.yml": PINNED + RUST})
        self.assertEqual((code, result["problems"], result["pinned"]), (0, [], 3))
        line = (PINNED + RUST).splitlines().index("          toolchain: stable") + 1
        self.assertEqual(result["toolchain"], [f"w.yml:{line}: Rust toolchain stable is a floating channel, not an exact X.Y.Z"])
        self.assertEqual(self.check({"w.yml": PINNED + RUST}, strict=True)[0], 1)
        exact = PINNED + RUST.replace("# stable", "# 1.91.1").replace("toolchain: stable", "toolchain: 1.91.1")
        recorded = json.loads(action_pins.REGISTRY.read_text())["actions"]
        recorded["dtolnay/rust-toolchain"] = {"1.91.1": "39008827e6b4319a349e9a42dfc90579dd25f1ca"}
        self.assertEqual(self.check({"w.yml": exact}, strict=True, registry=recorded)[0], 0)
        # A channel name is a version comment only for the action that publishes channel branches.
        other = PINNED.replace("# v7.0.1", "# stable")
        self.assertIn("has no version comment", self.check({"w.yml": other})[1]["problems"][0])
        self.assertIn("has no version comment",
                      self.check({"w.yml": PINNED + RUST.replace("# stable", "# latest")})[1]["problems"][0])

    def test_a_pin_must_be_the_recorded_one_for_its_version(self):
        """#970/#1159: the registry, not the workflow, says which commit a version is."""
        recorded = json.loads(action_pins.REGISTRY.read_text())["actions"]
        moved = "b" * 40
        code, result = self.check({"w.yml": PINNED.replace(SHA, moved)})
        self.assertEqual((code, result["problems"]), (1, [f"w.yml:9: actions/checkout@{moved} is not the approved pin for v7.0.1 (3d3c42e5aac5)"]))
        code, result = self.check({"w.yml": PINNED.replace("# v7.0.1", "# v7.0.2")})
        self.assertEqual(code, 1)
        self.assertIn("version v7.0.2 is not an approved version (v7.0.1)", result["problems"][0])
        code, result = self.check({"w.yml": PINNED.replace("actions/checkout", "someone/checkout")})
        self.assertIn("someone/checkout@", result["problems"][0])
        self.assertIn("is not in the approved pin registry", result["problems"][0])
        # A bump that edits the registry with the workflow passes.
        recorded["actions/checkout"] = {"v7.0.2": moved}
        self.assertEqual(self.check({"w.yml": PINNED.replace(SHA, moved).replace("# v7.0.1", "# v7.0.2")}, registry=recorded)[0], 0)
        # An unreadable or malformed registry fails closed, naming itself.
        for broken in ({"actions/checkout": {"v4.2.2": "short"}}, {"actions/checkout": {}}, []):
            with self.subTest(registry=broken):
                code, result = self.check({"w.yml": PINNED}, registry=broken)
                self.assertEqual(code, 1)
                self.assertIn("approved pin registry", result["problems"][0])

    def test_one_approved_version_per_action(self):
        """#970: an action is recorded, and used, at one version; a bump replaces the old version instead of adding one."""
        recorded = json.loads(action_pins.REGISTRY.read_text())["actions"]
        self.assertEqual({action: len(versions) for action, versions in recorded.items() if len(versions) != 1}, {})
        two = dict(recorded, **{"actions/checkout": {"v7.0.1": SHA, "v4.2.2": "11bd71901bbe5b1630ceea73d27597364c9af683"}})
        old = PINNED.replace(f"{SHA} # v7.0.1", "11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2")
        code, result = self.check({"a.yml": PINNED, "b.yml": old}, registry=two)
        self.assertEqual(code, 1)
        self.assertEqual(result["problems"], ["approved pin registry lists actions/checkout at 2 versions (v4.2.2, v7.0.1); approve one",
                                              "actions/checkout is used at 2 versions: v4.2.2 (11bd7190), v7.0.1 (3d3c42e5)"])
        # Recorded at two versions but used at one still fails: the stale approval must go with the bump.
        self.assertEqual(self.check({"a.yml": PINNED}, registry=two)[1]["problems"],
                         ["approved pin registry lists actions/checkout at 2 versions (v4.2.2, v7.0.1); approve one"])

    def test_the_registry_lists_exactly_the_pins_in_use(self):
        """Every recorded pin is used, so a stale approval cannot linger after a bump."""
        used = set()
        for path in action_pins.WORKFLOWS.glob("*.y*ml"):
            used |= {(action, comment.split()[0], ref) for _, action, ref, comment in action_pins.references(path.read_text())}
        recorded = {(action, version, sha) for action, versions in action_pins.load_registry().items() for version, sha in versions.items()}
        self.assertEqual(recorded, used)

    def test_trusted_checkout_names_each_property_it_lacks(self):
        registry = action_pins.load_registry()
        good = f"""      - uses: actions/checkout@{SHA} # v7.0.1
        with:
          ref: ${{{{ github.workflow_sha }}}}
          persist-credentials: false
      - run: echo next
"""
        self.assertEqual(action_pins.trusted_checkout(good, registry), [])
        self.assertEqual(action_pins.trusted_checkout(good.replace(SHA, "c" * 40), registry),
                         [f"line 1: actions/checkout@{'c' * 40} is not the approved pin for v7.0.1 (3d3c42e5aac5)"])
        self.assertEqual(action_pins.trusted_checkout(good.replace(f"@{SHA} # v7.0.1", "@v4"), registry),
                         ["line 1: actions/checkout@v4 is a mutable ref, not a commit SHA"])
        for lost in ("          persist-credentials: false\n", "persist-credentials: false", ):
            with self.subTest(lost=lost):
                changed = good.replace(lost, "persist-credentials: true" if "\n" not in lost else "")
                self.assertEqual(action_pins.trusted_checkout(changed, registry),
                                 [f"line 1: actions/checkout@{SHA} does not set persist-credentials: false"])
        # The next step's setting does not count for this one, nor does a comment.
        later = good.replace("          persist-credentials: false\n", "").replace("      - run: echo next\n",
                             "      - uses: actions/checkout@" + SHA + " # v7.0.1\n        with:\n          persist-credentials: false\n")
        self.assertEqual(action_pins.trusted_checkout(later, registry), [f"line 1: actions/checkout@{SHA} does not set persist-credentials: false"])
        commented = good.replace("          persist-credentials: false", "          # persist-credentials: false")
        self.assertEqual(len(action_pins.trusted_checkout(commented, registry)), 1)

    def test_repository_pins_every_external_action(self):
        result = action_pins.check()
        self.assertEqual(set(result["exempt"]), set(action_pins.EXEMPT))
        self.assertEqual(result["problems"], [], "pin each external action to a commit SHA with a # vX.Y.Z comment")


if __name__ == "__main__":
    unittest.main()
