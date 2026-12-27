import copy
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.liquidity_funding_need import minimum_funding_need
from gefi_quant.liquidity_stress import liquidity_stress
from test_liquidity_stress import asset, config, flow


def need(ladder):
    return minimum_funding_need({"ladder": ladder, "requestedAssurance": "none"})


def funded(ladder, added):
    c = {**ladder, "openingCashMinor": str(int(ladder["openingCashMinor"]) + added)}
    return liquidity_stress(c)["firstUnmetObligation"] is None


class LiquidityFundingNeedTests(unittest.TestCase):
    def test_first_gap_understates_the_need(self):
        c = config()  # opens with 100 free
        c["flows"] = [flow("a", "outflow", 120), flow("b", "outflow", 50, "2024-03-01"), flow("late", "inflow", 500, "2024-03-02")]
        r = need(c)
        self.assertEqual(r["firstUnmetWithoutAddedCash"]["gapMinor"], "20")
        self.assertEqual((r["minimumAddedFreeCashMinor"], r["bindingDate"], r["firstShortfallDate"]), ("70", "2024-03-01", "2024-02-29"))
        self.assertEqual([p["closingFreeMinor"] for p in r["path"]], ["100", "-20", "-70", "430"])

    def test_same_day_order_changes_the_need(self):
        c = config()
        c["flows"] = [flow("in", "inflow", 50), flow("out", "outflow", 130)]
        self.assertEqual(need(c)["minimumAddedFreeCashMinor"], "0")
        c["settlementOrder"] = "outflows_before_inflows"
        self.assertEqual(need(c)["minimumAddedFreeCashMinor"], "30")

    def test_no_shortfall_reports_zero_and_no_date(self):
        r = need(config())
        self.assertEqual((r["minimumAddedFreeCashMinor"], r["bindingDate"], r["firstShortfallDate"]), ("0", None, None))

    def test_restricted_shortfall_is_not_fundable_with_free_cash(self):
        c = config()
        c["flows"] = [flow("escrow", "outflow", 41, account="restricted")]
        r = need(c)
        self.assertEqual((r["computationStatus"], r["minimumAddedFreeCashMinor"]), ("not_fundable_with_free_cash", None))
        self.assertEqual(r["blockingObligation"]["id"], "escrow")

    def test_need_is_exactly_minimal_across_seeded_ladders(self):
        random_ = random.Random(120)
        positive = 0
        for _ in range(150):
            c = config()
            c["settlementOrder"] = random_.choice(["inflows_before_outflows", "outflows_before_inflows"])
            c["scenario"].update(inflowMultiplier=random_.choice(["1", "0.5"]), outflowMultiplier=random_.choice(["1", "1.37"]),
                                 inflowDelayDays=random_.randint(0, 2), collateralHaircut="0.15")
            days = ["2024-02-28", "2024-02-29", "2024-03-01", "2024-03-02", "2024-03-05"]
            c["flows"] = [flow(f"f{i}", random_.choice(["inflow", "outflow", "outflow"]), random_.randint(0, 90), random_.choice(days))
                          for i in range(8)]
            c["flows"].append(flow("release", "release_restricted", 15, random_.choice(days), "restricted"))
            c["collateral"] = [asset(date=random_.choice(days[1:4]))]
            added = int(need(c)["minimumAddedFreeCashMinor"])
            self.assertTrue(funded(c, added))
            if added:
                positive += 1
                self.assertFalse(funded(c, added - 1))
        self.assertGreater(positive, 50)

    def test_refusals_proof_and_immutability(self):
        c = {"ladder": config(), "requestedAssurance": "none"}
        original = copy.deepcopy(c)
        minimum_funding_need(c)
        self.assertEqual(c, original)
        self.assertEqual(minimum_funding_need({**c, "requestedAssurance": "proof_required"})["code"], "UNSUPPORTED_CAPABILITY")
        c["ladder"]["requestedAssurance"] = "proof_required"
        with self.assertRaises(NumericalError) as raised:
            minimum_funding_need(c)
        self.assertEqual(raised.exception.code, "ASSURANCE_POLICY")
        self.assertIsNone(need(config())["regulatory"]["LCR"])


if __name__ == "__main__":
    unittest.main()
