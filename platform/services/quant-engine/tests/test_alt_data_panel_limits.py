"""GF-M74 panel changes, vendors and portfolio: hand-calculated limits (#1236)."""

import unittest
from fractions import Fraction as F

from gefi_quant.alt_data_panel import panel_drift, signal_portfolio, vendor_holdout
from gefi_quant.cash import NumericalError
from test_alt_data_panel import drift, drift_admission, holdout, obs, portfolio_config, q, scores, snap, vendor_rows, vrow


class Refusals(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        self.assertEqual(caught.exception.code, code)


class PanelLimits(Refusals):
    def drift(self, *snapshots, **options):
        a = drift_admission()
        a["snapshots"] = list(snapshots)
        a["universe"] = ["A1", "A2"]
        return panel_drift(drift(a, **options))

    def test_a_threshold_of_one(self):
        found = self.drift(snap("a", "2026-01-31", [obs("E1", "1")]), snap("b", "2026-02-01", [obs("E1", "1")]), threshold="1")
        self.assertFalse(found["vintages"][1]["change"]["compositionBreak"])

    def test_snapshots_of_one_day_follow_their_names(self):
        found = self.drift(snap("b", "2026-01-31", [obs("E1", "1")]), snap("a", "2026-01-31", [obs("E2", "1")]))
        self.assertEqual([v["snapshotId"] for v in found["vintages"]], ["a", "b"])
        self.assertEqual(found["vintages"][1]["change"]["entries"], ["A1"])

    def test_a_snapshot_of_the_decision_day(self):
        found = self.drift(snap("a", "2026-07-15", [obs("E1", "1")]))
        self.assertEqual(found["vintages"][0]["status"], "first_vintage")
        self.assertEqual(found["summary"]["daysSinceLastVintageAtDecision"], 0)

    def test_other_assets_do_not_count_as_coverage(self):
        found = self.drift(snap("a", "2026-01-31", [obs("E1", "1"), obs("E3", "1")]))["vintages"][0]
        self.assertEqual((q(found["coverage"]), found["outOfUniverse"], found["entityCount"]), (F(1, 2), ["A3"], 2))

    def test_the_age_limit(self):
        # The last snapshot is 45 days old at the decision.
        self.assertFalse(panel_drift(drift(gap=45))["summary"]["staleAtDecision"])
        self.assertTrue(panel_drift(drift(gap=44))["summary"]["staleAtDecision"])


class VendorLimits(Refusals):
    def test_dates_and_names(self):
        c = holdout(vendor_rows())
        self.refused("EMBARGO_VIOLATION", vendor_holdout, {**c, "testStart": "2026-02-20"})
        self.assertEqual(vendor_holdout({**c, "testStart": "2026-02-21"})["split"]["testRows"], 2)
        self.refused("FEATURE_NAME_COLLISION", vendor_holdout, {**c, "featureName": "intercept"})

    def test_the_last_training_day(self):
        rows = vendor_rows() + [vrow(9, 1, 3, {"vA": 0, "vB": 1}, "2026-01-31")]
        self.assertEqual(vendor_holdout(holdout(rows))["split"]["trainRows"], 5)


class PortfolioLimits(Refusals):
    def config(self, values, **changes):
        c = portfolio_config()
        c["sources"] = [{**c["sources"][0], "scores": values}]
        return {**c, **changes}

    def source(self, values, **changes):
        return signal_portfolio(self.config(values, **changes))["sources"][0]

    def test_returns(self):
        c = portfolio_config()
        c["returns"][0]["assetReturns"]["A"] = "-1"
        # A loses everything while D falls 1%: -1 + 0.01 - 0.002.
        self.assertEqual(q(signal_portfolio(c)["sources"][0]["dates"][0]["netReturn"]), F("-0.992"))
        c["returns"][0]["assetReturns"]["A"] = "-1.0001"
        self.refused("RETURN_RANGE", signal_portfolio, c)

    def test_the_number_of_positions_is_rounded_down(self):
        found = self.source(scores("2026-03-02", dict(zip("ABCDE", (5, 4, 3, 2, 1)))))["dates"][0]
        self.assertEqual((found["longCount"], found["shortCount"]), (1, 1))
        self.assertEqual({a: q(w) for a, w in found["weights"].items()}, {"A": 1, "E": -1})

    def test_a_tie_at_the_short_side(self):
        found = self.source(scores("2026-03-02", {"A": 4, "B": 3, "C": 1, "D": 1}))["dates"][0]
        self.assertEqual((found["boundaryTies"], q(found["weights"]["C"])), (["short"], -1))

    def test_too_few_assets_give_no_positions(self):
        found = self.source(scores("2026-03-02", {"A": 3, "B": 2, "C": 1}))
        self.assertEqual((found["dates"][0]["status"], found["dates"][0]["weights"]), ("computed_no_positions", {}))
        self.assertEqual(q(found["compoundedNetReturn"]), 0)

    def test_positions_change_without_returns(self):
        # The first date has no returns; the same positions on 9 March need no trades.
        same = {"A": 4, "B": 3, "C": 2, "D": 1}
        found = self.source(scores("2026-03-05", same) + scores("2026-03-09", same))
        self.assertEqual([q(d["turnover"]) for d in found["dates"]], [2, 0])
        self.assertEqual(found["status"], "computed_with_unavailable_dates")

    def test_without_any_returns(self):
        c = self.config(scores("2026-03-05", {"A": 4, "B": 3, "C": 2, "D": 1}))
        self.assertEqual(signal_portfolio(c)["sources"][0]["status"], "unavailable_no_net_returns")
        self.assertEqual(signal_portfolio(c)["computationStatus"], "unavailable_no_constructed_source")

    def test_without_scores(self):
        self.assertEqual(self.source([])["status"], "unavailable_no_scores")

    def test_fractions(self):
        values = scores("2026-03-02", {"A": 4, "B": 3, "C": 2, "D": 1})
        found = self.source(values, longFraction="0.5", shortFraction="0.5")["dates"][0]
        self.assertEqual({a: q(w) for a, w in found["weights"].items()}, {"A": F(1, 2), "B": F(1, 2), "C": F(-1, 2), "D": F(-1, 2)})
        self.refused("FRACTION_RANGE", signal_portfolio, self.config(values, longFraction="0", shortFraction="0"))

    def test_source_declarations(self):
        c = portfolio_config()
        self.refused("DUPLICATE_ID", signal_portfolio, {**c, "sources": c["sources"][:1] * 2})
        self.refused("INVALID_SCORE_KIND", signal_portfolio, {**c, "sources": [{**c["sources"][0], "scoreKind": "other"}]})


if __name__ == "__main__":
    unittest.main()
