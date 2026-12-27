"""#967: the downloaded financial conformance evidence must come from this commit, run and attempt."""
import io
import json
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
import tempfile
import unittest

import financial_provenance as provenance

SHA = "a" * 40


def run(*args):
    with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()) as err:
        return provenance.main(list(args)), err.getvalue()


class FinancialProvenanceTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = str(Path(self.directory.name) / "provenance.json")

    def test_written_identity_checks_against_the_same_attempt(self):
        self.assertEqual(run("write", self.path, SHA, "48531089979", "1")[0], 0)
        self.assertEqual(json.loads(Path(self.path).read_text()),
                         {"source_sha": SHA, "run_id": "48531089979", "run_attempt": "1"})
        self.assertEqual(run("check", self.path, SHA, "48531089979", "1")[0], 0)

    def test_a_previous_attempt_another_run_or_commit_is_refused(self):
        run("write", self.path, SHA, "48531089979", "1")
        for args, field in (((SHA, "48531089979", "2"), "run_attempt"), ((SHA, "48531089980", "1"), "run_id"),
                            (("b" * 40, "48531089979", "1"), "source_sha")):
            with self.subTest(field=field):
                code, err = run("check", self.path, *args)
                self.assertEqual(code, 1)
                self.assertIn(field, err)

    def test_missing_malformed_or_extended_provenance_is_refused(self):
        self.assertEqual(run("check", self.path, SHA, "1", "1")[0], 1)
        for body in ("not json", "[]", json.dumps({"source_sha": SHA, "run_id": "1"}),
                     json.dumps({"source_sha": SHA, "run_id": "1", "run_attempt": "1", "extra": True})):
            with self.subTest(body=body):
                Path(self.path).write_text(body)
                self.assertEqual(run("check", self.path, SHA, "1", "1")[0], 1)

    def test_the_producing_job_is_recorded_and_must_match_when_given(self):
        # #1223 part A: provenance names the job that wrote the set; check refuses another job or a missing one.
        self.assertEqual(run("write", self.path, SHA, "48531089979", "1", "financial")[0], 0)
        self.assertEqual(json.loads(Path(self.path).read_text())["job"], "financial")
        self.assertEqual(run("check", self.path, SHA, "48531089979", "1", "financial")[0], 0)
        code, err = run("check", self.path, SHA, "48531089979", "1", "typescript")
        self.assertEqual(code, 1)
        self.assertIn("job", err)
        self.assertEqual(run("check", self.path, SHA, "48531089979", "1")[0], 1)
        self.assertEqual(run("write", self.path, SHA, "1", "1", "no spaces allowed")[0], 2)

    def test_the_numeric_job_id_is_recorded_and_must_match_when_the_runner_gives_it(self):
        # #1223 part A: the job key is the same in every run; the id leads to the one job that wrote the set.
        given = (self.path, SHA, "48531089979", "1", "financial")
        self.assertEqual(run("write", *given, "160261940469")[0], 0)
        self.assertEqual(json.loads(Path(self.path).read_text())["job_id"], "160261940469")
        self.assertEqual(run("check", *given, "160261940469")[0], 0)
        for other in (("160261940470",), ("",), ()):
            with self.subTest(other=other):
                code, err = run("check", *given, *other)
                self.assertEqual(code, 1)
                self.assertIn("job_id", err)
        self.assertEqual(run("write", *given, "financial")[0], 2)
        self.assertEqual(run("write", *given, "")[0], 0)
        self.assertNotIn("job_id", json.loads(Path(self.path).read_text()))

    def test_unusable_identity_or_command_is_exit_2(self):
        for args in (("write", self.path, "abc", "1", "1"), ("write", self.path, SHA, "0", "1"),
                     ("write", self.path, SHA, "1", ""), ("check", self.path, SHA, "x", "1"),
                     ("read", self.path, SHA, "1", "1"), ("check", self.path)):
            with self.subTest(args=args):
                self.assertEqual(run(*args)[0], 2)
        self.assertFalse(Path(self.path).exists())


if __name__ == "__main__":
    unittest.main()
