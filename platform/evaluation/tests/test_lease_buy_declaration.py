"""Lease economic-cost contract; accounting/tax/option value remain separate."""
from copy import deepcopy
from datetime import date, timedelta
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.lease_buy import lease_vs_buy

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/lease-buy-1.0.0.json").read_text())
EXAMPLE = json.loads((PLATFORM / "docs/financial/examples/lease-buy-worked-example.json").read_text())


def rational(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class LeaseBuyDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs, cls.outputs = (Draft202012Validator(DECLARATION[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def test_binds_existing_producer_protocol_and_six_frozen_cases(self):
        producer = DECLARATION["producer"]
        registered = DECLARATION["evidence"]["registered"]
        self.assertEqual(producer["entry"], f"{lease_vs_buy.__module__}.{lease_vs_buy.__name__}")
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual(DECLARATION["modelDefinitionId"], protocol["modelDefinitionId"])
        rows = replay(registered["profile"])
        self.assertEqual(len(rows), 6)
        for row in rows:
            supplied = deepcopy(row["input"])
            with self.subTest(case=row["id"]):
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        lease_vs_buy(supplied)
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                else:
                    self.inputs.validate(supplied)
                    observed = lease_vs_buy(supplied)
                    self.outputs.validate(observed)
                    self.assertEqual(observed, row["observed"])
                self.assertEqual(supplied, row["input"])

    def test_full_worked_output_matches_independent_discounting(self):
        supplied = deepcopy(EXAMPLE["input"])
        self.inputs.validate(supplied)
        observed = lease_vs_buy(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed, EXAMPLE["expected"])
        self.assertEqual(rational(observed["leasePresentCostExactMinor"]), Fraction(110) / Fraction(11, 10))
        self.assertEqual(rational(observed["buyPresentCostExactMinor"]), 100 - Fraction(22) / Fraction(11, 10))
        self.assertEqual(supplied, EXAMPLE["input"])

    def test_ranking_uses_exact_cost_even_when_both_display_as_zero(self):
        supplied = deepcopy(EXAMPLE["input"])
        supplied.update(purchaseCostMinor="0", purchaseResidualMinor="0", discountRatePpmPerPeriod=1_000_000)
        supplied["periods"][0]["leasePaymentMinor"] = "1"
        observed = lease_vs_buy(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed["leasePresentCostExactMinor"], {"numerator": "1", "denominator": "2"})
        self.assertEqual((observed["leasePresentCostMinor"], observed["buyPresentCostMinor"], observed["lowerPresentCost"]),
                         ("0", "0", "buy"))

    def test_termination_preserves_refund_and_equivalent_replacement_cost(self):
        cases = json.loads((ENGINE / "tests/lease-buy-fixtures.json").read_text())["cases"]
        supplied = deepcopy(cases[2]["input"])
        self.inputs.validate(supplied)
        observed = lease_vs_buy(supplied)
        self.outputs.validate(observed)
        self.assertEqual([row["leaseCostMinor"] for row in observed["cashFlows"]], ["30", "90", "50"])
        self.assertEqual(observed["leasePresentCostMinor"], str(30 + 100 + 20 - 30 + 50))
        self.assertEqual(observed["breakEvenTerminalResidualExactMinor"], {"numerator": "30", "denominator": "1"})
        supplied["periods"][1]["leasePaymentMinor"] = "1"
        with self.assertRaises(NumericalError) as error:
            lease_vs_buy(supplied)
        self.assertEqual(error.exception.code, "LEASE_PAYMENTS_AFTER_TERMINATION")

    def test_exact_ratios_are_not_limited_to_minor_unit_integer_width(self):
        supplied = deepcopy(EXAMPLE["input"])
        supplied.update(periodDays=1, discountRatePpmPerPeriod=333333, purchaseResidualMinor="0")
        opening = date.fromisoformat(supplied["valuationDate"])
        supplied["periods"] = [{"date": (opening + timedelta(days=i)).isoformat(), "leasePaymentMinor": "1",
                                "leaseMaintenanceMinor": "0", "replacementServiceMinor": "0", "buyMaintenanceMinor": "0"}
                               for i in range(1, 21)]
        self.inputs.validate(supplied)
        observed = lease_vs_buy(supplied)
        self.outputs.validate(observed)
        expected = sum((Fraction(1_000_000, 1_333_333) ** i for i in range(1, 21)), Fraction(0))
        self.assertEqual(rational(observed["leasePresentCostExactMinor"]), expected)
        self.assertGreater(len(observed["leasePresentCostExactMinor"]["denominator"]), 19)

    def test_leap_day_grid_missing_money_and_policy_are_explicit(self):
        supplied = deepcopy(EXAMPLE["input"])
        supplied.update(valuationDate="2024-02-28", periodDays=1)
        supplied["periods"][0]["date"] = "2024-02-29"
        self.inputs.validate(supplied)
        self.outputs.validate(lease_vs_buy(supplied))
        for mutate in (lambda c: c.pop("economicPolicy"), lambda c: c.update(economicPolicy="assume_us_tax"),
                       lambda c: c.update(purchaseCostMinor=None), lambda c: c.update(purchaseCostMinor=100),
                       lambda c: c.update(purchaseCostMinor="-1"), lambda c: c.update(purchaseCostMinor="1e2"),
                       lambda c: c["periods"][0].update(date="2026-02-29")):
            changed = deepcopy(EXAMPLE["input"])
            mutate(changed)
            with self.assertRaises(ValidationError):
                self.inputs.validate(changed)
            with self.assertRaises(NumericalError):
                lease_vs_buy(changed)
        observed = lease_vs_buy(EXAMPLE["input"])
        with self.assertRaises(ValidationError):
            self.outputs.validate({**observed, "accounting": {"status": "reconciled"}})
