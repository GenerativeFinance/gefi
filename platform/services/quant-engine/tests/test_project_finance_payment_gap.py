"""GF-M42: reconcile payments and contractual DSCR on the same cash path."""

import json
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.project_finance import project_finance


def payment_case(opening_cash=0, reserve=0, periods=1):
    config = json.loads(Path(__file__).with_name("project-finance-fixtures.json").read_text())["cases"][0]["input"]
    operation = config["periods"][1]
    operation.update(
        revenueMinor="12500000",
        permittedDistributionMinorMax="12500000",
        debtActions=[{
            "facilityId": "loan",
            "drawMinor": "0",
            "scheduledPrincipalMinor": "10000000",
            "fixedFeeMinor": "3500000",
        }],
    )
    facility = config["facilities"][0]
    facility.update(commitmentMinor="10000000", openingPrincipalMinor="10000000",
                    maturityDate=operation["endExclusive"])
    config.update(
        openingCashMinor=str(opening_cash), reserveCashMinor=str(reserve), periods=[operation],
        dscrMinimumPpm=1250000, llcrMinimumPpm=1250000,
    )
    if periods == 2:
        facility["maturityDate"] = "2028-12-31"
        config["periods"].append({**operation, "startDate": "2028-01-01", "endExclusive": "2028-12-31"})
    return config


class ProjectFinancePaymentGapTests(unittest.TestCase):
    def test_passing_dscr_does_not_clear_the_final_period_payment_gap(self):
        row = project_finance(payment_case())["periods"][0]
        loan = row["debt"]["facilities"][0]

        # $125k CFADS / $100k due = 1.25x under the fee-excluding definition.
        # Cash pays the $35k senior fee first, leaving $90k for $100k of due principal.
        self.assertEqual(Fraction(int(row["dscr"]["numerator"]), int(row["dscr"]["denominator"])), Fraction(5, 4))
        self.assertEqual(row["covenantStatus"], "compliant_with_declared_definitions")
        self.assertEqual(loan["feesPaidMinor"], "3500000")
        self.assertEqual(loan["mandatoryPrincipalPaidMinor"], "9000000")
        self.assertEqual(loan["closingPrincipalMinor"], "1000000")
        self.assertEqual(row["debt"]["unpaidMandatoryMinor"], "1000000")
        self.assertEqual(row["fundingShortfallMinor"], "1000000")
        self.assertEqual(row["closingCashMinor"], "0")
        self.assertTrue(row["cashTrap"])
        self.assertEqual(row["sponsorDistributionMinor"], "0")
        self.assertEqual(row["cashResidualMinor"], "0")
        self.assertEqual(loan["principalResidualMinor"], "0")

    def test_one_cent_boundary_for_service_and_reserve_refill(self):
        # Financing the $10k gap pays all debt exactly. A $5k reserve needs another
        # $5k before distributions can resume. Test both edges with one-cent perturbations.
        for top_up, expected_unpaid, expected_reserve, expected_distribution in (
            (999999, 1, 0, 0),
            (1000000, 0, 0, 0),
            (1499999, 0, 499999, 0),
            (1500000, 0, 500000, 0),
            (1500001, 0, 500000, 1),
        ):
            with self.subTest(opening_cash=top_up):
                row = project_finance(payment_case(opening_cash=top_up, reserve=500000))["periods"][0]
                self.assertEqual(int(row["debt"]["unpaidMandatoryMinor"]), expected_unpaid)
                self.assertEqual(int(row["closingReserveMinor"]), expected_reserve)
                self.assertEqual(int(row["reserveShortfallMinor"]), 500000 - expected_reserve)
                self.assertEqual(int(row["sponsorDistributionMinor"]), expected_distribution)
                self.assertEqual(int(row["closingCashMinor"]), expected_reserve)
                self.assertEqual(row["cashResidualMinor"], "0")

    def test_unpaid_service_stops_the_later_waterfall_pending_default_terms(self):
        result = project_finance(payment_case(periods=2))
        self.assertEqual(result["computationStatus"], "blocked_default_terms_required")
        self.assertEqual(len(result["periods"]), 1)
        self.assertEqual(result["periods"][0]["endExclusive"], "2028-01-01")
        self.assertEqual(result["periods"][0]["debt"]["unpaidMandatoryMinor"], "1000000")
        self.assertEqual(result["debtTailMinor"], "1000000")
        self.assertEqual(result["sponsorIrr"]["reason"], "incomplete_default_path")
