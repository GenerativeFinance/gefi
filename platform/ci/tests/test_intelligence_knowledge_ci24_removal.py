"""Remove each CI24 control in a temporary copy and require its fixtures to notice (#1629).

A matrix that passes shows that the fixtures pass. It does not show that they would fail without the control. Each entry
below names the guard, the text that disables it, and which fixture must then fail. The entries are declared by hand.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from intelligence.knowledge.ci24 import CONTROLS, ROOT

WORKFLOW = ".github/workflows/platform-ci.yml"
CODE = "platform/ci/intelligence/"
# control: [(file, guard, replacement, fixtures that must fail)]. A tuple of guards lists equivalent spellings: exactly
# one must be in the source. #1994 rewrites the streaming and checkpoint checks, and either PR may merge first.
REMOVALS = {
    "redirect_credentials": [
        (CODE + "collector.py", "elif host not in policy.download_hosts:", "elif False:", {"negative"}),
        (CODE + "collector.py", "if hop == 0 and token:", "if token:", {"positive", "negative"}),
    ],
    "digest": [(CODE + "collector.py", 'if document["observed_sha256"] != digest_hex:', "if False:", {"negative"})],
    "streaming": [(CODE + "collector.py", ("if len(buffer) > policy.max_archive_bytes:",
                                             "if len(chunk) > policy.max_archive_bytes - len(buffer):"),
                   "if False:", {"negative"})],
    "decompression": [(CODE + "bounded_archive.py", "if written > ratio_cap:", "if False:", {"negative"})],
    "redaction": [(CODE + "redaction.py", "if redactor.scan(json.dumps(clean, ensure_ascii=False)) or redactor.scan(json.dumps(clean)):",
                   "if False:", {"negative"})],
    "checkpoints": [(CODE + "backfill.py", ('if seal(value)["checkpoint_sha256"] != value["checkpoint_sha256"]:',
                                            'if sealed["checkpoint_sha256"] != value["checkpoint_sha256"]:'),
                     "if False:", {"negative"})],
    "jsonl": [(CODE + "strict_jsonl.py", "object_pairs_hook=_no_duplicates, ", "", {"negative"})],
    "attribution": [(CODE + "bundle.py", "if theirs.get(field) != attribution.get(field):", "if False:", {"negative"})],
    "sidecar_isolation": [(WORKFLOW, "pattern: 'platform-{changes,containers,contracts,financial,python,rust,typescript}'",
                           "pattern: platform-*", {"positive", "negative"}),
                          (CODE + "isolation.py", "        elif not pattern or not below_verdicts:", "        elif False:", {"negative"}),
                          (CODE + "isolation.py", 'if any(name.startswith("platform-intelligence") for name in names):', "if False:",
                           {"negative"})],
    "assertion_conflicts": [(CODE + "assertions.py", "if value in observed:", "if False:", {"negative"})],
    "fixture_semantics": [(CODE + "adapters/financial.py", "for name in sorted(present - admitted):", "for name in ():", {"negative"})],
    "patch_binding": [
        (CODE + "knowledge/ci24.py", 'if (base, head) != (expectation["base"], expectation["head"]):', "if False:", {"negative"}),
        (CODE + "knowledge/ci24.py", 'if digest != expectation["patch_sha256"]:', "if False:", {"negative"}),
    ],
}
RUN = """
import json, sys
from pathlib import Path
from intelligence.knowledge import ci24
assert ci24.ROOT == Path(sys.argv[1]).resolve(), "the copy must test itself"
print(json.dumps({case: ci24.run_case(name) for case, name in zip(("positive", "negative"), ci24.CONTROLS[sys.argv[2]])}))
"""


class ControlRemoval(unittest.TestCase):
    def copy(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name).resolve()
        shutil.copytree(ROOT / "platform/ci", root / "platform/ci", ignore=shutil.ignore_patterns("__pycache__", "ci-results"))
        (root / WORKFLOW).parent.mkdir(parents=True)
        shutil.copyfile(ROOT / WORKFLOW, root / WORKFLOW)
        return root

    @staticmethod
    def cases(root, control):
        result = subprocess.run([sys.executable, "-c", RUN, str(root), control], cwd=root, capture_output=True, text=True, timeout=60,
                                env={**os.environ, "PYTHONPATH": str(root / "platform/ci"), "PYTHONDONTWRITEBYTECODE": "1"})
        if result.returncode:
            raise AssertionError(result.stderr[-2000:])
        return json.loads(result.stdout)

    def test_every_control_has_a_removal_and_two_distinct_fixtures(self):
        self.assertEqual(set(REMOVALS), set(CONTROLS))
        self.assertEqual(len(CONTROLS), 12)
        self.assertEqual(len({name for pair in CONTROLS.values() for name in pair}), 24)

    def test_every_fixture_passes_in_an_unchanged_copy(self):
        root = self.copy()
        with ThreadPoolExecutor(4) as pool:
            for control, cases in zip(CONTROLS, pool.map(lambda name: self.cases(root, name), CONTROLS)):
                for case, result in cases.items():
                    with self.subTest(control=control, case=case):
                        self.assertEqual((result["outcome"], result["executed"]), ("passed", 1))

    def test_removing_a_control_fails_its_fixture(self):
        jobs = []
        for control, removals in REMOVALS.items():
            for number, (path, guard, replacement, expected) in enumerate(removals):
                root = self.copy()
                source = (root / path).read_text(encoding="utf-8")
                guards = [text for text in ((guard,) if isinstance(guard, str) else guard) for _ in range(source.count(text))]
                self.assertEqual(len(guards), 1, f"{control}: the guard moved; update this table: {guard}")
                (root / path).write_text(source.replace(guards[0], replacement), encoding="utf-8")
                jobs.append((control, number, expected, root))
        with ThreadPoolExecutor(4) as pool:
            for (control, number, expected, _), cases in zip(jobs, pool.map(lambda job: self.cases(job[3], job[0]), jobs)):
                with self.subTest(control=control, removal=number):
                    # `failed` with one executed test: the fixture ran and noticed. A broken import would be `blocked`.
                    self.assertEqual({case: (result["outcome"], result["executed"]) for case, result in cases.items()},
                                     {case: ("failed" if case in expected else "passed", 1) for case in cases})


if __name__ == "__main__":
    unittest.main()
