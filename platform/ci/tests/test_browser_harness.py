"""#1230: the browser CI harness pieces that run without a browser.

The Platform / Python job has `node` but no Chromium, so these tests cover what decides a verdict:
- count-assertions.mjs counts node:assert calls (named and method imports), writes the count on exit, makes the first
  assertion fail under the deliberate-failure control, and keeps `assert.ok` messages pointing at the check's line;
- run-journeys.mjs passes a journey only with exit 0 *and* at least one assertion, names the first failure, marks a
  service-unavailable failure as such, keeps exclusions out of the pass count, and finds private values in evidence;
- the browser smoke and journey runner keep their no-credential, no-pages-verify shape.
Live runs against a built app are recorded on #1230; they need a browser and are not repeated here.
"""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import textwrap
import unittest

ROOT = Path(__file__).resolve().parents[3]
BROWSER = ROOT / "platform" / "ci" / "browser"
NODE = shutil.which("node")


def node(script, *args, env=None, cwd=None):
    if NODE is None:
        raise AssertionError("node is required for python-ci-tests (the Platform / Python job installs it)")
    return subprocess.run([NODE, *args, script], capture_output=True, text=True, env=env, cwd=cwd, timeout=60)


class CountAssertionsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.count = self.tmp / "count"

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_check(self, body, force=False):
        script = self.tmp / "check.mjs"
        script.write_text(textwrap.dedent(body))
        env = {"PATH": "/usr/bin:/bin", "GEFI_ASSERTION_COUNT_FILE": str(self.count), "GEFI_FORCE_FAILURE": "1" if force else "0"}
        done = node(str(script), "--import", str(BROWSER / "count-assertions.mjs"), env=env)
        return done, int(self.count.read_text()) if self.count.exists() else None

    def test_counts_default_named_and_plain_assert_calls(self):
        done, count = self.run_check("""
            import assert from "node:assert/strict";
            import { equal, deepEqual } from "node:assert/strict";
            import plain from "node:assert";
            assert.equal(1, 1); equal(2, 2); deepEqual([1], [1]); assert.ok(true); plain.match("ab", /a/);
        """)
        self.assertEqual((done.returncode, count), (0, 5), done.stderr)

    def test_no_assertion_counts_zero(self):
        done, count = self.run_check("console.log('looked around, asserted nothing');\n")
        self.assertEqual((done.returncode, count), (0, 0))

    def test_forced_failure_names_the_first_assertion(self):
        done, count = self.run_check("""
            import assert from "node:assert/strict";
            assert.equal(1, 1);
            assert.equal(2, 2);
        """, force=True)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("deliberate-failure control: assertion #1 (assert.equal) forced to fail", done.stderr)
        self.assertEqual(count, 1)

    def test_a_real_failure_keeps_its_message_and_points_at_the_check(self):
        done, _ = self.run_check("""
            import assert from "node:assert/strict";
            assert.equal(1, 1);
            assert.ok(1 === 2);
        """)
        self.assertNotEqual(done.returncode, 0)
        self.assertRegex(done.stderr, r"The expression evaluated to a falsy value at file://\S+check\.mjs:4:")
        self.assertNotIn("original.apply", done.stderr)


RUNNER_PROBE = """
import { classify, firstFailure, scanEvidence, JOURNEYS } from %s;
const cases = {
  passed: classify({ code: 0, assertions: 3, output: "" }),
  zero: classify({ code: 0, assertions: 0, output: "" }),
  failed: classify({ code: 1, assertions: 2, output: "noise\\nAssertionError [ERR_ASSERTION]: totals differ\\n  at x" }),
  unavailable: classify({ code: 1, assertions: 1, output: "Error: fetch failed: connect ECONNREFUSED 127.0.0.1:9" }),
  timeout: classify({ code: null, assertions: 0, output: "" }),
  excluded: classify({ code: null, assertions: 0, output: "", excluded: "needs TEST_RUNWAY_EVIDENCE" }),
};
const leaks = scanEvidence(process.argv[2], ["fixture-private-value-123"]);
console.log(JSON.stringify({ cases, leaks, journeys: JOURNEYS, first: firstFailure("a\\nlocator.click: Timeout 5000ms exceeded") }));
"""


