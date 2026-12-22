"""GF-M52 dated universes, causal periods, turnover and delistings against independent restatements (Refs #164).

The main suite checks one lag shift, one post-formation perturbation and one delisting; the exit file pins the
declared exit policy. This file adds what neither pins:

* causal periods: the lookback window is exactly panel dates t-L+1..t (a change one date earlier is invisible, a
  change on t-L+1 is not), and the formation/trade schedule is first formation L, then every H dates, trade at
  formation + lag, with no formation whose trade would fall on or after the last date;
* universe construction: a name listed mid-panel joins only once its whole lookback is observed; a name delisted
  or unavailable on the formation date is not eligible; a name that delists after the formation date is in the
  formation universe (no survivor filtering), and a survivor-only panel visibly changes the weights;
* turnover: every dated row's turnover equals sum |target - held book| at the trade date, where the held book
  loses delisted names at their delisting date; trade cost is exactly turnover x rate and borrow is exactly the
  fee rate x short gross held;
* a name that delists between formation and trade (inside the signal-to-trade lag) is refused for the whole run
  (`HELD_RETURN_MISSING`), not silently traded. This is recorded as a finding of cross-sectional-reversion-1.0.0:
  the formation target is executed unchanged at the trade date, so a realistic universe with delistings inside
  the lag cannot be simulated. A held name whose return is missing (status `unavailable`) is refused the same way.
  The producer is pinned by the retained nested replay, so it is not changed here.

Test code only; `gefi_quant.cross_sectional_reversion` is unchanged.
"""
import copy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion import cross_sectional_reversion
from test_cross_sectional_reversion import config, synthetic


def run(panel, **kw):
    return cross_sectional_reversion(config(panel, **{"lookbackDates": 3, "holdingDates": 4, **kw}))


def dates(panel):
    return [p["date"] for p in panel]


def asset(panel, t, aid):
    return next(a for a in panel[t]["assets"] if a["id"] == aid)


def delist(panel, aid, at, settlement="-0.400000"):
    for t, snap in enumerate(panel):
        if t == at:
            asset(panel, t, aid).update(status="delisted", returnSincePrior=settlement)
        if t > at:
            snap["assets"] = [a for a in snap["assets"] if a["id"] != aid]


TOL = F(1, 10**11)  # outputs are 12-place decimal strings


def close(case, value, expected, msg=None):
    case.assertLessEqual(abs(F(value) - expected), TOL, (msg, value, expected))


def weights(row):
    return {k: F(v) for k, v in row["weights"].items()}


class CausalPeriods(unittest.TestCase):
    def test_lookback_reads_exactly_dates_t_minus_l_plus_1_to_t(self):
        panel = synthetic(40, 164)
        base = run(panel)
        second = base["rebalances"][1]
        f = dates(panel).index(second["formationDate"])
        for t, visible in ((f - 3, False), (f - 2, True), (f, True), (f + 1, False)):
            changed = copy.deepcopy(panel)
            asset(changed, t, "S0_0")["returnSincePrior"] = "0.250000"
            other = run(changed)["rebalances"][1]
            same = other["groupRelativeDeviations"] == second["groupRelativeDeviations"]
            self.assertEqual(same, not visible, (t - f, visible))

    def test_formation_and_trade_schedule(self):
        panel = synthetic(30, 1)
        n = len(panel)
        for lookback in (1, 4):
            for hold in (1, 3, 5):
                for lag in (1, 2, 3):
                    out = run(panel, lookbackDates=lookback, holdingDates=hold, signalToTradeLagDates=lag)
                    expected, f = [], lookback
                    while f + lag < n - 1:
                        expected.append((f, f + lag))
                        f += hold
                    got = [(dates(panel).index(r["formationDate"]), dates(panel).index(r["tradeDate"]))
                           for r in out["rebalances"]]
                    self.assertEqual(got, expected, (lookback, hold, lag))

    def test_truncating_after_the_trade_date_leaves_the_formation_unchanged(self):
        panel = synthetic(40, 7)
        base = run(panel, signalToTradeLagDates=2)
        for k, row in enumerate(base["rebalances"]):
            trade = dates(panel).index(row["tradeDate"])
            if trade + 2 > len(panel):
                continue
            prefix = run(panel[:trade + 2], signalToTradeLagDates=2)["rebalances"]
            self.assertEqual(prefix[k]["weights"], row["weights"], k)
            self.assertEqual(prefix[k]["groupRelativeDeviations"], row["groupRelativeDeviations"], k)


