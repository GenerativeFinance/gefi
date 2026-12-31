"""#1230: the browser CI harness pieces that run without a browser.

The Platform / Python job has `node` but no Chromium, so these tests cover what decides a verdict:
- count-assertions.mjs counts only node:assert calls that completed (sync and async), counts every failure including
  one the check caught, makes the first assertion fail under the deliberate-failure control and records which, and
  labels the `assert.ok` message it has to reconstruct;
- run-journeys.mjs passes a journey only with exit 0, at least one passed assertion and no failed one; reports a forced
  journey that never reached an assertion as `control-not-exercised` and refuses to force an excluded journey; names
  the first failure; marks a service-unavailable failure as such; excludes a journey whose fixture env var or files are
  missing; passes children only the allowlisted environment; and fails closed on archives and oversized evidence;
- the browser smoke and journey runner keep their no-credential, no-pages-verify shape.
Live runs against a built app are recorded on #1230; they need a browser and are not repeated here.
"""
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest

ROOT = Path(__file__).resolve().parents[3]
BROWSER = ROOT / "platform" / "ci" / "browser"
sys.path.insert(0, str(BROWSER))
import selection  # noqa: E402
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
        return done, json.loads(self.count.read_text()) if self.count.exists() else None

    def test_counts_default_named_and_plain_assert_calls(self):
        done, record = self.run_check("""
            import assert from "node:assert/strict";
            import { equal, deepEqual } from "node:assert/strict";
            import plain from "node:assert";
            assert.equal(1, 1); equal(2, 2); deepEqual([1], [1]); assert.ok(true); plain.match("ab", /a/);
        """)
        self.assertEqual((done.returncode, record), (0, {"passed": 5, "failed": 0, "forced": None}), done.stderr)

    def test_no_assertion_counts_zero(self):
        done, record = self.run_check("console.log('looked around, asserted nothing');\n")
        self.assertEqual((done.returncode, record["passed"]), (0, 0))

    def test_a_caught_failure_is_counted_as_failed_not_passed(self):
        done, record = self.run_check("""
            import assert from "node:assert/strict";
            assert.equal(1, 1);
            try { assert.equal(1, 2); } catch { /* the check swallows it */ }
        """)
        self.assertEqual((done.returncode, record), (0, {"passed": 1, "failed": 1, "forced": None}), done.stderr)

    def test_async_assertions_count_only_once_settled(self):
        done, record = self.run_check("""
            import assert from "node:assert/strict";
            await assert.rejects(Promise.reject(new Error("expected")));
            await assert.rejects(Promise.resolve(1)).catch(() => {});
            await assert.doesNotReject(Promise.resolve(1));
        """)
        self.assertEqual((done.returncode, record), (0, {"passed": 2, "failed": 1, "forced": None}), done.stderr)

    def test_forced_failure_names_and_records_the_first_assertion(self):
        done, record = self.run_check("""
            import assert from "node:assert/strict";
            assert.equal(1, 1);
            assert.equal(2, 2);
        """, force=True)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("deliberate-failure control: assertion #1 (assert.equal) forced to fail", done.stderr)
        self.assertEqual(record, {"passed": 0, "failed": 1, "forced": "assertion #1 (assert.equal)"})

    def test_a_forced_run_that_never_asserts_records_no_control(self):
        done, record = self.run_check("process.exit(3);\n", force=True)
        self.assertEqual((done.returncode, record["forced"]), (3, None))

    def test_a_real_failure_keeps_its_message_and_points_at_the_check(self):
        done, _ = self.run_check("""
            import assert from "node:assert/strict";
            assert.equal(1, 1);
            assert.ok(1 === 2);
        """)
        self.assertNotEqual(done.returncode, 0)
        self.assertRegex(done.stderr, r"The expression evaluated to a falsy value at file://\S+check\.mjs:4:")
        self.assertIn("[message reconstructed by count-assertions.mjs", done.stderr)
        self.assertNotIn("original.apply", done.stderr)


