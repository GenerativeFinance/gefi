"""GF-M43 infrastructure-1.0.0 declaration held to its measured producer, frozen evidence and hand money (#155).

Arithmetic on public synthetic fixtures only: traffic, utilisation, tariffs and concession terms are supplied scenarios.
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
from gefi_quant.infrastructure import infrastructure
from gefi_quant.project_finance import project_finance

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "infrastructure-1.0.0"


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


def rational(value: Fraction) -> dict:
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


class InfrastructureDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = (set(errors["modelCodes"]) | set(errors["projectFinanceCodes"]) | set(errors["debtCodes"])
                     | set(errors["sharedCodes"]))

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{infrastructure.__module__}.{infrastructure.__name__}")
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
        self.assertIn("services/quant-engine/gefi_quant/project_finance.py", closure)

    def test_reused_project_contracts_are_renewable_1_1_0_verbatim(self):
        renewable = json.loads((DECLARATIONS / "renewable-1.1.0.json").read_text())
        for side in ("inputSchema", "outputSchema"):
            mine, theirs = self.declaration[side]["$defs"], renewable[side]["$defs"]
            shared = set(mine) & set(theirs)
            self.assertIn("project", shared)
            for key in shared:
                self.assertEqual(mine[key], theirs[key], f"{side}:{key}")
        pf = DECLARATIONS / "project-finance-1.0.0.json"
        if pf.exists():  # once #154's declaration is on the same tree, the embedded result must match it
            project = json.loads(pf.read_text())["outputSchema"]
            embedded = {k: v for k, v in project.items() if k not in ("$schema", "$defs")}
            self.assertEqual(self.declaration["outputSchema"]["$defs"]["project"], embedded)

    def test_every_retained_case_conforms_or_is_a_declared_refusal(self):
        registered = self.declaration["evidence"]["registered"]
        replay(registered["profile"])
        observed = json.loads((PLATFORM / registered["observations"]["path"]).read_text())
        self.assertEqual(len(observed["cases"]), 7)
        statuses = set()
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    self.assertIn(case["observed"]["errorCode"], self.declaration["errors"]["modelCodes"])
                    with self.assertRaises(NumericalError) as raised:
                        infrastructure(deepcopy(case["input"]))
                    self.assertEqual({"errorCode": raised.exception.code, "field": raised.exception.field},
                                     case["observed"])
                    continue
                self.assertTrue(self.valid(self.inputs, case["input"]))
                self.assertEqual(infrastructure(deepcopy(case["input"])), case["observed"])
                self.assertTrue(self.valid(self.outputs, case["observed"]))
                statuses.add(case["observed"]["computationStatus"])
        self.assertEqual(statuses, {"computed", "blocked_terminal_debt"})

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(infrastructure(deepcopy(value)), expected)
        rows = expected["operatingTimeline"]
        # Termination at 2028-12-31 keeps three of four periods; completion 2026-07-02 leaves 183 active days in the first.
        self.assertEqual([r["activeDays"] for r in rows], [183, 365, 365])
        drivers = value["operatingDrivers"]
        quantities = [Fraction(int(d["fullPeriodUnits"]) * d["utilizationPpm"] * r["activeDays"], 1_000_000 * 365)
                      for d, r in zip(drivers, rows)]
        self.assertEqual(quantities, [Fraction(183, 10), Fraction(30), Fraction(24)])
        prices = [int(d["tariffMinorPerUnit"]) if d["tariffCapMinorPerUnit"] is None
                  else min(int(d["tariffMinorPerUnit"]), int(d["tariffCapMinorPerUnit"])) for d in drivers[:3]]
        self.assertEqual(prices, [15, 2, 2])  # the cap of 2 binds below the 3 tariff
        exact = [q * p for q, p in zip(quantities, prices)]
        self.assertEqual(exact[0], Fraction(549, 2))  # 274.5: half-even gives 274, half-up would give 275
        revenue = [half_even(x) for x in exact]
        self.assertEqual(revenue, [274, 60, 48])
        for row, q, p, r in zip(rows, quantities, prices, revenue):
            self.assertEqual((row["quantityExact"], row["appliedTariffMinorPerUnit"], row["operatingRevenueMinor"]),
                             (rational(q), str(p), str(r)))
        self.assertEqual([(r["terminationCompensationMinor"], r["handbackCostMinor"]) for r in rows],
                         [("0", "0"), ("0", "0"), ("40", "5")])
        # The transformed project equals project_finance on the hand-built schedule.
        project = deepcopy(value["project"])
        project["periods"] = project["periods"][:3]
        for period, r in zip(project["periods"], revenue):
            period["revenueMinor"] = str(r)
            period["phase"] = "operation"
        project["periods"][2]["revenueMinor"] = str(revenue[2] + 40)
        project["periods"][2]["maintenanceCapexMinor"] = str(int(project["periods"][2]["maintenanceCapexMinor"]) + 5)
        self.assertEqual(expected["projectFinance"], project_finance(project))
        cfads = [int(p["cfadsMinor"]) for p in expected["projectFinance"]["periods"]]
        self.assertEqual(cfads, [274, 60 - 10, 88 - 10 - 5])
        capex = [int(p["constructionCapexMinor"]) for p in project["periods"]]
        flows = [0] + [c - k for c, k in zip(cfads, capex)]  # origin, then each period end
        self.assertEqual(flows, [0, 174, 50, 73])
        npv = sum(Fraction(f) / Fraction(11, 10) ** i for i, f in enumerate(flows))
        self.assertEqual(expected["projectNpvMinor"], rational(npv))
        self.assertEqual(npv, Fraction(338540, 1331))
        self.assertEqual((expected["computationStatus"], expected["projectFinance"]["debtTailMinor"]), ("computed", "0"))

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["computationStatus"] = "blocked_terminal_debt"; forgeries.append(f)  # tail is 0
        f = deepcopy(good); f["projectFinance"]["debtTailMinor"] = "5"; forgeries.append(f)
        f = deepcopy(good); f["projectNpvMinor"] = None; forgeries.append(f)
        f = deepcopy(good); f["discountingBasis"] = "annual_rate"; forgeries.append(f)
        f = deepcopy(good); f["forecastStatus"] = "calibrated"; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["operatingTimeline"][0]["activeDays"] = -1; forgeries.append(f)
        f = deepcopy(good); f["operatingTimeline"][0]["operatingRevenueMinor"] = "274.5"; forgeries.append(f)
        f = deepcopy(good); f["projectFinance"]["periods"][0]["dscr"] = {"status": "infinite"}; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); v["pricingBasis"] = "real_escalated"; cases.append(v)
        v = deepcopy(self.example["input"]); v["quantityUnit"] = "megawatt_hour"; cases.append(v)
        v = deepcopy(self.example["input"]); v["terminationDate"] = None; cases.append(v)  # compensation 40 remains
        v = deepcopy(self.example["input"]); v["operatingDrivers"][0]["utilizationPpm"] = 1_000_001; cases.append(v)
        v = deepcopy(self.example["input"]); v["project"]["periods"][1]["revenueMinor"] = "5"; cases.append(v)
        v = deepcopy(self.example["input"]); del v["handbackCostMinor"]; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    infrastructure(value)
                self.assertIn(raised.exception.code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["completionDate"] = "2031-01-01"
        expected.append((v, "CONCESSION_TIMELINE"))
        v = deepcopy(self.example["input"]); v["terminationDate"] = "2028-06-30"
        expected.append((v, "CONCESSION_BOUNDARY_OR_REVENUE_PLACEHOLDER"))
        v = deepcopy(self.example["input"]); v["operatingDrivers"].pop()
        expected.append((v, "INFRASTRUCTURE_DRIVER_COUNT"))
        v = deepcopy(self.example["input"]); v["terminationDate"] = None; v["terminationCompensationMinor"] = "0"
        expected.append((v, "INCOMPLETE_CONCESSION_HORIZON"))  # concession end 2030-12-31 lies beyond the grid
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    infrastructure(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"])


if __name__ == "__main__":
    unittest.main()
