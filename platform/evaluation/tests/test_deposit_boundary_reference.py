"""GF-M83 (#195): hand-derived boundary balances and exact cohort selection, model-local.

The retained readback (#959/#989) proves the stored bytes come back unchanged; it does not pin how the
deposit producers treat events and snapshots that fall exactly on the reference or cutoff date, or which
accounts a cohort selects. These isolated synthetic fixtures pin both against hand arithmetic, with no
database, API, registry or run dispatch involved.

Authored synthetic accounts only.
"""
from copy import deepcopy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.deposit_behavior import deposit_behavior
from gefi_quant.deposit_retention import deposit_retention


def q(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def snap(date, balance, surge="0"):
    return {"date": date, "balanceMinor": balance, "surgeMinor": surge}


def acct(aid, segment, opened, exit_=None, snapshots=()):
    return {"id": aid, "segment": segment, "openDate": opened, "exit": exit_, "snapshots": list(snapshots)}


CLOSE, MIGRATE = "customer_closure", "internal_migration"
BOOK = {
    "requestedAssurance": "none", "currency": "EUR", "minorDigits": 2,
    "informationCutoff": "2026-12-31", "balanceReferenceDate": "2026-06-30", "surgeDefinitionId": "fictional-surge",
    "retentionHorizonsDays": [180, 364, 365], "segments": ["retail", "sme"], "rateObservations": [],
    "accounts": [
        # closes exactly on the reference date: zero at reference and cutoff, event at day 180
        acct("x1", "retail", "2026-01-01", {"date": "2026-06-30", "kind": CLOSE}, [snap("2026-06-30", "1000")]),
        # fully surge-flagged at reference; closes exactly on the cutoff: counted, zero at cutoff
        acct("x2", "retail", "2026-01-01", {"date": "2026-12-31", "kind": CLOSE},
             [snap("2026-06-30", "2000", "2000"), snap("2026-12-31", "3000")]),
        # migrates on 30 Sep; a later snapshot does not bring its balance back
        acct("x3", "retail", "2026-01-01", {"date": "2026-09-30", "kind": MIGRATE},
             [snap("2026-06-30", "500"), snap("2026-10-15", "700")]),
        # opens exactly on the cutoff: in the cohort at age 0; its post-cutoff snapshot is excluded
        acct("x4", "retail", "2026-12-31", None, [snap("2026-12-31", "800", "100"), snap("2027-01-01", "9999")]),
        # opens after the cutoff: excluded
        acct("x5", "retail", "2027-01-01", None, [snap("2027-01-01", "50")]),
        # nothing at the reference date: growth undefined, not infinite
        acct("s1", "sme", "2026-07-01", None, [snap("2026-12-31", "400")]),
    ],
}


class DepositBoundaryBalances(unittest.TestCase):
    def setUp(self):
        self.out = deposit_behavior(deepcopy(BOOK))
        self.retail, self.sme = self.out["segments"]

    def test_balances_at_reference_and_cutoff_boundaries(self):
        # Reference 2026-06-30: x1 0 (closed that day), x2 2000 (all surge), x3 500, x4 0 (not yet open).
        # Cutoff 2026-12-31: x1 0, x2 0 (closed that day), x3 0 (migrated 30 Sep), x4 800 of which 100 surge.
        ref_all, ref_surge = 0 + 2000 + 500 + 0, 2000
        cut_all, cut_surge = 0 + 0 + 0 + 800, 100
        balances = self.retail["balances"]
        self.assertEqual(balances["allBalancesMinor"],
                         {"reference": str(ref_all), "cutoff": str(cut_all), "growth": q(F(cut_all, ref_all) - 1)})
        self.assertEqual(balances["excludingSurgeMinor"],
                         {"reference": str(ref_all - ref_surge), "cutoff": str(cut_all - cut_surge),
                          "growth": q(F(cut_all - cut_surge, ref_all - ref_surge) - 1)})
        self.assertEqual((balances["allBalancesMinor"]["growth"], balances["excludingSurgeMinor"]["growth"]),
                         (q(F(-17, 25)), q(F(2, 5))))
        # Surge-flagged accounts stay in the denominator; the after-cutoff account does not enter it.
        self.assertEqual((balances["denominatorAccounts"], self.retail["accounts"]["inCohort"],
                          self.retail["accounts"]["withSurgeFlag"]), (4, 4, 2))
        # No balance at the reference date: growth is undefined (null), never infinite or zero.
        self.assertEqual(self.sme["balances"]["allBalancesMinor"], {"reference": "0", "cutoff": "400", "growth": None})
        self.assertEqual(self.out["excludedAfterCutoff"],
                         {"rateObservations": 0, "accountEvents": 0, "balanceSnapshots": 1, "accountsOpenedAfterCutoff": 1})

    def test_retention_counts_exits_on_the_cutoff(self):
        # Durations: x1 180 (closure), x2 364 (closure on the cutoff), x3 272 (migration, censored), x4 0 (open).
        self.assertEqual(self.retail["accounts"],
                         {"inCohort": 4, "customerClosures": 2, "internalMigrations": 1, "openAtCutoff": 1, "withSurgeFlag": 2})
        steps = [(s["day"], s["atRisk"], s["events"], s["survival"]) for s in self.retail["retention"]["steps"]]
        self.assertEqual(steps, [(180, 3, 1, q(F(2, 3))), (364, 1, 1, q(0))])
        self.assertEqual([(h["day"], h["atRisk"], h["status"], h["survival"]) for h in self.retail["retention"]["atHorizons"]],
                         [(180, 3, "estimated", q(F(2, 3))), (364, 1, "estimated", q(0)),
                          (365, 0, "beyond_follow_up", q(0))])
        # Migration as exit: 2/3, then 2/3 x 1/2 at day 272, then 0 at day 364.
        self.assertEqual([h["survival"] for h in self.retail["retentionMigrationAsExit"]], [q(F(2, 3)), q(0), q(0)])

    def test_one_day_moves_change_exactly_the_boundary_account(self):
        later = deepcopy(BOOK)
        later["accounts"][1]["exit"]["date"] = "2027-01-01"  # x2 now closes after the cutoff: status unknown, open
        seg = deposit_behavior(later)["segments"][0]
        self.assertEqual(seg["balances"]["allBalancesMinor"]["cutoff"], str(3000 + 800))
        self.assertEqual(seg["accounts"]["openAtCutoff"], 2)
        self.assertEqual(deposit_behavior(later)["excludedAfterCutoff"]["accountEvents"], 1)
        earlier = deepcopy(BOOK)
        earlier["accounts"][0]["exit"]["date"] = "2026-07-01"  # x1 closes the day after the reference date
        self.assertEqual(deposit_behavior(earlier)["segments"][0]["balances"]["allBalancesMinor"]["reference"], str(1000 + 2000 + 500))

    def test_same_day_open_and_exit_is_a_day_zero_exit(self):
        # y1 opens and closes on the reference date with a same-day, all-surge snapshot of 300;
        # y2 opens and migrates on the cutoff; y3 stays open, 1000 at reference and 1100 at cutoff.
        book = deepcopy(BOOK)
        book["accounts"] = [
            acct("y1", "retail", "2026-06-30", {"date": "2026-06-30", "kind": CLOSE}, [snap("2026-06-30", "300", "300")]),
            acct("y2", "retail", "2026-12-31", {"date": "2026-12-31", "kind": MIGRATE}, [snap("2026-12-31", "700")]),
            acct("y3", "retail", "2026-01-01", None, [snap("2026-06-30", "1000"), snap("2026-12-31", "1100")]),
            acct("s1", "sme", "2026-07-01", None, [snap("2026-12-31", "400")]),
        ]
        retail = deposit_behavior(book)["segments"][0]
        # An exit on day d zeroes the balance from d, so the same-day snapshots never count:
        # reference 0 + 0 + 1000, cutoff 0 + 0 + 1100, growth 1/10 with or without surge.
        growth = q(F(1100, 1000) - 1)
        self.assertEqual(retail["balances"]["allBalancesMinor"], {"reference": "1000", "cutoff": "1100", "growth": growth})
        self.assertEqual(retail["balances"]["excludingSurgeMinor"], {"reference": "1000", "cutoff": "1100", "growth": growth})
        # Both same-day accounts stay in the cohort and the denominator; y1's flag is still counted.
        self.assertEqual(retail["accounts"],
                         {"inCohort": 3, "customerClosures": 1, "internalMigrations": 1, "openAtCutoff": 1, "withSurgeFlag": 1})
        self.assertEqual(retail["balances"]["denominatorAccounts"], 3)
        # Durations y1 0 (closure), y2 0 (migration, censored), y3 364. Day 0: 3 at risk, 1 closure -> 2/3;
        # with migration as exit, 2 of 3 -> 1/3. Follow-up ends at 364, so 365 is beyond it.
        self.assertEqual([(s["day"], s["atRisk"], s["events"], s["survival"]) for s in retail["retention"]["steps"]],
                         [(0, 3, 1, q(F(2, 3)))])
        self.assertEqual([(h["day"], h["atRisk"], h["status"], h["survival"]) for h in retail["retention"]["atHorizons"]],
                         [(180, 1, "estimated", q(F(2, 3))), (364, 1, "estimated", q(F(2, 3))),
                          (365, 0, "beyond_follow_up", q(F(2, 3)))])
        self.assertEqual([h["survival"] for h in retail["retentionMigrationAsExit"]], [q(F(1, 3))] * 3)
        # An exit one day before opening is refused, never read as a day-zero exit.
        before = deepcopy(book)
        before["accounts"][0]["exit"]["date"] = "2026-06-29"
        with self.assertRaises(NumericalError) as raised:
            deposit_behavior(before)
        self.assertEqual((raised.exception.code, raised.exception.field), ("EXIT_TERMS", "y1"))

    def test_surge_boundaries(self):
        over = deepcopy(BOOK)
        over["accounts"][1]["snapshots"][0]["surgeMinor"] = "2001"  # surge above the balance
        with self.assertRaises(NumericalError) as raised:
            deposit_behavior(over)
        self.assertEqual((raised.exception.code, raised.exception.field), ("SNAPSHOT_TERMS", "x2"))
        negative = deepcopy(BOOK)
        negative["accounts"][2]["snapshots"][0]["balanceMinor"] = "-1"
        with self.assertRaises(NumericalError) as raised:
            deposit_behavior(negative)
        self.assertEqual(raised.exception.code, "SNAPSHOT_TERMS")


RETENTION = {
    "cohortId": "fictional-cohort", "sourceId": "authored-fixture", "informationCutoff": "2026-12-31",
    "retentionHorizonsDays": [1, 30], "segments": ["retail", "sme"],
    "accounts": [
        {"id": "r1", "segment": "retail", "openDate": "2026-12-01", "exit": {"date": "2026-12-31", "kind": CLOSE}},
        {"id": "r2", "segment": "retail", "openDate": "2026-12-01", "exit": {"date": "2027-01-01", "kind": CLOSE}},
        {"id": "r3", "segment": "retail", "openDate": "2026-12-31", "exit": None},
        {"id": "r4", "segment": "retail", "openDate": "2027-01-01", "exit": None},
    ],
}


class DepositCohortSelection(unittest.TestCase):
    def test_cutoff_day_selection_is_exact(self):
        out = deposit_retention(deepcopy(RETENTION))
        retail, sme = out["segments"]
        # r1 closes on the cutoff (counted, age 30); r2's closure is after it (open, censored at 30);
        # r3 opens on the cutoff (age 0, censored); r4 opens after it (excluded).
        self.assertEqual(out["excludedAfterCutoff"], {"accountsOpenedAfterCutoff": 1, "accountEvents": 1})
        self.assertEqual(retail["accounts"], {"inCohort": 3, "customerClosures": 1, "internalMigrations": 0, "openAtCutoff": 2})
        self.assertEqual([(r["day"], r["atRisk"], r["customerClosures"], r["administrativeCensors"]) for r in retail["removalTable"]],
                         [(0, 3, 0, 1), (30, 2, 1, 1)])
        # Events before same-age censors: at day 30, 2 at risk and 1 closure -> 1/2.
        horizons = {h["day"]: h for h in retail["customerRetention"]["atHorizons"]}
        self.assertEqual((horizons[1]["survival"], horizons[1]["atRisk"]), (q(1), 2))
        self.assertEqual((horizons[30]["survival"], horizons[30]["atRisk"]), (q(F(1, 2)), 2))
        self.assertEqual((sme["segment"], sme["cohortStatus"], sme["accounts"]["inCohort"]), ("sme", "no_cohort", 0))

    def test_cohort_id_is_a_label_not_a_selector(self):
        a = deposit_retention(deepcopy(RETENTION))
        b = deposit_retention({**deepcopy(RETENTION), "cohortId": "fictional-cohort-b"})
        self.assertEqual(a["segments"], b["segments"])
        self.assertEqual((a["cohortId"], b["cohortId"]), ("fictional-cohort", "fictional-cohort-b"))
        self.assertNotEqual(a["configurationSha256"], b["configurationSha256"])

    def test_segments_select_and_order_but_never_silently_drop(self):
        swapped = {**deepcopy(RETENTION), "segments": ["sme", "retail"]}
        self.assertEqual([s["segment"] for s in deposit_retention(swapped)["segments"]], ["sme", "retail"])
        narrowed = {**deepcopy(RETENTION), "segments": ["sme"]}  # retail accounts present but not selected
        with self.assertRaises(NumericalError) as raised:
            deposit_retention(narrowed)
        self.assertEqual((raised.exception.code, raised.exception.field), ("ACCOUNT_TERMS", "r1"))
        book = {**deepcopy(BOOK), "segments": ["sme"]}
        with self.assertRaises(NumericalError) as raised:
            deposit_behavior(book)
        self.assertEqual((raised.exception.code, raised.exception.field), ("ACCOUNT_TERMS", "x1"))

    def test_same_day_exit_is_day_zero_under_the_recorded_cohort(self):
        # z1 opens and closes on 1 Dec (age 0, closure); z2 opens 1 Dec and stays open (censored at 30).
        cohort = {**deepcopy(RETENTION), "accounts": [
            {"id": "z1", "segment": "retail", "openDate": "2026-12-01", "exit": {"date": "2026-12-01", "kind": CLOSE}},
            {"id": "z2", "segment": "retail", "openDate": "2026-12-01", "exit": None},
        ]}
        out = deposit_retention(cohort)
        retail = out["segments"][0]
        self.assertEqual((out["cohortId"], out["sourceId"]), ("fictional-cohort", "authored-fixture"))
        self.assertEqual(retail["accounts"], {"inCohort": 2, "customerClosures": 1, "internalMigrations": 0, "openAtCutoff": 1})
        self.assertEqual([(r["day"], r["atRisk"], r["customerClosures"], r["administrativeCensors"]) for r in retail["removalTable"]],
                         [(0, 2, 1, 0), (30, 1, 0, 1)])
        self.assertEqual([(s["day"], s["survival"]) for s in retail["customerRetention"]["steps"]], [(0, q(F(1, 2)))])
        # The cohort label is required and must be an identifier; it is never inferred.
        for bad in (None, ""):
            with self.assertRaises(NumericalError) as raised:
                deposit_retention({**cohort, "cohortId": bad})
            self.assertEqual((raised.exception.code, raised.exception.field), ("INVALID_ID", "cohortId"))
        missing = deepcopy(cohort)
        del missing["cohortId"]
        with self.assertRaises(NumericalError) as raised:
            deposit_retention(missing)
        self.assertEqual(raised.exception.code, "INPUT_FIELDS")

    def test_empty_cohort_zero_balance_and_zero_movement_stay_distinct(self):
        # retail has no accounts; sme holds one account at 0 both days; flat holds 500 both days.
        book = {**deepcopy(BOOK), "segments": ["retail", "sme", "flat"], "accounts": [
            acct("z0", "sme", "2026-01-01", None, [snap("2026-06-30", "0"), snap("2026-12-31", "0")]),
            acct("f1", "flat", "2026-01-01", None, [snap("2026-06-30", "500"), snap("2026-12-31", "500")]),
        ]}
        retail, sme, flat = deposit_behavior(book)["segments"]
        self.assertEqual((retail["accounts"]["inCohort"], retail["balances"]["denominatorAccounts"], retail["retention"]["atHorizons"]),
                         (0, 0, []))
        self.assertIsNone(retail["balances"]["allBalancesMinor"]["growth"])
        # A held zero balance is in the cohort, but growth on a zero base is undefined (null), not zero.
        self.assertEqual((sme["accounts"]["inCohort"], sme["balances"]["allBalancesMinor"]),
                         (1, {"reference": "0", "cutoff": "0", "growth": None}))
        # Unchanged non-zero balances are zero movement: growth exactly 0, never null.
        self.assertEqual(flat["balances"]["allBalancesMinor"], {"reference": "500", "cutoff": "500", "growth": q(0)})
        self.assertEqual(flat["balances"]["excludingSurgeMinor"]["growth"], q(0))


if __name__ == "__main__":
    unittest.main()
