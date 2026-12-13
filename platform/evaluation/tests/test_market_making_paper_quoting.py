"""Verify fixed GF-M65 paper tapes and their retained quote and fill evidence."""

from copy import deepcopy
from fractions import Fraction
import json
import unittest

import market_making_paper_quoting as study


class MarketMakingPaperQuotingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = study.load_protocol()
        cls.retained = json.loads(study.RESULT.read_bytes())
        cls.runs = cls.retained["runs"]

    def test_registered_replay_conserves_cash_and_inventory(self):
        self.assertEqual(study.verify(self.protocol, self.retained), self.protocol["criteria"])
        self.assertEqual(self.retained["empiricalStatus"], "not_run")
        for variants in self.runs.values():
            for row in variants.values():
                result = row["observed"]
                self.assertEqual(study.exact(result["cashConservationResidual"]), 0)
                self.assertEqual(result["inventoryConservationResidual"], 0)
                pnl = result["pnl"]
                self.assertEqual(study.exact(pnl["total"]), study.exact(pnl["spreadCapture"]) + study.exact(pnl["inventory"]))

    def test_jump_fills_at_touch_only_while_the_old_ask_is_live(self):
        touch, through = (self.runs["delayed-price-jump"][name] for name in ("touch", "through"))
        fill, = touch["observed"]["fills"]
        self.assertEqual((fill["eventSeq"], study.exact(fill["price"])), (3, Fraction(2023, 20)))
        self.assertEqual(through["tradeOutcomes"][0]["outcome"], "strict_through_at_touch")
        self.assertIn("through-q2", through["tradeOutcomes"][1]["quotesExpiredBeforeTrade"])
        for row in (touch, through):
            self.assertEqual(row["observed"]["quoteStateCounts"]["rejected_self_cross"], 1)
        self.assertTrue(all(not row["observed"]["fills"] for row in self.runs["instant-cancel-control"].values()))

    def test_saturation_conserves_inventory_and_changes_covered_markouts(self):
        touch, through = (self.runs["one-sided-saturation"][name] for name in ("touch", "through"))
        for row in (touch, through):
            self.assertEqual(row["observed"]["finalInventory"], 2)
            self.assertEqual(row["observed"]["quoteStateCounts"]["suppressed_inventory_limit"], 3)
            self.assertIn("eligible_quantity_exhausted", {e["outcome"] for e in row["tradeOutcomes"]})
            self.assertEqual(study.exact(row["observed"]["pnl"]["inventory"]), -10)
        self.assertEqual(study.exact(touch["observed"]["pnl"]["adverseSelectionCost"]), 0)
        self.assertEqual(study.exact(through["observed"]["pnl"]["adverseSelectionCost"]), 6)

    def test_unavailable_markouts_and_all_refused_quotes_remain_explicit(self):
        for row in self.runs["post-horizon-stale-fill"].values():
            result = row["observed"]
            self.assertTrue(all(study.exact(quote["postedAt"]) < 2 for quote in result["quotes"]))
            fill, = result["fills"]
            self.assertEqual(study.exact(fill["time"]), 2)
            self.assertEqual(result["pnl"]["markoutsUnavailable"], 1)
        for row in self.runs["all-quotes-refused"].values():
            result = row["observed"]
            self.assertIsNone(result["fillRate"])
            self.assertEqual(result["quoteStateCounts"]["rejected_invalid_price"], 2)
            self.assertEqual(result["fills"], [])

    def test_policy_and_accounting_tampering_are_rejected(self):
        case = self.protocol["cases"][0]
        config = study.build_input(self.protocol, case)
        observed = self.runs[case["id"]]["touch"]["observed"]
        expected, _ = study.audit_reference(config, config["variants"][0])
        for label, mutation in (
            ("fills", lambda r: r["fills"][0].update(eventSeq=4)),
            ("touch-q3.state", lambda r: r["quotes"][2].update(state="unfilled_at_end")),
            ("finalCash", lambda r: r.update(finalCash=study.number(0))),
            ("pnl", lambda r: r["pnl"].update(adverseSelectionCost=study.number(0))),
        ):
            altered = deepcopy(observed)
            mutation(altered)
            self.assertIn(label, study.compare(expected, altered, config["inventoryLimit"]))
