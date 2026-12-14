"""GF-M29 growth-equity-1.0.0 declaration held to its measured producer, frozen evidence and hand money (#142).

Arithmetic on public synthetic fixtures only: exit values are supplied scenarios and no security terms are approved.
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
from gefi_quant.growth_equity import growth_equity

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "growth-equity-1.0.0"


def rational(value: Fraction) -> dict:
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


class GrowthEquityDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["waterfallCodes"]) | set(errors["sharedCodes"])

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
        self.assertEqual(producer["entry"], f"{growth_equity.__module__}.{growth_equity.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"],
                     registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        # The declared producer is the one the retained study measured.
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

    def test_reused_irr_contract_is_the_declared_source(self):
        mbo = json.loads((DECLARATIONS / "mbo-1.1.0.json").read_text())
        self.assertEqual(self.declaration["outputSchema"]["$defs"]["irr"], mbo["outputSchema"]["$defs"]["irr"])

    def test_every_retained_case_conforms_or_is_a_declared_refusal(self):
        registered = self.declaration["evidence"]["registered"]
        replay(registered["profile"])
        observed = json.loads((PLATFORM / registered["observations"]["path"]).read_text())
        self.assertEqual(len(observed["cases"]), 7)
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                self.assertTrue(self.valid(self.inputs, case["input"]))
                if "errorCode" in case["observed"]:
                    self.assertIn(case["observed"]["errorCode"], self.declaration["errors"]["modelCodes"])
                    with self.assertRaises(NumericalError) as raised:
                        growth_equity(deepcopy(case["input"]))
                    self.assertEqual({"errorCode": raised.exception.code, "field": raised.exception.field},
                                     case["observed"])
                    continue
                self.assertEqual(growth_equity(deepcopy(case["input"])), case["observed"])
                self.assertTrue(self.valid(self.outputs, case["observed"]),
                                [e.message for e in self.outputs.iter_errors(case["observed"])][:1])

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(growth_equity(deepcopy(value)), expected)
        pre, primary, secondary, price = (int(value[k]) for k in
                                          ("preRoundCommonUnits", "primaryUnits", "secondaryUnits", "priceMinorPerUnit"))
        raised, seller = primary * price, secondary * price
        investment = raised + seller + int(value["investorFeesMinor"])
        self.assertEqual((raised, seller, investment), (140, 105, 250))
        self.assertEqual(expected["issuerClosingCashMinor"],
                         str(int(value["issuerOpeningCashMinor"]) + raised - int(value["issuerFeesMinor"])))  # 155
        self.assertEqual(expected["postRoundUnits"], str(pre + primary))
        self.assertEqual(expected["investorAsConvertedOwnership"], rational(Fraction(primary + secondary, pre + primary)))
        self.assertEqual(expected["remainingCommonDilutionFraction"], rational(Fraction(primary, pre + primary)))
        # 1x participating preference capped at 2x of 140: claim 140, then pro rata on 110 units until the 280 cap.
        exit_value = int(value["exitEquityProceedsMinor"])
        claim, cap = 140, 280
        uncapped = claim + Fraction(exit_value - claim) * primary / (pre + primary)
        self.assertGreater(uncapped, cap)
        converted = Fraction(exit_value) * primary / (pre + primary)  # 182: conversion is worse than the capped preference
        self.assertLess(converted, cap)
        rest = Fraction(exit_value - cap)
        exact = {"investorPrimary": Fraction(cap), "investorSecondary": rest * secondary / pre,
                 "remainingCommon": rest * (pre - secondary) / pre}
        self.assertEqual(exact["investorSecondary"], Fraction(721, 6))
        # Largest remainder: floors 280 + 120 + 600 = 1000; the one unit goes to the larger remainder 5/6.
        posted = {"investorPrimary": 280, "investorSecondary": 120, "remainingCommon": 601}
        self.assertEqual(sum(posted.values()), exit_value)
        rows = {r["classId"]: r for r in expected["exitWaterfall"]["classes"]}
        for key in exact:
            self.assertEqual(rows[key]["payoutExactMinor"], rational(exact[key]))
            self.assertEqual(rows[key]["payoutMinor"], str(posted[key]))
        self.assertEqual(rows["investorPrimary"]["election"], "preference")
        self.assertEqual((rows["investorPrimary"]["preferenceClaimMinor"], rows["investorPrimary"]["participationCapMinor"]),
                         ("140", "280"))
        proceeds = posted["investorPrimary"] + posted["investorSecondary"]
        self.assertEqual(expected["investorExitProceedsMinor"], str(proceeds))
        self.assertEqual(expected["investorMoic"], rational(Fraction(proceeds, investment)))  # 8/5
        # 730 days ACT/365F: (8/5)^(1/2) - 1.
        irr = expected["investorIrr"]
        self.assertEqual(irr["status"], "unique")
        self.assertAlmostEqual(irr["annualRate"], (8 / 5) ** 0.5 - 1, places=11)

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        blocked = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())
        blocked = next(c["observed"] for c in blocked["cases"] if c["id"] == "issuer-fees-exceed-cash")
        forgeries = []
        f = deepcopy(good); f["fundingResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["exitWaterfall"]["conservationResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["issuerFundingGapMinor"] = "3"; forgeries.append(f)
        f = deepcopy(good); f["investorIrr"] = None; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["scenarioStatus"] = "forecast"; forgeries.append(f)
        f = deepcopy(good); f["exitWaterfall"]["classes"][0]["election"] = "converted"; forgeries.append(f)
        f = deepcopy(good); f["exitWaterfall"]["classes"] = [r for r in f["exitWaterfall"]["classes"]
                                                             if r["classId"] != "remainingCommon"]; forgeries.append(f)
        f = deepcopy(blocked); f["investorMoic"] = {"numerator": "1", "denominator": "1"}; forgeries.append(f)
        f = deepcopy(blocked); f["issuerFundingGapMinor"] = "0"; forgeries.append(f)
        f = deepcopy(blocked); f["computationStatus"] = "computed"; forgeries.append(f)
        self.assertTrue(self.valid(self.outputs, blocked))
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); del v["investorFeesMinor"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["priceMinorPerUnit"] = "0"; cases.append(v)
        v = deepcopy(self.example["input"]); v["primaryUnits"] = "-1"; cases.append(v)
        v = deepcopy(self.example["input"]); v["capitalizationBasis"] = "fully_diluted"; cases.append(v)
        v = deepcopy(self.example["input"]); v["primaryPreference"]["kind"] = "senior_participating"; cases.append(v)
        v = deepcopy(self.example["input"]); v["primaryPreference"]["preferenceMultiplePpm"] = 1.5; cases.append(v)
        v = deepcopy(self.example["input"]); v["currency"] = "usd"; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    growth_equity(value)
                self.assertIn(raised.exception.code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["primaryUnits"] = "0"; v["secondaryUnits"] = "0"
        expected.append((v, "GROWTH_SHARE_DOMAIN"))
        v = deepcopy(self.example["input"]); v["exitDate"] = "2126-06-01"
        expected.append((v, "GROWTH_PERIOD_BASIS"))
        v = deepcopy(self.example["input"]); v["primaryUnits"] = "0"
        expected.append((v, "NO_PRIMARY_PREFERENCE"))
        v = deepcopy(self.example["input"]); v["primaryPreference"]["participationCapMultiplePpm"] = 500000
        expected.append((v, "INVALID_INTEGER"))
        v = deepcopy(self.example["input"])
        v["primaryPreference"] = {"kind": "none", "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None,
                                  "conversionRight": "not_applicable"}
        expected.append((v, "UNSUPPORTED_PREFERENCE_KIND"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    growth_equity(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.codes)

    def test_secondary_only_round_is_supported_with_no_preference(self):
        v = deepcopy(self.example["input"])
        v["primaryUnits"] = "0"
        v["primaryPreference"] = {"kind": "none", "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None,
                                  "conversionRight": "not_applicable"}
        result = growth_equity(v)
        self.assertTrue(self.valid(self.inputs, v))
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual((result["issuerGrossPrimaryMinor"], result["postRoundUnits"], result["issuerClosingCashMinor"]),
                         ("0", "90", "15"))  # 40 opening - 25 fees; secondary adds no company cash


if __name__ == "__main__":
    unittest.main()
