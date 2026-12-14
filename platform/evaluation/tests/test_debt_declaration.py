"""GF-M48 debt-1.0.0 declaration held to its producer, frozen evidence and independent money (#160).

Arithmetic on public synthetic fixtures only: no covenant compliance, financing cost or refinancing outcome is validated.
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
from gefi_quant.debt import debt_schedule

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "debt-1.0.0"


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


class DebtDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        cls.codes = set(cls.declaration["errors"]["modelCodes"]) | set(cls.declaration["errors"]["sharedCodes"])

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
        self.assertEqual(producer["entry"], f"{debt_schedule.__module__}.{debt_schedule.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        plans = json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())
        plan = next(p for p in plans if p["id"] == registered["profile"])
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]), (producer["version"], producer["entry"]))
        # The construction producer is a separate version; this declaration must not pin it.
        self.assertNotIn("debt_construction", json.dumps(producer))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(PLATFORM / "services/quant-engine"),
                                 relative], check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        rows = replay(self.declaration["evidence"]["registered"]["profile"])
        self.assertEqual(len(rows), 7)
        funding = []
        for row in rows:
            with self.subTest(case=row["id"]):
                before = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        debt_schedule(row["input"])
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                    self.assertIn(error.exception.code, self.codes)
                else:
                    self.inputs.validate(row["input"])
                    self.outputs.validate(row["observed"])
                    self.assertEqual(debt_schedule(row["input"]), row["observed"])
                    funding.append(row["observed"]["fundingStatus"])
                self.assertEqual(row["input"], before)
        self.assertEqual(sorted(set(funding)), ["covered", "shortfall"])

    def test_hand_worked_example_reconciles_with_independent_integers(self):
        supplied = deepcopy(self.example["input"])
        self.inputs.validate(supplied)
        observed = debt_schedule(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed, self.example["output"])
        self.assertEqual(supplied, self.example["input"])
        first, second = observed["periods"]
        term, rcf = first["facilities"]
        # Period 1 (31 days). Term: reference -0.5% floored at 0, +2% spread, ACT/365F on 1,000,000.
        self.assertEqual(term["accruedInterestMinor"], str(half_even(Fraction(1_000_000 * 20_000, 1_000_000) * Fraction(31, 365))))
        self.assertEqual(term["accruedInterestMinor"], "1699")
        # Revolver: 50,000 requested, 20,000 of commitment left, so 30,000 is denied; 5% ACT/360 on 200,000; fully drawn.
        self.assertEqual((rcf["drawMinor"], rcf["deniedDrawMinor"], rcf["accruedInterestMinor"], rcf["accruedFeesMinor"]),
                         ("20000", "30000", str(half_even(Fraction(200_000 * 50_000, 1_000_000) * Fraction(31, 360))), "0"))
        # Cash 50,000 + 10,000 + 20,000 - 1,699 - 861 = 77,440; sweep 25% of (77,440 - 10,000) = 16,860 to the term loan.
        self.assertEqual(term["sweepPrincipalPaidMinor"], str((77_440 - 10_000) // 4))
        self.assertEqual((term["closingPrincipalMinor"], first["closingCashMinor"]), (str(1_000_000 - 16_860), str(77_440 - 16_860)))
        # Period 2 (28 days). Term resets on 15 Feb: 14 days at 2% and 14 days at 1% + 2%, accrued exactly, rounded once.
        term2, rcf2 = second["facilities"]
        exact = Fraction(983_140, 1_000_000) * (20_000 * Fraction(14, 365) + 30_000 * Fraction(14, 365))
        self.assertEqual(term2["accruedInterestMinor"], str(half_even(exact)))
        self.assertEqual([s["effectiveRatePpm"] for s in term2["segments"]], [20_000, 30_000])
        # The revolver matures at the period end: its full 200,000 is mandatory and paid.
        self.assertEqual((rcf2["mandatoryPrincipalDueMinor"], rcf2["mandatoryPrincipalPaidMinor"], rcf2["closingPrincipalMinor"]),
                         ("200000", "200000", "0"))
        cash = 60_580 + 150_000 - int(term2["accruedInterestMinor"]) - int(rcf2["accruedInterestMinor"]) - 200_000
        self.assertEqual(second["closingCashMinor"], str(cash))
        # Below the 10,000 reserve: a funding shortfall without arrears, so the schedule is still computed.
        self.assertEqual((second["fundingShortfallMinor"], second["unpaidMandatoryMinor"]), (str(10_000 - cash), "0"))
        self.assertEqual((observed["computationStatus"], observed["fundingStatus"]), ("computed", "shortfall"))
        self.assertEqual(second["remainingMaturityConcentrationMinor"], {"2026-03-01": "0", "2027-03-01": "983140"})
        # Each period's cash and each facility's principal roll forward exactly.
        for period in observed["periods"]:
            self.assertEqual(int(period["openingCashMinor"]) + int(period["operatingCashFlowMinor"]) + int(period["drawsMinor"])
                             - int(period["cashPaidMinor"]), int(period["closingCashMinor"]))
            self.assertEqual(sum(int(e["amountMinor"]) for e in period["cashEvents"]),
                             int(period["drawsMinor"]) - int(period["cashPaidMinor"]))
            for row in period["facilities"]:
                self.assertEqual(int(row["openingPrincipalMinor"]) + int(row["drawMinor"]) - int(row["mandatoryPrincipalPaidMinor"])
                                 - int(row["sweepPrincipalPaidMinor"]), int(row["closingPrincipalMinor"]))

    def test_missed_mandatory_payment_blocks_later_periods(self):
        supplied = deepcopy(self.example["input"])
        supplied["periods"][0]["operatingCashFlowMinor"] = "-75000"
        supplied["periods"][0]["actions"][1]["drawMinor"] = "0"
        supplied["periods"][0]["actions"][0]["scheduledPrincipalMinor"] = "1000"
        self.inputs.validate(supplied)
        observed = debt_schedule(supplied)
        self.outputs.validate(observed)
        # 50,000 - 75,000 leaves no cash for interest, fees or the 1,000 instalment: arrears stop the schedule after period 1.
        self.assertEqual((observed["computationStatus"], observed["reason"], observed["blockedPeriodIndex"], len(observed["periods"])),
                         ("blocked", "DEFAULT_OR_ARREARS_TERMS_REQUIRED", 1, 1))
        # Revolver undrawn at 180,000: interest 5% ACT/360 and a 0.5% fee on the undrawn 20,000, each rounded half-even.
        rcf_interest = half_even(Fraction(180_000 * 50_000, 1_000_000) * Fraction(31, 360))
        rcf_fee = half_even(Fraction(20_000 * 5_000, 1_000_000) * Fraction(31, 360))
        self.assertEqual((rcf_interest, rcf_fee), (775, 9))
        self.assertEqual(observed["periods"][0]["unpaidMandatoryMinor"], str(1699 + 1000 + rcf_interest + rcf_fee))
        forged = deepcopy(observed)
        forged["fundingStatus"] = "covered"
        self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []
        for value in (None, 1, True, "1.5", "-0", "01", "-5", " 5"):
            supplied = deepcopy(base)
            supplied["reserveCashMinor"] = value
            cases.append((f"reserve={value!r}", supplied))
        def change(label, mutate):
            supplied = deepcopy(base)
            mutate(supplied)
            cases.append((label, supplied))
        change("missing periods", lambda s: s.pop("periods"))
        change("extra key", lambda s: s.update(extra="0"))
        change("waterfall", lambda s: s.update(waterfall="pro_rata"))
        change("sweep above one", lambda s: s.update(sweepPpm=1_000_001))
        change("no facilities", lambda s: s.update(facilities=[]))
        change("day count", lambda s: s["facilities"][0].update(dayCount="30/360"))
        change("capitalized interest", lambda s: s["facilities"][0].update(interestCapitalization="pik"))
        change("prepayment fee", lambda s: s["facilities"][0].update(prepaymentFeePolicy="make_whole"))
        change("kind", lambda s: s["facilities"][1].update(kind="bond"))
        change("prepay flag", lambda s: s["facilities"][1].update(prepayAllowed="false"))
        change("floor range", lambda s: s["facilities"][0].update(referenceFloorPpm=-1_000_001))
        change("empty rate path", lambda s: s["facilities"][0].update(ratePath=[]))
        change("invalid calendar date", lambda s: s["periods"][0].update(endExclusive="2026-02-30"))
        change("negative draw", lambda s: s["periods"][0]["actions"][1].update(drawMinor="-1"))
        for label, supplied in cases:
            with self.subTest(case=label):
                self.assertFalse(self.valid(self.inputs, supplied))
                with self.assertRaises(NumericalError) as error:
                    debt_schedule(supplied)
                self.assertIn(error.exception.code, self.codes)

    def test_producer_only_refusals_are_declared(self):
        # Constraints JSON Schema cannot express across records, dates or sums.
        def change(mutate):
            supplied = deepcopy(self.example["input"])
            mutate(supplied)
            return supplied
        cases = (
            ("duplicate priority", change(lambda s: s["facilities"][1].update(priority=0)), "AMBIGUOUS_PRIORITY"),
            ("duplicate id", change(lambda s: s["facilities"][1].update(id="term-a")), "FACILITY_ID"),
            ("opening above commitment", change(lambda s: s["facilities"][1].update(openingPrincipalMinor="200001")),
             "COMMITMENT_EXCEEDED"),
            ("rate path order", change(lambda s: s["facilities"][0]["ratePath"].reverse()), "RATE_PATH_ORDER"),
            ("no opening rate", change(lambda s: s["facilities"][1].update(
                ratePath=[{"effectiveDate": "2026-01-02", "referenceRatePpm": 0}])), "MISSING_OPENING_RATE"),
            ("negative coupon", change(lambda s: s["facilities"][0].update(referenceFloorPpm=-30_000, ratePath=[
                {"effectiveDate": "2026-01-01", "referenceRatePpm": -30_000}])), "NEGATIVE_COUPON_TERMS_REQUIRED"),
            ("gap between periods", change(lambda s: s["periods"][1].update(startDate="2026-02-02")), "NONCONTIGUOUS_PERIODS"),
            ("maturity inside period", change(lambda s: s["facilities"][1].update(maturityDate="2026-02-15")),
             "MATURITY_PERIOD_BOUNDARY_REQUIRED"),
            ("missing action", change(lambda s: s["periods"][0]["actions"].pop()), "FACILITY_ACTIONS_REQUIRED"),
            ("draw on term loan", change(lambda s: s["periods"][0]["actions"][0].update(drawMinor="1")), "DRAW_NOT_PERMITTED"),
            ("int64 cash", change(lambda s: s.update(openingCashMinor=str(2**63 - 1))), "AMOUNT_RANGE"),
        )
        for label, supplied, code in cases:
            with self.subTest(case=label):
                self.inputs.validate(supplied)
                with self.assertRaises(NumericalError) as error:
                    debt_schedule(supplied)
                self.assertEqual(error.exception.code, code)
                self.assertIn(code, self.codes)


if __name__ == "__main__":
    unittest.main()
