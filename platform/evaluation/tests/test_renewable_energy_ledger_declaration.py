"""GF-M44 renewable-energy-ledger-1.0.0 declaration held to its producer and to schema-valid inputs (#156).

Synthetic arithmetic only: no yield, dispatch or curtailment claim is supported.
"""
from copy import deepcopy
from datetime import date, timedelta
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import random
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError
from gefi_quant.renewable_energy_ledger import ORDER, VERSION, renewable_energy_ledger

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
LARGEST = "9" * 18


def fr(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def random_input(rng, base):
    """A schema-valid input: often a usable project, with extreme amounts, calendar ends and debt."""
    value = deepcopy(base)
    count, days = rng.randint(1, 4), rng.choice((1, 10, 31, 365, 366))
    first = rng.choice((date(1, 1, 1), date(2024, 2, 28), date(2026, 1, 1), date(9999, 12, 31) - timedelta(days=days * count)))
    dates = [(first + timedelta(days=days * i)).isoformat() for i in range(count + 1)]
    money = lambda: rng.choice(("0", "1", "-3", "5000", "-5000") if rng.random() < 0.93 else
                               (LARGEST, "-" + LARGEST, str(2**63 - 1), str(-2**63), "9" * 19, "-" + "9" * 19))
    plain = lambda: money().lstrip("-")
    ppm = lambda: rng.choice((0, 1, 333_333, 999_999, 1_000_000))
    value["commercialOperationDate"] = rng.choice(
        (*dates, (first + timedelta(days=days // 2)).isoformat(), rng.choice(("0001-01-01", "9999-12-31", "2020-02-29"))))
    value["capacityMilliMw"] = rng.choice((1, 100_000, 999_999_999, 10**9))
    value["annualDegradationPpm"] = ppm()
    value["intervals"] = [{"capacityFactorPpm": ppm(), "curtailmentPpm": ppm(), "contractSharePpm": ppm(),
                           "outageHours": rng.choices((0, 24, 24 * days, 8784), (12, 4, 1, 1))[0], "contractPriceMinorPerMwh": money(),
                           "merchantPriceMinorPerMwh": money(), "realizedCreditCashMinor": rng.choices(("0", plain()), (12, 1))[0]}
                          for _ in range(count)]
    project = value["project"]
    project.update(periodDays=days, openingCashMinor=plain(), minorDigits=rng.randint(0, 6),
                   loanDiscountRatePpmPerPeriod=rng.choice((-999_999, 0, 10_000_000)))
    period = project["periods"][0]
    project["periods"] = [{**deepcopy(period), "startDate": a, "endExclusive": b} for a, b in zip(dates, dates[1:])]
    for row in project["periods"]:
        row["equityContributionMinor"], row["cashOperatingCostMinor"] = rng.choice(("0", plain())), rng.choice(("0", "0", plain()))
        row["debtActions"][0].update(drawMinor=rng.choice(("0", "7")), fixedFeeMinor=rng.choice(("0", "0", "7")))
    facility = project["facilities"][0]
    facility.update(commitmentMinor=rng.choice(("0", "50", LARGEST)), maturityDate=rng.choices((dates[-1], "9999-12-31", dates[0]), (6, 3, 1))[0],
                    dayCount=rng.choice(("ACT/360", "ACT/365F", "ACT/ACT_ISDA")), spreadPpm=ppm(),
                    openingPrincipalMinor=rng.choice(("0", "50")))
    facility["ratePath"][0]["effectiveDate"] = rng.choices(("0001-01-01", "2025-01-01"), (9, 1))[0]
    return value


class RenewableEnergyLedgerDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{VERSION}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{VERSION}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key.endswith("Codes") for code in codes}

    def test_pins_match_the_files_and_the_import_closure(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["version"], VERSION)
        self.assertEqual(producer["entry"], f"{renewable_energy_ledger.__module__}.{renewable_energy_ledger.__name__}")
        for item in (producer, *producer["dependencies"], self.declaration["evidence"]["historical"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        engine = PLATFORM / "services/quant-engine"
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(engine), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})
        self.assertEqual(self.declaration["evidence"]["experimentStatus"], "not_run")

    def test_the_input_and_the_wrapped_output_are_the_110_contract(self):
        base = json.loads((DECLARATIONS / "renewable-1.1.0.json").read_text())
        self.assertEqual(self.declaration["inputSchema"], base["inputSchema"])
        output = self.declaration["outputSchema"]
        for key, schema in base["outputSchema"]["$defs"].items():
            self.assertEqual(output["$defs"][key], schema, key)
        self.assertEqual(output["$defs"]["renewable110"],
                         {k: v for k, v in base["outputSchema"].items() if k not in ("$schema", "$defs")})

    def test_example_replays(self):
        self.assertTrue(self.inputs.is_valid(self.example["input"]))
        self.assertTrue(self.outputs.is_valid(self.example["output"]))
        self.assertEqual(renewable_energy_ledger(deepcopy(self.example["input"])), self.example["output"])

    def test_every_status_conforms_and_every_refusal_is_declared(self):
        rng, seen, refused = random.Random(156), {}, set()
        for _ in range(1500):
            value = random_input(rng, self.example["input"])
            self.assertEqual([f"{list(e.path)} {e.message}" for e in self.inputs.iter_errors(value)], [])
            try:
                result = renewable_energy_ledger(value)
            except NumericalError as error:
                refused.add(error.code)
                continue
            self.assertEqual([e.message for e in self.outputs.iter_errors(result)], [])
            for row in (*result["periods"], result["total"]):
                self.assertEqual(fr(row["physicalEnvelopeMwh"]),
                                 sum(fr(row[f"{name}LossMwh"]) for name in ORDER) + fr(row["deliveredMwh"]))
            self.assertEqual([r["deliveredMwh"] for r in result["periods"]],
                             [r["generationMwh"] for r in result["renewable"]["generation"]])
            seen[result["computationStatus"]] = seen.get(result["computationStatus"], 0) + 1
        self.assertEqual(set(seen), set(self.outputs.schema["properties"]["computationStatus"]["enum"]))
        self.assertGreater(min(seen.values()), 50, seen)
        self.assertLessEqual(refused, self.codes)
        self.assertLessEqual({"AMOUNT_RANGE", "INVALID_INTEGER", "DEGRADATION_HORIZON", "CREDIT_WITHOUT_OPERATION"}, refused)

    def test_the_longest_numbers_conform(self):
        # 120 periods, 95 to 100 completed years and rates without a common factor: about 600 digits a number, under
        # the 4300 digits that Python turns into text.
        value = deepcopy(self.example["input"])
        dates = [(date(2095, 1, 2) + timedelta(days=15 * i)).isoformat() for i in range(121)]
        period = value["project"]["periods"][0]
        value["project"].update(periodDays=15, periods=[
            {**deepcopy(period), "startDate": a, "endExclusive": b} for a, b in zip(dates, dates[1:])])
        value["project"]["facilities"][0]["maturityDate"] = dates[-1]
        value.update(commercialOperationDate="2000-01-01", annualDegradationPpm=7, capacityMilliMw=999_999_999)
        value["intervals"] = [{**value["intervals"][0], "capacityFactorPpm": 999_999, "curtailmentPpm": 999_983,
                               "contractSharePpm": 333_333, "merchantPriceMinorPerMwh": "-99999999",
                               "contractPriceMinorPerMwh": "99999989"}] * 120
        self.assertTrue(self.inputs.is_valid(value))
        result = renewable_energy_ledger(value)
        self.assertEqual([e.message for e in self.outputs.iter_errors(result)], [])
        longest = max(len(n) for row in (*result["periods"], result["total"]) for x in row.values() if isinstance(x, dict)
                      for n in x.values())
        self.assertTrue(500 < longest < 1000, longest)

    def test_the_schema_refuses_unknown_missing_and_inconsistent_values(self):
        for change in (lambda v: v.update(extra=1), lambda v: v.pop("intervals"),
                       lambda v: v["intervals"][0].pop("curtailmentPpm"),
                       lambda v: v["intervals"][0].update(curtailmentPpm=None),
                       lambda v: v["intervals"][0].update(outageHours=-1),
                       lambda v: v["project"]["periods"][0].update(revenueMinor="1")):
            value = deepcopy(self.example["input"])
            change(value)
            self.assertFalse(self.inputs.is_valid(value))
        for change in (lambda v: v.update(computationStatus="blocked_terminal_debt"), lambda v: v.update(periods=[]),
                       lambda v: v["attributionOrder"].reverse(), lambda v: v.update(modelVersion="x"),
                       lambda v: v["periods"][0].update(activeHours=1), lambda v: v["periods"][1].update(activeHours=0),
                       lambda v: v["periods"][0]["deliveredMwh"].update(numerator="1"),
                       lambda v: v["periods"][1]["curtailmentLossMwh"].update(numerator="-1"),
                       lambda v: v["total"].pop("outageLossMwh"), lambda v: v.update(curtailedEnergyValueBasis="lost_revenue")):
            value = deepcopy(self.example["output"])
            change(value)
            self.assertFalse(self.outputs.is_valid(value))


if __name__ == "__main__":
    unittest.main()
