"""#1236: GF-M38 runway-1.0.0 rules that no test protected.

Each test catches faults in ci/financial-faults/gfm38-runway.json that every earlier test passed.
The base plan covers January to March 2026. Expected values follow from the inputs by hand; the
producer is unchanged. The last tests cover rules
that only stored study results noticed.
"""

import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.runway import plan_runway

CASE = json.loads((Path(__file__).resolve().parents[3] / "packages/calc/fixtures/runway-v1.json").read_text())["cases"][0]["input"]


def plan(**changes):
    config = copy.deepcopy(CASE)
    config.update(changes)
    return config


def hire(identity="a", start="2026-01-01", end=None, cost="0"):
    return {"id": identity, "startDate": start, "endExclusive": end, "monthlyCostMinor": cost}


def funding(identity="a", amount="1"):
    return {"id": identity, "date": "2026-01-15", "amountMinor": amount}


class RunwayEscapedFaults(unittest.TestCase):
    def refused(self, code, config):
        with self.assertRaises(NumericalError) as caught:
            plan_runway(config)
        self.assertEqual(caught.exception.code, code)

    def test_an_unknown_stale_policy_is_refused_even_for_fresh_input(self):
        self.refused("STALE_POLICY", plan(stalePolicy="ignore"))

    def test_a_scenario_id_has_a_safe_form(self):
        for identity in ("two words", "a/b", "x" * 65):
            with self.subTest(identity=identity):
                self.refused("SCENARIO_ID", plan(fundingScenarioId=identity))

    def test_fifty_hires_and_one_hundred_fundings_and_no_more(self):
        hires = [hire(f"h{i}") for i in range(51)]
        rows = [funding(f"f{i}") for i in range(101)]
        result = plan_runway(plan(hires=hires[:50], funding=rows[:100]))
        # Closing cash is 4,000 without hires or funding; 100 fundings of 1 add 100.
        self.assertEqual(result["projection"]["periods"][-1]["closingMinor"], "4100")
        self.refused("HIRING_LIMIT", plan(hires=hires))
        self.refused("FUNDING_LIMIT", plan(funding=rows))

    def test_ids_are_unique_within_hires_and_within_fundings_only(self):
        self.refused("HIRING_ID", plan(hires=[hire(), hire()]))
        self.refused("FUNDING_ID", plan(funding=[funding(), funding()]))
        result = plan_runway(plan(hires=[hire()], funding=[funding()]))
        self.assertEqual(result["projection"]["periods"][-1]["closingMinor"], "4001")

    def test_a_hire_overlaps_the_plan_for_at_least_one_day(self):
        for name, start, end in (("no days", "2026-02-01", "2026-02-01"),
                                 ("starts when the plan ends", "2026-04-01", "2026-05-01"),
                                 ("ends when the plan starts", "2025-12-01", "2026-01-01")):
            with self.subTest(name=name):
                self.refused("HIRING_DATES", plan(hires=[hire(start=start, end=end)]))

    def test_a_part_month_charge_rounds_half_to_even(self):
        # 14 of February's 28 days: 1 a month costs 0.5 and 3 a month costs 1.5.
        for cost, expected in (("1", "0"), ("3", "2")):
            with self.subTest(cost=cost):
                result = plan_runway(plan(hires=[hire(start="2026-02-01", end="2026-02-15", cost=cost)]))
                self.assertEqual(result["hiringCostByPeriodMinor"], ["0", expected, "0"])

    def test_an_incomplete_cash_input_is_refused_by_name(self):
        config = plan()
        del config["cash"]["startDate"]
        self.refused("INPUT_FIELDS", config)

    def test_allowed_stale_input_carries_a_warning(self):
        config = plan(sourceObservedOn="2025-12-01", stalePolicy="allow_with_warning")
        self.assertEqual(plan_runway(config)["warnings"], ["stale_source_observation"])
        self.assertEqual(plan_runway(plan())["warnings"], [])

    def test_the_costs_of_several_hires_add_up(self):
        result = plan_runway(plan(hires=[hire("a", cost="5"), hire("b", cost="7")]))
        self.assertEqual(result["hiringCostByPeriodMinor"], ["12", "12", "12"])


if __name__ == "__main__":
    unittest.main()
