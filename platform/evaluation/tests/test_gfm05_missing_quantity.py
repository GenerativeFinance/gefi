import json
from random import Random
import unittest

from gfm05_missing_quantity import PROTOCOL, config, data, estimate, estimate_observed_flows


class CommodityMissingQuantityTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(PROTOCOL.read_text())

    def test_real_interface_keeps_duplicate_and_late_revision_out_of_observed_cash(self):
        row = next(data(self.plan, "final"))
        a = estimate_observed_flows(config(row, 8))
        b = estimate_observed_flows(config(row, 8, late_multiplier=8))
        self.assertEqual(a["cells"], b["cells"])
        self.assertEqual(a["counts"]["mergedDuplicates"], row["reportedCount"])
        self.assertEqual(float(a["cells"][0]["observedQuantity"]), sum(row["actualBarrels"][:row["reportedCount"]]))
        self.assertIsNone(estimate_observed_flows(config(row, 8, coverage=False))["cells"][0]["estimate"])

    def test_missing_roster_and_future_training_refuse(self):
        row = next(data(self.plan, "final"))
        future = dict(row, port="other", availableOn=row["weekStart"])
        self.assertIsNone(estimate([future], row, 400, 4, 8, 4, Random(1)))
        self.assertIsNone(estimate([], row, 400, 4, None, 4, Random(1)))
        self.assertIsNone(estimate([], row, None, 4, 8, 4, Random(1)))

    def test_ports_and_chronology_stay_disjoint(self):
        train, final = (list(data(self.plan, stage)) for stage in ("train", "final"))
        self.assertTrue({row["port"] for row in train}.isdisjoint({row["port"] for row in final}))
        self.assertLess(train[-1]["availableOn"], final[0]["weekStart"])
