"""GF-M26 carve-out-1.2.0: the dated settlement reaches every later cash balance (#139)."""
import copy
import random
import unittest

from gefi_quant.carve_out_bridge import carve_out_monthly_bridge
from gefi_quant.carve_out_intercompany import carve_out_intercompany
from gefi_quant.carve_out_settlement import carve_out_settlement_path
from gefi_quant.cash import NumericalError
from test_carve_out_bridge import hand_case as bridge_case
from test_carve_out_intercompany import OBSERVED, hand_case as intercompany_case
import json


def combined():
    return {**bridge_case(), "intercompany": intercompany_case()["intercompany"]}


def closes(path):
    return [int(row["closingCashMinor"]) for row in path["closingCash"]]


class CarveOutSettlementTests(unittest.TestCase):
    def test_hand_case_joins_the_settlement_to_both_bases(self):
        # SpinCo earns 27, 34 and 36 before working capital (fees 12, 25 and 18 after half-even proration).
        # Net working capital goes 55, 83, 100, 78, so cash flow is -1, 17 and 58. The settlement takes 50 on day one.
        c = combined()
        original = copy.deepcopy(c)
        r = carve_out_settlement_path(c)
        self.assertEqual(c, original)
        self.assertEqual((r["modelVersion"], r["computationStatus"], r["separationDate"]),
                         ("carve-out-1.2.0", "blocked_separation_funding", "2026-02-01"))
        spin, cash = r["accrualBasis"]["spin"], r["cashBasisSpin"]
        self.assertEqual((spin["openingCashAfterSettlementMinor"], closes(spin)), ("-50", [-23, 11, 47]))
        self.assertEqual(closes(cash), [-51, -34, 24])
        self.assertEqual((cash["openingFundingGapMinor"], cash["maximumFundingGapMinor"], cash["firstFundingGapDate"]),
                         ("50", "51", "2026-02-01"))
        self.assertEqual(r["accrualBasis"]["parent"]["openingCashAfterSettlementMinor"], "1050")
        self.assertEqual((r["settlementStatus"], r["unresolvedBalanceIds"]),
                         ("computed_with_unresolved_intercompany", ["ic-recharge"]))
        # The two unchanged producers, read alone, do not show the shortfall in March.
        self.assertEqual(r["monthlyBridge"]["months"][1]["cashFundingGapMinor"], "0")

    def test_both_component_outputs_are_carried_unchanged(self):
        c = combined()
        r = carve_out_settlement_path(c)
        self.assertEqual(r["monthlyBridge"], carve_out_monthly_bridge(bridge_case()))
        self.assertEqual(r["intercompany"], carve_out_intercompany(intercompany_case()))

    def test_without_a_settlement_the_paths_are_the_component_paths(self):
        c = {**bridge_case(), "intercompany": None}
        r = carve_out_settlement_path(c)
        self.assertEqual((closes(r["accrualBasis"]["spin"]), closes(r["cashBasisSpin"])), ([27, 61, 97], [-1, 16, 74]))
        self.assertEqual((r["settlementStatus"], r["intercompany"]), ("not_supplied", None))
        # 1.0.0 reports computed_with_diligence_gaps; the cash basis is 1 short in February.
        self.assertEqual(r["monthlyBridge"]["carveOut"]["computationStatus"], "computed_with_diligence_gaps")
        self.assertEqual(r["computationStatus"], "blocked_funding")

    def test_a_settlement_received_can_clear_a_gap(self):
        c = combined()
        c["separation"]["spinOpeningCashMinor"] = "-40"
        c["intercompany"]["balances"] = [{"id": "owed-to-spin", "creditor": "spin", "debtor": "parent", "amountMinor": "41",
                                          "originatedOn": "2026-01-10", "treatment": "settle_in_cash"}]
        r = carve_out_settlement_path(c)
        self.assertEqual(r["monthlyBridge"]["carveOut"]["computationStatus"], "blocked_funding")
        self.assertEqual((closes(r["cashBasisSpin"]), r["computationStatus"]), ([0, 17, 75], "computed_with_diligence_gaps"))
        c["dependencies"] = []
        self.assertEqual(carve_out_settlement_path(c)["computationStatus"], "computed")
        c["intercompany"]["balances"][0]["amountMinor"] = "40"  # one unit less leaves February one short
        r = carve_out_settlement_path(c)
        self.assertEqual((r["computationStatus"], r["cashBasisSpin"]["firstFundingGapDate"]), ("blocked_funding", "2026-03-01"))

    def test_only_cash_settlement_moves_cash(self):
        for treatment in ("retain_as_third_party", "unresolved"):
            with self.subTest(treatment=treatment):
                c = combined()
                for row in c["intercompany"]["balances"]:
                    row["treatment"] = treatment
                self.assertEqual(closes(carve_out_settlement_path(c)["accrualBasis"]["spin"]), [27, 61, 97])

    def test_missing_balance_keeps_only_computed_months(self):
        c = combined()
        c["monthlyBridge"]["periods"][1]["closingBalances"]["inventoryMinor"] = None
        r = carve_out_settlement_path(c)
        self.assertEqual((r["cashBasisStatus"], closes(r["cashBasisSpin"])), ("blocked_missing_balance", [-51]))
        c["monthlyBridge"]["openingBalances"]["payablesMinor"] = None
        self.assertIsNone(carve_out_settlement_path(c)["cashBasisSpin"])
        c["monthlyBridge"] = None
        r = carve_out_settlement_path(c)
        self.assertEqual((r["cashBasisStatus"], r["cashBasisSpin"]), ("not_supplied", None))
        self.assertEqual(r["computationStatus"], "blocked_separation_funding")

    def test_open_balances_and_untested_months_are_not_computed(self):
        # SpinCo opens at -40 and receives 41: cash of 0, 17 and 75 with every balance known and settled.
        c = combined()
        c["separation"]["spinOpeningCashMinor"], c["dependencies"] = "-40", []
        settled = {"id": "owed-to-spin", "creditor": "spin", "debtor": "parent", "amountMinor": "41",
                   "originatedOn": "2026-01-10", "treatment": "settle_in_cash"}
        c["intercompany"]["balances"] = [settled]
        self.assertEqual(carve_out_settlement_path(c)["computationStatus"], "computed")
        c["intercompany"]["balances"] = [settled, {**settled, "id": "open", "treatment": "unresolved"}]
        r = carve_out_settlement_path(c)
        self.assertEqual((r["computationStatus"], r["unresolvedBalanceIds"], closes(r["cashBasisSpin"])),
                         ("computed_with_unresolved_intercompany", ["open"], [0, 17, 75]))
        # March has no inventory balance, so March and April are untested. That outranks any computed status.
        c["monthlyBridge"]["periods"][1]["closingBalances"]["inventoryMinor"] = None
        r = carve_out_settlement_path(c)
        self.assertEqual((r["computationStatus"], closes(r["cashBasisSpin"])), ("blocked_missing_balance", [0]))
        c["dependencies"] = combined()["dependencies"]
        self.assertEqual(carve_out_settlement_path(c)["computationStatus"], "blocked_missing_balance")
        # A shortfall in a tested month still comes first: one unit less leaves February at -1.
        settled["amountMinor"] = "40"
        self.assertEqual(carve_out_settlement_path(c)["computationStatus"], "blocked_funding")

    def test_unmapped_ledger_stays_blocked_without_paths(self):
        c = combined()
        c["ledgerLines"][0]["perimeter"] = "unmapped"
        r = carve_out_settlement_path(c)
        self.assertEqual((r["computationStatus"], r["accrualBasis"], r["cashBasisSpin"], r["separationDate"]),
                         ("blocked_unmapped_ledger", None, None, None))

    def test_frozen_cases_and_refusals_carry_through(self):
        cases = json.loads(OBSERVED.read_text())["cases"]
        self.assertEqual(len(cases), 7)
        for case in cases:
            c = {**copy.deepcopy(case["input"]), "monthlyBridge": None, "intercompany": None}
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        carve_out_settlement_path(c)
                    self.assertEqual(raised.exception.code, case["observed"]["errorCode"])
                else:
                    self.assertEqual(carve_out_settlement_path(c)["monthlyBridge"]["carveOut"], case["observed"])
        c = combined()
        c["intercompany"]["eliminationDate"] = "2026-02-02"
        with self.assertRaises(NumericalError) as raised:
            carve_out_settlement_path(c)
        self.assertEqual(raised.exception.code, "INTERCOMPANY_ELIMINATION_DATE")
        with self.assertRaises(NumericalError):
            carve_out_settlement_path({**combined(), "extra": 1})

    def test_group_cash_is_conserved_and_matches_an_independent_roll(self):
        rng, flows = random.Random(139), {"parent": [], "spin": [27, 34, 36]}
        # Parent: 200 - 100 - 6 + transition fee 12, 25, 18.
        flows["parent"] = [106, 119, 112]
        working_capital = [28, 17, -22]
        for _ in range(200):
            c, net = combined(), 0
            openings = {p: rng.randint(-150, 150) for p in flows}
            c["separation"].update(parentOpeningCashMinor=str(openings["parent"]), spinOpeningCashMinor=str(openings["spin"]))
            c["intercompany"]["balances"] = []
            for i in range(rng.randint(0, 5)):
                creditor = rng.choice(["parent", "spin"])
                amount, treatment = rng.randint(0, 80), rng.choice(["settle_in_cash", "retain_as_third_party", "unresolved"])
                c["intercompany"]["balances"].append({
                    "id": f"b{i}", "creditor": creditor, "debtor": "spin" if creditor == "parent" else "parent",
                    "amountMinor": str(amount), "originatedOn": "2026-01-10", "treatment": treatment})
                if treatment == "settle_in_cash":
                    net += amount if creditor == "spin" else -amount
            r = carve_out_settlement_path(c)
            expected, balances = {}, []
            for side, change in (("parent", -net), ("spin", net)):
                balance = openings[side] + change
                expected[side] = []
                balances.append([balance])
                for flow in flows[side]:
                    balance += flow
                    expected[side].append(balance)
                balances[-1] += expected[side]
                self.assertEqual(closes(r["accrualBasis"][side]), expected[side])
            balance, cash = openings["spin"] + net, []
            for flow, change in zip(flows["spin"], working_capital):
                balance += flow - change
                cash.append(balance)
            self.assertEqual(closes(r["cashBasisSpin"]), cash)
            total = [a + b for a, b in zip(closes(r["accrualBasis"]["parent"]), closes(r["accrualBasis"]["spin"]))]
            self.assertEqual(total, [sum(openings.values()) + x for x in (133, 286, 434)])
            opening_short = any(path[0] < 0 for path in balances)
            short = min(min(path) for path in [*balances, cash]) < 0
            self.assertEqual(r["computationStatus"], "blocked_separation_funding" if opening_short else
                             "blocked_funding" if short else "computed_with_diligence_gaps")


if __name__ == "__main__":
    unittest.main()
