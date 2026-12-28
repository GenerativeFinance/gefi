"""The multi-file node:test and cargo formats of the per-test records, and the inputs they refuse (#1610)."""
import json
from pathlib import Path
import subprocess
import unittest

from intelligence import assertions
from test_intelligence_assertions import ATTRIBUTION

REPORTER = Path(__file__).resolve().parents[1] / "web-cases.mjs"
BLOCK = """     Running {target} (target/debug/deps/x-0a1b)

running {n} test{s}
{cases}
{failures}test result: {word}. {ok} passed; {bad} failed; {ignored} ignored; 0 measured; 0 filtered out; finished in 0.01s

"""


def outcomes(raw, form, root="platform/x"):
    document = assertions.extract(raw, form, "typescript", "web-tests", ATTRIBUTION, root)
    return [(record["file"], tuple(record["path"]), record["ordinal"], record["outcome"])
            for record in sorted(document["assertions"], key=lambda r: (r["file"], r["path"], r["ordinal"]))]


def start(name, nesting=0, file="a.mjs"):
    return {"kind": "start", "file": file, "nesting": nesting, "name": name, "suite": False, "skip": False, "todo": False}


def done(name, nesting=0, kind="pass", file="a.mjs", **flags):
    return {**start(name, nesting, file), "kind": kind, **flags}


def case(name, nesting=0, **options):
    return [start(name, nesting), done(name, nesting, **options)]


def summary(file, tests):
    return {"kind": "summary", "file": file, "tests": tests}


def lines(*rows):
    return "".join(json.dumps(row) + "\n" for row in rows)


class NodeEvents(unittest.TestCase):
    def refused(self, *rows):
        with self.assertRaises(assertions.AssertionInputError) as caught:
            outcomes(lines(*rows), "node-events")
        return str(caught.exception)

    def test_a_case_belongs_to_the_file_whose_summary_closes_it(self):
        raw = lines(*case("same", file="helper.mjs"), *case("same"), summary("a.mjs", 2), *case("same"), summary("b.mjs", 1), summary(None, 3))
        self.assertEqual(outcomes(raw, "node-events"), [("platform/x/a.mjs", ("same",), 1, "passed"), ("platform/x/a.mjs", ("same",), 2, "passed"),
                                                        ("platform/x/b.mjs", ("same",), 1, "passed")])

    def test_a_suite_is_not_a_case_but_a_parent_test_is(self):
        raw = lines(start("g"), *case("in", 1), done("g", suite=True), start("p"), *case("in", 1), done("p"), summary("a.mjs", 3), summary(None, 3))
        self.assertEqual([path for _, path, _, _ in outcomes(raw, "node-events")], [("g", "in"), ("p",), ("p", "in")])

    def test_outcomes(self):
        raw = lines(*case("s", skip=True), *case("t", todo=True), *case("t2", kind="fail", todo=True), *case("f", kind="fail"), summary("a.mjs", 4), summary(None, 4))
        self.assertEqual([(path[0], outcome) for _, path, _, outcome in outcomes(raw, "node-events")],
                         [("f", "failed"), ("s", "skipped"), ("t", "todo"), ("t2", "todo")])

    def test_a_file_that_crashed_is_failed_under_its_own_name(self):
        raw = lines(*case("one"), *case("a.mjs", kind="fail"), *case("two"), summary("b.mjs", 1), summary(None, 3))
        self.assertEqual(outcomes(raw, "node-events"), [("platform/x/a.mjs", ("a.mjs",), 1, "failed"), ("platform/x/a.mjs", ("one",), 1, "passed"),
                                                        ("platform/x/b.mjs", ("two",), 1, "passed")])

    def test_a_failed_suite_without_a_failed_case_is_not_lost(self):
        raw = lines(start("g"), *case("in", 1), done("g", kind="fail", suite=True), summary("a.mjs", 1), summary(None, 1))
        self.assertIn(("platform/x/a.mjs", ("g",), 1, "failed"), outcomes(raw, "node-events"))

    def test_streams_that_cannot_be_attributed_are_refused(self):
        one = case("one")
        for rows, reason in (
            ((*one, summary("a.mjs", 1)), "events_truncated:no_total"),
            ((), "events_truncated:no_total"),
            ((*one, summary(None, 1)), "events_unattributed"),
            ((*one, summary("a.mjs", 2), summary(None, 2)), "events_count_mismatch:a.mjs"),
            ((*one, summary("a.mjs", 1), summary(None, 2)), "events_count_mismatch:total"),
            ((*one, summary("a.mjs", 1), *one, summary("a.mjs", 1), summary(None, 2)), "events_repeated_file:a.mjs"),
            ((*one, summary("a.mjs", 1), summary(None, 1), *one), "events_malformed:after_total"),
            ((start("one"), summary("a.mjs", 0), summary(None, 0)), "events_truncated:open_test"),
            ((done("one"), summary("a.mjs", 1), summary(None, 1)), "events_malformed:unannounced_result"),
            ((start("one"), done("two"), summary("a.mjs", 1), summary(None, 1)), "events_malformed:unannounced_result"),
            ((start("deep", 1), done("deep", 1), summary("a.mjs", 1), summary(None, 1)), "events_malformed:nesting"),
            ((*one, summary("../a.mjs", 1), summary(None, 1)), "file_invalid:platform/x/../a.mjs"),
            ((*one, summary("/etc/a.mjs", 1), summary(None, 1)), "file_outside_root:/etc/a.mjs"),
            (({**summary("a.mjs", 0), "extra": 1},), "events_malformed"),
            ((summary("a.mjs", True),), "events_malformed"), ((summary("a.mjs", -1),), "events_malformed"),
            (({**start("one"), "nesting": -1},), "events_malformed"), (({**start("one"), "skip": "yes"},), "events_malformed"),
            (({**start("one"), "name": None},), "events_malformed"), (([],), "events_malformed"), (({"kind": []},), "events_malformed"),
        ):
            with self.subTest(reason=reason, rows=len(rows)):
                self.assertEqual(self.refused(*rows), reason)
        with self.assertRaisesRegex(assertions.AssertionInputError, "events_malformed"):
            outcomes('{"kind":"summary","kind":"start"}\n', "node-events")

    def test_an_event_that_cannot_be_written_never_stops_the_run(self):
        script = f"""import report from {json.dumps(REPORTER.as_uri())};
        async function* events() {{ yield {{type:'test:start',data:{{name:1n,nesting:0}}}}; yield {{type:'test:pass'}}; yield {{type:'test:summary',data:{{}}}};
          yield {{type:'test:stdout',data:{{message:'x'}}}}; yield {{type:'test:summary',data:{{counts:{{tests:0}}}}}}; }}
        for await (const line of report(events())) process.stdout.write(line);"""
        ran = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, timeout=60)
        self.assertEqual((ran.returncode, ran.stdout), (0, '{"kind":"summary","file":null,"tests":0}\n'), ran.stderr)


