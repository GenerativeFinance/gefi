"""Check contract selection against the independently reviewed GF-M50 fixtures."""

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATIONS = ENGINE / "declarations"
sys.path.insert(0, str(ENGINE))

from gefi_quant.cash import NumericalError
from gefi_quant.securitization import VERSION, model_securitization, stress_securitization


def load(path):
    return json.loads(path.read_text())


def validator(schema):
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


class SecuritizationWaterfallDeclarationTests(unittest.TestCase):
    def setUp(self):
        self.waterfall = load(DECLARATIONS / "securitization-waterfall-1.1.0.json")
        self.stress = load(DECLARATIONS / "securitization-stress-1.1.0.json")
        self.evidence = self.waterfall["evidence"]["referenceStudy"]
        self.cases = load(PLATFORM / self.evidence["fixture"])["cases"]
        self.waterfall_input = validator(self.waterfall["inputSchema"])
        self.waterfall_output = validator(self.waterfall["outputSchema"])

    def test_primary_and_supplemental_declarations_select_different_entries(self):
        primary, supplemental = (value["producer"] for value in (self.waterfall, self.stress))
        self.assertEqual((self.waterfall["experimentId"], self.stress["experimentId"]), ("GF-M50-WF", "GF-M50-SC"))
        self.assertEqual(self.waterfall["modelDefinitionId"], self.stress["modelDefinitionId"])
        self.assertEqual(primary["modelVersionId"], "securitization-waterfall-1_1_0")
        self.assertEqual(supplemental["modelVersionId"], "securitization-1_1_0")
        self.assertEqual(primary["implementationVersion"], VERSION)
        self.assertEqual(primary["sha256"], supplemental["sha256"])
        for entry, producer in ((primary, model_securitization), (supplemental, stress_securitization)):
            self.assertEqual(entry["entry"], f"{producer.__module__}.{producer.__name__}")

        stress_case = load(PLATFORM / "docs/financial/examples/gfm50-sc-stress-worked.json")
        stress_input = validator(self.stress["inputSchema"])
        stress_input.validate(stress_case["input"])
        with self.assertRaises(ValidationError):
            self.waterfall_input.validate(stress_case["input"])
        with self.assertRaises(ValidationError):
            self.waterfall_output.validate(stress_case["output"])
        for case in self.cases:
            with self.subTest(case=case["id"]):
                self.waterfall_input.validate(case["input"])
                with self.assertRaises(ValidationError):
                    stress_input.validate(case["input"])

    def test_pins_reviewed_population_and_producer_bytes(self):
        producer = self.waterfall["producer"]
        for pin in (producer, *producer["dependencies"]):
            self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"], pin["path"])
        for field in ("protocol", "fixture"):
            self.assertEqual(sha256((PLATFORM / self.evidence[field]).read_bytes()).hexdigest(), self.evidence[f"{field}Sha256"])
        protocol = load(PLATFORM / self.evidence["protocol"])
        self.assertEqual(protocol["experimentId"], self.waterfall["experimentId"])
        self.assertEqual(protocol["producer"]["version"], producer["implementationVersion"])
        self.assertEqual(protocol["dataSplit"]["test"], [case["id"] for case in self.cases])

    def test_reviewed_outputs_keep_dates_units_and_unavailable_values(self):
        stress_output = validator(self.stress["outputSchema"])
        refusals = {"recovery-before-default": "RECOVERY_BEFORE_DEFAULT", "double-recovery": "DOUBLE_RECOVERY"}
        outputs = {}
        for case in self.cases:
            case_id, inputs = case["id"], case["input"]
            with self.subTest(case=case_id):
                if case_id in refusals:
                    with self.assertRaisesRegex(NumericalError, refusals[case_id]):
                        model_securitization(inputs)
                    continue
                result = model_securitization(inputs)
                self.waterfall_output.validate(result)
                with self.assertRaises(ValidationError):
                    stress_output.validate(result)
                self.assertEqual((result["currency"], result["minorDigits"]), (inputs["currency"], inputs["minorDigits"]))
                self.assertEqual([row["date"] for row in result["periods"]], [row["date"] for row in inputs["pool"]["periods"]])
                self.assertEqual(result["modelVersion"], VERSION)
                outputs[case_id] = result

        total_loss = outputs["total_loss_then_delayed_recovery_reimburses_senior"]
        self.assertIsNone(total_loss["periods"][0]["tranches"][0]["creditEnhancement"])
        self.assertIsNone(total_loss["tranches"][1]["weightedAverageLifeYears"])
        self.assertEqual(total_loss["tranches"][1]["realisedYield"], {
            "status": "unavailable", "reason": "PRICE_AND_DATED_IRR_POLICY_REQUIRED",
        })
        priced = outputs["pro_rata_until_cumulative_loss_trigger_with_realised_yield"]
        self.assertTrue(any(row["realisedYield"]["status"] == "unique" for row in priced["tranches"]))

    def test_missing_inputs_and_wrong_amount_or_date_representations_are_rejected(self):
        for invalid_fields in ({"date": "2028-02-30"}, {"interestMinor": None}, {"defaultMinor": 0},
                               {"scheduledPrincipalMinor": "0100"}, {"recoveries": None}):
            with self.subTest(fields=invalid_fields):
                config = deepcopy(self.cases[0]["input"])
                config["pool"]["periods"][0].update(invalid_fields)
                with self.assertRaises(ValidationError):
                    self.waterfall_input.validate(config)
        config = deepcopy(self.cases[0]["input"])
        del config["pool"]["periods"][0]["prepaymentMinor"]
        with self.assertRaises(ValidationError):
            self.waterfall_input.validate(config)
        config["pool"]["periods"][0]["prepaymentMinor"] = "0"
        config["pool"]["periods"][0]["date"] = config["closingDate"]
        self.waterfall_input.validate(config)
        with self.assertRaisesRegex(NumericalError, "PERIOD_DATE_ORDER"):
            model_securitization(config)
