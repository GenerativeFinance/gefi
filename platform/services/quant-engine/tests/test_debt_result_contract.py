"""Independent result checks for the registered debt schedule and its construction companion."""

from copy import deepcopy
from datetime import date
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest

from gefi_quant.debt import debt_schedule
from gefi_quant.debt_construction import construction_capitalization


REPO = Path(__file__).resolve().parents[4]
STUDIES = Path(__file__).with_name("reference_studies")
OPERATING_VERSION = "debt-1.0.0"
CONSTRUCTION_VERSION = "debt-construction-capitalization-1.0.0"
# Exact final head of #692: f9b4154aaf1976b9aa2febe84cc2c5592dc233f2.
CONSTRUCTION_EVIDENCE_SHA256 = "46e3eec2db70dad408453ff681f9d1f73a7bbe3f20d800d9be08793bde5f02fe"


def facility_row(period, facility_id):
    return next(row for row in period["facilities"] if row["facilityId"] == facility_id)


class DebtResultContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = json.loads((REPO / "platform/evaluation/gfm_protocols/GF-M48.json").read_bytes())
        cls.frozen_inputs = (STUDIES / "debt-2026-12-04-inputs.json").read_bytes()
        cls.operating_cases = {case["id"]: case["input"] for case in json.loads(cls.frozen_inputs)["cases"]}
        cls.construction_bytes = (STUDIES / "debt-construction-capitalization-2026-12-07-observed.json").read_bytes()
        cls.construction_record = json.loads(cls.construction_bytes)

    def assert_money(self, row, **expected):
        for key, amount in expected.items():
            self.assertEqual(row[key], str(amount), key)

    def operating(self, name="reference-two-facility-waterfall"):
        return deepcopy(self.operating_cases[name])

    def reconcile_operating(self, config, result):
        self.assertEqual(result["modelVersion"], OPERATING_VERSION)
        self.assertEqual((result["currency"], result["minorDigits"]), (config["currency"], config["minorDigits"]))
        facilities = {terms["id"]: terms for terms in config["facilities"]}
        prior_principal = {key: int(terms["openingPrincipalMinor"]) for key, terms in facilities.items()}
        prior_cash = int(config["openingCashMinor"])
        for period, terms in zip(result["periods"], config["periods"], strict=True):
            self.assertEqual((period["startDate"], period["endExclusive"]), (terms["startDate"], terms["endExclusive"]))
            actions = {action["facilityId"]: action for action in terms["actions"]}
            payments = shortfall = draws = 0
            self.assertEqual({row["facilityId"] for row in period["facilities"]}, set(facilities))
            for row in period["facilities"]:
                key = row["facilityId"]
                commitment = int(facilities[key]["commitmentMinor"])
                requested = int(actions[key]["drawMinor"])
                opening = prior_principal[key]
                draw = min(requested, commitment - opening)  # These worked facilities end after the checked periods.
                interest = int(row["interestPaidMinor"])
                fees = int(row["feesPaidMinor"])
                repayment = int(row["mandatoryPrincipalPaidMinor"])
                sweep = int(row["sweepPrincipalPaidMinor"])
                closing = opening + draw - repayment - sweep
                self.assert_money(row, openingPrincipalMinor=opening, drawMinor=draw, deniedDrawMinor=requested - draw,
                                  principalBeforePaymentMinor=opening + draw, closingPrincipalMinor=closing,
                                  undrawnCapacityMinor=commitment - closing,
                                  unpaidInterestMinor=int(row["interestDueMinor"]) - interest,
                                  unpaidFeesMinor=int(row["feesDueMinor"]) - fees)
                self.assertNotIn("capitalizedInterestMinor", row)
                prior_principal[key] = closing
                draws += draw
                payments += interest + fees + repayment + sweep
                shortfall += int(row["unpaidInterestMinor"]) + int(row["unpaidFeesMinor"])
                shortfall += int(row["mandatoryPrincipalDueMinor"]) - repayment
            closing_cash = prior_cash + int(terms["operatingCashFlowMinor"]) + draws - payments
            self.assert_money(period, openingCashMinor=prior_cash, drawsMinor=draws, cashPaidMinor=payments,
                              closingCashMinor=closing_cash, unpaidMandatoryMinor=shortfall,
                              fundingShortfallMinor=shortfall + max(0, int(config["reserveCashMinor"]) - closing_cash))
            prior_cash = closing_cash

    def test_floating_reset_repayments_and_next_period_opening(self):
        self.assertEqual(sha256(self.frozen_inputs).hexdigest(), self.protocol["population"]["inputSha256"])
        config = self.operating()
        config["periods"].append(deepcopy(self.protocol["population"]["perturbationGrid"]["secondPeriod"]))
        result = debt_schedule(config)
        self.reconcile_operating(config, result)
        first, second = result["periods"]
        senior = facility_row(first, "senior")
        self.assertEqual([(row["startDate"], row["endExclusive"], row["effectiveRatePpm"]) for row in senior["segments"]],
                         [("2026-01-01", "2026-01-16", 100_000), ("2026-01-16", "2026-02-01", 200_000)])
        # 360000 × (10% × 15 + 20% × 16) / 360, then mandatory payment and sweep.
        self.assert_money(senior, accruedInterestMinor=4_700, interestPaidMinor=4_700,
                          mandatoryPrincipalPaidMinor=5_000, sweepPrincipalPaidMinor=11_007, closingPrincipalMinor=343_993)
        self.assert_money(facility_row(second, "senior"), openingPrincipalMinor=343_993)

    def test_negative_reference_applies_floor_before_spread(self):
        for floor, expected_rate, interest in ((-1_000_000, 16_000, 69), (0, 36_000, 155)):
            with self.subTest(floor=floor):
                config = self.operating()
                revolver = next(row for row in config["facilities"] if row["id"] == "revolver")
                revolver.update(referenceFloorPpm=floor,
                                ratePath=[{"effectiveDate": "2020-01-01", "referenceRatePpm": -20_000}])
                result = debt_schedule(config)
                self.reconcile_operating(config, result)
                row = facility_row(result["periods"][0], "revolver")
                self.assertEqual([(s["referenceRatePpm"], s["effectiveRatePpm"]) for s in row["segments"]],
                                 [(-20_000, expected_rate)])
                # 50000 × effective rate × 31 / 360, rounded to one minor unit.
                self.assert_money(row, accruedInterestMinor=interest, interestPaidMinor=interest)

    def test_exhaustion_reports_denied_draw_and_zero_commitment(self):
        config = self.operating()
        action = next(row for row in config["periods"][0]["actions"] if row["facilityId"] == "revolver")
        action["drawMinor"] = "70000"
        result = debt_schedule(config)
        self.reconcile_operating(config, result)
        self.assert_money(facility_row(result["periods"][0], "revolver"), openingPrincipalMinor=40_000,
                          drawMinor=60_000, deniedDrawMinor=10_000, closingPrincipalMinor=100_000, undrawnCapacityMinor=0)

    def test_cash_shortfall_distinguishes_arrears_from_reserve_gap(self):
        for name, unpaid, shortfall in (("reserve-above-cash", 0, 6_986), ("opening-overdraft-arrears", 1_986, 2_986)):
            with self.subTest(case=name):
                config = self.operating(name)
                result = debt_schedule(config)
                self.reconcile_operating(config, result)
                self.assertEqual(result["fundingStatus"], "shortfall")
                self.assert_money(result["periods"][0], unpaidMandatoryMinor=unpaid, fundingShortfallMinor=shortfall)

    def test_construction_reconciles_pinned_cash_paid_capitalized_and_unpaid_interest(self):
        self.assertEqual(sha256(self.construction_bytes).hexdigest(), CONSTRUCTION_EVIDENCE_SHA256)
        self.assertEqual(self.construction_record["sourceRevision"], "271158285b677f2fbc03f70ee7caa281bece7b08")
        for path, expected in self.construction_record["sources"].items():
            self.assertEqual(sha256((REPO / path).read_bytes()).hexdigest(), expected, path)

        for case in self.construction_record["cases"]:
            with self.subTest(case=case["id"]):
                config = case["input"]
                result = construction_capitalization(config)
                self.assertEqual(result, case["observed"])
                self.assertEqual((result["model"], result["modelVersion"], result["experimentStatus"]),
                                 ("GF-M48", CONSTRUCTION_VERSION, "not_run"))
                self.assertEqual((result["currency"], result["minorDigits"], result["moneyUnit"]),
                                 (config["currency"], config["minorDigits"], "integer_minor_units"))
                configuration = json.dumps(config, sort_keys=True, separators=(",", ":")).encode()
                self.assertEqual(result["configurationSha256"], sha256(configuration).hexdigest())
                self.assertEqual(config["dayCount"], "ACT/360")
                commitment = int(config["commitmentMinor"])
                principal = int(config["openingPrincipalMinor"])
                cash = int(config["openingCashMinor"])
                rows = iter(result["periods"])
                for terms in config["periods"]:
                    row = next(rows)
                    start, end = terms["startDate"], terms["endExclusive"]
                    days = (date.fromisoformat(end) - date.fromisoformat(start)).days
                    requested = int(terms["requestedDrawMinor"])
                    draw = min(requested, commitment - principal)
                    interest = round(Fraction((principal + draw) * config["annualCouponPpm"] * days, 360_000_000))
                    capitalized = min(interest, commitment - principal - draw)
                    cash_due = interest - capitalized
                    available = cash + int(terms["sponsorFundingMinor"]) + draw - int(terms["constructionCapexMinor"])
                    cash_paid = min(cash_due, max(0, available))
                    unpaid = cash_due - cash_paid
                    closing_cash = available - cash_paid
                    closing_principal = principal + draw + capitalized
                    shortfall = unpaid + max(0, -closing_cash)
                    self.assertEqual((row["startDate"], row["endExclusive"]), (start, end))
                    self.assert_money(row, openingCashMinor=cash, openingPrincipalMinor=principal, drawMinor=draw,
                                      deniedDrawMinor=requested - draw, accruedInterestMinor=interest,
                                      capitalizedInterestMinor=capitalized, cashInterestDueMinor=cash_due,
                                      cashInterestPaidMinor=cash_paid, unpaidInterestMinor=unpaid,
                                      closingCashMinor=closing_cash, closingPrincipalMinor=closing_principal,
                                      undrawnCapacityMinor=commitment - closing_principal, fundingShortfallMinor=shortfall)
                    cash, principal = closing_cash, closing_principal
                    if shortfall:
                        break
                self.assertIsNone(next(rows, None))
                if shortfall:
                    self.assertEqual((result["computationStatus"], result["code"], result["operatingHandoff"]),
                                     ("blocked", "CONSTRUCTION_FUNDING_REQUIRED", None))
                else:
                    self.assertEqual((result["computationStatus"], result["code"]), ("computed", None))
                    handoff = result["operatingHandoff"]
                    self.assertEqual(handoff["startDate"], end)
                    self.assert_money(handoff, openingCashMinor=cash, openingPrincipalMinor=principal,
                                      openingUnpaidInterestMinor=0, openingUnpaidFeesMinor=0)