class UniverseConstruction(unittest.TestCase):
    def test_a_name_listed_mid_panel_joins_only_after_a_complete_lookback(self):
        panel = synthetic(24, 3, groups=1, per_group=4)
        listed = 6
        for t in range(listed, len(panel)):
            panel[t]["assets"].append({"id": "NEW", "group": "G0", "status": "active",
                                       "returnSincePrior": None if t == listed else "0.010000",
                                       "borrowable": True, "factorLoadings": {}})
        out = run(panel, holdingDates=1)
        for row in out["rebalances"]:
            f = dates(panel).index(row["formationDate"])
            # Returns are observed from listed + 1; a lookback of 3 needs listed+1..f, so f >= listed + 3.
            self.assertEqual("NEW" in row["groupRelativeDeviations"], f >= listed + 3, f)
        # A name whose first panel row already carries a return still needs every lookback date to be present:
        # dates before its listing are absent, never treated as zero.
        for t in range(listed, len(panel)):
            asset(panel, t, "NEW")["returnSincePrior"] = "0.020000"
        for row in run(panel, holdingDates=1)["rebalances"]:
            f = dates(panel).index(row["formationDate"])
            self.assertEqual("NEW" in row["groupRelativeDeviations"], f >= listed + 2, f)

    def test_names_not_active_on_the_formation_date_are_not_eligible(self):
        panel = synthetic(30, 5, groups=1, per_group=5)
        base = run(panel)
        # Unavailable on the first formation date (nothing is held yet): excluded, never imputed.
        f = dates(panel).index(base["rebalances"][0]["formationDate"])
        unavailable = copy.deepcopy(panel)
        asset(unavailable, f, "S0_1").update(status="unavailable", returnSincePrior=None)
        row = run(unavailable)["rebalances"][0]
        self.assertEqual(row["formationDate"], panel[f]["date"])
        self.assertNotIn("S0_1", row["groupRelativeDeviations"])
        self.assertIn("S0_1", base["rebalances"][0]["groupRelativeDeviations"])
        # Delisting on a later formation date: the held name earns its settlement and exits; it is not a
        # candidate on that date or any later one.
        f = dates(panel).index(base["rebalances"][2]["formationDate"])
        delisted = copy.deepcopy(panel)
        delist(delisted, "S0_1", f)
        out = run(delisted)
        for k in (0, 1):  # earlier formations are unchanged (their realised-return label may include the exit)
            self.assertEqual(out["rebalances"][k]["weights"], base["rebalances"][k]["weights"])
        for r in out["rebalances"][2:]:
            self.assertNotIn("S0_1", r["groupRelativeDeviations"])
            self.assertNotIn("S0_1", r["weights"])

    def test_the_formation_universe_is_point_in_time_not_survivor_filtered(self):
        panel = synthetic(30, 11, groups=1, per_group=5)
        base = run(panel)
        first = base["rebalances"][0]
        f, trade = (dates(panel).index(first[k]) for k in ("formationDate", "tradeDate"))
        victim = max(first["weights"], key=lambda a: abs(F(first["weights"][a])))
        later = copy.deepcopy(panel)
        delist(later, victim, trade + 6)
        pit = run(later)["rebalances"][0]
        self.assertEqual(pit["weights"], first["weights"])  # a later delisting is invisible at formation
        self.assertIn(victim, pit["weights"])
        survivors = copy.deepcopy(panel)
        for snap in survivors:
            snap["assets"] = [a for a in snap["assets"] if a["id"] != victim]
        biased = run(survivors)["rebalances"][0]
        self.assertNotIn(victim, biased["weights"])
        self.assertNotEqual(biased["weights"], pit["weights"])  # the survivorship trap is visible, not silent


class TurnoverAndDelistings(unittest.TestCase):
    def test_turnover_cost_and_borrow_follow_the_held_book_through_a_delisting(self):
        panel = synthetic(40, 21, groups=2, per_group=4)
        cost, fee = 7, 2
        base = run(panel, costBpsPerUnitTurnover=cost, borrowFeeBpsPerDate=fee)
        trade = dates(panel).index(base["rebalances"][1]["tradeDate"])
        victim = sorted(base["rebalances"][1]["weights"])[0]
        delist(panel, victim, trade + 2)
        out = run(panel, costBpsPerUnitTurnover=cost, borrowFeeBpsPerDate=fee)
        targets = {dates(panel).index(r["tradeDate"]): weights(r) for r in out["rebalances"]}
        rows = {d["date"]: d for d in out["dated"]}
        held, total, exits = {}, F(0), []
        for t in range(len(panel) - 1):
            traded = F(0)
            if t in targets:
                traded = sum(abs(targets[t].get(a, 0) - held.get(a, 0)) for a in targets[t].keys() | held.keys())
                held = dict(targets[t])
            row = rows[panel[t + 1]["date"]]
            close(self, row["turnover"], traded, t)
            close(self, row["tradeCost"], traded * F(cost, 10_000), t)
            close(self, row["borrowFee"], F(fee, 10_000) * -sum(w for w in held.values() if w < 0), t)
            total += traded
            gone = [a for a in held if asset(panel, t + 1, a)["status"] == "delisted"]
            self.assertEqual(row["delisted"], gone, t)
            for a in gone:
                held.pop(a)
                exits.append(a)
            close(self, row["netExposure"], sum(held.values()), t)
        self.assertEqual(exits, [victim])
        close(self, out["strategy"]["turnover"], total)

    def test_finding_a_delisting_inside_the_signal_to_trade_lag_refuses_the_run(self):
        panel = synthetic(16, 4, groups=1, per_group=4)
        first = run(panel, lookbackDates=2, holdingDates=5, signalToTradeLagDates=2)["rebalances"][0]
        f, trade = (dates(panel).index(first[k]) for k in ("formationDate", "tradeDate"))
        victim = sorted(first["weights"])[0]
        for at in range(f + 1, trade + 1):
            changed = copy.deepcopy(panel)
            delist(changed, victim, at)
            with self.subTest(delisted_at=at - f), self.assertRaises(NumericalError) as caught:
                run(changed, lookbackDates=2, holdingDates=5, signalToTradeLagDates=2)
            self.assertEqual(caught.exception.code, "HELD_RETURN_MISSING")
        # The same delisting one date after the trade is simulated: the name earns its settlement and exits.
        changed = copy.deepcopy(panel)
        delist(changed, victim, trade + 1)
        out = run(changed, lookbackDates=2, holdingDates=5, signalToTradeLagDates=2)
        self.assertEqual(next(d for d in out["dated"] if d["delisted"])["delisted"], [victim])


if __name__ == "__main__":
    unittest.main()
