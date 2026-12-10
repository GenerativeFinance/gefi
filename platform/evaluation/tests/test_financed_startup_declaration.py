"""GF-M31 financed-startup-1.0.0 declaration held to its producer, frozen study and hand arithmetic (#144).

Fictional plans and facilities only: no lender terms, market rates or company data.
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

from gefi_quant.cash import NumericalError, round_even
from gefi_quant.financed_startup import SETTLEMENT_POLICY, financed_startup_model

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "financed-startup-1.0.0"
RESIDUALS = ("receivableResidualMinor", "balanceSheetResidualMinor", "cashResidualMinor",
             "debtCashToProjectionResidualMinor")


def select(value, path):
    for part in path.split("."):
        value = value[int(part)] if isinstance(value, list) else value[part]
    return value


def posted(value):
    return round_even(value.numerator, value.denominator)


class FinancedStartupDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[k], format_checker=FormatChecker())
                                   for k in ("inputSchema", "outputSchema"))
        for checker in (cls.inputs, cls.outputs):
            checker.check_schema(checker.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["sharedCodes"])
        cls.registered = cls.declaration["evidence"]["registered"]
        cls.study = json.loads((PLATFORM / cls.registered["inputs"]["path"]).read_text())
        cls.observed = json.loads((PLATFORM / cls.registered["observations"]["path"]).read_text())

    def valid(self, checker, value):
        return not list(checker.iter_errors(value))

    def refused(self, value):
        with self.assertRaises(NumericalError) as raised:
            financed_startup_model(deepcopy(value))
        return raised.exception

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"], self.declaration["experimentId"],
                          self.declaration["modelDefinitionId"], self.declaration["issue"]),
                         ("unsupported_complete_workload", "deterministic", "GF-M31", "model-startup-financial-model", 144))
        self.assertFalse(set(self.declaration["errors"]["modelCodes"]) & set(self.declaration["errors"]["sharedCodes"]))
        self.assertNotIn("declaration", self.example)

    def test_producer_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{financed_startup_model.__module__}.{financed_startup_model.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.registered
        for item in (producer, *producer["dependencies"], registered["inputs"], registered["observations"],
                     registered["testLog"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        # The frozen study measured exactly these producer bytes and this input file.
        self.assertEqual(self.observed["moduleSha256"], producer["sha256"])
        self.assertEqual(self.observed["inputSha256"], registered["inputs"]["sha256"])
        self.assertEqual((f"gefi_quant.{self.study['module']}", self.study["entry"]),
                         (producer["module"], "financed_startup_model"))
        plan = next(p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())
                    if p["id"] == registered["profile"])
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["unitBinding"]["experimentId"], plan["producer"],
                          plan["modelDefinitionId"], plan["fixtureSha256"], plan["archivedObservationsSha256"]),
                         (producer["version"], self.declaration["experimentId"], producer["entry"],
                          self.declaration["modelDefinitionId"], registered["inputs"]["sha256"],
                          registered["observations"]["sha256"]))
        self.assertEqual(sorted(plan["population"]), sorted(c["id"] for c in self.study["cases"]))

    def test_registered_outcome_is_preserved_as_measured(self):
        observed = self.observed
        self.assertEqual((observed["status"], self.registered["experimentStatus"]), ("passed", "passed"))
        self.assertEqual(observed["experimentStatus"], "not_run")  # per call, separate from the retained outcome
        self.assertEqual((observed["exitCode"], observed["collectedMethods"]), (0, 6))
        self.assertIn("Numerical reference only; full GF-M experiment not_run", observed["limitations"])
        checks = sum(len(c["checks"]) for c in self.study["cases"])
        self.assertEqual((checks, self.registered["referenceChecks"]), (24, 24))
        self.assertEqual((len(observed["cases"]), self.registered["cases"]), (6, 6))
        log = (PLATFORM / self.registered["testLog"]["path"]).read_text()
        self.assertIn("Ran 6 tests", log)
        self.assertTrue(log.rstrip().endswith("OK"))

    def test_admitted_gfm31_protocol_binds_a_different_producer(self):
        protocol = json.loads((PLATFORM / "evaluation/gfm_protocols/GF-M31.json").read_text())
        self.assertEqual(protocol["engine"], "gefi_quant.startup")
        self.assertNotEqual(protocol["engine"], self.declaration["producer"]["module"])
        self.assertNotIn("financed", json.dumps(protocol))
        # No GF-M31 protocol role is claimed for this module; the evidence is the reference study alone.
        self.assertNotIn("gfm_protocols", json.dumps(self.declaration["evidence"]))
        self.assertIn("separate producer", self.registered["admission"])

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_frozen_cases_replay_conform_and_meet_every_hand_check(self):
        observed = {c["id"]: c["observed"] for c in self.observed["cases"]}
        passed_checks, refusals = 0, 0
        for case in self.study["cases"]:
            with self.subTest(case=case["id"]):
                before = deepcopy(case["input"])
                expected = observed[case["id"]]
                # The unresolved policy is also a schema refusal; a short action list is visible only to the producer.
                structural = expected.get("errorCode") == "UNRESOLVED_DEBT_SETTLEMENT_POLICY"
                self.assertEqual(self.valid(self.inputs, case["input"]), not structural)
                if "errorCode" in expected:
                    error = self.refused(case["input"])
                    self.assertEqual({"errorCode": error.code, "field": error.field}, expected)
                    self.assertIn(error.code, self.declaration["errors"]["modelCodes"])
                    for check in case["checks"]:
                        self.assertEqual(expected[check["path"]], check["expected"])
                        passed_checks += 1
                    refusals += 1
                    continue
                result = financed_startup_model(case["input"])
                self.assertEqual(case["input"], before)
                self.assertEqual(result, expected)
                self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])
                for check in case["checks"]:
                    self.assertEqual(select(result, check["path"]), check["expected"])
                    passed_checks += 1
                for row in result["periods"]:
                    for residual in RESIDUALS:
                        self.assertEqual(row[residual], "0")
        self.assertEqual((passed_checks, refusals), (24, 2))

    def test_missed_amortisation_truncates_instead_of_assuming_default_terms(self):
        case = next(c for c in self.study["cases"] if c["id"] == "small-draw-missed-amortization")
        result = financed_startup_model(deepcopy(case["input"]))
        self.assertEqual((result["computationStatus"], result["blockedPeriodIndex"]), ("blocked_default_terms_required", 2))
        self.assertEqual((result["requestedHorizonMonths"], result["computedHorizonMonths"], len(result["periods"]),
                          len(result["projection"]["periods"])), (len(case["input"]["debtActionsByPeriod"]), 2, 2, 2))
        self.assertGreater(int(result["periods"][-1]["debt"]["unpaidMandatoryMinor"]), 0)

    def test_example_reconciles_with_hand_arithmetic(self):
        example = self.example
        self.assertTrue(self.valid(self.inputs, example["input"]))
        before = deepcopy(example["input"])
        result = financed_startup_model(example["input"])
        self.assertEqual(example["input"], before)
        self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])
        # Hand arithmetic, recomputed outside the producer: ACT/360, reference + 2% spread, 1% undrawn fee.
        feb_interest = posted(Fraction(1000 * 80000 * 28, 1_000_000 * 360))
        feb_fee = posted(Fraction(1000 * 10000 * 28, 1_000_000 * 360))
        mar_interest = posted(Fraction(1000 * 80000 * 15, 1_000_000 * 360) + Fraction(1000 * 60000 * 16, 1_000_000 * 360))
        mar_fee = posted(Fraction(1000 * 10000 * 31, 1_000_000 * 360))
        self.assertEqual((feb_interest, feb_fee, mar_interest, mar_fee), (6, 1, 6, 1))
        self.assertEqual(Fraction(1000 * 80000 * 15 + 1000 * 60000 * 16, 1_000_000 * 360), 6)  # exactly 6, no rounding
        revenue, opex = 10 * 100, 1500
        feb_cash = 1000 + 1000 + revenue - opex - feb_interest - feb_fee
        mar_cash = feb_cash + revenue - opex - mar_interest - mar_fee - 500
        feb_equity = 1000 + (revenue - opex - feb_interest - feb_fee)
        mar_equity = feb_equity + (revenue - opex - mar_interest - mar_fee)
        self.assertEqual((feb_cash, mar_cash, feb_equity, mar_equity), (1493, 486, 493, -14))
        self.assertEqual(mar_cash + 0 - 500 - mar_equity, 0)
        p0, p1 = result["periods"]
        self.assertEqual((p0["interestExpenseMinor"], p0["debtFeeExpenseMinor"], p0["closingCashMinor"],
                          p0["closingEquityMinor"]), (str(feb_interest), str(feb_fee), str(feb_cash), str(feb_equity)))
        self.assertEqual((p1["interestExpenseMinor"], p1["debtFeeExpenseMinor"], p1["closingCashMinor"],
                          p1["closingEquityMinor"], p1["closingDebtPrincipalMinor"]),
                         (str(mar_interest), str(mar_fee), str(mar_cash), str(mar_equity), "500"))
        # Every published expectation holds.
        expected = example["expected"]
        self.assertEqual(result["computationStatus"], expected["computationStatus"])
        self.assertEqual(result["additionalFundingToThresholdMinor"], expected["additionalFundingToThresholdMinor"])
        for row, published in zip(result["periods"], expected["periods"], strict=True):
            self.assertEqual({k: row[k] for k in published}, published)
        self.assertEqual([r["debt"]["settlementDate"] for r in result["periods"]], expected["settlementDates"])
        self.assertEqual([[s["startDate"], s["endExclusive"], s["effectiveRatePpm"]]
                          for s in p1["debt"]["facilities"][0]["segments"]], expected["marchSegments"])
        # Debt service is dated on the last calendar day of each month in the shared projection.
        service = [e for r in result["periods"] for e in r["debt"]["cashEvents"] if int(e["amountMinor"]) < 0]
        self.assertEqual([(e["date"], e["amountMinor"]) for e in service], [("2027-02-28", "-7"), ("2027-03-31", "-507")])
        self.assertEqual(result["projection"]["periods"][-1]["closingMinor"], str(mar_cash))

    def test_refusal_example_is_a_declared_producer_refusal(self):
        refusal = self.example["refusal"]
        self.assertTrue(self.valid(self.inputs, refusal["input"]))  # structurally valid; the term is refused
        error = self.refused(refusal["input"])
        self.assertEqual({"errorCode": error.code, "field": error.field}, refusal["error"])
        self.assertEqual(error.code, "MATURITY_PERIOD_BOUNDARY_REQUIRED")
        self.assertIn(error.code, self.declaration["errors"]["modelCodes"])

    def test_forged_outputs_fail_the_schema(self):
        good = financed_startup_model(deepcopy(self.example["input"]))
        self.assertTrue(self.valid(self.outputs, good))
        forgeries = []

        def forge(change):
            value = deepcopy(good)
            change(value)
            forgeries.append(value)

        forge(lambda v: v.update(blockedPeriodIndex=1))
        forge(lambda v: v.update(computationStatus="blocked_default_terms_required"))
        forge(lambda v: v.update(modelVersion="financed-startup-1.0.1"))
        forge(lambda v: v.update(experimentStatus="passed"))
        forge(lambda v: v.update(debtSettlementPolicy="start_of_period_settlement"))
        forge(lambda v: v.update(registeredAttempt="GF-M31"))
        forge(lambda v: v.pop("forecastError"))
        forge(lambda v: v["periods"][0].update(balanceSheetResidualMinor="1"))
        forge(lambda v: v["periods"][0].update(debtCashToProjectionResidualMinor="-1"))
        forge(lambda v: v["periods"][0].update(interestExpenseMinor="-6"))
        forge(lambda v: v["periods"][0].pop("debt"))
        forge(lambda v: v["periods"][0]["debt"]["facilities"][0].update(sweepPrincipalPaidMinor="5"))
        forge(lambda v: v["periods"][0]["debt"]["facilities"][0].update(principalResidualMinor="2"))
        forge(lambda v: v["periods"][0]["debt"].update(cashEventAdapterVersion="intramonth-1.0.0"))
        forge(lambda v: v["projection"].update(reconciliationResidualMinor="3"))
        for value in forgeries:
            self.assertFalse(self.valid(self.outputs, value))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []

        def case(change, code):
            value = deepcopy(base)
            change(value)
            cases.append((value, code))

        facility = lambda v: v["facilities"][0]  # noqa: E731
        action = lambda v: v["debtActionsByPeriod"][0][0]  # noqa: E731
        case(lambda v: v.update(debtSettlementPolicy="start_of_period_settlement"), "UNRESOLVED_DEBT_SETTLEMENT_POLICY")
        case(lambda v: v["operating"].update(financingPolicy="equity_only_no_debt"), "FINANCING_POLICY_REQUIRED")
        case(lambda v: v.pop("reserveCashMinor"), "INPUT_FIELDS")
        case(lambda v: v.update(extra=1), "INPUT_FIELDS")
        case(lambda v: v.update(facilities=[]), "FACILITY_LIMIT")
        case(lambda v: v.update(facilities=[deepcopy(v["facilities"][0]) for _ in range(21)]), "FACILITY_LIMIT")
        case(lambda v: v.update(reserveCashMinor="-1"), "NEGATIVE_DOMAIN")
        case(lambda v: facility(v).update(covenant="none"), "INPUT_FIELDS")
        case(lambda v: facility(v).update(kind="bond"), "FACILITY_TERMS")
        case(lambda v: facility(v).update(prepayAllowed="yes"), "FACILITY_TERMS")
        case(lambda v: facility(v).update(prepaymentFeePolicy="make_whole"), "UNSUPPORTED_FACILITY_CLAUSE")
        case(lambda v: facility(v).update(interestCapitalization="pik"), "UNSUPPORTED_FACILITY_CLAUSE")
        case(lambda v: facility(v).update(arrearsPolicy="accrue_default_interest"), "UNSUPPORTED_FACILITY_CLAUSE")
        case(lambda v: facility(v).update(priority=20), "INVALID_INTEGER")
        case(lambda v: facility(v).update(spreadPpm=-1), "INVALID_INTEGER")
        case(lambda v: facility(v).update(dayCount="30/360"), "UNSUPPORTED_DAY_COUNT")
        case(lambda v: facility(v).update(commitmentMinor="2,000"), "INVALID_AMOUNT")
        case(lambda v: facility(v).update(maturityDate="2030-02-30"), "INVALID_DATE")
        case(lambda v: facility(v).update(ratePath=[]), "RATE_PATH_LIMIT")
        case(lambda v: action(v).update(drawMinor="01"), "INVALID_AMOUNT")
        case(lambda v: action(v).update(note="x"), "INPUT_FIELDS")
        case(lambda v: action(v).update(scheduledPrincipalMinor="-5"), "NEGATIVE_DOMAIN")
        for value, code in cases:
            with self.subTest(code=code):
                self.assertFalse(self.valid(self.inputs, value))
                error = self.refused(value)
                self.assertEqual(error.code, code)
                self.assertIn(error.code, self.codes)
        self.assertEqual(len(cases), 22)

    def test_producer_only_refusals_map_to_declared_codes(self):
        base = self.example["input"]
        cases = []

        def case(change, code):
            value = deepcopy(base)
            change(value)
            cases.append((value, code))

        facility = lambda v: v["facilities"][0]  # noqa: E731
        second = lambda v: {**deepcopy(v["facilities"][0]), "id": "term", "priority": 1, "drawPolicy": "none",  # noqa: E731
                            "commitmentMinor": "0"}
        case(lambda v: v["debtActionsByPeriod"].pop(), "ONE_DEBT_ACTION_SET_PER_PERIOD_REQUIRED")
        case(lambda v: v["debtActionsByPeriod"][0].append(deepcopy(v["debtActionsByPeriod"][0][0])), "FACILITY_ACTIONS_REQUIRED")
        case(lambda v: v["debtActionsByPeriod"][1][0].update(facilityId="unknown"), "FACILITY_ACTION_ID")
        case(lambda v: v["facilities"].append({**second(v), "id": "revolver"}), "FACILITY_ID")
        case(lambda v: v["facilities"].append({**second(v), "priority": 0}), "AMBIGUOUS_PRIORITY")
        case(lambda v: facility(v).update(openingPrincipalMinor="2001"), "COMMITMENT_EXCEEDED")
        case(lambda v: facility(v)["ratePath"].reverse(), "RATE_PATH_ORDER")
        case(lambda v: facility(v)["ratePath"][0].update(effectiveDate="2027-02-02"), "MISSING_OPENING_RATE")
        case(lambda v: facility(v).update(referenceFloorPpm=-1000000, spreadPpm=0,
                                          ratePath=[{"effectiveDate": "2027-01-01", "referenceRatePpm": -10000}]),
             "NEGATIVE_COUPON_TERMS_REQUIRED")
        case(lambda v: facility(v).update(drawPolicy="none"), "DRAW_NOT_PERMITTED")
        case(lambda v: facility(v).update(maturityDate="2027-02-01", openingPrincipalMinor="10"), "DEFAULT_TERMS_REQUIRED")
        case(lambda v: facility(v).update(maturityDate="2027-02-14"), "MATURITY_PERIOD_BOUNDARY_REQUIRED")
        case(lambda v: facility(v).update(commitmentMinor="9223372036854775808"), "AMOUNT_RANGE")
        for value, code in cases:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                error = self.refused(value)
                self.assertEqual(error.code, code)
                self.assertIn(error.code, self.codes)
        self.assertEqual(len(cases), 13)

    def test_settlement_policy_constant_matches_the_producer(self):
        self.assertEqual(self.declaration["inputSchema"]["properties"]["debtSettlementPolicy"]["const"], SETTLEMENT_POLICY)
        self.assertEqual(self.declaration["outputSchema"]["properties"]["debtSettlementPolicy"]["const"], SETTLEMENT_POLICY)


if __name__ == "__main__":
    unittest.main()