RUNNER_PROBE = """
import { batchRows, classify, childEnv, exclusion, firstFailure, scanEvidence, JOURNEYS } from %s;
const cases = {
  passed: classify({ code: 0, assertions: 3, output: "" }),
  zero: classify({ code: 0, assertions: 0, output: "" }),
  caught: classify({ code: 0, assertions: 3, failedAssertions: 1, output: "" }),
  forced: classify({ code: 1, assertions: 0, output: "", forced: true, forcedAssertion: "assertion #1 (assert.match)" }),
  notExercised: classify({ code: 1, assertions: 0, output: "Error: boom before asserting", forced: true }),
  failed: classify({ code: 1, assertions: 2, output: "noise\\nAssertionError [ERR_ASSERTION]: totals differ\\n  at x" }),
  unavailable: classify({ code: 1, assertions: 1, output: "Error: fetch failed: connect ECONNREFUSED 127.0.0.1:9" }),
  timeout: classify({ code: null, assertions: 0, output: "" }),
  excluded: classify({ code: null, assertions: 0, output: "", excluded: "needs TEST_RUNWAY_EVIDENCE" }),
};
const leaks = scanEvidence(process.argv[2], ["fixture-private-value-123"]);
const parent = { PATH: "/bin", HOME: "/h", GITHUB_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "y", TEST_RUNWAY_EVIDENCE: "/r.json", TEST_RUNWAY_API_URL: "a",
  TEST_RUNWAY_BEARER: "b", CHROMIUM_EXECUTABLE_PATH: "/c" };
const env = { runway: childEnv(parent, "runway-workspace", { WEB_TEST_URL: "u" }), comparison: childEnv(parent, "comparison-outcome", {}) };
const exclusions = {
  unset: exclusion("runway-workspace", {}),
  noApi: exclusion("runway-workspace", { TEST_RUNWAY_EVIDENCE: "/r.json" }, () => true),
  receiptOnly: exclusion("runway-workspace", { TEST_RUNWAY_EVIDENCE: "/r.json", TEST_RUNWAY_API_URL: "a" }, (p) => p === "/r.json"),
  both: exclusion("runway-workspace", { TEST_RUNWAY_EVIDENCE: "/r.json", TEST_RUNWAY_API_URL: "a" }, () => true),
  other: exclusion("comparison-outcome", {}),
};
const rows = [["a", "one"], ["b", "two"], ["c", "one"], ["d", null]].map(([script, batch]) => ({ script: `${script}-browser-check.mjs`, batch }));
const refused = (names) => { try { batchRows(names, rows); return null; } catch (error) { return error.message; } };
const batches = { one: [...batchRows(["one"], rows).keys()], both: [...batchRows(["two", "one"], rows).keys()], unknown: refused(["one", "three"]) };
console.log(JSON.stringify({ cases, batches, leaks, env, exclusions, journeys: JOURNEYS, first: firstFailure("a\\nlocator.click: Timeout 5000ms exceeded"),
  collected: firstFailure('table\\n{\\n  "combinations": 78,\\n  "failures": [\\n    "100%% /a skip-link: first stop is \\\\"X\\\\"",\\n    "400%% /b order: y"\\n  ]\\n}'),
  faults: firstFailure('{\\n "result": "failed",\\n "faults": [\\n  { "name": "keeps the model", "actual": "USD 5,098,000.00", "expected": 0 }\\n ]\\n}\\nAssertionError [ERR_ASSERTION]: 1 faults\\n'),
  placed: firstFailure("AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\\n+ 'USD 5,098,000.00'\\n- ''\\n    at counted (file:///w/ci/browser/count-assertions.mjs:49:7)\\n    at file:///w/scripts/zoom-focus-browser-check.mjs:128:12 {\\n  code: 'X'\\n}"),
  punctuation: firstFailure('walked 3 pages\\n{\\n  "failures": []\\n}'), onlyPunctuation: firstFailure("{\\n}\\n"), nothing: firstFailure(""),
  event: firstFailure("a\\nbrowserContext.waitForEvent: Timeout 30000ms exceeded\\nNode.js v24.0.0") }));
"""


