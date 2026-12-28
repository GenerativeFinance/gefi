"""Later data must not change an earlier step of the GF-M56 carry path, the GF-M60 financing path or the
GF-M65 quoting engines. Refs #168, #172, #177.

The other GF-M51 to GF-M68 engines that follow a path have such a test of their own or a row in
`evaluation/tests/test_leakage_conformance.py`. Each case here also shows that the changed data does reach later steps.
"""
from copy import deepcopy
import json
from pathlib import Path
import unittest
from unittest import mock

from gefi_quant import carry_trade, carry_trade_110
from gefi_quant import market_making_stochastic as stochastic
from gefi_quant.fixed_income_arb import fixed_income_arb
from gefi_quant.market_making import market_making

DECLARATIONS = Path(__file__).resolve().parents[1] / "declarations"
# One path across both bonds' coupon dates, with a rate, a yield and a haircut that move at every mark.
DATES = ("2026-04-01", "2026-05-15", "2026-06-30", "2026-08-17", "2026-11-16")


def example(version):
    return json.loads((DECLARATIONS / f"{version}-example.json").read_text())


def event(seq, price, side=None):
    row = {"seq": seq, "time": str(seq), "type": "trade" if side else "mid", "price": price}
    return row | ({"side": side, "quantity": 1} if side else {})


class FutureDataTests(unittest.TestCase):
    def test_carry_marks_in_both_versions(self):
        config = example("carry-trade-1.0.0")["input"]
        config["marks"] = [{"date": f"2026-0{1 + i // 2}-{10 + 10 * (i % 2)}", "spot": str(100 + i), "baseRate": f"0.0{4 + i % 3}", "quoteRate": f"0.0{1 + i % 2}"} for i in range(6)]
        for module in (carry_trade, carry_trade_110):
            before = module.carry_trade(config)
            for cut in range(1, 6):
                marks = config["marks"][:cut] + [mark | {"spot": "60", "baseRate": "0", "quoteRate": "0.2"} for mark in config["marks"][cut:]]
                after = module.carry_trade(config | {"marks": marks})
                with self.subTest(version=before["modelVersion"], cut=cut):
                    self.assertEqual(before["realised"]["daily"][:cut], after["realised"]["daily"][:cut])
                    self.assertNotEqual(before["realised"]["daily"][cut], after["realised"]["daily"][cut])
                    # What was expected at entry, and the hedge locked in then, cannot depend on any mark.
                    self.assertEqual([before[k] for k in ("cip", "expected", "hedged", "scenarios")], [after[k] for k in ("cip", "expected", "hedged", "scenarios")])

    def test_fixed_income_marks_and_cash_flows(self):
        config = example("fixed-income-arb-1.0.0")["input"]
        config["paths"] = [{"id": "p", "marks": [
            {"date": day, "longYield": f"0.04{5 + i}", "shortYield": f"0.04{4 + i}", "repoRate": f"0.04{i}", "reverseRepoRate": f"0.03{i}",
             "longHaircut": f"0.0{2 + i}", "shortHaircut": f"0.0{2 + i}"} for i, day in enumerate(DATES)]}]
        before = fixed_income_arb(config)
        self.assertTrue(before["paths"][0]["cashFlows"])
        for cut in range(1, len(DATES)):
            changed = deepcopy(config)
            for mark in changed["paths"][0]["marks"][cut:]:
                mark.update(longYield="0.2", shortYield="0.01", repoRate="0.3", reverseRepoRate="0", longHaircut="0.5", shortHaircut="0.5")
            after = fixed_income_arb(changed)
            first, second = before["paths"][0], after["paths"][0]
            with self.subTest(cut=cut):
                self.assertEqual(first["marks"][:cut], second["marks"][:cut])
                self.assertNotEqual(first["marks"][cut], second["marks"][cut])
                # Entry, hedge size and coupons are fixed by the trade, whatever yields follow.
                self.assertEqual([before[k] for k in ("legs", "hedge", "entryCost", "initialMarginDemand")], [after[k] for k in ("legs", "hedge", "entryCost", "initialMarginDemand")])
                self.assertEqual(first["cashFlows"], second["cashFlows"])

    def test_market_making_quotes_and_fills(self):
        events = [event(1, "100"), event(2, "101.5", "buy"), event(3, "100.2"), event(4, "98.5", "sell"), event(5, "99.7"),
                  event(6, "101.5", "buy"), event(7, "100.4"), event(8, "98", "sell"), event(9, "100")]
        config = {"instrumentId": "synthetic", "tickSize": "0.01", "quoteSize": 1, "inventoryLimit": 2, "riskAversion": "0.1", "volatility": "1",
                  "liquidityK": "1.5", "horizonSeconds": "10", "markoutSeconds": "1", "initialCash": "0", "initialInventory": 0, "events": events,
                  "variants": [{"id": policy, "cancelLatencySeconds": "0.5", "fillPolicy": policy} for policy in ("touch", "through")], "requestedAssurance": "none"}

        def upto(result, cut):
            """Decisions made before event `cut`. How a quote ends, and a fill's markout, are later facts and are left out."""
            return [([fill for fill in variant["fills"] if fill["eventSeq"] <= cut],
                     [{k: quote[k] for k in ("id", "side", "price", "size", "postedAt", "reservationPrice", "optimalSpread")}
                      for quote in variant["quotes"] if quote["postedAt"]["value"] <= cut]) for variant in result["variants"]]
        before = market_making(config)
        self.assertTrue(all(variant["fills"] for variant in before["variants"]))
        for cut in range(1, len(events)):
            changed = config | {"events": events[:cut] + [event(row["seq"], "150") for row in events[cut:]]}
            after = market_making(changed)
            with self.subTest(cut=cut):
                self.assertEqual(upto(before, cut), upto(after, cut))
                self.assertNotEqual(upto(before, len(events)), upto(after, len(events)))

    def test_stochastic_market_making_quotes_on_a_supplied_path(self):
        steps = 12
        prices = [str(100 + (i % 4) / 10) for i in range(steps + 1)]

        def quoted(path):
            config = {"instrumentId": "SYN", "tickSize": "0.01", "quoteSize": 1, "inventoryLimit": 5, "riskAversion": "0.1", "volatility": "2",
                      "intensityA": "20", "liquidityK": "1.5", "horizonSeconds": "1", "steps": steps, "initialCash": "0", "initialInventory": 0,
                      "midModel": {"type": "supplied_path", "prices": path, "sourceId": "path"}, "paths": 1, "seed": 42,
                      "strategies": [{"id": "as", "type": "avellaneda_stoikov"}], "requestedAssurance": "none"}
            seen, real = [], stochastic._quotes

            def spy(strategy, p, mid, inventory, tau):
                seen.append((mid, inventory, tau, *real(strategy, p, mid, inventory, tau)))
                return seen[-1][-2:]
            with mock.patch.object(stochastic, "_quotes", spy):
                stochastic.market_making_stochastic(config)
            return seen
        before = quoted(prices)
        # The inventory column carries the fills, so row `cut` must also start from the same inventory: it shows the last fill
        # decided before the changed price was known.
        self.assertGreater(len({row[1] for row in before}), 1)
        for cut in range(1, steps):
            after = quoted(prices[:cut] + ["150"] * (steps + 1 - cut))
            with self.subTest(cut=cut):
                self.assertEqual(before[:cut], after[:cut])
                self.assertEqual(before[cut][1], after[cut][1])
                self.assertNotEqual(before[cut], after[cut])


if __name__ == "__main__":
    unittest.main()
