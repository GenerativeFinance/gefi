"""#1610: stable assertion identities and test mapping (platform/ci/intelligence/assertions.py)."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import suite_inventory
from intelligence import assertions, manifest

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence" / "fixtures" / "assertions"
EXPECTED = json.loads((FIXTURES / "expected.json").read_text())
ATTRIBUTION = {"repository": "GenerativeFinance/gefi", "sha": "1" * 40, "run_id": "49000000001", "run_attempt": 1,
               "job": "typescript", "job_id": None}
FORMAT = {".json": "vitest-json", ".tap": "node-tap", ".txt": "unittest-verbose"}


def extract(name, file=None, raw=None):
    form = FORMAT[Path(name).suffix]
    if form == "node-tap" and file is None:
        file = EXPECTED["samples"].get(name, {}).get("tap_file", "sample.case.mjs")
    data = raw if raw is not None else (FIXTURES / name).read_bytes()
    return assertions.extract(data, form, EXPECTED["lane"], EXPECTED["group"], ATTRIBUTION, EXPECTED["root"],
                              EXPECTED["absolute_root"], file)


def expected_records(sample):
    fields = ("id", "file", "path", "ordinal", "outcome", "declared")
    return sorted(({k: a[k] for k in fields} for a in EXPECTED["samples"][sample]["assertions"]), key=lambda r: r["id"])


def finding_keys(document):
    return sorted(f"{f['code']}:{f['file']}:{'/'.join(f['path'])}" for f in document["findings"])


class FixtureMapping(unittest.TestCase):
    """Integration: captured reporter output against hand-written tuples and Node-computed ids."""

    def check(self, source, sample):
        document = extract(source)
        self.assertEqual(document["assertions"], expected_records(sample))
        self.assertEqual(finding_keys(document), EXPECTED["samples"][sample]["findings"])
        self.assertEqual(assertions.compare(document)["verdict"], EXPECTED["samples"][sample]["verdict"])
        return document

    def test_vitest_json(self):
        self.check("vitest.json", "sample.case.mjs")

    def test_node_tap_gives_the_same_ids_as_vitest(self):
        tap, vitest = self.check("node.tap", "sample.case.mjs"), extract("vitest.json")
        self.assertEqual([r["id"] for r in tap["assertions"]], [r["id"] for r in vitest["assertions"]])

    def test_unittest_verbose(self):
        self.check("unittest.txt", "sample_case.py")

    def test_load_failure_is_one_failed_case_and_the_rest_are_missing(self):
        document = self.check("node-load-failure.tap", "node-load-failure.tap")
        expected_ids = [a["id"] for a in EXPECTED["samples"]["sample.case.mjs"]["assertions"]]
        result = assertions.compare(document, expected_ids)
        self.assertEqual(result["verdict"], "failed")
        self.assertEqual(result["missing"], sorted(expected_ids))
        self.assertEqual(result["unexpected"], result["failed"])

    def test_failure_outside_a_case_is_never_dropped(self):
        self.check("vitest-file-failure.json", "vitest-file-failure.json")
        self.check("node-hook-failure.tap", "node-hook-failure.tap")

    def test_refused_inputs(self):
        for name, code in EXPECTED["refused"].items():
            with self.subTest(name), self.assertRaisesRegex(assertions.AssertionInputError, "^" + code):
                extract(name)

    def test_declared_ids_map_to_the_test_inventory(self):
        """Mapping (#1224): every declared test suite_inventory reads is matched by an executed case, and back."""
        # Known divergence, handed to #1224: suite_inventory reads a JS string literal without decoding its escapes, so
        # the declared title keeps `\\t` where the runner reports a tab. Pinned here so a fix shows up as this test failing.
        static_reading = {"spaced title with tab": "spaced title with\\ttab"}
        cases = {"sample.case.mjs": suite_inventory.node_ids, "sample_case.py": suite_inventory.python_ids}
        for sample, reader in cases.items():
            with self.subTest(sample):
                declared = reader((FIXTURES / sample).read_text())
                executed = [static_reading.get(a["declared"], a["declared"]) for a in EXPECTED["samples"][sample]["assertions"]]
                self.assertEqual(declared, sorted(executed))

    def test_source_and_attribution_are_bound(self):
        document = extract("vitest.json")
        raw = (FIXTURES / "vitest.json").read_bytes()
        self.assertEqual(document["source"], {"format": "vitest-json", "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
        self.assertEqual(document["attribution"], ATTRIBUTION)
        self.assertEqual(document["schema"], "gefi-ci-assertions/v1")


class Stability(unittest.TestCase):
    def test_timings_and_file_order_do_not_change_ids(self):
        report = json.loads((FIXTURES / "vitest.json").read_text())
        for result in report["testResults"]:
            result["startTime"], result["endTime"] = 1, 2
            for item in result["assertionResults"]:
                item["duration"] = 123456
        report["testResults"].reverse()
        self.assertEqual(extract("vitest.json", raw=json.dumps(report).encode())["assertions"], extract("vitest.json")["assertions"])

    def test_renaming_a_describe_changes_only_the_ids_under_it(self):
        text = (FIXTURES / "node.tap").read_text().replace("# Subtest: repeats", "# Subtest: repeated").replace("ok 2 - repeats", "ok 2 - repeated")
        before = {tuple(r["path"]): r["id"] for r in extract("node.tap")["assertions"]}
        after = {tuple(r["path"]): r["id"] for r in extract("node.tap", raw=text.encode())["assertions"]}
        changed = {path for path in before if path not in after or after[path] != before[path]}
        self.assertEqual(changed, {("repeats", "same title")})

    def test_unicode_forms_and_whitespace_give_one_id(self):
        composed = assertions.identity("python", "g", "a/test_x.py", ["Caf\u00e9", "test  x"])
        decomposed = assertions.identity("python", "g", "a/test_x.py", ["Cafe\u0301", " test x\t"])
        self.assertEqual(composed, decomposed)
        self.assertRegex(composed, r"^ga1:[0-9a-f]{32}$")

    def test_each_component_is_part_of_the_identity(self):
        base = ("typescript", "typescript-calc", "packages/calc/src/a.test.ts", ["s", "t"], 1)
        variants = [("python", *base[1:]), (base[0], "other", *base[2:]), (*base[:2], "packages/calc/src/b.test.ts", *base[3:]),
                    (*base[:3], ["s", "u"], 1), (*base[:3], ["t"], 1), (*base[:4], 2)]
        ids = {assertions.identity(*variant) for variant in variants} | {assertions.identity(*base)}
        self.assertEqual(len(ids), len(variants) + 1)


class Compare(unittest.TestCase):
    def document(self, outcomes):
        return {"assertions": [{"id": f"ga1:{index:032x}", "outcome": outcome} for index, outcome in enumerate(outcomes)]}

    def test_verdicts(self):
        cases = {("passed", "passed"): "passed", ("passed", "failed"): "failed", ("passed", "skipped"): "incomplete",
                 ("todo",): "incomplete", (): "evidence_missing"}
        for outcomes, verdict in cases.items():
            with self.subTest(outcomes):
                self.assertEqual(assertions.compare(self.document(outcomes))["verdict"], verdict)

    def test_missing_is_reported_apart_from_failed(self):
        document = self.document(["passed"])
        missing_id = f"ga1:{9:032x}"
        result = assertions.compare(document, [f"ga1:{0:032x}", missing_id])
        self.assertEqual((result["verdict"], result["missing"], result["failed"], result["passed"]),
                         ("evidence_missing", [missing_id], [], [f"ga1:{0:032x}"]))

    def test_failed_outranks_missing_and_unexpected_failures_count(self):
        document = self.document(["passed", "failed"])
        result = assertions.compare(document, [f"ga1:{0:032x}", f"ga1:{7:032x}"])
        self.assertEqual((result["verdict"], result["failed"], result["unexpected"]),
                         ("failed", [f"ga1:{1:032x}"], [f"ga1:{1:032x}"]))

    def test_malformed_expected_ids_are_refused(self):
        for value in ("ga1:XYZ", "ga2:" + "0" * 32, 5):
            with self.subTest(value), self.assertRaises(assertions.AssertionInputError):
                assertions.compare(self.document(["passed"]), [value])

    def test_conflicting_outcomes_never_overwrite_the_same_assertion(self):
        failure, success = self.document(["failed", "passed"])["assertions"]
        success["id"] = failure["id"]
        for records in ([failure, success], [success, failure]):
            with self.assertRaisesRegex(assertions.AssertionInputError, "^observed_id_conflict$"):
                assertions.compare({"assertions": records})


class Adversarial(unittest.TestCase):
    def test_tap_without_a_file_cannot_be_attributed(self):
        with self.assertRaisesRegex(assertions.AssertionInputError, "^tap_file_unattributed"):
            assertions.extract((FIXTURES / "node.tap").read_bytes(), "node-tap", "fixture", "g", ATTRIBUTION, EXPECTED["root"], "/ROOT")

    def test_tap_location_must_agree_with_the_named_file(self):
        with self.assertRaisesRegex(assertions.AssertionInputError, "^tap_location_mismatch"):
            extract("node-load-failure.tap", file="other.case.mjs")

    def test_tap_point_without_subtest_is_malformed(self):
        with self.assertRaisesRegex(assertions.AssertionInputError, "^tap_malformed:unannounced_point"):
            extract("node.tap", raw=b"TAP version 13\nok 1 - ghost\n1..1\n")
        with self.assertRaisesRegex(assertions.AssertionInputError, "^tap_malformed:no_header"):
            extract("node.tap", raw=b"ok 1 - x\n")

    def test_unsafe_titles_and_paths_are_refused(self):
        with self.assertRaisesRegex(assertions.AssertionInputError, "^title_invalid"):
            assertions.identity("python", "g", "a/test_x.py", ["bad\x00title"])
        with self.assertRaisesRegex(assertions.AssertionInputError, "^title_invalid"):
            assertions.identity("python", "g", "a/test_x.py", ["   "])
        for file in ("../a/test_x.py", "/abs/test_x.py", "a\\test_x.py", ""):
            with self.subTest(file), self.assertRaises(assertions.AssertionInputError):
                assertions.identity("python", "g", file, ["t"])
        report = json.loads((FIXTURES / "vitest.json").read_text())
        report["testResults"][0]["name"] = "/ROOT/../../etc/sample.case.mjs"
        with self.assertRaises(assertions.AssertionInputError):
            extract("vitest.json", raw=json.dumps(report).encode())

    def test_vitest_duplicate_keys_and_shape_errors_are_refused(self):
        for raw in (b'{"testResults": [], "testResults": []}', b'{"testResults": {}}', b'[]', b'{"testResults": [{"name": "x"}]}', b"\xff"):
            with self.subTest(raw=raw), self.assertRaises(assertions.AssertionInputError):
                extract("vitest.json", raw=raw)

    def test_unittest_truncated_or_unqualified(self):
        with self.assertRaisesRegex(assertions.AssertionInputError, "^unittest_truncated"):
            extract("unittest.txt", raw=b"test_a (sample_case.Ledger.test_a) ... \n")
        with self.assertRaisesRegex(assertions.AssertionInputError, "^unittest_unqualified"):
            extract("unittest.txt", raw=b"test_a (test_a) ... ok\n")

    def test_attribution_is_required_and_exact(self):
        with self.assertRaises(manifest.AttributionError):
            assertions.extract(b"", "vitest-json", "l", "g", {**ATTRIBUTION, "sha": "HEAD"}, "")
        with self.assertRaisesRegex(assertions.AssertionInputError, "^format_unknown"):
            assertions.extract(b"", "junit", "l", "g", ATTRIBUTION, "")


class CommandLine(unittest.TestCase):
    def run_main(self, argv):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            return assertions.main(argv), out.getvalue()

    def test_extract_then_compare(self):
        with tempfile.TemporaryDirectory() as directory:
            out, expected = Path(directory) / "a.json", Path(directory) / "e.json"
            code, _ = self.run_main(["extract", "--format", "vitest-json", "--input", str(FIXTURES / "vitest.json"),
                                     "--lane", "fixture", "--group", "intelligence-sample", "--root", EXPECTED["root"],
                                     "--absolute-root", "/ROOT", "--sha", "1" * 40, "--repository", "GenerativeFinance/gefi",
                                     "--run-id", "49000000001", "--run-attempt", "1", "--job", "typescript", "--out", str(out)])
            self.assertEqual(code, 0)
            self.assertEqual(self.run_main(["compare", "--observed", str(out)])[0], 1)
            passed = [a["id"] for a in EXPECTED["samples"]["sample.case.mjs"]["assertions"] if a["outcome"] == "passed"]
            expected.write_text(json.dumps(passed))
            document = json.loads(out.read_text())
            document["assertions"] = [a for a in document["assertions"] if a["id"] in passed]
            out.write_text(json.dumps(document))
            self.assertEqual(self.run_main(["compare", "--observed", str(out), "--expected", str(expected)])[0], 0)
            expected.write_text(json.dumps(passed + ["ga1:" + "f" * 32]))
            self.assertEqual(self.run_main(["compare", "--observed", str(out), "--expected", str(expected)])[0], 3)
            expected.write_text("{}")
            self.assertEqual(self.run_main(["compare", "--observed", str(out), "--expected", str(expected)])[0], 2)

    def test_extract_refusal_exit_code(self):
        code, output = self.run_main(["extract", "--format", "node-tap", "--input", str(FIXTURES / "node-truncated.tap"),
                                      "--lane", "fixture", "--group", "g", "--root", EXPECTED["root"], "--file", "sample.case.mjs",
                                      "--sha", "1" * 40, "--repository", "GenerativeFinance/gefi", "--run-id", "1",
                                      "--run-attempt", "1", "--job", "j"])
        self.assertEqual((code, json.loads(output)["error"]), (2, "tap_truncated"))


if __name__ == "__main__":
    unittest.main()
