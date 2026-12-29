"""A number of months, no current net burn, or nothing usable (#2314). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_specialists_runway_outcome
    python3 tests/test_intelligence_specialists_runway_outcome.py --write    # calculate the runs again; the expected answers are typed in

Everything is synthetic. The GF-M38 engine calculates every run in the shared cases.
`packages/schemas/src/domain/runway-outcome.test.ts` runs the same cases in TypeScript.
"""
import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gefi_quant.runway import plan_runway

from intelligence.specialists import field_mapping as fm, runway_outcome as ro
from tests import test_intelligence_specialists_field_mapping as mapping

PATH = Path(ro.__file__).parent / "fixtures" / "runway-outcome-v1.json"


def record_of(base, file, case):
    """One admitted record: the shared organization and dataset with a run of this file, changed and sealed as the case says."""
    run = file["runs"][case["run"]]
    record = mapping.edit({**base["record"], "input": run["input"], "output": run["output"]}, case.get("record", {}), case.get("record_remove", ()))
    if case.get("unsealed"):
        return {**fm.seal({**{k: v for k, v in base["record"].items() if k != "record_digest"}, "input": run["input"], "output": run["output"]}),
                **{k: v for k, v in record.items() if k != "record_digest"}}
    return fm.seal({key: value for key, value in record.items() if key != "record_digest"})


def request_of(base, record, months):
    """A request that states every field as the record holds it, and `months` for the runway."""
    cash, projection = record["input"]["cash"], record["output"]["projection"]
    values = [cash["openingCashMinor"], cash["monthlyReceiptsMinor"], cash["monthlyPaymentsMinor"], projection["currentNetBurnMinor"], months,
              projection["periods"][0]["closingMinor"]]
    return mapping.text_of(base, {"request": {f"arguments.fields.{i}.value": value for i, value in enumerate(values)}})


class RunwayOutcome(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base, cls.file = json.loads(mapping.PATH.read_text()), json.loads(PATH.read_text())

    def test_the_engine_calculates_every_run(self):
        for name, run in self.file["runs"].items():
            with self.subTest(name):
                self.assertEqual(plan_runway(run["input"]), run["output"])

    def test_every_shared_case(self):
        names = [case["name"] for case in self.file["cases"]]
        self.assertEqual(len(set(names)), len(names))
        for case in self.file["cases"]:
            with self.subTest(case["name"]):
                record = record_of(self.base, self.file, case)
                empty = {"months": None, "net_burn": None, "as_of": None, "horizon": None, "zero_cash": None}
                expected = {"reason": None, **case["outcome"]} if case["outcome"]["state"] != "unavailable" else {**empty, **case["outcome"]}
                self.assertEqual(ro.outcome(record), {"schema": ro.OUTCOME, "record_digest": record["record_digest"], **expected})

    def test_the_cases_cover_each_reason(self):
        reasons = {case["outcome"]["reason"].split(":")[0] for case in self.file["cases"] if case["outcome"].get("reason")}
        self.assertEqual(reasons, set(re.findall(r'Refusal\(f?"([a-z_]+)', Path(ro.__file__).read_text())))

    def test_only_a_finite_run_reaches_a_tool(self):
        for name, run in self.file["runs"].items():
            record, finite = record_of(self.base, self.file, {"run": name}), run["output"]["projection"]["staticRunway"]["status"] == "finite"
            static = run["output"]["projection"]["staticRunway"]
            for months in [f"{static['numerator']}/{static['denominator']}"] if finite else ["1200000/100000", "1200000/0", "0/1", "unbounded", ""]:
                with self.subTest(f"{name}: {months}"):
                    calls = []
                    answer = fm.run(request_of(self.base, record, months), lambda: (mapping.session(self.base["session"]), [record]),
                                    lambda bound: calls.append(bound) or "ran")
                    self.assertEqual((answer["status"], answer["reason"], len(calls)),
                                     ("completed", None, 1) if finite else ("refused", "value_absent:static_runway", 0))

    def test_rights_that_end_late_stop_every_run(self):
        for name in self.file["runs"]:
            with self.subTest(name):
                record = record_of(self.base, self.file, {"run": name})
                static = record["output"]["projection"]["staticRunway"]
                moments = [mapping.session(self.base["session"]), mapping.session({**self.base["session"], "revoked": [record["record_digest"]]})]
                answer = fm.run(request_of(self.base, record, f"{static['numerator']}/{static['denominator']}"), lambda: (moments.pop(0), [record]), self.fail)
                self.assertEqual(answer["reason"], "evidence_revoked" if static["status"] == "finite" else "value_absent:static_runway")
                ended = mapping.session({**self.base["session"], "revoked": [record["record_digest"]]})
                self.assertEqual(fm.run(request_of(self.base, record, "0/1"), lambda: (ended, [record]), self.fail)["reason"], "evidence_revoked")

    def test_one_output_alone(self):
        for case in self.file["cases"]:
            if "record" not in case and "record_remove" not in case and "unsealed" not in case:
                with self.subTest(case["name"]):
                    self.assertEqual(ro.of_output(self.file["runs"][case["run"]]["output"]), {"schema": ro.OUTCOME, "reason": None, **case["outcome"]})
        for value in (None, [], "unbounded", {}, {"projection": None}):
            self.assertEqual(ro.of_output(value)["reason"], "missing:projection")
        self.assertEqual(ro.outcome(None)["reason"], "record_damaged")


def write():
    file = json.loads(PATH.read_text())
    for run in file["runs"].values():
        run["output"] = plan_runway(run["input"])
    PATH.write_text(json.dumps(file, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    write() if "--write" in sys.argv else unittest.main()