class JourneyRunnerTests(unittest.TestCase):
    def test_verdicts_and_evidence_scan(self):
        with tempfile.TemporaryDirectory() as tmp:
            evidence = Path(tmp) / "evidence"
            (evidence / "a").mkdir(parents=True)
            (evidence / "a" / "log.txt").write_text("clean log\n")
            (evidence / "a" / "trace.txt").write_text("Authorization: Bearer gho_abcdefghijklmnop\n")
            (evidence / "b.json").write_text('{"note": "fixture-private-value-123"}')
            (evidence / "c.txt").write_text("nothing private here")
            probe = Path(tmp) / "probe.mjs"
            probe.write_text(RUNNER_PROBE % json.dumps((BROWSER / "run-journeys.mjs").as_uri()))
            done = subprocess.run([NODE, str(probe), str(evidence)], capture_output=True, text=True, timeout=60)
            self.assertEqual(done.returncode, 0, done.stderr)
            result = json.loads(done.stdout)
        cases = result["cases"]
        self.assertEqual(cases["passed"], {"state": "passed", "detail": "3 assertions"})
        self.assertEqual(cases["zero"], {"state": "failed", "detail": "exited 0 having made no assertion"})
        self.assertEqual(cases["failed"], {"state": "failed", "detail": "AssertionError [ERR_ASSERTION]: totals differ"})
        self.assertTrue(cases["unavailable"]["detail"].startswith("service unavailable: "), cases["unavailable"])
        self.assertEqual(cases["timeout"], {"state": "failed", "detail": "timed out"})
        self.assertEqual(cases["excluded"]["state"], "excluded")
        self.assertEqual(sorted(leak["file"] for leak in result["leaks"]), ["a/trace.txt", "b.json"])
        self.assertTrue(all("gho_" not in json.dumps(leak) and "fixture-private" not in json.dumps(leak) for leak in result["leaks"]))
        self.assertEqual(result["journeys"], ["runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure"])
        self.assertEqual(result["first"], "locator.click: Timeout 5000ms exceeded")

    def test_the_five_journeys_exist_and_are_the_inventory_pr_batch(self):
        inventory = json.loads((BROWSER / "inventory.json").read_text())["scripts"]
        batch = sorted(r["script"] for r in inventory if r["batch"] == "pr-journeys")
        scripts = ROOT / "platform" / "apps" / "web" / "scripts"
        for name in ("runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure"):
            self.assertTrue((scripts / f"{name}-browser-check.mjs").is_file(), name)
        self.assertEqual(len(batch), 5)


SMOKE_PROBE = """
const smoke = await import(%s);
console.log(JSON.stringify({ passes: smoke.PASSES, query: smoke.SYNTHETIC_QUERY, deadline: smoke.DEADLINE_MS,
                             step: smoke.STEP_TIMEOUT_MS, tabs: smoke.MAX_TABS }));
"""


class PreviewSmokePlanTests(unittest.TestCase):
    # S02-T18: the built-preview smoke covers a phone viewport and keyboard-only use, with fixed synthetic input and a
    # bound on its run time. Importing the module must not launch a browser (the Python job has none).
    def test_viewports_keyboard_synthetic_input_and_bounds(self):
        with tempfile.TemporaryDirectory() as tmp:
            probe = Path(tmp) / "probe.mjs"
            probe.write_text(SMOKE_PROBE % json.dumps((BROWSER / "preview-browser-smoke.mjs").as_uri()))
            done = subprocess.run([NODE, str(probe)], capture_output=True, text=True, timeout=60,
                                  env={"PATH": "/usr/bin:/bin", "CHROMIUM_EXECUTABLE_PATH": "/nonexistent"})
        self.assertEqual(done.returncode, 0, done.stderr)
        plan = json.loads(done.stdout)
        widths = sorted(p["context"]["viewport"]["width"] for p in plan["passes"])
        self.assertLessEqual(widths[0], 400, "a phone-width pass")
        self.assertGreaterEqual(widths[-1], 1280, "a desktop pass")
        self.assertIn("keyboard", [p["input"] for p in plan["passes"]])
        self.assertTrue(any(p["context"].get("hasTouch") for p in plan["passes"]))
        self.assertRegex(plan["query"], r"^[a-z-]{1,32}$")
        self.assertLessEqual(plan["deadline"], 120_000)
        self.assertLess(plan["step"], plan["deadline"])
        self.assertLessEqual(plan["tabs"], 20)


class ShapeTests(unittest.TestCase):
    def test_no_browser_in_pages_verify_and_no_credentials_in_the_harness(self):
        verify = (ROOT / ".github" / "workflows" / "pages-verify.yml").read_text()
        for word in ("playwright", "chromium", "preview-browser-smoke", "run-journeys"):
            self.assertNotIn(word, verify.lower())
        for name in ("preview-browser-smoke.mjs", "run-journeys.mjs", "count-assertions.mjs", "locale-input-observations.mjs"):
            text = (BROWSER / name).read_text()
            for secret in ("GITHUB_TOKEN", "GH_TOKEN", "CLOUDFLARE_API_TOKEN", "secrets."):
                self.assertNotIn(secret, text, name)

    def test_no_workflow_runs_the_harness_yet(self):
        # Wiring is S02's (central CI) and waits on #1230's owner decisions 2 and 3. Replace this guard when it lands.
        callers = [p.name for p in (ROOT / ".github" / "workflows").glob("*.y*ml")
                   if "ci/browser/" in p.read_text()]
        self.assertEqual(callers, [])


if __name__ == "__main__":
    unittest.main()
