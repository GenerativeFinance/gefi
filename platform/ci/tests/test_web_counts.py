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

    def test_node_features_are_counted_and_each_refusal_names_its_file(self):
        """Actual Node output (the same decisions on 22.23.5 and the pinned 24.22.3), not hand-written summaries."""
        head = "import {describe,it,test} from 'node:test'; "
        good = head + "test('good',()=>{});"
        script = "node --test *.test.mjs"
        accepted = {
            "subtests": (head + "test('parent',async t=>{await t.test('child',()=>{}); await t.test('child',()=>{});});", 3),
            "concurrency": (head + "describe('g',{concurrency:true},()=>{it('x',async()=>{}); it('y',async()=>{});}); test('z',async()=>{});", 3),
            "repeated titles": (good + "test('good',()=>{});", 2),
            "titles named like both files": (head + "test('a.test.mjs',()=>{}); test('b.test.mjs',()=>{});", 2),
            "registration after an await": (head + "await new Promise(r=>setTimeout(r,20)); test('late',()=>{});", 1),
            "empty suite beside a test": (head + "describe('none',()=>{}); it('x',()=>{});", 1),
        }
        refused = {
            "only a skipped test": (script, good, head + "test.skip('off',()=>{});", "counts_invalid", run.counts(2, 1, skipped=1)),
            "skip option": (script, good, head + "test('off',{skip:'no database'},()=>{}); test('on',()=>{});", "counts_invalid", run.counts(3, 2, skipped=1)),
            "todo": (script, good, head + "test('on',()=>{}); test.todo('later');", "counts_invalid", run.counts(3, 2, skipped=1)),
            "first file empty": (script, "", good, "web_missing_file_summary:a.test.mjs", run.counts(0, 0)),
            "exit before the tests run": (script, good, good + "process.exit(0);", "web_missing_file_summary:b.test.mjs", run.counts(0, 0)),
            "suite without a test": (script, good, head + "describe('none',()=>{});", "web_summary_not_clean:b.test.mjs", run.counts(0, 0)),
            "file listed twice": ("node --test a.test.mjs *.test.mjs", good, good, "web_duplicate_input", run.counts(0, 0)),
        }
        with tempfile.TemporaryDirectory() as directory:
            web = Path(directory)

            def check(script, first, second):
                (web / "package.json").write_text(json.dumps({"scripts": {"test": script}}))
                (web / "a.test.mjs").write_text(first)
                (web / "b.test.mjs").write_text(second)
                with contextlib.redirect_stdout(io.StringIO()):
                    return run.web_check(web)

            for label, (second, passed) in accepted.items():
                with self.subTest(label=label):
                    result = check(script, good, second)
                    self.assertEqual((result["status"], result["passed_by_file"]), ("passed", {"a.test.mjs": 1, "b.test.mjs": passed}), result)
                    self.assertEqual(result["counts"], run.counts(1 + passed, 1 + passed))
            for label, (command, first, second, reason, value) in refused.items():
                with self.subTest(label=label):
                    result = check(command, first, second)
                    self.assertEqual((result["status"], result["exit_code"], result["reason"], result["counts"], result["passed_by_file"]),
                                     ("failed", 0, reason, value, {}), result)
            # Only the three inputs remain: the structured summary is written outside the package and discarded.
            self.assertEqual({path.name for path in web.iterdir()}, {"package.json", "a.test.mjs", "b.test.mjs"})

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

    def test_each_file_evidence_rule_is_needed_on_its_own(self):
        """Sequences that only one rule refuses, so removing any single rule lets a wrong summary through."""
        def row(file, n=1, success=True, **other):
            values = {"tests": n, "passed": n, "failed": 0, "cancelled": 0, "skipped": 0, "todo": 0, **other}
            return json.dumps({"file": file, "success": success, "counts": values})
        a, b = row("a"), row("b")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "summary.jsonl"
            for label, records, tap, reason in (
                ("unsuccessful file with clean counts", (a, row("b", success=False), row(None, 2)), 2, "web_summary_not_clean:b"),
                ("unsuccessful total with clean counts", (a, b, row(None, 2, success=False)), 2, "web_summary_not_clean:total"),
                ("failure cancelled out by a negative count", (a, row("b", failed=1, cancelled=-1), row(None, 2)), 2, "web_summary_invalid"),
                ("file repeated after every file reported", (a, b, a, row(None, 2)), 2, "web_unexpected_or_repeated_file"),
                ("file outside the command with a matching total", (a, b, row("c"), row(None, 3)), 3, "web_unexpected_or_repeated_file"),
                ("structured total differs from TAP alone", (a, row("b", 2), row(None, 3)), 2, "web_summary_total_mismatch"),
                ("unreadable line after a complete summary", (a, b, row(None, 2), "{"), 2, "web_summary_unreadable"),
                ("non-object line after a complete summary", (a, b, row(None, 2), "[]"), 2, "web_summary_unreadable"),
            ):
                with self.subTest(label=label):
                    path.write_text("\n".join(records))
                    self.assertEqual(run.web_report(path, ["a", "b"], run.counts(tap, tap)), ({}, reason))
            self.assertEqual(run.web_report(path.with_name("absent.jsonl"), ["a", "b"], run.counts(2, 2)), ({}, "web_summary_unreadable"))
