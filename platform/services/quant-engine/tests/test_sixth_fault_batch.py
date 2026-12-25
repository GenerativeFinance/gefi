"""Rules of GF-M10 and GF-M14 that no quant-engine test checked before (#1236).

The faults are in ci/financial-faults, in the file for each model. Expected values are worked out by hand.
"""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fraud_graph import build_graph_features, evaluate_time_split
from gefi_quant.payment_router import evaluate_routes, recommend_route
from test_fraud_graph import edge, feature_config, split_config
from test_payment_router import config as payment, edit, fr, hop, quote


class Base(unittest.TestCase):
    def refused(self, code, change):
        c = self.build(); change(c)
        with self.assertRaises(NumericalError) as raised:
            self.run_model(c)
        self.assertEqual(raised.exception.code, code)

    def result(self, change=lambda c: None):
        c = self.build(); change(c)
        return self.run_model(c)


class GraphFeatures(Base):
    run_model, build = staticmethod(build_graph_features), staticmethod(feature_config)

    def graph(self, *edges):
        """Edges are (kind, from, to, amount), one minute apart and all before the cutoff."""
        made = [edge(f"x{i}", f"2026-01-01T00:0{i}:00Z", *e) for i, e in enumerate(edges)]
        return {e["entity"]: e for e in self.result(lambda c: c.update(edges=made, labels=[]))["entities"]}

    def test_limits_and_types(self):
        self.refused("EDGE_COUNT", lambda c: c.update(edges=c["edges"][:1] * 50_001))
        self.refused("LABEL_COUNT", lambda c: c.update(labels=c["labels"][:1] * 50_001))
        self.refused("EDGE_ENDPOINT_TYPE", lambda c: c["edges"][2].update({"from": "merchant:m1", "to": "account:a1"}))

    def test_two_groups_that_join_add_their_sizes(self):
        x = self.graph(("account_link", "account:a1", "account:a2"), ("account_link", "account:a3", "account:a4"), ("account_link", "account:a2", "account:a3"))
        self.assertEqual({e["componentSize"] for e in x.values()}, {4})

    def test_payments_and_devices_add_up(self):
        x = self.graph(("payment", "account:a1", "merchant:m1", "1000"), ("payment", "account:a1", "merchant:m1", "500"))
        self.assertEqual((x["account:a1"]["paymentsOut"], x["account:a1"]["outflowMinor"], x["account:a1"]["fanOut"]), (2, "1500", 1))
        x = self.graph(*[("uses_device", f"account:a{a}", f"device:d{d}") for a, d in ((1, 1), (1, 2), (2, 1), (3, 2))])
        self.assertEqual(x["account:a1"]["sharedDeviceLinks"], 2)

    def test_a_label_made_at_the_cutoff_is_withheld(self):
        r = self.result(lambda c: c["labels"][0].update(labelledAt=c["decisionCutoff"]))
        self.assertEqual((r["admittedLabels"], r["withheld"]["labelsAtOrAfterCutoff"]), ({}, 3))


class TimeSplit(Base):
    run_model, build = staticmethod(evaluate_time_split), staticmethod(split_config)

    def test_the_end_is_outside_the_test_period(self):
        def at_end(c):
            c["edges"][-1]["at"] = c["evaluationEnd"]; c["labels"][-1]["labelledAt"] = c["evaluationEnd"]
        r = self.result(at_end)
        self.assertEqual((r["withheld"], r["metrics"]["testTransactions"]), ({"edgesAtOrAfterEvaluationEnd": 1, "labelsAtOrAfterEvaluationEnd": 1}, 4))
        self.assertIsNone(next(t for t in r["testTransactions"] if t["transactionId"] == "s5")["label"])

    def test_payments_of_the_same_moment_do_not_see_each_other(self):
        def two(c):
            c["edges"] += [edge(i, "2026-01-16T00:00:00Z", "payment", "account:a9", "merchant:m9", "10") for i in ("s7", "s8")]
        r = self.result(two)
        self.assertEqual([t["payerHistory"] for t in r["testTransactions"] if t["payer"] == "account:a9"], ["new", "new"])

    def test_equal_scores_are_in_time_order(self):
        def rename(c):
            c["edges"][7]["id"] = c["labels"][2]["transactionId"] = "z3"
        order = [t["transactionId"] for t in self.result(rename)["testTransactions"] if t["ruleScore"] == 0]
        self.assertEqual(order, ["z3", "s5"])  # 13 and 15 January

    def test_an_edge_at_the_split_is_not_training_data(self):
        r = self.result(lambda c: c["edges"].append(edge("s0", c["splitAt"], "payment", "account:a9", "merchant:m9", "10")))
        self.assertNotIn("account:a9", [g["componentId"] for g in r["componentLeakage"]["leakingComponents"]])


