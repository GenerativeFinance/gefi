"""GF-M34, GF-M37 and GF-M41 declarations held to their engines, frozen studies and hand arithmetic (#147, #150, #153). Made-up inputs only."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import unittest

from jsonschema import Draft202012Validator

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
sys.path.insert(0, str(QUANT / "tests"))

import build_venture_declarations  # noqa: E402
from build_deal_model_declarations import text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gfm_protocol_versions import load_protocol  # noqa: E402
from wrong_engine import report_with  # noqa: E402


def exact(value):
    return int(value["numerator"]) / int(value["denominator"])


class Declared:
    """What every declaration has to hold. The class of each model names its version and its cases."""
    NAME = None
    BUILDER = build_venture_declarations

    @classmethod
    def setUpClass(cls):
        cls.engine = staticmethod(cls.BUILDER.VERSIONS[cls.NAME][2])
        cls.declaration = json.loads((DECLARATIONS / f"{cls.NAME}.json").read_text())
        cls.published = json.loads((DECLARATIONS / f"{cls.NAME}-example.json").read_text())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(cls.declaration[key])
        cls.input, cls.output = (Draft202012Validator(cls.declaration[key]) for key in ("inputSchema", "outputSchema"))
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key != "representation" for code in codes}

    def run_valid(self, supplied):
        self.input.validate(supplied)
        observed = self.engine(deepcopy(supplied))
        self.output.validate(observed)
        return observed

    def changed(self, change):
        supplied = deepcopy(self.published["input"])
        change(supplied)
        return supplied

    def refused(self, supplied):
        with self.assertRaises(NumericalError) as error:
            self.engine(supplied)
        self.assertIn(error.exception.code, self.codes)
        return error.exception.code

    def check_files(self):
        for file, document in self.BUILDER.documents():
            if file.startswith(self.NAME):
                self.assertEqual((DECLARATIONS / file).read_text(), text(document), file)
        self.assertEqual(self.run_valid(self.published["input"]), self.published["output"])

    def check_pins(self):
        producer, registered = self.declaration["producer"], self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        experiment = self.declaration["experimentId"]
        protocol, digest = load_protocol(experiment)
        self.assertEqual((registered["protocol"]["path"], digest), (f"evaluation/gfm_protocols/{experiment}.json", registered["protocol"]["sha256"]))
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (experiment, self.declaration["modelDefinitionId"], producer["module"], self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]), (registered["profile"], registered["inputs"]["sha256"]))

    def check_frozen_cases(self, total, refusals):
        cases = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())["cases"]
        refused = 0
        for case in cases:
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    refused += 1
                    self.assertEqual(self.refused(case["input"]), case["observed"]["errorCode"])
                else:
                    self.assertEqual(self.run_valid(case["input"]), case["observed"])
        self.assertEqual((len(cases), refused), (total, refusals))

    def check_registered_grid(self):
        """Every input that the registered experiment computes fits the schemas, and every refusal has a declared code."""
        computed = []

        def look(supplied, observed):
            if "errorCode" in observed:
                self.assertIn(observed["errorCode"], self.codes)
            else:
                self.input.validate(supplied)
                self.output.validate(observed)
                computed.append(supplied)
            return observed
        self.assertEqual(report_with(self.declaration["experimentId"], look)["status"], "passed")
        self.assertGreater(len(computed), 40)

    @staticmethod
    def money(supplied):
        """Where an input holds its currency and exponent."""
        return supplied

    def check_structural(self, cases):
        cases = {"extra key": lambda x: x.update(extra=1), "missing key": lambda x: self.money(x).pop("minorDigits"), "currency": lambda x: self.money(x).update(currency="usd"),
                 "minor digits": lambda x: self.money(x).update(minorDigits=7), **cases}
        for name, change in cases.items():
            with self.subTest(case=name):
                supplied = self.changed(change)
                self.assertFalse(self.input.is_valid(supplied))
                self.refused(supplied)

    def check_compared(self, cases):
        for code, change in cases.items():
            with self.subTest(code=code):
                supplied = self.changed(change)
                self.input.validate(supplied)
                self.assertEqual(self.refused(supplied), code)

    def check_codes(self, source, helpers):
        raised = set(re.findall(r'NumericalError\(\s*"([A-Z_]+)"', (QUANT / f"gefi_quant/{source}.py").read_text()))
        self.assertEqual(raised | helpers, set(self.declaration["errors"]["modelCodes"]))


class CapTableDeclaration(Declared, unittest.TestCase):
    NAME = "cap-table-1.0.0"

    def test_files_pins_and_codes(self):
        self.check_files()
        self.check_pins()
        self.check_codes("cap_table", set())

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(8, 3)

    def test_every_registered_grid_case_conforms(self):
        self.check_registered_grid()

    def test_example_by_hand(self):
        out = self.published["output"]
        # $9 million over 9 million shares, options and pool is $1.00 a share, so $1.5 million buys 1.5 million shares.
        seed = out["trace"][1]
        self.assertEqual((exact(seed["priceExactMinorPerShare"]), seed["newShares"], seed["postMoneyMinor"]), (100, "1500000", "1050000000"))
        # 20,000 options at 20 cents are $4,000.
        self.assertEqual((out["trace"][3]["exerciseCashMinor"], out["cashRaisedAndExerciseMinor"]), ("400000", "150400000"))
        self.assertEqual((out["outstandingShares"], out["knownFullyDilutedShares"], out["unallocatedPoolShares"]), ("9520000", "10500000", "800000"))
        self.assertEqual({r["holder"]: r["knownFullyDilutedOwnership"] for r in out["ownership"]}["founder-a"], {"numerator": "8", "denominator": "21"})

    def test_structural_refusals_agree_between_schema_and_engine(self):
        payload = lambda n: lambda **new: lambda x: x["events"][n]["payload"].update(new)
        grant, seed, vest = payload(0), payload(1), payload(2)
        self.check_structural({
            "two classes": lambda x: x.update(securityPolicy="two_classes"), "part of a share": lambda x: x.update(unallocatedPoolShares="1.5"),
            "date": lambda x: x.update(openingDate="1 January"), "holder id": lambda x: x["positions"][0].update(holder="A Person"),
            "event type": lambda x: x["events"][0].update(type="warrant"), "negative strike": grant(exercisePriceMinorPerShare="-1"), "extra grant field": grant(note="x"),
            "no value": seed(preMoneyMinor="0"), "no money": seed(investmentMinor="0"), "pool timing": seed(poolTiming="later"), "pricing": seed(pricingBasis="outstanding"),
            "shares as a number": vest(shares=1),
        })

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        self.check_compared({
            "DATE_ORDER": lambda x: x.update(asOfDate="2025-12-31"), "EVENT_DATE_ORDER": lambda x: x["events"][0].update(date="2026-05-01"),
            "DUPLICATE_HOLDER": lambda x: x["positions"].append(x["positions"][0]), "UNKNOWN_AWARD": lambda x: x["events"].pop(0),
            "ROUND_TERMS_REQUIRED": lambda x: x["unresolvedInstruments"].append({"id": "safe-1", "kind": "safe"}),
            "FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED": lambda x: x["events"][1]["payload"].update(investmentMinor="150000001"),
            "UNVESTED_EXERCISE": lambda x: x["events"][3]["payload"].update(shares="50001"),
        })


class FollowOnDeclaration(Declared, unittest.TestCase):
    NAME = "follow-on-1.0.0"

    def test_files_pins_and_codes(self):
        self.check_files()
        self.check_pins()
        self.check_codes("follow_on", {"LEDGER_ID"})

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(7, 2)

    def test_every_registered_grid_case_conforms(self):
        self.check_registered_grid()

    def test_example_by_hand(self):
        out = self.published["output"]
        self.assertEqual([c["choice"] for c in out["selectedChoices"]], ["full", "half"])
        # Company A: $500,000 becomes 0.6 or 3.2 times itself, which is -$200,000 or +$1.1 million, weighted $320,000.
        # Company B: $200,000 becomes nothing or 3.2 times itself, which is -$200,000 or +$440,000, weighted $56,000.
        full, half = out["comparisons"][0]["options"][2], out["comparisons"][1]["options"][1]
        self.assertEqual([[exact(s["incrementalNetExactMinor"]) for s in o["scenarios"]] for o in (full, half)], [[-20_000_000, 110_000_000], [-20_000_000, 44_000_000]])
        self.assertEqual(exact(out["objectiveExactMinor"]), 37_600_000)
        # Company A was 10% of $20 million, 8% after the round, and $500,000 of $25 million adds 2%.
        self.assertEqual(exact(full["ownership"]), 0.1)
        # In the low case doing nothing was $400,000 better. In the high case nothing was better.
        self.assertEqual([exact(r) for r in out["scenarioRegretExactMinor"]], [40_000_000, 0])
        # 3.2 times in the 1826 days from 2027 to 2032.
        self.assertAlmostEqual(full["scenarios"][1]["incrementalIrr"]["annualRate"], 3.2 ** (365 / 1826) - 1, 12)

    def test_structural_refusals_agree_between_schema_and_engine(self):
        company = lambda **new: lambda x: x["companies"][0].update(new)
        self.check_structural({
            "round policy": lambda x: x.update(roundPolicy="preferred"), "objective": lambda x: x.update(objective="highest"), "limit": lambda x: x.update(maxPositionNavPpm=1_000_001),
            "no scenario": lambda x: x.update(scenarios=[]), "nine companies": lambda x: x.update(companies=[{**x["companies"][0], "id": f"c{n}"} for n in range(9)]),
            "weight": lambda x: x["scenarios"][0].update(objectiveWeightPpm=-1), "no company value": company(preMoneyMinor="0"), "no shares": company(preRoundUnits="0"),
            "negative exit": company(exitEquityByScenarioMinor=["-1", "1"]), "company id": company(id="a b"),
        })

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        self.check_compared({
            "OBJECTIVE_WEIGHTS_SUM": lambda x: x["scenarios"][0].update(objectiveWeightPpm=1), "SCENARIO_ID_DATE": lambda x: x["scenarios"][0].update(exitDate="2027-01-01"),
            "EXIT_SCENARIO_ALIGNMENT": lambda x: x["companies"][0]["exitEquityByScenarioMinor"].pop(), "ROUND_UNITS_RIGHTS": lambda x: x["companies"][0].update(heldUnits="10000001"),
            "FUND_NAV_CASH_MARK_RECONCILIATION": lambda x: x.update(fundNavMinor="369999999"),
        })


class CapitalBudgetingDeclaration(Declared, unittest.TestCase):
    NAME = "capital-budgeting-1.0.1"

    def test_files_pins_and_codes(self):
        self.check_files()
        self.check_pins()
        # The rules are in the module of 1.0.0, which 1.0.1 calls. One more code comes from the solver of returns.
        self.check_codes("capital_budgeting", {"IRR_ISOLATION_LIMIT"})

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(7, 2)

    def test_every_registered_grid_case_conforms(self):
        self.check_registered_grid()

    def test_example_by_hand(self):
        out = self.published["output"]
        # At 10 percent: -600 + 300 + 400 = 100, -400 + 200 + 250 = 50, -500 + 250 + 400 = 150, in thousands of dollars.
        self.assertEqual([p["npvMinor"] for p in out["projects"]], ["10000000", "5000000", "15000000"])
        # The two projects on the same site exclude each other, and 400 + 500 is within the budget of 1000.
        self.assertEqual((out["selectedProjectIds"], out["committedCapitalMinor"], out["unusedCapitalMinor"]), (["software", "warehouse"], "90000000", "10000000"))
        self.assertEqual(exact(out["selectedNpvExactMinor"]), 20_000_000)
        self.assertEqual([p["profitabilityIndex"]["numerator"] + "/" + p["profitabilityIndex"]["denominator"] for p in out["projects"]], ["7/6", "9/8", "13/10"])
        self.assertEqual([p["payback"]["periodIndex"] for p in out["projects"]], [2, 2, 2])
        for p, (cost, first, second) in zip(out["projects"], ((600, 330, 484), (400, 220, 302.5), (500, 275, 484))):
            self.assertAlmostEqual(p["irr"]["roots"][0]["ratePerPeriod"], (first + (first * first + 4 * cost * second) ** 0.5) / (2 * cost) - 1, 12)

    def test_structural_refusals_agree_between_schema_and_engine(self):
        project = lambda **new: lambda x: x["projects"][0].update(new)
        self.check_structural({
            "cash basis": lambda x: x.update(cashFlowBasis="before_tax"), "payback": lambda x: x.update(paybackConvention="interpolated"), "rate": lambda x: x.update(discountRatePpmPerPeriod=-1_000_000),
            "period": lambda x: x.update(periodDays=367), "no project": lambda x: x.update(projects=[]), "project id": project(id="a b"), "group": project(exclusionGroup=""),
            "no cash flow": project(cashFlows=[]), "commitment": project(capitalCommitmentMinor="-1"), "needs twice": project(requires=["software", "software"]),
        })

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        self.check_compared({
            "PROJECT_DEPENDENCY": lambda x: x["projects"][0].update(requires=["unknown"]), "PROJECT_ID": lambda x: x["projects"][0].update(id="software"),
            "REGULAR_DATE_GRID_REQUIRED": lambda x: x["projects"][0]["cashFlows"][2].update(date="2029-01-01"), "DATE_RANGE": lambda x: x.update(valuationDate="9999-12-31", projects=[
                {**x["projects"][0], "cashFlows": [{"date": "9999-12-31", "amountMinor": "1"}] * 2}]),
        })


if __name__ == "__main__":
    unittest.main()
