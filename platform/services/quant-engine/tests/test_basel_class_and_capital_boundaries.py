"""Independent exact boundaries for the synthetic Basel input-controls profile."""

from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
import unittest

from gefi_quant.basel_rwa_controls import basel_rwa_controls
from gefi_quant.cash import NumericalError


def exposure(identity, **terms):
    return {
        "id": identity, "exposureClass": "corporate", "approach": "sa", "grade": "ordinary",
        "ltv": None, "defaulted": False, "onBalanceMinor": "100", "offBalance": [],
        "collateral": [], "guarantee": None, "pd": None, **terms,
    }


def book(*exposures):
    return {
        "requestedAssurance": "none", "currency": "USD", "minorDigits": 2,
        "reportingDate": "2026-06-30", "approvals": [], "exposures": list(exposures),
        "rulePack": {
            "id": "synthetic", "version": "fixture-1", "jurisdiction": "research-only",
            "effectiveFrom": "2026-06-01", "effectiveUntil": "2026-07-01",
            "references": {"ltvBands": "synthetic benchmark A"},
            "saRiskWeights": {"corporate": {"ordinary": "1", "half": "0.5"},
                              "sovereign": {"guarantor": "0.2"}},
            "ltvBands": [{"maxLtv": "0.60", "riskWeight": "0.25"}, {"maxLtv": None, "riskWeight": "0.50"}],
            "defaultedRiskWeight": "1.25", "ccf": {"commitment": "0.5"},
            "collateralHaircuts": {"eligible": "0.10"}, "fxHaircut": "0.05",
            "irbFoundationCorporate": {"lgdSeniorUnsecured": "0.45", "maturityYears": "2.5",
                                       "pdFloor": "0.0003", "scalingFactor": "1"},
            "capitalMinimums": {"cet1": "0.05", "tier1": "0.06", "total": "0.08"},
        },
        "capital": {"cet1GrossMinor": "6", "at1Minor": "1", "tier2Minor": "2",
                    "deductions": [{"id": "deduction", "amountMinor": "1"}]},
    }


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class BaselClassAndCapitalBoundaries(unittest.TestCase):
    def test_inclusive_ltv_boundary_and_separate_default_class_weight(self):
        result = basel_rwa_controls(book(
            exposure("corporate", offBalance=[{"type": "commitment", "amountMinor": "40"}],
                     collateral=[{"type": "eligible", "valueMinor": "20", "currencyMismatch": True}],
                     guarantee={"guarantorClass": "sovereign", "guarantorGrade": "guarantor",
                                "coveredMinor": "30"}),
            exposure("at-band", exposureClass="residential_mortgage", ltv="0.60", grade=None),
            exposure("above-band", exposureClass="residential_mortgage", ltv="0.600000000001", grade=None),
            exposure("defaulted", exposureClass="residential_mortgage", ltv="0.60", grade=None, defaulted=True),
        ))
        corp, *mortgages = result["exposures"]
        # 120 EAD minus 17 recognized collateral. Of the remaining 103,
        # 30 is weighted at 20% and 73 at 100%.
        self.assertEqual(corp["eadMinor"], "120")
        self.assertEqual(fraction(corp["exposureAfterCollateral"]), 103)
        self.assertEqual(fraction(corp["coveredByGuarantee"]), 30)
        self.assertEqual(fraction(corp["rwaExact"]), 79)
        self.assertEqual([r["rwaMinor"] for r in mortgages], ["25", "50", "125"])
        self.assertEqual(result["rwaByClassMinor"], {"corporate": "79", "residential_mortgage": "200"})
        self.assertEqual((result["totalRwaMinor"], result["allocationResidualMinor"]), ("279", "0"))
        self.assertEqual(result["regulatoryStatus"], "rule_pack_supplied_not_reviewed")

    def test_capital_minimum_equality_and_one_minor_unit_shortfall(self):
        config = book(exposure("full-weight"))
        exact = basel_rwa_controls(config)
        expected_ratios = {"cet1": Fraction(5, 100), "tier1": Fraction(6, 100), "total": Fraction(8, 100)}
        for label, expected in expected_ratios.items():
            row = exact["capitalRatios"][label]
            self.assertEqual(fraction(row["ratio"]), expected)
            self.assertEqual(row["denominatorRwaMinor"], "100")
            self.assertTrue(row["meetsMinimum"])
        stressed = deepcopy(config)
        stressed["capital"]["deductions"][0]["amountMinor"] = "2"
        below = basel_rwa_controls(stressed)
        self.assertEqual(below["totalRwaMinor"], "100")
        self.assertEqual([below["capitalBridgeMinor"][name] for name in expected_ratios], ["4", "5", "7"])
        self.assertTrue(all(not row["meetsMinimum"] for row in below["capitalRatios"].values()))

    def test_half_even_posting_can_make_nonzero_exact_rwa_unavailable_for_ratios(self):
        result = basel_rwa_controls(book(
            exposure("a", grade="half", onBalanceMinor="1"),
            exposure("b", grade="half", onBalanceMinor="1"),
        ))
        self.assertEqual(sum(fraction(r["rwaExact"]) for r in result["exposures"]), 1)
        self.assertEqual([r["rwaMinor"] for r in result["exposures"]], ["0", "0"])
        self.assertEqual(result["totalRwaMinor"], "0")
        self.assertTrue(all(row == {"status": "unavailable", "reason": "zero_rwa"}
                            for row in result["capitalRatios"].values()))

    def test_missing_classification_keeps_partial_total_and_withholds_ratios(self):
        result = basel_rwa_controls(book(
            exposure("classified"),
            exposure("unclassified", exposureClass="residential_mortgage", ltv=None, grade=None),
        ))
        self.assertEqual(result["computationStatus"], "incomplete_unresolved_classifications")
        self.assertEqual(result["totalRwaMinor"], "100")
        self.assertEqual(result["unresolvedClassifications"], [{
            "exposureId": "unclassified", "exposureClass": "residential_mortgage", "reason": "ltv_missing",
        }])
        self.assertTrue(all(row == {"status": "unavailable", "reason": "unresolved_classifications"}
                            for row in result["capitalRatios"].values()))

    def test_pack_start_is_inclusive_and_expiration_is_exclusive(self):
        config = book(exposure("classified"))
        pack_digest = sha256(json.dumps(config["rulePack"], sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        for inside in ("2026-06-01", "2026-06-30"):
            with self.subTest(inside=inside):
                selected = basel_rwa_controls({**config, "reportingDate": inside})["rulePack"]
                self.assertEqual(selected["sha256"], pack_digest)
                self.assertEqual((selected["effectiveFrom"], selected["effectiveUntil"]), ("2026-06-01", "2026-07-01"))
        for outside in ("2026-05-31", "2026-07-01"):
            with self.subTest(outside=outside), self.assertRaisesRegex(NumericalError, "RULE_PACK_NOT_EFFECTIVE"):
                basel_rwa_controls({**config, "reportingDate": outside})