class Routes(Base):
    run_model, build = staticmethod(recommend_route), staticmethod(payment)

    def ids(self, objective, *hops):
        """Routes from S to T in dollars. The payment is 1,000,000, so a cost is the fees."""
        return [r["routeId"] for r in recommend_route(dollars(objective, *hops))["feasibleRoutes"]]

    def test_refusals(self):
        self.refused("SELF_LOOP", lambda c: edit(c, "H5", toNode="HUB"))
        self.refused("FEE_RANGE", lambda c: edit(c, "H1", percentageFee="-0.1"))
        self.refused("QUOTE_WINDOW", lambda c: edit(c, "H1", q_expiresAt="2026-03-02T08:55:00Z"))
        self.refused("CURRENCY_TABLE", lambda c: c.update(currencies={f"X{i}": 2 for i in range(51)}))
        self.refused("REFERENCE_RATE_POLICY", lambda c: c["payment"].update(referenceRate="0"))
        self.refused("HOP_COUNT", lambda c: c.update(hops=c["hops"][:1] * 501))

    def test_deadlines(self):
        deadline = lambda at: self.result(lambda c: c["payment"].update(deadline=at))
        self.assertEqual(deadline("2026-03-02T09:00:00Z")["result"], "no_feasible_route")  # the moment of the request is allowed
        self.assertEqual([r["routeId"] for r in deadline("2026-03-02T09:30:00Z")["feasibleRoutes"]], ["H1"])  # it arrives at 09:30

    def test_currencies_must_connect(self):
        euros = hop("A", "US-BANK", "HUB", "USD", "EUR", fx=quote("Q", "USD", "EUR", "0.8"))
        for graph in ([euros, hop("B", "HUB", "JP-BANK", "USD", "JPY", fx=quote("R", "USD", "JPY", "150"))],  # B needs dollars
                      [hop("C", "US-BANK", "JP-BANK", "USD", "USD")]):                                       # yen are asked for
            self.assertEqual(recommend_route(payment(graph=graph))["search"]["candidatesEvaluated"], 0)

    def test_fees(self):
        r = recommend_route(dollars("min_cost", hop("A", "S", "T", "USD", "USD", fixed="1000000")))  # nothing is left
        self.assertEqual(r["rejectedRoutes"][0]["rejectionReasons"], [{"hopId": "A", "reason": "fees_exceed_amount"}])
        r = recommend_route(dollars("min_cost", hop("A", "S", "M", "USD", "USD", fixed="100"), hop("B", "M", "T", "USD", "USD", fixed="200")))
        self.assertEqual(r["recommendedRoute"]["feesByCurrency"], {"USD": "300"})

    def test_order_of_equal_routes(self):
        def two(fixed, minutes):  # through M: fees of 100 and one hour
            return [hop("A", "S", "M", "USD", "USD", fixed="100", minutes=30), hop("B", "M", "T", "USD", "USD", minutes=30),
                    hop("D", "S", "T", "USD", "USD", fixed=fixed, minutes=minutes)]
        self.assertEqual(self.ids("min_cost", *two("100", 60)), ["D", "A>B"])          # equal, so fewer hops
        self.assertEqual(self.ids("min_cost", *two("100", 90)), ["A>B", "D"])          # equal cost, so the earlier one
        self.assertEqual(self.ids("earliest_arrival", *two("200", 60)), ["A>B", "D"])  # equal arrival, so the cheaper one


def dollars(objective, *hops):
    c = payment(objective, graph=list(hops))
    c["payment"].update(sourceNode="S", destinationNode="T", destinationCurrency="USD", referenceRate="1")
    return c


class RouteReplay(Base):
    """A cheap hop that takes an hour (fee 100, arrival 10:00) and a dear one that takes 30 minutes (fee 500)."""
    run_model = staticmethod(evaluate_routes)

    @staticmethod
    def build(baseline="cheapest_direct"):
        router = dollars("min_cost", hop("CHEAP", "S", "T", "USD", "USD", fixed="100"), hop("FAST", "S", "T", "USD", "USD", fixed="500", minutes=30))
        seen = lambda landed, at: {"routeId": "CHEAP", "landedAmountMinor": landed, "arrivedAt": f"2026-03-02T{at}:00Z"}
        return {"cases": [{"caseId": "late", "router": router, "observed": seen("999890", "10:10")},
                          {"caseId": "early", "router": router, "observed": seen("999910", "09:50")}], "baseline": baseline, "requestedAssurance": "none"}

    def test_the_baseline_follows_its_name(self):
        for name, route in (("cheapest_direct", "CHEAP"), ("fastest_direct", "FAST")):
            self.assertEqual(evaluate_routes(self.build(name))["cases"][0]["baselineRouteId"], route)

    def test_errors_do_not_cancel(self):
        s = self.result()["byDestinationCurrency"]["USD"]  # 999,900 was forecast, for 10:00
        self.assertEqual([fr(s[k]) for k in ("meanLandedErrorMinor", "meanAbsoluteLandedErrorMinor", "meanLatenessMinutes", "settlementOnOrBeforePredictedRate")],
                         [0, 10, 5, F(1, 2)])
        exact = self.result(lambda c: c["cases"][0]["observed"].update(arrivedAt="2026-03-02T10:00:00Z"))
        self.assertEqual(fr(exact["byDestinationCurrency"]["USD"]["settlementOnOrBeforePredictedRate"]), 1)

    def test_a_case_appears_once(self):
        self.refused("DUPLICATE_CASE_ID", lambda c: c["cases"][1].update(caseId="late"))


if __name__ == "__main__":
    unittest.main()
