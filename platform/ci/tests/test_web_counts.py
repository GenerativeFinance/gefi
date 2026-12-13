"""Check actual Node process-isolated summaries without installing the application."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import run


class WebCountsTests(unittest.TestCase):
    def test_independent_files_must_each_register_a_passing_case(self):
        good = "import {test} from 'node:test'; test('a.test.mjs',()=>{});"
        nested = "import {describe,test} from 'node:test'; describe('group',()=>{test('nested',()=>{});});"
        suite = "import {describe} from 'node:test'; describe('group',()=>{});"
        skipped = "import {test} from 'node:test'; test.skip('skip',()=>{});"
        failed = "import {test} from 'node:test'; test('fail',()=>{throw Error('control')});"
        with tempfile.TemporaryDirectory() as directory:
            web = Path(directory)
            (web / "package.json").write_text(json.dumps({"scripts": {"test": "node --test *.test.mjs"}}))
            for first, second, expected in (
                (good, good, "passed"), (good, nested, "passed"),
                ("", "", "failed"), ("", good, "failed"), (good, "", "failed"),
                (good + "test('extra',()=>{});", "", "failed"),
                (good, suite, "failed"), (good, skipped, "failed"), (good, failed, "failed"),
            ):
                with self.subTest(first=first, second=second):
                    (web / "a.test.mjs").write_text(first)
                    (web / "b.test.mjs").write_text(second)
                    with contextlib.redirect_stdout(io.StringIO()):
                        result = run.web_check(web)
                    self.assertEqual(result["status"], expected, result)
                    if expected == "passed":
                        self.assertEqual(result["passed_by_file"], {"a.test.mjs": 1, "b.test.mjs": 1})
                    if second == failed:
                        self.assertEqual(result["failure"]["test_id"], "fail")

    def test_file_evidence_is_complete_and_matches_tap(self):
        def row(file, n=1):
            return json.dumps({"file": file, "success": True, "counts": {
                "tests": n, "passed": n, "failed": 0, "cancelled": 0, "skipped": 0, "todo": 0}})
        a, b, total = row("a"), row("b"), row(None, 2)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "summary.jsonl"

            def read(*lines):
                path.write_text("\n".join(lines))
                return run.web_report(path, ["a", "b"], run.counts(2, 2))

            self.assertEqual(read(b, a, total), ({"a": 1, "b": 1}, None))
            for records in ((a, total), (a, a, total), (a, row("c"), total), (a, b),
                            (total, a, b), (a, b, total, total), (a, "{"), (a, b, row(None, 3)),
                            (a, row("b", True), total), (a, row("b", 2), total)):
                with self.subTest(records=records):
                    self.assertTrue(read(*records)[1])