def cargo(target, cases, failures="", **changes):
    words = [line.rsplit(" ... ", 1)[1].split(",")[0] for line in cases]
    values = {"n": len(cases), "ok": words.count("ok"), "bad": words.count("FAILED"), "ignored": words.count("ignored"),
              "word": "FAILED" if "FAILED" in words else "ok", **changes}
    return BLOCK.format(target=target, cases="\n".join(cases), failures=failures, s="" if values["n"] == 1 else "s", **values)


class Cargo(unittest.TestCase):
    LIB = "unittests src/lib.rs"

    def refused(self, raw):
        with self.assertRaises(assertions.AssertionInputError) as caught:
            outcomes(raw, "cargo-test")
        return str(caught.exception)

    def test_cases_belong_to_their_target(self):
        raw = "   Compiling x v0.1.0\n" + cargo(self.LIB, ["test m::tests::a ... ok", "test m::tests::b - should panic ... ok",
              "test m::tests::c ... ignored, needs a device", "test m::tests::a has been running for over 60 seconds ... ok"][:3]) + cargo("tests/a.rs", ["test a ... ok"])
        self.assertEqual(outcomes(raw, "cargo-test"), [
            ("platform/x/src/lib.rs", ("m", "tests", "a"), 1, "passed"), ("platform/x/src/lib.rs", ("m", "tests", "b"), 1, "passed"),
            ("platform/x/src/lib.rs", ("m", "tests", "c"), 1, "skipped"), ("platform/x/tests/a.rs", ("a",), 1, "passed")])
        self.assertEqual(outcomes(raw.replace("     Running", "\x1b[1m\x1b[92m     Running\x1b[0m"), "cargo-test"), outcomes(raw, "cargo-test"))

    def test_a_doc_test_does_not_carry_its_line_number(self):
        def documented(line):
            return cargo(self.LIB, []) + cargo("x", [f"test src/m.rs - m::f (line {line}) ... ok", f"test src/m.rs - (line {line}) - compile ... ok"]) \
                .replace("     Running x (target/debug/deps/x-0a1b)", "   Doc-tests x")
        self.assertEqual(outcomes(documented(4), "cargo-test"), [("platform/x/src/m.rs", ("(doc test)",), 1, "passed"),
                                                                 ("platform/x/src/m.rs", ("(doc test)", "m", "f"), 1, "passed")])
        self.assertEqual(outcomes(documented(4), "cargo-test"), outcomes(documented(90), "cargo-test"))

    def test_what_a_failed_case_printed_is_not_read_as_a_case(self):
        said = "\nfailures:\n\n---- a stdout ----\nrunning 9 tests\ntest invented ... ok\n\nfailures:\n    a\n\n"
        raw = cargo(self.LIB, ["test a ... FAILED", "test b ... ok"], failures=said)
        self.assertEqual([(path, outcome) for _, path, _, outcome in outcomes(raw, "cargo-test")], [(("a",), "failed"), (("b",), "passed")])

    def test_output_that_does_not_add_up_is_refused(self):
        good = cargo(self.LIB, ["test a ... ok"])
        for raw, reason in (
            ("", "cargo_truncated"), ("     Running unittests src/lib.rs (x)\n", "cargo_truncated"),
            (good[:good.index("test result")], "cargo_truncated"), (good + good[:good.index("test result")], "cargo_truncated"),
            (cargo(self.LIB, ["test a ... ok"], n=2), "cargo_count_mismatch"), (cargo(self.LIB, ["test a ... ok"], ok=2), "cargo_count_mismatch"),
            (cargo(self.LIB, ["test a ... ok"], ignored=1), "cargo_count_mismatch"), (good.replace("test a ... ok\n", ""), "cargo_count_mismatch"),
            (good.replace("... ok", "..."), "cargo_count_mismatch"),
            (good[good.index("running"):], "cargo_target_missing"), (good + good[good.index("running"):], "cargo_target_missing"),
            (good[:good.index("running")] + good[good.index("test result"):], "cargo_malformed:unannounced_result"),
            (cargo("../up.rs", ["test a ... ok"]), "file_invalid:platform/x/../up.rs"),
            (good.replace("     Running unittests src/lib.rs (target/debug/deps/x-0a1b)", "   Doc-tests x"), "cargo_malformed:doc_test"),
        ):
            with self.subTest(reason=reason, raw=raw[:60]):
                self.assertEqual(self.refused(raw), reason)


if __name__ == "__main__":
    unittest.main()