class JourneyRunnerTests(unittest.TestCase):
    def test_a_check_gets_tsx_when_a_script_it_imports_loads_typescript(self):
        files = {"/s/plain.mjs": 'import { x } from "./helper.mjs";', "/s/helper.mjs": 'import { y } from "./plain.mjs";',
                 "/s/direct.mjs": 'import { z } from "@gefi/schemas";', "/s/page.mjs": 'import { p } from "./people.mjs";',
                 "/s/people.mjs": 'import { f } from "./fixture.mjs";', "/s/fixture.mjs": 'const app = await load("apps/api/src/index.ts");'}
        script = (f"import {{ importsTypeScript }} from {json.dumps((BROWSER / 'run-journeys.mjs').as_uri())};"
                  f"const files = {json.dumps(files)};"
                  "console.log(JSON.stringify(Object.keys(files).filter((path) => importsTypeScript(path, (file) => files[file]))));")
        done = subprocess.run([NODE, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(json.loads(done.stdout), ["/s/direct.mjs", "/s/page.mjs", "/s/people.mjs", "/s/fixture.mjs"])

    def test_verdicts_and_evidence_scan(self):
        with tempfile.TemporaryDirectory() as tmp:
            evidence = Path(tmp) / "evidence"
            (evidence / "a").mkdir(parents=True)
            (evidence / "a" / "log.txt").write_text("clean log\n")
            (evidence / "a" / "trace.txt").write_text("Authorization: Bearer gho_abcdefghijklmnop\n")
            (evidence / "b.json").write_text('{"note": "fixture-private-value-123"}')
            (evidence / "c.txt").write_text("nothing private here")
            (evidence / "trace.zip").write_bytes(b"PK\x03\x04 compressed, cannot be read as text")
            with open(evidence / "huge.log", "wb") as big:  # sparse: 50 MiB + 1 byte without writing it
                big.truncate(50 * 1024 * 1024 + 1)
            probe = Path(tmp) / "probe.mjs"
            probe.write_text(RUNNER_PROBE % json.dumps((BROWSER / "run-journeys.mjs").as_uri()))
            done = subprocess.run([NODE, str(probe), str(evidence)], capture_output=True, text=True, timeout=60)
            self.assertEqual(done.returncode, 0, done.stderr)
            result = json.loads(done.stdout)
        cases = result["cases"]
        self.assertEqual(result["batches"], {"one": ["a", "c"], "both": ["b", "a", "c"], "unknown": "no browser check is in batch three"})
        self.assertEqual(cases["passed"], {"state": "passed", "detail": "3 assertions"})
        self.assertEqual(cases["zero"], {"state": "failed", "detail": "exited 0 having passed no assertion"})
        self.assertEqual(cases["caught"], {"state": "failed", "detail": "exited 0 but 1 assertion(s) failed and were caught"})
        self.assertEqual(cases["forced"], {"state": "failed", "detail": "deliberate-failure control: assertion #1 (assert.match) forced to fail"})
        self.assertEqual(cases["notExercised"]["state"], "control-not-exercised")
        self.assertEqual(cases["failed"], {"state": "failed", "detail": "AssertionError [ERR_ASSERTION]: totals differ"})
        self.assertTrue(cases["unavailable"]["detail"].startswith("service unavailable: "), cases["unavailable"])
        self.assertEqual(cases["timeout"], {"state": "failed", "detail": "timed out"})
        self.assertEqual(cases["excluded"]["state"], "excluded")
        kinds = {leak["file"]: leak["kind"] for leak in result["leaks"]}
        self.assertEqual(sorted(kinds), ["a/trace.txt", "b.json", "huge.log", "trace.zip"])
        self.assertTrue(kinds["a/trace.txt"].startswith("token shape"), kinds)
        self.assertEqual(kinds["b.json"], "private env value")
        self.assertEqual(kinds["huge.log"], "unscanned: larger than 50 MiB")
        self.assertEqual(kinds["trace.zip"], "unscanned: compressed archive")
        self.assertEqual(result["env"]["runway"], {"PATH": "/bin", "HOME": "/h", "CHROMIUM_EXECUTABLE_PATH": "/c", "CHROMIUM_BIN": "/c",
                                                   "TEST_RUNWAY_EVIDENCE": "/r.json", "TEST_RUNWAY_API_URL": "a",
                                                   "TEST_RUNWAY_BEARER": "b", "WEB_TEST_URL": "u"})
        self.assertEqual(result["env"]["comparison"], {"PATH": "/bin", "HOME": "/h", "CHROMIUM_EXECUTABLE_PATH": "/c", "CHROMIUM_BIN": "/c"})
        exclusions = result["exclusions"]
        self.assertIn("needs TEST_RUNWAY_EVIDENCE", exclusions["unset"])
        self.assertEqual(exclusions["receiptOnly"], "fixture file(s) missing: 1 of 2 named by TEST_RUNWAY_EVIDENCE, TEST_RUNWAY_API_URL")
        self.assertIn("needs TEST_RUNWAY_API_URL", exclusions["noApi"])
        self.assertIsNone(exclusions["both"])
        self.assertIsNone(exclusions["other"])
        self.assertTrue(all("gho_" not in json.dumps(leak) and "fixture-private" not in json.dumps(leak) for leak in result["leaks"]))
        self.assertEqual(result["journeys"], ["runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure"])
        self.assertEqual(result["first"], "locator.click: Timeout 5000ms exceeded")
        self.assertEqual(result["collected"], '2 failures, first: 100% /a skip-link: first stop is "X"')
        # Compared values can be page content, so they stay in the log.
        self.assertEqual(result["faults"], "1 failure, first: keeps the model")
        self.assertEqual(result["placed"], "AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: at zoom-focus-browser-check.mjs:128")
        self.assertEqual([result[k] for k in ("punctuation", "onlyPunctuation", "nothing")], ['"failures": []', "failed without a message", "no output"])
        self.assertEqual(result["event"], "browserContext.waitForEvent: Timeout 30000ms exceeded")

    def test_forcing_an_excluded_journey_is_refused_before_anything_runs(self):
        env = {"PATH": "/usr/bin:/bin"}
        done = subprocess.run([NODE, str(BROWSER / "run-journeys.mjs"), "--evidence", tempfile.gettempdir() + "/never-used",
                               "--journeys", "runway-workspace,comparison-outcome", "--force-failure", "runway-workspace"],
                              capture_output=True, text=True, env=env, timeout=60)
        self.assertEqual(done.returncode, 2, done.stderr)
        self.assertIn("--force-failure runway-workspace: that journey would be excluded", done.stderr)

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

    def test_only_the_informational_workflows_run_the_harness_and_they_hold_no_credential(self):
        # #1230 owner decisions 2 and 3 as wired: pull requests that reach the web app, and the runner's own Chromium.
        callers = [p.name for p in (ROOT / ".github" / "workflows").glob("*.y*ml")
                   if "ci/browser/" in "".join(line for line in p.read_text().splitlines(True) if " run:" in line or "node " in line)]
        self.assertEqual(sorted(callers), ["browser-ci.yml", "browser-nightly.yml"])
        for name in callers:
            text = (ROOT / ".github" / "workflows" / name).read_text()
            with self.subTest(name):
                self.assertEqual(re.findall(r"^\s+(\S+: (?:read|write|none))$", text, re.M), ["contents: read"])
                for word in ("secrets.", "GITHUB_TOKEN", "github.token", "pull_request_target", "playwright install", "continue-on-error"):
                    self.assertNotIn(word, text)
                self.assertIn("persist-credentials: false", text)

    def test_the_nightly_workflow_prepares_what_its_checks_need(self):
        """The first hosted run lacked both, so three checks could not start (#1230)."""
        text = (ROOT / ".github" / "workflows" / "browser-nightly.yml").read_text()
        needs = {"pdftotext": "poppler-utils", '".pages"': "build:pages"}
        for word, step in needs.items():
            users = [path.name for path in (ROOT / "platform" / "apps" / "web" / "scripts").glob("*-browser-check.mjs") if word in path.read_text()]
            self.assertTrue(users, word)
            self.assertRegex(text, r"(?m)^\s+(?:run: .*|pnpm .*)" + step)

    def test_the_nightly_workflow_runs_every_batch_exactly_once(self):
        text = (ROOT / ".github" / "workflows" / "browser-nightly.yml").read_text()
        wired = [batch for group in re.findall(r'batches: "([^"]+)"', text) for batch in group.split(",")]
        rows = json.loads((BROWSER / "inventory.json").read_text())["scripts"]
        self.assertEqual(sorted(wired), sorted({row["batch"] for row in rows if row["batch"]} - {"pr-journeys"}))
        self.assertNotIn("pull_request", text)

    def test_the_workflow_runs_for_exactly_the_paths_the_selection_names(self):
        text = (ROOT / ".github" / "workflows" / "browser-ci.yml").read_text()
        paths = text.split("    paths:\n", 1)[1].split("\npermissions:", 1)[0]
        self.assertEqual(tuple(re.findall(r'^      - "(.+)"$', paths, re.M)), selection.PR_PATHS)


if __name__ == "__main__":
    unittest.main()
