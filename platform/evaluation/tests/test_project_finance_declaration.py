"""GF-M42 project-finance-1.0.0 declaration held to its measured producer, frozen evidence and hand money (#154).

Arithmetic on public synthetic fixtures only: covenant definitions and minima are fixed inputs, not reviewed loan terms.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.project_finance import project_finance

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "project-finance-1.0.0"


def fraction(value: dict) -> Fraction:
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class ProjectFinanceDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["debtCodes"]) | set(errors["sharedCodes"])

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def run_case(self, value):
        result = project_finance(deepcopy(value))
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, result), [e.message for e in self.outputs.iter_errors(result)][:1])
        return result

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof", "covenantTesting"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))
        text = self.declaration["covenantTesting"]["llcrOnly"]
        for phrase in ("DSCR is undefined", "LLCR alone", "compliant_with_declared_definitions", "minimumOperationDscr"):
            self.assertIn(phrase, text)

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{project_finance.__module__}.{project_finance.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"],
                     registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        observed = json.loads((PLATFORM / registered["observations"]["path"]).read_text())
        self.assertEqual(observed["moduleSha256"], producer["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        plan = plans[registered["profile"]]
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]),
                         (producer["version"], producer["entry"]))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_reused_contracts_are_the_renewable_project_schemas(self):
        renewable = json.loads((DECLARATIONS / "renewable-1.1.0.json").read_text())
        rout, rin = renewable["outputSchema"]["$defs"], renewable["inputSchema"]["$defs"]
        out = self.declaration["outputSchema"]
        self.assertEqual({k: v for k, v in out.items() if k not in ("$schema", "$defs")}, rout["project"])
        for key, schema in out["$defs"].items():
            self.assertEqual(schema, rout[key], key)
        inp = self.declaration["inputSchema"]
        self.assertEqual({k: v for k, v in inp.items() if k not in ("$schema", "$defs")}, rin["project"])
        for key, schema in inp["$defs"].items():
            if key == "period":
                widened = deepcopy(rin["period"])
                self.assertEqual(widened["properties"].pop("revenueMinor"), {"const": "0"})
                self.assertEqual({k: v for k, v in schema["properties"].items() if k != "revenueMinor"},
                                 widened["properties"])
                self.assertEqual({k: v for k, v in schema.items() if k != "properties"},
                                 {k: v for k, v in widened.items() if k != "properties"})
                self.assertEqual(schema["properties"]["revenueMinor"], {"$ref": "#/$defs/nonnegative"})
            else:
                self.assertEqual(schema, rin[key], key)

    def test_every_retained_case_conforms_or_is_a_declared_refusal(self):
        registered = self.declaration["evidence"]["registered"]
        replay(registered["profile"])
        observed = json.loads((PLATFORM / registered["observations"]["path"]).read_text())
        self.assertEqual(len(observed["cases"]), 7)
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    self.assertIn(case["observed"]["errorCode"], self.codes)
                    with self.assertRaises(NumericalError) as raised:
                        project_finance(deepcopy(case["input"]))
                    self.assertEqual({"errorCode": raised.exception.code, "field": raised.exception.field},
                                     case["observed"])
                    continue
                self.assertEqual(self.run_case(case["input"]), case["observed"])

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertEqual(self.run_case(value), expected)
        rows = expected["periods"]
        cfads = [int(p["revenueMinor"]) - int(p["cashOperatingCostMinor"]) - int(p["taxPaidMinor"])
                 - int(p["workingCapitalIncreaseMinor"]) - int(p["maintenanceCapexMinor"]) for p in value["periods"]]
        self.assertEqual(cfads, [0, 200, 250, 260])
        # Zero rate facility: debt service due is the scheduled principal only.
        service = [int(p["debtActions"][0]["scheduledPrincipalMinor"]) for p in value["periods"]]
        self.assertEqual([r["debtServiceDueMinor"] for r in rows], [str(s) for s in service])
        principal = [400, 400, 400, 200]  # principal before payment: drawn in construction, then 200 + 200 amortisation
        factor = Fraction(11, 10)  # loanDiscountRatePpmPerPeriod 100000
        for i, row in enumerate(rows):
            with self.subTest(period=i):
                self.assertEqual(row["cfadsMinor"], str(cfads[i]))
                if service[i]:
                    self.assertEqual(fraction(row["dscr"]), Fraction(cfads[i], service[i]))
                else:
                    self.assertEqual(row["dscr"], {"status": "undefined", "reason": "zero_debt_service"})
                eligible = [c if p["phase"] == "operation" else 0 for c, p in zip(cfads[i:], value["periods"][i:])]
                llcr = sum(Fraction(c) / factor ** (k + 1) for k, c in enumerate(eligible)) / principal[i]
                self.assertEqual(fraction(row["llcr"]), llcr)
        self.assertEqual(fraction(rows[1]["llcr"]), Fraction(3885, 2662))
        self.assertEqual([r["covenantStatus"] for r in rows],
                         ["not_tested_construction", "compliant_with_declared_definitions",
                          "compliant_with_declared_definitions", "compliant_with_declared_definitions"])
        # Distributions: cash above the 20 reserve once untrapped; construction traps.
        self.assertEqual([r["sponsorDistributionMinor"] for r in rows], ["0", "180", "50", "60"])
        self.assertEqual([r["closingCashMinor"] for r in rows], ["0", "20", "20", "20"])
        self.assertTrue(all(r["cashResidualMinor"] == "0" for r in rows))
        # The undefined DSCR is excluded from the minimum operating DSCR.
        self.assertEqual(fraction(expected["minimumOperationDscr"]), Fraction(5, 4))

    def test_zero_debt_service_period_is_compliant_on_llcr_alone(self):
        value = self.example["input"]
        grace = self.example["output"]["periods"][1]
        self.assertEqual((grace["phase"], grace["debtServiceDueMinor"], grace["dscr"]["status"], grace["llcr"]["status"]),
                         ("operation", "0", "undefined", "finite"))
        self.assertGreaterEqual(fraction(grace["llcr"]), Fraction(value["llcrMinimumPpm"], 1_000_000))
        self.assertEqual((grace["covenantStatus"], grace["cashTrap"]), ("compliant_with_declared_definitions", False))
        # The same period breaches when only the LLCR minimum rises above its LLCR: DSCR cannot rescue it.
        strict = deepcopy(value)
        strict["llcrMinimumPpm"] = 1_500_000  # above 3885/2662 = 1.459...
        strict["dscrMinimumPpm"] = 0
        period = self.run_case(strict)["periods"][1]
        self.assertEqual((period["dscr"]["status"], period["covenantStatus"], period["cashTrap"]),
                         ("undefined", "breach", True))
        # With no drawn debt at all, an undefined DSCR is not_applicable_no_debt and the LLCR is undefined.
        nodebt = deepcopy(value)
        for p in nodebt["periods"]:
            p["debtActions"][0].update(drawMinor="0", scheduledPrincipalMinor="0")
        nodebt["periods"][0]["equityContributionMinor"] = "1000"
        rows = self.run_case(nodebt)["periods"]
        self.assertEqual([(r["dscr"]["status"], r["llcr"]["status"], r["covenantStatus"]) for r in rows[1:]],
                         [("undefined", "undefined", "not_applicable_no_debt")] * 3)
        self.assertIsNone(self.run_case(nodebt)["minimumOperationDscr"])

    def test_incomplete_loan_life_is_unavailable_not_compliant(self):
        value = deepcopy(self.example["input"])
        value["facilities"][0]["maturityDate"] = "2030-12-31"  # beyond the last period end
        rows = self.run_case(value)["periods"]
        self.assertEqual(rows[1]["llcr"], {"status": "unavailable", "reason": "incomplete_loan_life_cashflows"})
        self.assertEqual((rows[1]["covenantStatus"], rows[1]["cashTrap"], rows[1]["sponsorDistributionMinor"]),
                         ("unavailable", True, "0"))

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["periods"][1]["dscr"] = {"status": "finite", "numerator": "1", "denominator": "0"}; forgeries.append(f)
        f = deepcopy(good); f["periods"][1]["dscr"] = {"status": "infinite", "reason": "zero_debt_service"}; forgeries.append(f)
        f = deepcopy(good); f["periods"][1]["dscr"] = {"status": "undefined", "reason": "grace_period"}; forgeries.append(f)
        f = deepcopy(good); f["periods"][1]["covenantStatus"] = "compliant"; forgeries.append(f)
        f = deepcopy(good); f["periods"][1]["llcr"] = {"status": "unavailable", "reason": "zero_drawn_principal"}; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["modelVersion"] = "project-finance-1.1.0"; forgeries.append(f)
        f = deepcopy(good); f["computationStatus"] = "blocked"; forgeries.append(f)
        f = deepcopy(good); del f["periods"][0]["debt"]; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); v["reservePolicy"] = "distribute_first"; cases.append(v)
        v = deepcopy(self.example["input"]); v["periodDays"] = 0; cases.append(v)
        v = deepcopy(self.example["input"]); v["periods"][1]["phase"] = "commissioning"; cases.append(v)
        v = deepcopy(self.example["input"]); v["periods"][1]["revenueMinor"] = "-1"; cases.append(v)
        v = deepcopy(self.example["input"]); del v["dscrMinimumPpm"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["periods"] = []; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    project_finance(value)
                self.assertIn(raised.exception.code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["periods"][2]["startDate"] = "2028-01-02"
        expected.append((v, "PROJECT_PERIOD_GRID"))
        v = deepcopy(self.example["input"]); v["periodDays"] = 366
        expected.append((v, "PROJECT_PERIOD_GRID"))
        v = deepcopy(self.example["input"]); v["facilities"][0]["maturityDate"] = "2029-06-30"
        expected.append((v, "MATURITY_PERIOD_BOUNDARY_REQUIRED"))
        v = deepcopy(self.example["input"]); v["periods"][1]["debtActions"][0]["facilityId"] = "other"
        expected.append((v, "FACILITY_ACTION_ID"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    project_finance(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.codes)


if __name__ == "__main__":
    unittest.main()
