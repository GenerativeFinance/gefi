"""Check the versioned GF-M44 cash and financing boundary."""

from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gfm_experiments import run_experiment
from gefi_quant.cash import NumericalError
from gefi_quant.renewable import renewable_v1_1
from s03_reference_cases_infrastructure import wind_farm
from test_m44_renewable_acceptance import construction_case, renewable_input

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/renewable-1.1.0.json").read_text())
HISTORICAL = DECLARATION["evidence"]["historical"]


class RenewableDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs, cls.outputs = (
            Draft202012Validator(DECLARATION[key], format_checker=FormatChecker())
            for key in ("inputSchema", "outputSchema")
        )
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def declared_run(self, supplied):
        self.inputs.validate(supplied)
        result = renewable_v1_1(supplied)
        self.outputs.validate(result)
        self.assertEqual(result["modelVersion"], DECLARATION["producer"]["version"])
        self.assertEqual(result["experimentStatus"], DECLARATION["evidence"]["revised"]["experimentStatus"])
        return result

    def test_original_experiment_and_archived_outcomes_keep_their_identities(self):
        source = DECLARATION["producer"]
        self.assertEqual(source["entry"], f"{renewable_v1_1.__module__}.{renewable_v1_1.__name__}")
        for item in (source, *source["dependencies"], HISTORICAL["inputs"],
                     HISTORICAL["observations"], HISTORICAL["protocol"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        report = run_experiment("GF-M44")
        self.assertEqual(report["protocolSha256"], HISTORICAL["protocol"]["sha256"])
        self.assertEqual((report["population"]["referenceCases"], report["population"]["modelExecutions"],
                          report["status"], report["proof"], report["privacy"]),
                         (6, 11, "passed", "not_run", "not_run"))
        for row in replay(HISTORICAL["profile"]):
            with self.subTest(case=row["id"]):
                previous = row["observed"]
                if "errorCode" in previous:
                    with self.assertRaises(NumericalError) as error:
                        renewable_v1_1(row["input"])
                    self.assertEqual(error.exception.code, previous["errorCode"])
                else:
                    self.assertEqual(previous["modelVersion"], HISTORICAL["version"])
                    self.assertEqual(self.declared_run(row["input"]),
                                     {**previous, "modelVersion": DECLARATION["producer"]["version"]})

    def test_declared_finance_states_keep_construction_and_terminal_debt_visible(self):
        case = construction_case()
        case["commercialOperationDate"] = "2026-01-31"
        paid = self.declared_run(case)
        self.assertEqual((paid["generation"][0]["activeHours"],
                          paid["projectFinance"]["periods"][0]["debt"]["facilities"][0]["interestPaidMinor"]),
                         (0, "12"))
        case["project"]["openingCashMinor"] = "0"
        unfunded = self.declared_run(case)
        self.assertEqual(unfunded["computationStatus"], "blocked_default_terms_required")
        self.assertEqual(unfunded["projectFinance"]["sponsorIrr"]["status"], "unavailable")
        self.assertEqual(unfunded["projectFinance"]["periods"][0]["debt"]["facilities"][0]["unpaidInterestMinor"], "12")

        terminal = wind_farm()
        terminal["project"]["facilities"][0]["maturityDate"] = "2029-01-01"
        terminal["project"]["periods"][1]["debtActions"][0]["scheduledPrincipalMinor"] = "5000000"
        result = self.declared_run(terminal)
        self.assertEqual((result["computationStatus"], result["projectFinance"]["debtTailMinor"]),
                         ("blocked_terminal_debt", "5000000"))

    def test_signed_settlement_and_realized_credit_rules(self):
        case = renewable_input()
        case["intervals"][0].update(contractSharePpm=0, realizedCreditCashMinor="0")
        result = self.declared_run(case)
        self.assertEqual((result["generation"][0]["electricitySettlementMinor"],
                          result["projectFinance"]["periods"][0]["cfadsMinor"]), ("-7884", "-7884"))
        case["commercialOperationDate"] = "2025-01-01"
        case["intervals"][0].update(outageHours=0, realizedCreditCashMinor="100")
        self.inputs.validate(case)
        with self.assertRaisesRegex(NumericalError, "CREDIT_WITHOUT_OPERATION"):
            renewable_v1_1(case)
