"""#139: exhaustive pre/post-separation reconciliation of carve-out-intercompany-1.0.0 treatments.

Every combination of direction (parent->spin, spin->parent) and treatment (settle_in_cash, retain_as_third_party,
unresolved) for three balances, 6**3 = 216 books, is checked against identities derived here from the inputs alone:
the combined (pre-separation) view eliminates every balance symmetrically; at separation, cash settlements move the
same amount out of one perimeter and into the other, retained balances become matching third-party positions, and
unresolved balances stay visible and mark the result. An unmapped ledger line blocks every such book without any
elimination. The carve-out itself is embedded unchanged. Treatment remains a caller-supplied policy: this test
does not decide which treatment is right for any balance.
"""
import copy
from itertools import product
import unittest

from gefi_quant.carve_out import carve_out
from gefi_quant.carve_out_intercompany import carve_out_intercompany
from test_carve_out_intercompany import base_input

AMOUNTS = (50, 20, 7)
DIRECTIONS = (("parent", "spin"), ("spin", "parent"))
TREATMENTS = ("settle_in_cash", "retain_as_third_party", "unresolved")
OTHER = {"parent": "spin", "spin": "parent"}


def books():
    for choice in product(product(DIRECTIONS, TREATMENTS), repeat=len(AMOUNTS)):
        yield [{"id": f"ic-{i}", "creditor": c, "debtor": d, "amountMinor": str(a), "originatedOn": "2026-01-15",
                "treatment": t} for i, (a, ((c, d), t)) in enumerate(zip(AMOUNTS, choice))]


def expected(balances, opening):
    def total(side, role, treatment=None):
        return sum(int(b["amountMinor"]) for b in balances
                   if b[role] == side and (treatment is None or b["treatment"] == treatment))
    at = {}
    for side in ("parent", "spin"):
        change = total(side, "creditor", "settle_in_cash") - total(side, "debtor", "settle_in_cash")
        cash = opening[side] + change
        at[side] = {
            "suppliedOpeningCashMinor": str(opening[side]), "cashChangeMinor": str(change),
            "openingCashAfterSettlementMinor": str(cash), "settlementFundingGapMinor": str(max(0, -cash)),
            "thirdPartyReceivableMinor": str(total(side, "creditor", "retain_as_third_party")),
            "thirdPartyPayableMinor": str(total(side, "debtor", "retain_as_third_party")),
            "unresolvedReceivableMinor": str(total(side, "creditor", "unresolved")),
            "unresolvedPayableMinor": str(total(side, "debtor", "unresolved")),
        }
    combined = {side: {"receivableFromCounterpartyMinor": str(total(side, "creditor")),
                       "payableToCounterpartyMinor": str(total(side, "debtor"))} for side in ("parent", "spin")}
    unresolved = sorted(b["id"] for b in balances if b["treatment"] == "unresolved")
    return combined, at, unresolved


class IntercompanyTreatmentGrid(unittest.TestCase):
    def test_every_direction_and_treatment_reconciles(self):
        base = base_input()
        carve = carve_out(copy.deepcopy(base))
        opening = {"parent": int(base["separation"]["parentOpeningCashMinor"]),
                   "spin": int(base["separation"]["spinOpeningCashMinor"])}
        date = base["separation"]["periods"][0]["startDate"]
        count = 0
        for balances in books():
            count += 1
            result = carve_out_intercompany({**copy.deepcopy(base), "intercompany": {"eliminationDate": date, "balances": balances}})
            combined, at, unresolved = expected(balances, opening)
            with self.subTest(book=[(b["creditor"], b["treatment"]) for b in balances]):
                self.assertEqual(result["carveOut"], carve)
                self.assertEqual(result["combinedElimination"], {
                    "throughDateExclusive": date, **combined,
                    "eliminatedMinor": str(sum(AMOUNTS)), "eliminationResidualMinor": "0"})
                # The pre-separation view is symmetric: what one side is owed, the other owes.
                for side in ("parent", "spin"):
                    self.assertEqual(combined[side]["receivableFromCounterpartyMinor"],
                                     combined[OTHER[side]]["payableToCounterpartyMinor"])
                self.assertEqual(result["atSeparation"], {**at, "cashResidualMinor": "0", "thirdPartyResidualMinor": "0"})
                # Post-separation: settlements conserve cash and retained positions mirror each other.
                self.assertEqual(int(at["parent"]["cashChangeMinor"]) + int(at["spin"]["cashChangeMinor"]), 0)
                self.assertEqual(at["parent"]["thirdPartyReceivableMinor"], at["spin"]["thirdPartyPayableMinor"])
                self.assertEqual(at["parent"]["unresolvedPayableMinor"], at["spin"]["unresolvedReceivableMinor"])
                self.assertEqual(result["unresolvedBalanceIds"], unresolved)
                self.assertEqual(result["eliminationStatus"],
                                 "computed_with_unresolved_intercompany" if unresolved else "computed")
        self.assertEqual(count, 216)

    def test_unmapped_ledger_line_blocks_every_book_without_elimination(self):
        base = base_input()
        base["ledgerLines"][0] = {**base["ledgerLines"][0], "perimeter": "unmapped", "poolId": None}
        date = base["separation"]["periods"][0]["startDate"]
        for balances in books():
            result = carve_out_intercompany({**copy.deepcopy(base), "intercompany": {"eliminationDate": date, "balances": balances}})
            self.assertEqual((result["eliminationStatus"], result["combinedElimination"], result["atSeparation"]),
                             ("blocked_carve_out", None, None))
            self.assertEqual(result["carveOut"]["computationStatus"], "blocked_unmapped_ledger")
            self.assertEqual(result["balances"], balances)


if __name__ == "__main__":
    unittest.main()
