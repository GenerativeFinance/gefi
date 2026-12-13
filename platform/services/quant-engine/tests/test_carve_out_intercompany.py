"""GF-M26 carve-out-intercompany-1.0.0: dated elimination of supplied parent/spin intercompany balances (#139)."""

import copy
import json
import unittest
from pathlib import Path

from gefi_quant.carve_out import carve_out
from gefi_quant.carve_out_intercompany import carve_out_intercompany
from gefi_quant.cash import NumericalError
from test_carve_out_bridge import hand_case as bridge_case

OBSERVED = Path(__file__).resolve().parent / "reference_studies" / "carve-out-2026-12-04-observed.json"


def base_input():
    """The carve-out-1.0.0 input of the 1.1.0 hand case (Feb-Apr 2026 forecast, parent cash 1000, spin cash 0)."""
    case = bridge_case()
    return {k: case[k] for k in ("separation", "ledgerLines", "dependencies", "unmappedPolicy")}


def hand_case():
    return {**base_input(), "intercompany": {"eliminationDate": "2026-02-01", "balances": [
        {"id": "ic-loan", "creditor": "parent", "debtor": "spin", "amountMinor": "50", "originatedOn": "2025-12-15",
         "treatment": "settle_in_cash"},
        {"id": "ic-services", "creditor": "spin", "debtor": "parent", "amountMinor": "20", "originatedOn": "2026-01-10",
         "treatment": "retain_as_third_party"},
        {"id": "ic-recharge", "creditor": "parent", "debtor": "spin", "amountMinor": "5", "originatedOn": "2026-01-31",
         "treatment": "unresolved"},
    ]}}


class CarveOutIntercompanyTests(unittest.TestCase):
    def test_hand_case(self):
        case = hand_case()
        original = copy.deepcopy(case)
        result = carve_out_intercompany(case)
        self.assertEqual(case, original)
        self.assertEqual((result["model"], result["modelVersion"], result["eliminationStatus"]),
                         ("GF-M26", "carve-out-intercompany-1.0.0", "computed_with_unresolved_intercompany"))
        self.assertEqual(result["carveOut"], carve_out(base_input()))
        self.assertEqual(result["eliminationDate"], "2026-02-01")
        self.assertEqual(result["unresolvedBalanceIds"], ["ic-recharge"])
        # Combined view through 2026-02-01: parent is owed 50 + 5 and owes 20; spin the reverse; 75 eliminated.
        self.assertEqual(result["combinedElimination"], {
            "throughDateExclusive": "2026-02-01",
            "parent": {"receivableFromCounterpartyMinor": "55", "payableToCounterpartyMinor": "20"},
            "spin": {"receivableFromCounterpartyMinor": "20", "payableToCounterpartyMinor": "55"},
            "eliminatedMinor": "75", "eliminationResidualMinor": "0"})
        # On 2026-02-01: the loan settles 50 in cash (parent 1000 -> 1050, spin 0 -> -50, a funding gap of 50);
        # the services balance survives as a third-party 20; the recharge stays unresolved.
        self.assertEqual(result["atSeparation"], {
            "parent": {"suppliedOpeningCashMinor": "1000", "cashChangeMinor": "50",
                       "openingCashAfterSettlementMinor": "1050", "settlementFundingGapMinor": "0",
                       "thirdPartyReceivableMinor": "0", "thirdPartyPayableMinor": "20",
                       "unresolvedReceivableMinor": "5", "unresolvedPayableMinor": "0"},
            "spin": {"suppliedOpeningCashMinor": "0", "cashChangeMinor": "-50",
                     "openingCashAfterSettlementMinor": "-50", "settlementFundingGapMinor": "50",
                     "thirdPartyReceivableMinor": "20", "thirdPartyPayableMinor": "0",
                     "unresolvedReceivableMinor": "0", "unresolvedPayableMinor": "5"},
            "cashResidualMinor": "0", "thirdPartyResidualMinor": "0"})

    def test_no_balances_and_all_resolved(self):
        case = hand_case()
        case["intercompany"]["balances"] = []
        result = carve_out_intercompany(case)
        self.assertEqual((result["eliminationStatus"], result["combinedElimination"]["eliminatedMinor"]),
                         ("computed", "0"))
        case = hand_case()
        case["intercompany"]["balances"][2]["treatment"] = "settle_in_cash"
        result = carve_out_intercompany(case)
        self.assertEqual((result["eliminationStatus"], result["atSeparation"]["spin"]["cashChangeMinor"]),
                         ("computed", "-55"))

    def test_frozen_carve_out_cases_are_embedded_unchanged(self):
        for case in json.loads(OBSERVED.read_text())["cases"]:
            if "errorCode" in case["observed"]:
                continue
            with self.subTest(case=case["id"]):
                start = case["input"]["separation"]["periods"][0]["startDate"]
                value = {**copy.deepcopy(case["input"]),
                         "intercompany": {"eliminationDate": start, "balances": []}}
                result = carve_out_intercompany(value)
                self.assertEqual(result["carveOut"], case["observed"])
                expected = ("blocked_carve_out" if case["observed"]["computationStatus"] == "blocked_unmapped_ledger"
                            else "computed")
                self.assertEqual(result["eliminationStatus"], expected)

    def test_blocked_carve_out_keeps_the_balances_but_no_elimination(self):
        case = hand_case()
        case["ledgerLines"][0] = {**case["ledgerLines"][0], "perimeter": "unmapped", "poolId": None}
        result = carve_out_intercompany(case)
        self.assertEqual((result["eliminationStatus"], result["combinedElimination"], result["atSeparation"]),
                         ("blocked_carve_out", None, None))
        self.assertEqual(len(result["balances"]), 3)

    def test_refusals(self):
        def refuse(mutate, code):
            case = hand_case()
            mutate(case)
            with self.assertRaises(NumericalError) as raised:
                carve_out_intercompany(case)
            self.assertEqual(raised.exception.code, code)

        balance = lambda case, i: case["intercompany"]["balances"][i]
        cases = {
            "date not the first forecast start": (
                lambda c: c["intercompany"].update(eliminationDate="2026-01-31"), "INTERCOMPANY_ELIMINATION_DATE"),
            "originated on the elimination date": (
                lambda c: balance(c, 0).update(originatedOn="2026-02-01"), "INTERCOMPANY_DATE_ORDER"),
            "same perimeter": (lambda c: balance(c, 0).update(debtor="parent"), "INTERCOMPANY_COUNTERPARTY"),
            "unknown perimeter": (lambda c: balance(c, 0).update(debtor="shared"), "INTERCOMPANY_COUNTERPARTY"),
            "unknown treatment": (lambda c: balance(c, 0).update(treatment="forgive"), "INTERCOMPANY_TREATMENT"),
            "duplicate id": (lambda c: balance(c, 1).update(id="ic-loan"), "DUPLICATE_INTERCOMPANY_ID"),
            "negative amount": (lambda c: balance(c, 0).update(amountMinor="-1"), "NEGATIVE_DOMAIN"),
            "extra field": (lambda c: balance(c, 0).update(note="x"), "INPUT_FIELDS"),
            "not a list": (lambda c: c["intercompany"].update(balances={}), "INTERCOMPANY_LIMIT"),
            "missing intercompany": (lambda c: c.pop("intercompany"), "INPUT_FIELDS"),
        }
        for name, (mutate, code) in cases.items():
            with self.subTest(name=name):
                refuse(mutate, code)


if __name__ == "__main__":
    unittest.main()
