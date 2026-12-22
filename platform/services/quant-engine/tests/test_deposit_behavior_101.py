from copy import deepcopy
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.deposit_behavior import deposit_behavior as original
from gefi_quant.deposit_behavior_101 import VERSION, deposit_behavior


def snap(date, balance, surge="0"):
    return {"date": date, "balanceMinor": balance, "surgeMinor": surge}


def example():
    return {
        "requestedAssurance": "none", "currency": "USD", "minorDigits": 2,
        "informationCutoff": "2026-03-31", "balanceReferenceDate": "2026-01-31",
        "surgeDefinitionId": "declared", "retentionHorizonsDays": [30, 60],
        "segments": ["retail"], "rateObservations": [],
        "accounts": [
            {"id": "a", "segment": "retail", "openDate": "2026-01-01", "exit": None,
             "snapshots": [snap("2026-01-01", "10000", "1000")]},
            {"id": "b", "segment": "retail", "openDate": "2026-02-01", "exit": None,
             "snapshots": [snap("2026-02-01", "5000", "500")]},
        ],
    }


def growth(balance):
    return Fraction(int(balance["growth"]["numerator"]), int(balance["growth"]["denominator"]))


class DepositOpeningDateTests(unittest.TestCase):
    def test_opening_day_is_inclusive_and_valid_book_matches_original(self):
        book = example()
        baseline = original(book)
        candidate = deposit_behavior(book)
        self.assertEqual(candidate, {**baseline, "modelVersion": VERSION})
        balances = candidate["segments"][0]["balances"]
        self.assertEqual(balances["denominatorAccounts"], 2)
        for key, opening, closing in (("allBalancesMinor", "10000", "15000"),
                                      ("excludingSurgeMinor", "9000", "13500")):
            values = balances[key]
            self.assertEqual((values["reference"], values["cutoff"]), (opening, closing))
            self.assertEqual(growth(values), Fraction(1, 2))

    def test_preopening_row_cannot_erase_growth(self):
        book = example()
        book["accounts"][1]["snapshots"].append(snap("2026-01-31", "5000", "500"))
        balances = original(book)["segments"][0]["balances"]
        self.assertEqual(growth(balances["allBalancesMinor"]), 0)
        self.assertEqual(growth(balances["excludingSurgeMinor"]), 0)
        with self.assertRaisesRegex(NumericalError, r"SNAPSHOT_BEFORE_OPEN: b\.snapshot\.date"):
            deposit_behavior(book)

    def test_future_observation_and_after_exit_have_existing_semantics(self):
        book = example()
        book["accounts"][1]["exit"] = {"date": "2026-02-28", "kind": "customer_closure"}
        book["accounts"][1]["snapshots"].extend([
            snap("2026-03-01", "9000"), snap("2026-04-01", "99999"),
        ])
        result = deposit_behavior(book)
        self.assertEqual(result["excludedAfterCutoff"]["balanceSnapshots"], 1)
        self.assertEqual(result["segments"][0]["balances"]["allBalancesMinor"]["cutoff"], "10000")

    def test_duplicate_eligible_date_is_still_refused(self):
        book = example()
        book["accounts"][1]["snapshots"].append(deepcopy(book["accounts"][1]["snapshots"][0]))
        with self.assertRaisesRegex(NumericalError, "SNAPSHOT_TERMS"):
            deposit_behavior(book)

    def test_proof_required_returns_existing_block_without_balance_claim(self):
        result = deposit_behavior({**example(), "requestedAssurance": "proof_required"})
        self.assertEqual(result["modelVersion"], VERSION)
        self.assertEqual(result["computationStatus"], "blocked")
        self.assertNotIn("segments", result)
