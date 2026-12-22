"""Independent arithmetic and refusal cases for the synthetic funding snapshot."""

import unittest
from fractions import Fraction
from itertools import product

from gefi_quant.cash import NumericalError
from gefi_quant.project_draw_availability import project_draw_availability


def facility(**changes):
    return {
        "id": "warehouse",
        "termsEvidenceId": "terms-v1",
        "effectiveDate": "2026-01-01",
        "maturityDate": "2028-01-01",
        "drawPolicy": "redrawable",
        "commitmentMinor": "60000000",
        "outstandingPrincipalMinor": "40000000",
        "cumulativeDrawsMinor": "50000000",
        "conditionsEvidenceId": "verified-conditions-fixture",
        "requestedDrawMinor": "20000000",
        "fixedDrawFeeMinor": "25000",
        "collateral": {
            "poolId": "receivables-west",
            "certificateEvidenceId": "certificate-july",
            "effectiveDate": "2026-07-01",
            "expiresExclusive": "2026-08-01",
            "eligibleCollateralMinor": "80000000",
            "advanceRatePpm": 700000,
            "reserveMinor": "6000000",
        },
        **changes,
    }


def config(*facilities, **changes):
    return {
        "currency": "USD",
        "minorDigits": 2,
        "asOfDate": "2026-07-15",
        "requestedSettlementDate": "2026-07-16",
        "facilities": list(facilities),
        **changes,
    }


class ProjectDrawAvailabilityTests(unittest.TestCase):
    def test_borrowing_base_shortfall_and_evidence(self):
        # $800k × 70% − $60k reserve − $400k drawn leaves $100k.
        report = project_draw_availability(config(facility()))
        row = report["facilities"][0]
        self.assertEqual(row["collateral"]["netBorrowingBaseMinor"], "50000000")
        self.assertEqual(row["drawablePrincipalMinor"], "10000000")
        self.assertEqual(row["requestedDrawShortfallMinor"], "10000000")
        self.assertEqual(row["nominalUndrawnMinor"], "20000000")
        self.assertEqual(row["termsEvidenceId"], "terms-v1")
        self.assertEqual(row["collateral"]["certificateEvidenceId"], "certificate-july")
        self.assertIsNone(row["netCashIfRequestSettlesMinor"])
        self.assertEqual(report["settledCashMinor"], "0")

    def test_capacity_boundary_and_conditional_fee(self):
        for requested, shortfall, net in (
            ("10000000", "0", "9975000"), ("10000001", "1", None)
        ):
            with self.subTest(requested=requested):
                row = project_draw_availability(config(facility(requestedDrawMinor=requested)))["facilities"][0]
                self.assertEqual(row["requestedDrawShortfallMinor"], shortfall)
                self.assertEqual(row["netCashIfRequestSettlesMinor"], net)
                self.assertEqual(row["settledCashMinor"], "0")

    def test_non_redrawable_repayment_does_not_restore_capacity(self):
        loan = facility(collateral=None, commitmentMinor="40000000", outstandingPrincipalMinor="20000000",
                        cumulativeDrawsMinor="40000000", drawPolicy="non_redrawable")
        row = project_draw_availability(config(loan))["facilities"][0]
        self.assertEqual(row["nominalUndrawnMinor"], "20000000")
        self.assertEqual(row["drawablePrincipalMinor"], "0")
        self.assertEqual(row["requestedDrawShortfallMinor"], "20000000")

    def test_missing_conditions_expiry_and_maturity_block_through_settlement(self):
        for loan, settles, reason in (
            (facility(conditionsEvidenceId=None), "2026-07-16", "draw_conditions_unconfirmed"),
            (facility(), "2026-08-01", "collateral_certificate_not_current"),
            (facility(collateral=None, maturityDate="2026-07-16"), "2026-07-16", "outside_draw_term"),
        ):
            with self.subTest(reason=reason):
                row = project_draw_availability(config(loan, requestedSettlementDate=settles))["facilities"][0]
                self.assertIn(reason, row["drawBlockers"])
                self.assertEqual(row["drawablePrincipalMinor"], "0")
                self.assertIsNone(row["netCashIfRequestSettlesMinor"])

    def test_one_pool_or_certificate_cannot_be_allocated_twice(self):
        first = facility()
        for changes, code in (
            ({"certificateEvidenceId": "second-certificate"}, "DUPLICATE_COLLATERAL_POOL"),
            ({"poolId": "alternate-label"}, "DUPLICATE_COLLATERAL_CERTIFICATE"),
        ):
            second = facility(id="second", collateral={**first["collateral"], **changes})
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                project_draw_availability(config(first, second))

    def test_exact_financing_envelope_at_small_and_int64_scales(self):
        for eligible, ppm, reserve in product(
            (1, 3, 9_223_372_036_854_775_807), (0, 500_000, 799_999, 1_000_000), (0, 1)
        ):
            with self.subTest(eligible=eligible, ppm=ppm, reserve=reserve):
                loan = facility(outstandingPrincipalMinor="0", cumulativeDrawsMinor="0",
                                commitmentMinor="9223372036854775807")
                loan["collateral"].update(eligibleCollateralMinor=str(eligible), advanceRatePpm=ppm,
                                          reserveMinor=str(reserve))
                expected = max(0, int(Fraction(eligible * ppm, 1_000_000)) - reserve)
                row = project_draw_availability(config(loan))["facilities"][0]
                self.assertEqual(int(row["drawablePrincipalMinor"]), expected)
