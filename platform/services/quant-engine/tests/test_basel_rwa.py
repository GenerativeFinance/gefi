import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.basel_rwa import basel_rwa, irb_corporate_risk_weight
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("basel-rwa-fixtures.json").read_text())["cases"]
BOOK = CASES[0]["input"]


class BaselRwaTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 2)
        for case in CASES:
            assert_subset(case["expected"], basel_rwa(case["input"]), 0)

    def test_irb_function_matches_published_reference_points(self):
        # BCBS explanatory note on the IRB risk weight functions (2005), corporate, LGD 45%, M 2.5,
        # without the 1.06 scaling factor: PD 1% -> 92.32%, PD 0.10% -> 29.65%.
        self.assertAlmostEqual(irb_corporate_risk_weight(0.01, 0.45, 2.5), 0.9232, places=4)
        self.assertAlmostEqual(irb_corporate_risk_weight(0.001, 0.45, 2.5), 0.2965, places=4)
        r = basel_rwa(BOOK)
        irb = r["exposures"][-1]
        self.assertAlmostEqual(int(irb["rwaMinor"]) / 1000000, irb_corporate_risk_weight(0.01, 0.45, 2.5), places=6)

    def test_allocation_totals_and_capital_ratios(self):
        r = basel_rwa(BOOK)
        total = sum(int(x["rwaMinor"]) for x in r["exposures"])
        self.assertEqual(int(r["totalRwaMinor"]), total)
        self.assertEqual(sum(int(v) for v in r["rwaByClassMinor"].values()), total)
        cet1 = r["capitalRatios"]["cet1"]
        self.assertEqual((cet1["numeratorMinor"], cet1["denominatorRwaMinor"]), ("280000", str(total)))
        self.assertTrue(cet1["meetsMinimum"])
        self.assertEqual(r["rulePack"]["version"], "2026.1")

    def test_irb_requires_explicit_authorisation(self):
        c = copy.deepcopy(BOOK)
        c["approvals"] = []
        with self.assertRaises(NumericalError) as e:
            basel_rwa(c)
        self.assertEqual(e.exception.code, "APPROACH_NOT_AUTHORISED")

    def test_rule_pack_pinning_and_missing_parameters_rejected(self):
        for mutate in (
            lambda c: c.update(reportingDate="2025-12-31"),
            lambda c: c["rulePack"].update(effectiveUntil="2026-12-31"),
            lambda c: c["exposures"][1]["offBalance"][0].update(type="unknown_commitment"),
            lambda c: c["rulePack"]["saRiskWeights"]["corporate"].update(A="-0.5"),
            lambda c: c["rulePack"].pop("ccf"),
            lambda c: c["exposures"][0].update(pd="0.01"),
            lambda c: c["exposures"][6].update(pd="1"),
            lambda c: c["exposures"][0].update(exposureClass="equity"),
            lambda c: c["approvals"][0].update(exposureClass="retail_regulatory"),
        ):
            c = copy.deepcopy(BOOK)
            mutate(c)
            with self.assertRaises(NumericalError):
                basel_rwa(c)
        c = copy.deepcopy(BOOK)
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(basel_rwa(c)["code"], "UNSUPPORTED_CAPABILITY")
        # mortgage without LTV is unresolved, never defaulted to a weight
        c = copy.deepcopy(BOOK)
        c["exposures"][2]["ltv"] = None
        self.assertEqual(basel_rwa(c)["unresolvedClassifications"], [{"exposureId": "mortgage-75", "exposureClass": "residential_mortgage", "reason": "ltv_missing"}])

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('basel-rwa-2026-12-04')), 8)
