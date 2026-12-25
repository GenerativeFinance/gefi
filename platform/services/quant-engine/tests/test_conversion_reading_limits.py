"""GF-M36 readings and settlement: limits, and residuals that show a wrong input (#1236)."""

import copy
import unittest
from fractions import Fraction as F
from unittest import mock

from gefi_quant.cash import NumericalError
from gefi_quant.conversion import convert_instruments
from gefi_quant.conversion_scenarios import compare_conversion_scenarios
from gefi_quant.conversion_settlement import settle_conversions
from test_conversion_scenarios import config, pre_and_post, r, safe, scenario
from test_conversion_settlement import config as settlement_config, instrument, pair


def one_more(config_):
    """The conversion with one more minor unit for the first instrument and two more shares in total."""
    result = convert_instruments(config_)
    first = result["instruments"][0]
    first["conversionAmountMinor"] = str(int(first["conversionAmountMinor"]) + 1)
    total = result["postFinancingShares"]
    total["numerator"] = str(int(total["numerator"]) + 2 * int(total["denominator"]))
    return result


class Refusals(unittest.TestCase):
    def refused(self, code, call, c):
        with self.assertRaises(NumericalError) as caught:
            call(c)
        self.assertEqual(caught.exception.code, code)


class ReadingLimits(Refusals):
    def one(self, *scenarios, **terms):
        return config([{**safe("a", "100", "1000", 200000), **terms}], list(scenarios))

    def test_a_number_is_not_its_text(self):
        # The text "0" differs from the number 0, and leaves the terms open.
        found = compare_conversion_scenarios(self.one(scenario("x", ("a", "annualInterestPpm", "0"))))
        self.assertEqual(found["scenarios"][0]["computationStatus"], "blocked_unresolved_safe_clause")

    def test_one_is_not_true(self):
        # The first instrument stops the run before the wrong value of the second is read.
        c = config([safe("a", "100", "1000", kind="post_money_safe"), safe("b", "100", "1000")],
                   [scenario("x", ("b", "discountPpm", 1))])
        c["instruments"][0]["capitalizationPolicy"] = "base_excludes_all_conversions"
        c["instruments"][1]["discountPpm"] = True
        found = compare_conversion_scenarios(c)
        self.assertEqual(found["finalisationStatus"], "blocked_primary_terms")
        self.assertEqual(found["scenarios"][0]["overridesApplied"][0]["primaryValue"], True)

    def test_the_number_of_readings_and_changes(self):
        nine = [scenario("s%d" % i, ("a", "capMinor", str(2000 + i))) for i in range(9)]
        self.assertEqual(len(compare_conversion_scenarios(self.one(*nine[:8]))["scenarios"]), 8)
        self.refused("SCENARIO_LIMIT", compare_conversion_scenarios, self.one(*nine))
        many = scenario("x", *[("a", "capMinor", "2000")] * 11)
        self.refused("SCENARIO_OVERRIDE_LIMIT", compare_conversion_scenarios, self.one(many))

    def test_the_order_of_changes_does_not_matter(self):
        changes = [("a", "capMinor", "2000"), ("a", "discountPpm", 100000)]
        c = self.one(scenario("x", *changes), scenario("y", *changes[::-1]))
        self.refused("DUPLICATE_SCENARIO", compare_conversion_scenarios, c)

    def test_another_rule_with_the_same_price_is_a_difference(self):
        # A cap of 1,600 on 1,000 shares gives 1.6, as does 20% off the round price of 2.
        found = compare_conversion_scenarios(self.one(scenario("x", ("a", "capMinor", None)), capMinor="1600"))
        first, second = (run["conversion"]["instruments"][0] for run in (found["primary"], found["scenarios"][0]))
        self.assertEqual([i["conversionPriceExactMinorPerShare"] for i in (first, second)], [r(F(8, 5))] * 2)
        self.assertNotEqual(first["bindingRule"], second["bindingRule"])
        self.assertEqual(found["scenarios"][0]["divergence"], "divergent")
        self.assertEqual(found["scenarios"][0]["instrumentChanges"][0]["changedFields"], ["bindingRule"])

    def test_open_clauses_and_blocked_runs(self):
        # Both readings leave the same clause of the same instrument open.
        c = pre_and_post()
        c["scenarios"] = [scenario("x", ("p", "kind", "pre_money_safe")),
                          scenario("y", ("p", "kind", "pre_money_safe"), ("s", "capMinor", "2000"))]
        counts = compare_conversion_scenarios(c)["counts"]
        self.assertEqual((counts["blockedAlternatives"], counts["unresolvedClauseCount"]), (2, 1))
        # A blocked declared reading is one more blocked run.
        c["instruments"][1]["kind"] = "pre_money_safe"
        c["scenarios"] = [scenario("x", ("s", "capMinor", "2000"))]
        counts = compare_conversion_scenarios(c)["counts"]
        self.assertEqual((counts["blockedAlternatives"], counts["blockedRuns"]), (1, 2))

    def test_residuals(self):
        with mock.patch("gefi_quant.conversion_scenarios.convert_instruments", one_more):
            found = compare_conversion_scenarios(self.one(scenario("x", ("a", "capMinor", "2000"))))
        self.assertEqual(found["primary"]["reconciliationErrorExactMinor"], r(1))
        self.assertEqual(found["primary"]["shareResidual"], r(2))
        self.assertEqual(found["maxReconciliationErrorExactMinor"], r(1))


class SettlementLimits(Refusals):
    def test_declarations(self):
        c = pair()
        c["settlementPolicy"]["aggregation"] = "other"
        self.refused("SETTLEMENT_POLICY", settle_conversions, c)
        c = pair()
        c["holderMap"] = {"i%d" % i: "h" for i in range(11)}
        self.refused("HOLDER_MAP", settle_conversions, c)

    def test_units_of_a_holder_follow_their_prices(self):
        # Caps of 3,500 and 3,000 on 1,000 shares give prices of 3.5 and 3.
        c = settlement_config([instrument("a", "7", "3500"), instrument("b", "6", "3000")], dict(a="h", b="h"))
        c["settlementPolicy"]["aggregation"] = "per_holder"
        found = settle_conversions(c)["settlementUnits"]
        self.assertEqual([(u["unitId"], u["instrumentIds"]) for u in found], [("h:1", ["b"]), ("h:2", ["a"])])

    def test_the_residual(self):
        with mock.patch("gefi_quant.conversion_settlement.convert_instruments", one_more):
            found = settle_conversions(copy.deepcopy(pair()))
        self.assertEqual([u["reconciliationResidualExactMinor"] for u in found["settlementUnits"]], [r(1), r(0)])
        self.assertEqual(found["totals"]["reconciliationResidualExactMinor"], r(1))


if __name__ == "__main__":
    unittest.main()
