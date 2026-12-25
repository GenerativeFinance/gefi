import copy, json, unittest
from pathlib import Path
from gefi_quant.mbo import mbo
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("mbo-fixtures.json").read_text())["cases"]


class MBOTests(unittest.TestCase):
    def test_hand_rollover_vesting_and_conservation(self):
        for c in CASES:
            assert_subset(c["expected"], mbo(c["input"]), 0)

    def test_threshold_neighbors_and_unvested(self):
        c = copy.deepcopy(CASES[2]["input"])
        c["incentiveHurdleMinor"] = "230"
        r = mbo(c)
        self.assertEqual(r["stakeholderPayouts"]["managementIncentive"], "0")
        c["incentiveHurdleMinor"] = "229"
        self.assertEqual(
            mbo(c)["exactPayoutsMinor"]["managementIncentive"],
            {"numerator": "1", "denominator": "10"},
        )
        c["vestedPpm"] = 0
        self.assertEqual(mbo(c)["stakeholderPayouts"]["sponsor"], "184")

    def test_unfunded_invalid_and_insolvent(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["managementRolloverMinor"] = "21"
        with self.assertRaisesRegex(NumericalError, "MBO_EQUITY"):
            mbo(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["transaction"]["exitEnterpriseValueMinor"] = "100"
        r = mbo(c)
        self.assertEqual(sum(map(int, r["stakeholderPayouts"].values())), 0)
        self.assertIsNone(r["effectiveManagementProceedsShare"])

    def test_rollover_cannot_exceed_the_enterprise_consideration(self):
        # Loan 200 + equity 100 = consideration 10 + fees 290.
        c = copy.deepcopy(CASES[0]["input"])
        c["transaction"].update(entryEnterpriseValueMinor="10", entryFeesMinor="290")
        c.update(sponsorCashMinor="90", managementRolloverMinor="10")
        self.assertEqual(mbo(c)["cashSellerConsiderationMinor"], "0")
        c.update(sponsorCashMinor="89", managementRolloverMinor="11")
        with self.assertRaisesRegex(NumericalError, "MBO_EQUITY_RECONCILIATION"):
            mbo(c)
