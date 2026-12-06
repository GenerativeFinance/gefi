"""Versioned separation contracts, frozen evidence and independent worked money."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gefi_quant.carve_out import carve_out
from gefi_quant.cash import NumericalError
from gefi_quant.spin_off import spin_off

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
MODELS = {"spin-off": spin_off, "carve-out": carve_out}


class SeparationDeclarations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declarations = {}
        cls.examples = {}
        cls.validators = {}
        for name in MODELS:
            declaration = json.loads((ENGINE / f"declarations/{name}-1.0.0.json").read_text())
            cls.declarations[name] = declaration
            cls.examples[name] = json.loads((PLATFORM / f"docs/financial/examples/{name}-worked-example.json").read_text())
            cls.validators[name] = tuple(Draft202012Validator(declaration[key], format_checker=FormatChecker())
                                         for key in ("inputSchema", "outputSchema"))
            for validator in cls.validators[name]:
                validator.check_schema(validator.schema)

    def test_source_protocol_and_every_frozen_observation_are_bound(self):
        for name, entry in MODELS.items():
            declaration = self.declarations[name]
            producer = declaration["producer"]
            self.assertEqual(producer["entry"], f"{entry.__module__}.{entry.__name__}")
            registered = declaration["evidence"]["registered"]
            protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
            self.assertEqual(declaration["modelDefinitionId"], protocol["modelDefinitionId"])
            self.assertEqual(declaration["experimentId"], protocol["experimentId"])
            for item in (producer, *producer["dependencies"], registered["protocol"],
                         registered["inputs"], registered["observations"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
            inputs, outputs = self.validators[name]
            rows = replay(registered["profile"])
            self.assertEqual(len(rows), 6 if name == "spin-off" else 7)
            for row in rows:
                with self.subTest(model=name, case=row["id"]):
                    before = deepcopy(row["input"])
                    if "errorCode" in row["observed"]:
                        with self.assertRaises(NumericalError) as error:
                            entry(row["input"])
                        self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                        self.assertIn(error.exception.code, declaration["errors"]["modelCodes"] + declaration["errors"]["sharedCodes"])
                    else:
                        inputs.validate(row["input"])
                        outputs.validate(row["observed"])
                        self.assertEqual(row["observed"]["modelVersion"], producer["version"])
                        self.assertEqual(entry(row["input"]), row["observed"])
                    self.assertEqual(row["input"], before)

    def test_complete_hand_worked_outputs_and_input_immutability(self):
        for name, entry in MODELS.items():
            example = self.examples[name]
            supplied = deepcopy(example["input"])
            inputs, outputs = self.validators[name]
            inputs.validate(supplied)
            outputs.validate(example["expected"])
            observed = entry(supplied)
            outputs.validate(observed)
            self.assertEqual(observed, example["expected"])
            self.assertEqual(supplied, example["input"])
            # Independent integer reconciliation, not the producer's residual field.
            separation = observed if name == "spin-off" else observed["separation"]
            row = separation["periods"][0]
            self.assertEqual(int(row["parentOperatingCashMinor"]), 600 - 300 - 70 - 5 + 20)
            self.assertEqual(int(row["spinOperatingCashMinor"]), 400 - 200 - 20 - 30 - 15 - 20)
            self.assertEqual(int(row["parentClosingCashMinor"]) + int(row["spinClosingCashMinor"]), 400 - 40)

    def test_canonical_money_required_fields_and_calendar_validation(self):
        inputs, _ = self.validators["spin-off"]
        base = self.examples["spin-off"]["input"]
        for invalid in (None, 1, True, float("inf"), "1.5", "1e3", "-0", "01"):
            supplied = deepcopy(base)
            supplied["parentOpeningCashMinor"] = invalid
            with self.subTest(value=invalid):
                with self.assertRaises(ValidationError):
                    inputs.validate(supplied)
                with self.assertRaises(NumericalError):
                    spin_off(supplied)
        for field in ("history", "pools", "periods"):
            supplied = deepcopy(base)
            del supplied[field]
            with self.assertRaises(ValidationError):
                inputs.validate(supplied)
        supplied = deepcopy(base)
        supplied["transitionStartDate"] = "2026-02-29"
        with self.assertRaises(ValidationError):
            inputs.validate(supplied)
        with self.assertRaises(NumericalError):
            spin_off(supplied)

    def test_leap_day_overlap_and_half_even_fee_do_not_change_combined_cash(self):
        supplied = deepcopy(self.examples["spin-off"]["input"])
        supplied.update(historicalPeriodStart="2023-01-01", historicalPeriodEndExclusive="2024-01-01",
                        transitionStartDate="2024-02-29", transitionEndExclusive="2024-03-01")
        supplied["periods"][0].update(startDate="2024-02-28", endExclusive="2024-03-01", fullPeriodTransitionFeeMinor="5")
        self.validators["spin-off"][0].validate(supplied)
        observed = spin_off(supplied)
        self.validators["spin-off"][1].validate(observed)
        row = observed["periods"][0]
        # One of two days: 5/2=2.5, rounded half-even to2.
        self.assertEqual((row["transitionFeeMinor"], row["parentOperatingCashMinor"], row["spinOperatingCashMinor"]),
                         ("2", "227", "133"))
        self.assertEqual(int(row["parentOperatingCashMinor"]) + int(row["spinOperatingCashMinor"]), 360)

    def test_zero_forecast_pool_does_not_erase_historical_allocation(self):
        supplied = deepcopy(self.examples["spin-off"]["input"])
        outcome = supplied["periods"][0]["poolOutcomes"][0]
        outcome.update({key: "0" for key in outcome if key != "poolId"})
        observed = spin_off(supplied)
        self.validators["spin-off"][1].validate(observed)
        self.assertEqual(observed["historicalAllocations"][0]["spinAllocatedMinor"], "40")
        row = observed["periods"][0]
        self.assertEqual((row["parentOperatingCashMinor"], row["spinOperatingCashMinor"]), ("315", "135"))
        self.assertEqual((row["unseparatedOperatingCashMinor"], row["documentedSeparationAdjustmentMinor"]), ("500", "-50"))

    def test_negative_cash_is_a_preserved_blocked_result(self):
        for name, entry in MODELS.items():
            supplied = deepcopy(self.examples[name]["input"])
            separation = supplied if name == "spin-off" else supplied["separation"]
            separation["parentOpeningCashMinor"] = "-246"
            self.validators[name][0].validate(supplied)
            observed = entry(supplied)
            self.validators[name][1].validate(observed)
            self.assertEqual(observed["computationStatus"], "blocked_funding")
            result = observed if name == "spin-off" else observed["separation"]
            self.assertEqual((result["periods"][0]["parentClosingCashMinor"], result["periods"][0]["parentFundingGapMinor"]),
                             ("-1", "1"))

    def test_unmapped_ledger_is_unavailable_and_mapped_perimeters_are_reconciled(self):
        example = deepcopy(self.examples["carve-out"]["input"])
        example["ledgerLines"].append({"id": "unknown", "kind": "cost", "perimeter": "unmapped", "poolId": None, "amountMinor": "5"})
        inputs, outputs = self.validators["carve-out"]
        inputs.validate(example)
        observed = carve_out(example)
        outputs.validate(observed)
        self.assertEqual((observed["computationStatus"], observed["unmappedLedgerIds"], observed["unresolvedDiligenceCount"]),
                         ("blocked_unmapped_ledger", ["unknown"], 2))
        self.assertIsNone(observed["columns"])
        self.assertIsNone(observed["separation"])
        with self.assertRaises(ValidationError):
            outputs.validate({**observed, "columns": self.examples["carve-out"]["expected"]["columns"]})
        example = deepcopy(self.examples["carve-out"]["input"])
        example["ledgerLines"][0]["amountMinor"] = "599"
        with self.assertRaises(NumericalError) as error:
            carve_out(example)
        self.assertEqual(error.exception.code, "LEDGER_PERIMETER_RECONCILIATION")
