"""Corporate-finance specialist methods and curriculum (#1651), against hand workings and the #1640 oracle."""
from fractions import Fraction as F
import itertools
import json
import unittest

from intelligence.financial_oracle import valuation as oracle
from intelligence.local_runtime.common import Refusal, canonical
from intelligence.specialist_methods import corporate as c

TASKS = json.loads(c.CURRICULUM.with_name("corporate-tasks-v1.json").read_bytes())["tasks"]


def value(raw):
    return None if raw is None else F(int(raw["numerator"]), int(raw["denominator"]))


def dcf_args(flows, rate, growth, net_debt="0"):
    return {"currency": "USD", "free_cash_flows_minor": [str(x) for x in flows], "periodic_rate": rate,
            "terminal_growth": growth, "net_debt_minor": net_debt}


def leg(opening, closing, flow):
    return {"opening_minor": str(opening), "closing_minor": str(closing), "flow_minor": str(flow)}


class CorporateTaskTests(unittest.TestCase):
    def refuses(self, reason, method, args):
        with self.assertRaises(Refusal) as caught:
            method(args)
        self.assertEqual(caught.exception.reason, reason)

    def test_hand_worked_tasks(self):
        ran = 0
        for task in TASKS:
            if task["method"] in c.EXTERNAL:
                continue
            ran += 1
            with self.subTest(task["task"]):
                method = c.METHODS[task["method"]]
                if "refused" in task:
                    self.refuses(task["refused"], method, task["arguments"])
                    continue
                result = method(task["arguments"])
                canonical(result)  # receipts must be encodable
                for key, expected in task["expected"].items():
                    self.assertEqual(value(result[key]), None if expected is None else F(expected), key)
        self.assertEqual(ran, 11)

    def test_external_tasks_have_oracle_backed_expectations(self):
        # Session 28's dispatcher answers these two topics (#1783). Their expected values are checked here on their own.
        tasks = {task["method"]: task for task in TASKS if task["method"] in c.EXTERNAL}
        self.assertEqual(set(tasks), c.EXTERNAL)
        npv = tasks["discount-cash-flows"]
        flows = [int(x) for x in npv["arguments"]["flows_minor"]]
        self.assertEqual(oracle.npv(flows, F(npv["arguments"]["periodic_rate"])), F(npv["expected"]["present_value"]))
        bridge = tasks["working-capital-bridge"]
        opening, closing = ({k: int(v) for k, v in bridge["arguments"][side].items()} for side in ("opening", "closing"))
        period = oracle.working_capital_period(opening, {
            "creditSales": closing["receivables"] - opening["receivables"], "collections": 0, "writeoffs": 0,
            "purchases": closing["inventory"] - opening["inventory"], "costOfSales": 0, "writedowns": 0,
            "creditPurchases": closing["payables"] - opening["payables"], "supplierPayments": 0}, 30)
        self.assertEqual(period["change"], F(bridge["expected"]["working_capital_change"]))
        self.assertEqual(period["income"] - period["cash"], -F(bridge["expected"]["cash_effect"]))

    def test_dcf_matches_the_independent_oracle_on_a_grid(self):
        checked = 0
        for flows, rate, growth, debt in itertools.product(
                ([100], [-50, 70, 90], [3, 1, 4, 1, 5, 9], [0, 0, 7]), ("-0.05", "0", "0.08", "0.375"),
                (None, "-0.1", "0", "0.03"), (-40, 0, 1000)):
            args = dcf_args(flows, rate, growth, str(debt))
            if growth is not None and F(growth) >= F(rate):
                self.refuses("terminal_growth_not_below_rate", c.enterprise_value, args)
                continue
            got = c.enterprise_value(args)
            want = oracle.dcf(flows, F(rate), None if growth is None else F(growth), debt)
            self.assertEqual([value(got[k]) for k in ("explicit_value", "terminal_value", "enterprise_value", "equity_value")],
                             [want[k] for k in ("explicit", "terminalPresentValue", "enterpriseValue", "equityValue")])
            self.assertEqual(got["equity_state"] == "deficit", want["equityValue"] < 0)
            self.assertEqual(value(got["terminal_share"]), want["terminalShare"] if want["enterpriseValue"] > 0 else None)
            checked += 1
        self.assertGreater(checked, 100)

    def test_capital_cost_and_days_match_the_independent_oracle(self):
        for equity, debt, tax in itertools.product((0, 1, 700), (3, 250), ("0", "0.21", "1")):
            got = c.capital_cost({"equity_minor": str(equity), "debt_minor": str(debt), "cost_of_equity": "0.11",
                                  "cost_of_debt": "0.045", "tax_rate": tax})
            self.assertEqual(value(got["wacc"]), oracle.wacc(equity, debt, F("0.11"), F("0.045"), F(tax)))
        for opening, closing, flow, days in itertools.product((0, 13), (7, 90), (0, 1, 365), (1, 91, 366)):
            got = c.cash_conversion({"period_days": days, "receivables": leg(opening, closing, flow),
                                     "inventory": leg(closing, opening, 50), "payables": leg(4, 5, 6)})
            want = [oracle.days_ratio(*row, days) for row in ((opening, closing, flow), (closing, opening, 50), (4, 5, 6))]
            self.assertEqual([value(got[k]) for k in ("dso", "dio", "dpo")], [row["days"] for row in want])
            self.assertEqual(got["state"], "unavailable" if flow == 0 else "available")

    def test_malformed_and_inexact_inputs_refuse(self):
        good = dcf_args([100], "0.1", None)
        for change, reason in (({"periodic_rate": 0.1}, "exact_decimal_required"), ({"periodic_rate": "1e-1"}, "exact_decimal_required"),
                               ({"periodic_rate": "-1"}, "periodic_rate_outside_profile"), ({"currency": "usd"}, "currency_invalid"),
                               ({"free_cash_flows_minor": ["1.5"]}, "whole_minor_units_required"), ({"free_cash_flows_minor": []}, "population_size_invalid"),
                               ({"free_cash_flows_minor": ["1"] * 61}, "population_size_invalid"), ({"net_debt_minor": None}, "exact_decimal_required"),
                               ({"note": "approve"}, "input_shape_invalid")):
            with self.subTest(change=str(change)[:60]):
                self.refuses(reason, c.enterprise_value, {**good, **change})
        capital = {"equity_minor": "1", "debt_minor": "1", "cost_of_equity": "0.1", "cost_of_debt": "0.1", "tax_rate": "0"}
        self.refuses("tax_rate_outside_profile", c.capital_cost, {**capital, "tax_rate": "1.01"})
        self.refuses("capital_value_negative", c.capital_cost, {**capital, "debt_minor": "-1"})
        legs = {"receivables": leg(1, 1, 1), "inventory": leg(1, 1, 1), "payables": leg(1, 1, 1)}
        self.refuses("period_days_invalid", c.cash_conversion, {"period_days": True, **legs})
        self.refuses("working_capital_balance_negative", c.cash_conversion, {"period_days": 30, **legs, "payables": leg(-1, 1, 1)})


