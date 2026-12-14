"""Independent small receipt controls; not the archived paired fill evaluation."""
from copy import deepcopy
import json
import unittest

import build_m65_inventory_receipt as reader


class InventoryReceiptTests(unittest.TestCase):
    def test_two_frozen_limits_match_independent_cash_quote_and_refusal_expectations(self):
        result = reader.record()
        self.assertEqual(result["study817Calls"], 0)
        self.assertEqual(len(result["cases"]), 4)
        self.assertTrue(all(c["matches"] for r in result["cases"] for c in r["checks"]))

    def test_limit_change_is_the_only_configuration_difference_and_conserves_cash(self):
        spec = json.loads(reader.SPEC.read_bytes())
        before = deepcopy(spec)
        rows = [reader.execute(spec, c) for c in spec["cases"][:2]]
        a, b = [deepcopy(r["input"]) for r in rows]
        self.assertEqual((a.pop("inventoryLimit"), b.pop("inventoryLimit")), (1, 2))
        self.assertEqual(a, b)
        for r in rows:
            v = r["output"]["variants"][0]
            self.assertEqual(reader.exact(v["finalCash"]), -sum(reader.exact(f["price"]) * f["quantity"] for f in v["fills"]))
            self.assertEqual(reader.exact(v["pnl"]["total"]), reader.exact(v["finalCash"]) + v["finalInventory"] * 100)
        self.assertEqual(spec, before)

    def test_pre_event_refusals_have_no_fill_denominator_or_fictional_event_time(self):
        spec = json.loads(reader.SPEC.read_bytes())
        for c in spec["cases"][2:]:
            r = reader.execute(spec, c)
            self.assertEqual(r["status"], "configuration_refused")
            self.assertIsNone(r["output"])
            self.assertEqual(r["error"]["phase"], "before_event_replay")
            self.assertIsNone(r["error"]["eventTime"])

    def test_new_control_checks_reject_amount_clock_and_policy_mutations(self):
        spec = json.loads(reader.SPEC.read_bytes())
        c = spec["cases"][0]
        good = reader.execute(spec, c)
        for mutate in [lambda r: r["output"]["variants"][0]["finalCash"]["exact"].update(numerator="0"),
                       lambda r: r["output"]["variants"][0]["quotes"][2]["endedAt"]["exact"].update(numerator="2"),
                       lambda r: r["input"].update(inventoryLimit=2)]:
            r = deepcopy(good)
            mutate(r)
            self.assertTrue(any(not x["matches"] for x in reader.check(spec, c, r)))
