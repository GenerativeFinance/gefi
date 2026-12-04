import copy, json, unittest
from pathlib import Path
from gefi_quant.recapitalization import recapitalization
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("recapitalization-fixtures.json").read_text()
)["cases"]


class RecapTests(unittest.TestCase):
    def test_hand_refinancing_fees_funding_and_sweep(self):
        for c in CASES:
            assert_subset(c["expected"], recapitalization(c["input"]), 0)

    def test_distribution_capped_and_duplicate_payoff(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedDistributionMinor"] = "1000"
        r = recapitalization(c)
        self.assertEqual(r["distributionMinor"], "105")
        self.assertEqual(r["retainedCashMinor"], "0")
        c["oldFacilities"] *= 2
        with self.assertRaisesRegex(NumericalError, "DUPLICATE_PAYOFF"):
            recapitalization(c)

    def test_rate_shock_revolver_and_undefined_coverage(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["proposedDebt"]["facilities"][0]["ratePath"][0]["referenceRatePpm"] = 200000
        c["covenantEbitdaMinor"] = "0"
        r = recapitalization(c)
        self.assertIsNone(r["netLeverage"])
        self.assertEqual(r["debtSchedule"]["periods"][0]["closingCashMinor"], "15")
        c["proposedDebt"]["facilities"][0].update(
            kind="revolver", drawPolicy="up_to_commitment", commitmentMinor="300"
        )
        c["proposedDebt"]["periods"][0]["actions"][0]["drawMinor"] = "50"
        r = recapitalization(c)
        self.assertEqual(
            r["debtSchedule"]["periods"][0]["facilities"][0]["closingPrincipalMinor"],
            "250",
        )

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('recapitalization-2026-12-04')), 6)