class CorporateCurriculumTests(unittest.TestCase):
    def test_every_topic_is_routed_and_every_task_exists_under_its_method(self):
        curriculum = c.load_curriculum()
        methods = {task["task"]: task["method"] for task in TASKS}
        self.assertEqual(len(methods), len(TASKS))
        listed = [(task, row["method"]) for row in curriculum.values() for task in row["tasks"]]
        self.assertEqual(sorted(listed), sorted(methods.items()))
        for topic, row in curriculum.items():
            self.assertTrue(callable(getattr(oracle, row["oracle"].removeprefix("valuation."))))
            self.assertEqual(c.route(topic, curriculum), {"state": "routed", "reason": None, "method": row["method"], "escalation": None})

    def test_topics_outside_the_curriculum_abstain(self):
        curriculum = c.load_curriculum()
        for topic in ("option-pricing", "tax-advice", "merger-approval", "Enterprise-Value", "enterprise-value ", "", None, ["present-value"]):
            got = c.route(topic, curriculum)
            self.assertEqual((got["state"], got["method"], got["escalation"]), ("abstained", None, "corporate-model-owner"))

    def test_broken_curricula_refuse(self):
        base = json.loads(c.CURRICULUM.read_bytes())
        first, second = base["topics"][:2]
        for topics, reason in (([second, first], "curriculum_order_invalid"), ([first, first], "curriculum_topic_duplicate"),
                               ([{**first, "method": "execute-command"}], "curriculum_method_unknown"),
                               ([{**first, "after": ["present-value"]}], "curriculum_order_invalid"),
                               ([{**first, "tasks": []}], "curriculum_topic_without_task"), ([], "population_size_invalid")):
            with self.subTest(reason), self.assertRaises(Refusal) as caught:
                c.load_curriculum(json.dumps({**base, "topics": topics}))
            self.assertEqual(caught.exception.reason, reason)
        for raw, reason in (("{", "curriculum_unreadable"), (json.dumps({**base, "role": "quant-research"}), "curriculum_identity_invalid")):
            with self.subTest(reason), self.assertRaises(Refusal) as caught:
                c.load_curriculum(raw)
            self.assertEqual(caught.exception.reason, reason)


if __name__ == "__main__":
    unittest.main()
