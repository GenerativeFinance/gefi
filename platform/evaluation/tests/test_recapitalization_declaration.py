"""Verify the GF-M27 funding-priority declaration and its historical boundary."""

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gfm_experiments import run_experiment
from gefi_quant.cash import NumericalError
from gefi_quant.recapitalization import recapitalization_funding_priority

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/recapitalization-1.1.0.json").read_text())
HISTORICAL = DECLARATION["evidence"]["historical"]


def worked_input(operating_cash_flow):
    case = json.loads((ENGINE / "tests/recapitalization-fixtures.json").read_text())["cases"][0]
    supplied = deepcopy(case["input"])
    supplied["proposedDebt"]["periods"][0]["operatingCashFlowMinor"] = operating_cash_flow
    return supplied


class RecapitalizationDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs, cls.outputs = (
            Draft202012Validator(DECLARATION[key], format_checker=FormatChecker())
            for key in ("inputSchema", "outputSchema")
        )
        cls.inputs.check_schema(cls.inputs.schema)
        cls.outputs.check_schema(cls.outputs.schema)

    def test_preserves_registered_historical_identity_and_controlled_errors(self):
        producer = DECLARATION["producer"]
        entry = recapitalization_funding_priority
        self.assertEqual(producer["entry"], f"{entry.__module__}.{entry.__name__}")
        for file in (producer, *producer["dependencies"], HISTORICAL["protocol"],
                     HISTORICAL["inputs"], HISTORICAL["observations"]):
            with self.subTest(path=file["path"]):
                self.assertEqual(sha256((PLATFORM / file["path"]).read_bytes()).hexdigest(), file["sha256"])

        rows = replay(HISTORICAL["profile"])
        self.assertEqual(len(rows), 6)
        for row in rows:
            with self.subTest(case=row["id"]):
                self.inputs.validate(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        entry(row["input"])
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                else:
                    self.assertEqual(row["observed"]["modelVersion"], HISTORICAL["version"])
                    self.outputs.validate(entry(row["input"]))
        report = run_experiment("GF-M27")
        self.assertEqual(report["protocolSha256"], HISTORICAL["protocol"]["sha256"])
        self.assertEqual((report["population"]["referenceCases"], report["population"]["modelExecutions"],
                          report["status"], report["proof"], report["privacy"]),
                         (6, 9, "passed", "not_run", "not_run"))

    def test_withholding_and_unpaid_interest_are_separate_worked_outcomes(self):
        for operating, status, closing, paid, unpaid in (
            ("-50", "computed", "35", "20", "0"),
            ("-1000", "blocked_debt_funding", "-895", "0", "20"),
        ):
            supplied = worked_input(operating)
            with self.subTest(status=status):
                self.inputs.validate(supplied)
                result = recapitalization_funding_priority(supplied)
                self.outputs.validate(result)
                self.assertEqual(result["experimentStatus"], DECLARATION["evidence"]["revised"]["experimentStatus"])
                self.assertEqual(result["computationStatus"], status)
                self.assertTrue(result["distributionWithheldForDebtFunding"])
                self.assertEqual((result["requestedDistributionMinor"], result["distributionMinor"],
                                  result["unfulfilledDistributionMinor"], result["retainedCashMinor"]),
                                 ("100", "0", "100", "105"))
                period = result["debtSchedule"]["periods"][0]
                facility = period["facilities"][0]
                self.assertEqual((period["closingCashMinor"], facility["interestDueMinor"],
                                  facility["interestPaidMinor"], facility["unpaidInterestMinor"]),
                                 (closing, "20", paid, unpaid))

                with self.assertRaises(ValidationError):
                    self.outputs.validate({**result, "distributionMinor": "100"})

    def test_preserves_undefined_accrual_and_signed_cash_types(self):
        supplied = worked_input("0")
        supplied.update(equityInjectionMinor="200", covenantEbitdaMinor="0")
        supplied["proposedDebt"]["facilities"][0].update(commitmentMinor="0", openingPrincipalMinor="0")
        self.inputs.validate(supplied)
        result = recapitalization_funding_priority(supplied)
        self.outputs.validate(result)
        accrual = result["debtSchedule"]["periods"][0]["facilities"][0]["annualizedAccrualCost"]
        self.assertEqual(accrual, {"status": "undefined", "reason": "no_borrowed_principal",
                                   "numerator": None, "denominator": None, "unit": "annual_ratio"})
        self.assertIsNone(result["netLeverage"])
        self.assertIsNone(result["suppliedCovenantHeadroom"])
        with self.assertRaises(ValidationError):
            self.inputs.validate({**supplied, "openingCashMinor": 20})
