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
from gefi_quant.recapitalization_scenarios import recapitalization_scenarios

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/recapitalization-1.1.0.json").read_text())
HISTORICAL = DECLARATION["evidence"]["historical"]
RATE_SWEEP = ENGINE / "tests/reference_studies/recapitalization-rate-sweep-2026-12-07-observed.json"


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

    def assert_funding_bridge(self, supplied, result):
        self.outputs.validate(result)
        old_principal = sum(int(facility["principalMinor"]) for facility in supplied["oldFacilities"])
        closeout_charges = sum(int(facility[field]) for facility in supplied["oldFacilities"]
                               for field in ("accruedInterestMinor", "prepaymentFeeMinor"))
        principal = {facility["id"]: int(facility["openingPrincipalMinor"])
                     for facility in supplied["proposedDebt"]["facilities"]}
        sources = int(supplied["openingCashMinor"]) + int(supplied["equityInjectionMinor"]) + sum(principal.values())
        fees = int(supplied["transactionFeesMinor"])
        mandatory = old_principal + closeout_charges + fees
        paid = int(result["distributionMinor"])
        gap = int(result["fundingGapMinor"])
        retained = int(result["retainedCashMinor"])
        reserve = int(supplied["proposedDebt"]["reserveCashMinor"])
        requested = int(supplied["requestedDistributionMinor"])
        self.assertEqual((int(result["oldPrincipalMinor"]), int(result["payoffMinor"]), int(result["transactionFeesMinor"])),
                         (old_principal, old_principal + closeout_charges, fees))
        self.assertEqual((int(result["newPrincipalMinor"]), int(result["sourcesMinor"])), (sum(principal.values()), sources))
        self.assertEqual(gap, max(0, mandatory - sources))
        self.assertEqual(sources + gap, mandatory + paid + retained)
        self.assertEqual(requested, paid + int(result["unfulfilledDistributionMinor"]))
        self.assertLessEqual(paid, min(requested, max(0, sources - mandatory - reserve)))

        schedule = result["debtSchedule"]
        if schedule is None:
            self.assertGreater(gap, 0)
            return
        cash = retained
        event_ids = set()
        for index, period in enumerate(schedule["periods"]):
            self.assertEqual(int(period["openingCashMinor"]), cash)
            operating = int(supplied["proposedDebt"]["periods"][index]["operatingCashFlowMinor"])
            self.assertEqual(int(period["operatingCashFlowMinor"]), operating)
            facilities = period["facilities"]
            self.assertEqual(len(facilities), len(principal))
            self.assertEqual({f["facilityId"]: int(f["openingPrincipalMinor"]) for f in facilities}, principal)
            draws = sum(int(f["drawMinor"]) for f in facilities)
            service = 0
            for facility in facilities:
                amortization = int(facility["mandatoryPrincipalPaidMinor"]) + int(facility["sweepPrincipalPaidMinor"])
                service += int(facility["feesPaidMinor"]) + int(facility["interestPaidMinor"]) + amortization
                facility_id = facility["facilityId"]
                principal[facility_id] += int(facility["drawMinor"]) - amortization
                self.assertEqual(int(facility["closingPrincipalMinor"]), principal[facility_id])
            self.assertEqual((int(period["drawsMinor"]), int(period["cashPaidMinor"])), (draws, service))
            events = period["cashEvents"]
            for event in events:
                self.assertNotIn(event["id"], event_ids)
                event_ids.add(event["id"])
            self.assertEqual(sum(int(event["amountMinor"]) for event in events), draws - service)
            available = cash + operating + draws
            self.assertLessEqual(service, max(0, available))
            cash = available - service
            self.assertEqual(int(period["closingCashMinor"]), cash)

    def test_full_partial_withheld_and_blocked_bridge_reconcile_independently(self):
        cases = json.loads((PLATFORM / HISTORICAL["inputs"]["path"]).read_text())["cases"]
        supplied = {case["id"]: case["input"] for case in cases}
        for name, status, paid, unfulfilled, retained, gap in (
            ("reference-full-refinance", "computed", "100", "0", "5", "0"),
            ("distribution-capped", "computed", "105", "895", "0", "0"),
            ("reserve-and-sweep", "computed", "95", "5", "10", "0"),
            ("insufficient-refinancing", "blocked_insufficient_refinancing", "0", "100", "0", "15"),
        ):
            with self.subTest(name=name):
                result = recapitalization_funding_priority(supplied[name])
                self.assert_funding_bridge(supplied[name], result)
                self.assertEqual(tuple(result[k] for k in ("computationStatus", "distributionMinor",
                    "unfulfilledDistributionMinor", "retainedCashMinor", "fundingGapMinor")),
                    (status, paid, unfulfilled, retained, gap))
        for requested, reserve, unfulfilled in (("0", "0", "0"), ("100", "105", "100")):
            inputs = worked_input("50")
            inputs["requestedDistributionMinor"] = requested
            inputs["proposedDebt"]["reserveCashMinor"] = reserve
            with self.subTest(requested=requested, reserve=reserve):
                result = recapitalization_funding_priority(inputs)
                self.assert_funding_bridge(inputs, result)
                self.assertEqual((result["computationStatus"], result["distributionMinor"],
                                  result["unfulfilledDistributionMinor"], result["distributionWithheldForDebtFunding"]),
                                 ("computed", "0", unfulfilled, False))
        for operating, status in (("-50", "computed"), ("-1000", "blocked_debt_funding")):
            inputs = worked_input(operating)
            with self.subTest(operating=operating):
                result = recapitalization_funding_priority(inputs)
                self.assert_funding_bridge(inputs, result)
                self.assertEqual((result["computationStatus"], result["distributionMinor"],
                                  result["unfulfilledDistributionMinor"], result["distributionWithheldForDebtFunding"]),
                                 (status, "0", "100", True))

    def test_rejects_contradictory_funding_states_in_the_result_wire(self):
        inputs = worked_input("0")
        covered = recapitalization_funding_priority(inputs)
        blocked = recapitalization_funding_priority(worked_input("-1000"))
        inputs["proposedDebt"]["facilities"][0].update(commitmentMinor="80", openingPrincipalMinor="80")
        short = recapitalization_funding_priority(inputs)
        for label, invalid in (
            ("covered with refinancing shortfall", {**covered, "fundingGapMinor": "15"}),
            ("covered with shortfall schedule", {**covered, "debtSchedule": blocked["debtSchedule"]}),
            ("covered without schedule", {**covered, "debtSchedule": None}),
            ("unfunded closing with no gap", {**short, "fundingGapMinor": "0"}),
            ("unfunded closing distributes cash", {**short, "distributionMinor": "1"}),
            ("unfunded closing retains cash", {**short, "retainedCashMinor": "1"}),
            ("blocked with covered schedule", {**blocked, "debtSchedule": covered["debtSchedule"]}),
            ("blocked debt funding distributes cash", {**blocked, "distributionMinor": "1", "distributionWithheldForDebtFunding": False}),
            ("zero request distributes cash", {**covered, "requestedDistributionMinor": "0", "distributionMinor": "1"}),
        ):
            with self.subTest(label=label), self.assertRaises(ValidationError):
                self.outputs.validate(invalid)

    def test_cannot_book_an_old_facility_twice_even_with_different_amounts(self):
        inputs = worked_input("50")
        original = inputs["oldFacilities"][0]
        inputs["oldFacilities"].append({**original, "principalMinor": "1", "prepaymentFeeMinor": "0"})
        self.inputs.validate(inputs)
        with self.assertRaises(NumericalError) as error:
            recapitalization_funding_priority(inputs)
        self.assertEqual((error.exception.code, error.exception.field), ("DUPLICATE_PAYOFF", "id"))

    def test_rate_sweep_owner_receipt_and_blocked_nested_outcome(self):
        archived = json.loads(RATE_SWEEP.read_text())
        inputs = archived["input"]
        result = recapitalization_scenarios(inputs)
        self.assertEqual(result, archived["observed"])
        self.assert_funding_bridge(inputs["recapitalization"], result["baseline"])
        for scenario in result["scenarios"]:
            with self.subTest(scenario=scenario["id"]):
                self.assert_funding_bridge(inputs["recapitalization"], scenario["outcome"])

        stressed = deepcopy(inputs)
        stressed["scenarios"][0]["referenceShockPpm"] = 900_000
        result = recapitalization_scenarios(stressed)
        self.assertEqual(result["computationStatus"], "computed_scenarios")
        blocked = result["scenarios"][0]["outcome"]
        self.assert_funding_bridge(stressed["recapitalization"], blocked)
        self.assertEqual((blocked["computationStatus"], blocked["distributionMinor"]), ("blocked_debt_funding", "0"))
        # 105 retained cash plus 25 operating cash meets 130 of a 200 interest bill.
        period = blocked["debtSchedule"]["periods"][0]
        self.assertEqual((period["closingCashMinor"], period["unpaidMandatoryMinor"]), ("0", "70"))
